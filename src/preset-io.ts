import {headingPane} from "./weight-controls";
import {strFromU8, strToU8, unzipSync, zip, type Zippable} from "fflate";
import {companionFonts, MAX_FONT_BYTES, SUPPORTED_EXTENSIONS} from "./font-utils";
import {parseState} from "./state";
import {HEADING_TARGETS, FontChoice, FontPreset, FontTarget, isHeading, ImportedFont, TARGETS, TargetSettings} from "./types";

export const PRESET_FILE_FORMAT = "siyuan-font-studio-preset";
export const PRESET_FILE_VERSION = 1;
export const MAX_PRESET_PACKAGE_BYTES = 500 * 1024 * 1024;
export const MAX_PRESET_CONFIG_BYTES = 8 * 1024 * 1024;

type PortableFontChoice =
    | {kind: "default"}
    | {kind: "system"; family: string; displayName: string; weight: number}
    | {kind: "imported"; sha256: string; displayName: string; weight?: number};

interface PortableTargetSettings {
    fonts: PortableFontChoice[];
    size: number | null;
    defaultFontWeight?: number;
    useThemeWeight?: true;
    decoupled?: boolean;
    secondary?: {
        fonts: PortableFontChoice[];
        size: number | null;
        defaultFontWeight?: number;
    };
}

export interface BundledFontDescriptor {
    path: string;
    sha256: string;
    displayName: string;
    originalName: string;
    extension: string;
    size: number;
}

interface PresetFile {
    format: typeof PRESET_FILE_FORMAT;
    version: typeof PRESET_FILE_VERSION;
    name: string;
    exportedAt: string;
    targets: Record<FontTarget, PortableTargetSettings>;
    bundledFonts?: BundledFontDescriptor[];
}

export interface ImportedPresetData {
    name: string;
    targets: FontPreset["targets"];
    missingFonts: string[];
}

export interface ReadPresetContainer {
    config: unknown;
    bundledFonts: Array<{descriptor: BundledFontDescriptor; data: Uint8Array<ArrayBuffer>}>;
}

export function uniquePresetName(name: string, existing: string[]): string {
    const taken = new Set(existing.map(item => item.toLocaleLowerCase()));
    const base = name.trim().slice(0, 100);
    let candidate = base;
    for (let n = 2; taken.has(candidate.toLocaleLowerCase()); n++) {
        const suffix = ` (${n})`;
        candidate = base.slice(0, 100 - suffix.length).trimEnd() + suffix;
    }
    return candidate;
}

export function importedFontIdsInTargets(targets: FontPreset["targets"], fonts: ImportedFont[]): Set<string> {
    const ids = new Set<string>();
    for (const target of TARGETS) {
        const settings = targets[target];
        const {fonts: primary, secondary} = settings;
        const inherited = isHeading(target) && settings.defaultFontWeight !== undefined
            ? headingPane(settings, targets.content, fonts).fonts : [];
        // Preserve dormant secondary settings too. Emoji never uses companion faces.
        for (const choice of [...primary, ...inherited, ...(secondary?.fonts ?? [])]) {
            if (choice.kind !== "imported") continue;
            ids.add(choice.id);
            if (target === "emoji") continue;
            const font = fonts.find(item => item.id === choice.id);
            if (font) for (const companion of companionFonts(font, fonts)) ids.add(companion.id);
        }
    }
    return ids;
}

export function serializePreset(preset: FontPreset, fonts: ImportedFont[], displayName = preset.name): string {
    const json = JSON.stringify(createPresetFile(preset, fonts, displayName), null, 2);
    if (strToU8(json).length > MAX_PRESET_CONFIG_BYTES) throw new Error("package-too-large");
    return json;
}

export async function createPresetPackage(
    preset: FontPreset,
    fonts: ImportedFont[],
    includedFonts: Array<{font: ImportedFont; data: ArrayBuffer}>,
    displayName = preset.name,
): Promise<Uint8Array<ArrayBuffer>> {
    const bundledFonts: BundledFontDescriptor[] = includedFonts.map(({font}) => ({
        path: `fonts/${font.sha256}.${font.extension.toLocaleLowerCase()}`,
        sha256: font.sha256,
        displayName: font.displayName,
        originalName: font.originalName,
        extension: font.extension,
        size: font.size,
    }));
    const manifest = createPresetFile(preset, fonts, displayName, bundledFonts);
    const config = strToU8(JSON.stringify(manifest, null, 2));
    const entries: Zippable = {"preset.json": config};
    let total = config.byteLength;
    if (total > MAX_PRESET_CONFIG_BYTES) throw new Error("package-too-large");
    for (const [index, {data}] of includedFonts.entries()) {
        const descriptor = bundledFonts[index];
        total += data.byteLength;
        if (total > MAX_PRESET_PACKAGE_BYTES) throw new Error("package-too-large");
        if (descriptor.size !== data.byteLength) throw new Error("invalid-preset");
        const bytes = new Uint8Array(data);
        // WOFF and WOFF2 already contain compressed font tables.
        entries[descriptor.path] = /^woff2?$/i.test(descriptor.extension) ? [bytes, {level: 0}] : bytes;
    }
    return new Promise((resolve, reject) => {
        zip(entries, {level: 6}, (error, data) => {
            if (error) reject(error);
            else if (data.length > MAX_PRESET_PACKAGE_BYTES) reject(new Error("package-too-large"));
            else resolve(data);
        });
    });
}

