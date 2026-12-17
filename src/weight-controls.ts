import {BoldStrokeCache, PROBE_STROKE_EM} from "./bold-stroke";
import {importedFamilyKey, isItalicFont, runtimeFamily} from "./font-utils";
import {FontChoice, FontTarget, ImportedFont, isHeading, PluginState, SystemFont, TargetSettings} from "./types";

export function supportsAssignedWeight(target: FontTarget): boolean {
    return target !== "emoji";
}

export function startingWeight(font: ImportedFont): number | undefined {
    const axis = font.variationAxes?.wght;
    if (!axis) return font.fontWeight;
    return Math.min(axis.max, Math.max(axis.min, font.defaultWeight ?? axis.default));
}

export function closestWeight(weights: number[], requested: number): number {
    return weights.reduce((best, value, index) =>
        Math.abs(value - requested) < Math.abs(weights[best] - requested) ? index : best, 0);
}

export function resolveWeight(pane: TargetSettings, fonts: ImportedFont[], systemFonts: SystemFont[]) {
    const choice = pane.fonts[0];
    if (!choice || choice.kind === "default") {
        return {
            min: 1, max: 1000, value: pane.defaultFontWeight ?? 400, reset: 400,
            inherited: pane.defaultFontWeight === undefined,
            set: (value: number) => { pane.defaultFontWeight = value; },
            clear: () => { delete pane.defaultFontWeight; },
        };
    }
    const variants: Array<{weight: number; choice: FontChoice}> = [];
    if (choice.kind === "imported") {
        const font = fonts.find(item => item.id === choice.id);
        const axis = font?.variationAxes?.wght;
        if (font && axis) {
            const reset = startingWeight(font) ?? axis.default;
            return {min: axis.min, max: axis.max, value: Math.max(axis.min, Math.min(axis.max, choice.weight ?? axis.default)), reset,
                set: (value: number) => { choice.weight = value; }};
        }
        if (font) {
            // Moving the weight slider must not silently switch the selected style.
            const key = importedFamilyKey(font);
            const italic = isItalicFont(font);
            for (const variant of fonts) {
                if (isItalicFont(variant) !== italic || importedFamilyKey(variant) !== key) continue;
                variants.push({weight: variant.fontWeight ?? 400, choice: {kind: "imported", id: variant.id, weight: startingWeight(variant)}});
            }
        }
    } else {
        for (const font of systemFonts) {
            if (font.family !== choice.family) continue;
            variants.push({weight: font.weight, choice: {kind: "system", family: font.family, displayName: font.displayName, weight: font.weight}});
        }
    }
    variants.sort((a, b) => a.weight - b.weight);
    // A lone regular face supports progressive stroke-based bolding.
    const nativeWeight = variants[0]?.weight ?? (choice.kind === "system" ? 400 : choice.weight ?? 400);
    if (variants.length === 1 && nativeWeight < 600) {
        const requested = choice.weight ?? nativeWeight;
        return {
            min: nativeWeight, max: 700, value: Math.min(700, Math.max(nativeWeight, requested)), reset: nativeWeight,
            synthetic: true,
            set: (value: number) => { choice.weight = value; },
        };
    }
    const index = variants.findIndex(({choice: item}) => item.kind === "imported" && choice.kind === "imported"
        ? item.id === choice.id : item.kind === "system" && choice.kind === "system" && item.weight === choice.weight);
    const weights = variants.map(item => item.weight);
    if (!weights.length) weights.push(choice.weight ?? 400);
    return {
        min: 0, max: weights.length - 1, value: index >= 0 ? index : closestWeight(weights, choice.weight ?? 400), weights,
        reset: Math.max(0, weights.indexOf(400)),
        set: (value: number) => { if (variants[value]) pane.fonts[0] = {...variants[value].choice}; },
    };
}

export function effectiveWeight(pane: TargetSettings, fonts: ImportedFont[], systemFonts: SystemFont[] = []): number | null {
    if (!pane.fonts[0] || pane.fonts[0].kind === "default") return pane.defaultFontWeight ?? null;
    return nativeWeight(pane, fonts, resolveWeight(pane, fonts, systemFonts));
}

