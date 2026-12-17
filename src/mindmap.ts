import {familyForChoices, runtimeFamily} from "./font-utils";
import {BoldStrokeCache} from "./bold-stroke";
import {renderWeight} from "./weight-controls";
import {PluginState, SystemFont} from "./types";

export interface MindmapOverrides {
    fontFamily?: string;
    fontSize?: number;
    fontWeight?: number;
    strokeEm?: number;
}

export function mindmapOverrides(state: PluginState, loadedIds: Set<string>, systemFonts: SystemFont[] = [], cache = new BoldStrokeCache()): MindmapOverrides {
    const settings = state.targets.mindmap;
    const onlyDefault = settings.fonts.length === 1 && settings.fonts[0].kind === "default";
    const family = settings.fonts.length && !onlyDefault
        ? familyForChoices(settings.fonts, state.fonts, loadedIds, runtimeFamily, "sans-serif") : null;
    const {weight, strokeEm} = renderWeight(settings, state.fonts, systemFonts, loadedIds, cache, 16);
    return {
        ...(family ? {fontFamily: `${family}, sans-serif`} : {}),
        ...(settings.size !== null ? {fontSize: settings.size} : {}),
        ...(strokeEm ? {strokeEm} : {}),
        ...(weight !== null ? {fontWeight: weight} : {}),
    };
}