function createPresetFile(
    preset: FontPreset,
    fonts: ImportedFont[],
    displayName: string,
    bundledFonts?: BundledFontDescriptor[],
): PresetFile {
    const targets = {} as Record<FontTarget, PortableTargetSettings>;
    for (const target of TARGETS) targets[target] = serializeTarget(preset.targets[target], fonts);
    return {
        format: PRESET_FILE_FORMAT,
        version: PRESET_FILE_VERSION,
        name: displayName,
        exportedAt: new Date().toISOString(),
        targets,
        ...(bundledFonts ? {bundledFonts} : {}),
    };
}

function serializeTarget(settings: TargetSettings, fonts: ImportedFont[]): PortableTargetSettings {
    return {
        fonts: settings.fonts.flatMap((choice) => {
            const portable = serializeChoice(choice, fonts);
            return portable ? [portable] : [];
        }),
        size: settings.size,
        ...(settings.useThemeWeight ? {useThemeWeight: true as const} : {}),
        ...(settings.defaultFontWeight !== undefined ? {defaultFontWeight: settings.defaultFontWeight} : {}),
        ...(settings.decoupled !== undefined ? {decoupled: settings.decoupled} : {}),
        ...(settings.secondary ? {
            secondary: {
                fonts: settings.secondary.fonts.flatMap((choice) => {
                    const portable = serializeChoice(choice, fonts);
                    return portable ? [portable] : [];
                }),
                size: settings.secondary.size,
                ...(settings.secondary.defaultFontWeight !== undefined ? {defaultFontWeight: settings.secondary.defaultFontWeight} : {}),
            },
        } : {}),
    };
}

function serializeChoice(choice: FontChoice, fonts: ImportedFont[]): PortableFontChoice | undefined {
    if (choice.kind !== "imported") return {...choice};
    const font = fonts.find((item) => item.id === choice.id);
    return font ? {kind: "imported", sha256: font.sha256, displayName: font.displayName, ...(choice.weight === undefined ? {} : {weight: choice.weight})} : undefined;
}

export function readPresetContainer(data: Uint8Array<ArrayBuffer>, filename: string): ReadPresetContainer {
    if (data.length > MAX_PRESET_PACKAGE_BYTES) throw new Error("package-too-large");
    if (filename.toLowerCase().endsWith(".json")) {
        if (data.length > MAX_PRESET_CONFIG_BYTES) throw new Error("package-too-large");
        return {config: parseJson(strFromU8(data)), bundledFonts: []};
    }

    // Read the manifest first, regardless of ZIP entry order. Unlisted files are never inflated.
    let manifestSize: number | undefined;
    const manifest = unzipSync(data, {filter: file => {
        if (file.name !== "preset.json") return false;
        if (manifestSize !== undefined) throw new Error("invalid-preset");
        if (Math.max(file.size, file.originalSize) > MAX_PRESET_CONFIG_BYTES) throw new Error("package-too-large");
        manifestSize = file.originalSize;
        return true;
    }})["preset.json"];
    if (!manifest || manifest.length !== manifestSize) throw new Error("invalid-preset");
    const config = parseJson(strFromU8(manifest)) as Partial<PresetFile>;
    if (!config || config.format !== PRESET_FILE_FORMAT || config.version !== PRESET_FILE_VERSION
        || (config.bundledFonts !== undefined && !Array.isArray(config.bundledFonts))) throw new Error("invalid-preset");

    const descriptors = new Map<string, BundledFontDescriptor>();
    let total = manifest.length;
    for (const font of config.bundledFonts ?? []) {
        if (!isBundledFontDescriptor(font) || descriptors.has(font.path)
            || !SUPPORTED_EXTENSIONS.has(font.extension.toLowerCase())
            || !Number.isSafeInteger(font.size) || font.size <= 0 || font.size > MAX_FONT_BYTES) throw new Error("invalid-preset");
        total += font.size;
        if (total > MAX_PRESET_PACKAGE_BYTES) throw new Error("package-too-large");
        descriptors.set(font.path, font);
    }
    if (!descriptors.size) return {config, bundledFonts: []};
    const seen = new Set<string>();
    const files = unzipSync(data, {filter: file => {
        const font = descriptors.get(file.name);
        if (!font) return false;
        if (seen.has(file.name) || file.originalSize !== font.size
            || (file.compression === 0 && file.size !== font.size)) throw new Error("invalid-preset");
        seen.add(file.name);
        return true;
    }});
    const bundledFonts = Array.from(descriptors.values(), descriptor => {
        const bytes = files[descriptor.path];
        if (!bytes || bytes.length !== descriptor.size) throw new Error("invalid-preset");
        return {descriptor, data: bytes};
    });
    return {config, bundledFonts};
}