function nativeWeight(pane: TargetSettings, fonts: ImportedFont[], model: ReturnType<typeof resolveWeight>): number | null {
    const first = pane.fonts[0];
    if (first.kind === "imported" && first.weight === undefined) {
        const font = fonts.find(item => item.id === first.id);
        if (font?.fontWeight === undefined && !font?.variationAxes?.wght) return null;
    }
    return model.weights?.[model.value] ?? model.value;
}

// An inherited heading stores only a requested weight. Resolve the editor family
// afresh so changing a heading never changes the editor or pins its current font.
export function headingPane(pane: TargetSettings, editor: TargetSettings, fonts: ImportedFont[], systemFonts: SystemFont[] = []): TargetSettings {
    const first = editor.fonts[0];
    if ((pane.fonts[0] && pane.fonts[0].kind !== "default") || !first || first.kind === "default") return pane;
    const requested = pane.defaultFontWeight;
    const copy: TargetSettings = {fonts: [{...first}], size: pane.size};
    if (requested !== undefined && copy.fonts[0].kind !== "default") copy.fonts[0].weight = requested;
    // System families and variable faces use the CSS weight directly. Only
    // imported static families need to locate a different file for a weight.
    if (first.kind === "imported" && requested !== undefined && !fonts.find(f => f.id === first.id)?.variationAxes?.wght) {
        const model = resolveWeight(copy, fonts, systemFonts);
        if (model.weights) model.set(closestWeight(model.weights, requested));
    }
    return copy;
}

export function cardWeight(target: FontTarget, pane: TargetSettings, state: PluginState, systemFonts: SystemFont[], themeWeight = 700) {
    if (!isHeading(target)) return resolveWeight(pane, state.fonts, systemFonts);
    const resolved = headingPane(pane, state.targets.content, state.fonts, systemFonts);
    const model = resolveWeight(resolved, state.fonts, systemFonts);
    const followsEditor = !pane.fonts[0] || pane.fonts[0].kind === "default";
    const inherited = !!pane.useThemeWeight || (followsEditor && pane.defaultFontWeight === undefined);
    return {
        ...model, inherited,
        value: !inherited ? model.value : model.weights ? closestWeight(model.weights, themeWeight)
            : Math.min(model.max, Math.max(model.min, themeWeight)),
        set(position: number) {
            delete pane.useThemeWeight;
            if (followsEditor) pane.defaultFontWeight = model.weights?.[position] ?? position;
            else model.set(position);
        },
        clear() {
            delete pane.defaultFontWeight;
            if (followsEditor) delete pane.useThemeWeight;
            else {
                model.set(model.reset);
                pane.useThemeWeight = true;
            }
        },
    };
}

export interface RenderWeight {
    weight: number | null;
    strokeEm?: number;
}

// Every renderer uses the same native face at both endpoints. A stroke is
// needed only for intermediate weights of a confirmed single static face.
export function renderWeight(pane: TargetSettings, fonts: ImportedFont[], systemFonts: SystemFont[], loadedIds: Set<string>,
    cache: BoldStrokeCache, defaultSize: number): RenderWeight {
    const choice = pane.fonts[0];
    if (!choice || choice.kind === "default") return {weight: pane.defaultFontWeight ?? null};
    const model = resolveWeight(pane, fonts, systemFonts);
    if (!model.synthetic || model.value <= model.min || model.value >= model.max) {
        return {weight: nativeWeight(pane, fonts, model)};
    }
    const family = choice.kind === "system" ? choice.family : runtimeFamily(choice.id);
    const latinOnly = choice.kind === "imported" && fonts.find(font => font.id === choice.id)?.coverage?.chinese === false;
    const limit = choice.kind === "imported" && !loadedIds.has(choice.id)
        ? PROBE_STROKE_EM : cache.get(family, model.min, pane.size ?? defaultSize, latinOnly);
    return {weight: model.min, strokeEm: Number(((model.value - model.min) / (model.max - model.min) * limit).toFixed(6))};
}
