import {familyForChoices, runtimeFamily} from "./font-utils";
import {BoldStrokeCache} from "./bold-stroke";
import {renderWeight} from "./weight-controls";
import {PluginState, SystemFont} from "./types";

export interface MermaidOverrides {
    fontFamily?: string;
    fontSize?: number;
    fontWeight?: number;
    strokeEm?: number;
}

export function mermaidOverrides(state: PluginState, loadedIds: Set<string>, systemFonts: SystemFont[] = [], cache = new BoldStrokeCache()): MermaidOverrides {
    const settings = state.targets.mermaid;
    const onlyDefault = settings.fonts.length === 1 && settings.fonts[0].kind === "default";
    const selectedFamily = settings.fonts.length && !onlyDefault
        ? familyForChoices(settings.fonts, state.fonts, loadedIds, runtimeFamily, "sans-serif")
        : null;
    const fontFamily = selectedFamily && /(^|,\s*)sans-serif(?:\s*,|$)/i.test(selectedFamily)
        ? selectedFamily
        : selectedFamily ? `${selectedFamily}, sans-serif` : undefined;
    const {weight: fontWeight, strokeEm} = renderWeight(settings, state.fonts, systemFonts, loadedIds, cache, 16);
    return {
        ...(fontFamily ? {fontFamily} : {}),
        ...(settings.size !== null ? {fontSize: settings.size} : {}),
        ...(strokeEm ? {strokeEm} : {}),
        ...(fontWeight !== null ? {fontWeight} : {}),
    };
}

export const MERMAID_TEXT = ':where(text, tspan, foreignObject, foreignObject *):not(strong, b, [data-type~="strong"], strong *, b *, [data-type~="strong"] *)';

export function mergeMermaidConfig(base: Record<string, unknown> | undefined, overrides: MermaidOverrides): Record<string, unknown> {
    const merged = {...(base || {})};
    if (overrides.fontFamily) {
        merged.fontFamily = overrides.fontFamily;
        merged.altFontFamily = overrides.fontFamily;
    }
    if (overrides.fontSize !== undefined) merged.fontSize = overrides.fontSize;
    if (overrides.fontWeight !== undefined) {
        const weightRule = `${MERMAID_TEXT} { font-weight: ${overrides.fontWeight} !important; }`;
        merged.themeCSS = [typeof merged.themeCSS === "string" ? merged.themeCSS : "", weightRule].filter(Boolean).join("\n");
    }
    return merged;
}