function parseJson(text: string): unknown {
    try {
        return JSON.parse(text);
    } catch {
        throw new Error("invalid-json");
    }
}

function isBundledFontDescriptor(value: unknown): value is BundledFontDescriptor {
    if (!value || typeof value !== "object") return false;
    const font = value as Partial<BundledFontDescriptor>;
    return [font.path, font.sha256, font.displayName, font.originalName, font.extension]
        .every((item) => typeof item === "string") && typeof font.size === "number"
        && /^fonts\/[a-zA-Z0-9._-]+$/.test(font.path!);
}

export function parsePresetConfig(value: unknown, fonts: ImportedFont[]): ImportedPresetData {
    if (!value || typeof value !== "object") throw new Error("invalid-preset");
    const source = value as Partial<PresetFile>;
    if (source.format !== PRESET_FILE_FORMAT || source.version !== PRESET_FILE_VERSION
        || typeof source.name !== "string" || !source.name.trim()
        || !source.targets || typeof source.targets !== "object") {
        throw new Error("invalid-preset");
    }
    const missingFonts: string[] = [];
    const targets = {} as Record<FontTarget, TargetSettings>;
    for (const target of TARGETS) {
        const settings = source.targets[target];
        // Older v1 presets have no per-heading or mind map settings.
        if (settings === undefined && (HEADING_TARGETS.includes(target as typeof HEADING_TARGETS[number]) || target === "mindmap")) {
            targets[target] = {fonts: [], size: null};
            continue;
        }
        if (!settings || typeof settings !== "object" || !Array.isArray(settings.fonts)) throw new Error("invalid-preset");
        targets[target] = deserializeTarget(settings, fonts, missingFonts);
    }
    return {
        name: source.name.trim().slice(0, 100),
        targets: parseState({version: 3, fonts, targets}).targets,
        missingFonts: Array.from(new Set(missingFonts)),
    };
}

function deserializeTarget(value: PortableTargetSettings, fonts: ImportedFont[], missingFonts: string[]): TargetSettings {
    const secondary = value.secondary && typeof value.secondary === "object" && Array.isArray(value.secondary.fonts)
        ? {
            fonts: value.secondary.fonts.flatMap((choice) => {
                const local = deserializeChoice(choice, fonts, missingFonts);
                return local ? [local] : [];
            }),
            size: value.secondary.size,
            ...(value.secondary.defaultFontWeight !== undefined ? {defaultFontWeight: value.secondary.defaultFontWeight} : {}),
        }
        : undefined;
    return {
        fonts: value.fonts.flatMap((choice) => {
            const local = deserializeChoice(choice, fonts, missingFonts);
            return local ? [local] : [];
        }),
        size: value.size,
        ...(value.useThemeWeight === true ? {useThemeWeight: true as const} : {}),
        ...(value.defaultFontWeight !== undefined ? {defaultFontWeight: value.defaultFontWeight} : {}),
        ...(typeof value.decoupled === "boolean" ? {decoupled: value.decoupled} : {}),
        ...(secondary ? {secondary} : {}),
    };
}

function deserializeChoice(value: unknown, fonts: ImportedFont[], missingFonts: string[]): FontChoice | undefined {
    if (!value || typeof value !== "object") return undefined;
    const choice = value as Record<string, unknown>;
    if (choice.kind === "default") return {kind: "default"};
    if (choice.kind === "system" && typeof choice.family === "string" && typeof choice.displayName === "string" && typeof choice.weight === "number") {
        return {kind: "system", family: choice.family, displayName: choice.displayName, weight: choice.weight};
    }
    if (choice.kind === "imported" && typeof choice.sha256 === "string") {
        const font = fonts.find((item) => item.sha256 === choice.sha256);
        if (font) return {kind: "imported", id: font.id, ...(typeof choice.weight === "number" ? {weight: choice.weight} : {})};
        missingFonts.push(typeof choice.displayName === "string" && choice.displayName ? choice.displayName : choice.sha256);
    }
    return undefined;
}
