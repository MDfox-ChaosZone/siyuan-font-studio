export const HEADING_LEVELS = ["h1", "h2", "h3", "h4", "h5", "h6"] as const;
export const HEADING_TARGETS = ["documentTitle", ...HEADING_LEVELS] as const;
export type HeadingTarget = typeof HEADING_TARGETS[number];

export function isHeading(target: FontTarget): target is HeadingTarget {
    return HEADING_TARGETS.includes(target as HeadingTarget);
}
export type BaseFontTarget = "ui" | "content" | "mono" | "graph" | "emoji" | "math" | "mermaid" | "mindmap";

export type FontTarget = BaseFontTarget | HeadingTarget;

export interface ImportedFont {
    id: string;
    displayName: string;
    originalName: string;
    storageName: string;
    extension: string;
    size: number;
    sha256: string;
    importedAt: string;
    metadataVersion?: number;
    fontName?: string;
    fontStyle?: string;
    fontWeight?: number;
    variationAxes?: Record<string, FontVariationAxis>;
    /** Weight a variable font starts at when it is added to a setting, chosen in the library. */
    defaultWeight?: number;
    fontVersion?: string;
    coverage?: FontCoverage;
}

export interface FontVariationAxis {
    name: string;
    min: number;
    default: number;
    max: number;
}

export interface FontCoverage {
    chinese: boolean;
    english: boolean;
    emoji: boolean;
    math: boolean;
}

export interface SystemFont {
    family: string;
    displayName: string;
    weight: number;
    aliases?: string[];
    spacing?: "proportional" | "dual" | "monospace" | "character-cell";
}

export type FontChoice =
    | {kind: "default"}
    | {kind: "imported"; id: string; weight?: number}
    | {kind: "system"; family: string; displayName: string; weight: number};

export interface TargetSettings {
    fonts: FontChoice[];
    size: number | null;
    defaultFontWeight?: number;
    useThemeWeight?: true;
    decoupled?: boolean;
    secondary?: {
        fonts: FontChoice[];
        size: number | null;
        defaultFontWeight?: number;
    };
}

export interface FontPreset {
    id: string;
    name: string;
    targets: Record<FontTarget, TargetSettings>;
}

export type ManagerMode = "dialog" | "window";

export interface PluginState {
    version: 3;
    fonts: ImportedFont[];
    targets: Record<FontTarget, TargetSettings>;
    presets: FontPreset[];
    activePresetId: string;
    layout: {
        libraryPreviewWidth: number;
        /** Whether the settings page opens as a floating dialog or in its own window. */
        managerMode: ManagerMode;
    };
}

export interface FontRuntimeStatus {
    loaded: boolean;
    error?: string;
}

export const SIMPLE_TARGETS: FontTarget[] = ["ui", "content", "mono", "math"];
export const ADVANCED_TARGETS: FontTarget[] = ["emoji", "graph", "mermaid", "mindmap"];
export const TARGETS: FontTarget[] = [...SIMPLE_TARGETS, ...HEADING_TARGETS, ...ADVANCED_TARGETS];

export const DEFAULT_STATE: PluginState = {
    version: 3,
    fonts: [],
    presets: [],
    activePresetId: "",
    layout: {
        libraryPreviewWidth: 250,
        managerMode: "dialog",
    },
    targets: {
        ui: {fonts: [], size: null},
        content: {fonts: [], size: null},
        documentTitle: {fonts: [], size: null},
        h1: {fonts: [], size: null},
        h2: {fonts: [], size: null},
        h3: {fonts: [], size: null},
        h4: {fonts: [], size: null},
        h5: {fonts: [], size: null},
        h6: {fonts: [], size: null},
        mono: {fonts: [], size: null, decoupled: false, secondary: {fonts: [], size: null}},
        graph: {fonts: [], size: null},
        emoji: {fonts: [], size: null},
        math: {fonts: [], size: null, decoupled: false, secondary: {fonts: [], size: null}},
        mermaid: {fonts: [], size: null},
        mindmap: {fonts: [], size: null},
    },
};

