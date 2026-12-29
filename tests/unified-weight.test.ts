import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {HEADING_TARGETS, ImportedFont, TargetSettings} from "../src/types";
import {activatePreset, parseState, syncActivePreset} from "../src/state";
import {importedFontIdsInTargets, parsePresetConfig, serializePreset} from "../src/preset-io";
import {cardWeight, headingPane} from "../src/weight-controls";
import {StyleManager} from "../src/style-manager";
import {applyGraphCanvasFontWeight} from "../src/graph-font";
import {mermaidOverrides, mergeMermaidConfig} from "../src/mermaid";
import {rootVars, stubStyleDocument} from "./style-helpers";

const font: ImportedFont = {id: "r", fontName: "Test", displayName: "Test", storageName: "r.ttf",
    originalName: "r.ttf", extension: "ttf", size: 10, sha256: "r", importedAt: "", fontWeight: 400};
const pane = (weight: number): TargetSettings => ({fonts: [{kind: "imported", id: font.id, weight}], size: null});

beforeEach(() => vi.stubGlobal("window", {siyuan: {config: {system: {kernelVersion: "3.9.0"}}}}));
afterEach(() => vi.unstubAllGlobals());

describe("independent heading weights", () => {
    it.each(HEADING_TARGETS)("lets %s follow the editor family without modifying its weight", target => {
        const state = parseState(null);
        state.fonts = [font];
        state.targets.content = pane(520);
        const settings = state.targets[target];
        const model = cardWeight(target, settings, state, [], 600);
        expect(model).toMatchObject({min: 400, max: 700, synthetic: true, inherited: true, value: 600});
        const style = stubStyleDocument();
        const manager = new StyleManager();
        function apply() {
            manager.apply(state, new Set(["r"]));
            const selector = target === "documentTitle" ? ".protyle-title .protyle-title__input" : `[data-subtype="${target}"]`;
            return style.textContent.split("\n").find(line => line.includes(selector));
        }
        expect(apply()).toBeUndefined();
        model.set(550);
        expect(settings).toEqual({fonts: [], size: null, defaultFontWeight: 550});
        expect(apply()).toContain("font-weight: 400 !important; -webkit-text-stroke-width: 0.0175em;");
        expect(apply()).not.toContain("font-family:");
        expect(style.textContent).toContain(':where(strong, b, [data-type~="strong"]) { -webkit-text-stroke-width: 0; }');
        model.set(700);
        expect(apply()).toContain("font-weight: 700 !important;");
        if (target === "documentTitle") expect(apply()).toContain("-webkit-text-stroke-width: 0;");
        else expect(apply()).not.toContain("stroke");
        model.clear!();
        expect(apply()).toBeUndefined();
        expect(state.targets.content).toEqual(pane(520));
    });

    it("keeps synthetic title weight overrides out of the rest of the page", () => {
        const state = parseState(null);
        state.fonts = [font];
        state.targets.documentTitle = pane(550);
        const style = stubStyleDocument();
        new StyleManager().apply(state, new Set(["r"]));
        expect(style.textContent.trim().split("\n")).toEqual([
            expect.stringMatching(/^\.protyle-title \.protyle-title__input \{ .*stroke-width: 0\.0175em; \}$/),
        ]);
    });

    it("retains a custom heading family and size on theme reset, including across preset round trips", () => {
        const state = parseState(null);
        state.fonts = [font];
        state.targets.h1 = {...pane(575), size: 31};
        state.targets.h2.defaultFontWeight = 530;
        cardWeight("h1", state.targets.h1, state, []).clear!();
        state.presets[0].name = "Typography";
        syncActivePreset(state);
        const imported = parsePresetConfig(JSON.parse(serializePreset(state.presets[0], [font])), [font]);
        expect(imported.targets.h1).toEqual({...pane(400), size: 31, useThemeWeight: true});
        expect(imported.targets.h2.defaultFontWeight).toBe(530);
        const saved = parseState(JSON.parse(JSON.stringify(state)));
        activatePreset(saved, saved.presets[0].id);
        const style = stubStyleDocument();
        new StyleManager().apply(saved, new Set(["r"]));
        const rule = style.textContent.split("\n").find(line => line.includes('[data-subtype="h1"]'));
        expect(rule).toContain("BFM_r");
        expect(rule).toContain("font-size: 31px");
        expect(rule).not.toContain("font-weight");
        cardWeight("h1", saved.targets.h1, saved, []).set(575);
        expect(saved.targets.h1).toEqual({...pane(575), size: 31});
    });

    it("resolves a static sibling for export and adapts to a new variable editor face", () => {
        const state = parseState(null);
        state.fonts = [font, {...font, id: "medium", sha256: "m", fontWeight: 500}];
        state.targets.content = pane(400);
        const settings = state.targets.h2;
        const model = cardWeight("h2", settings, state, []);
        expect(model.weights).toEqual([400, 500]);
        model.set(1);
        expect(settings.defaultFontWeight).toBe(500);
        expect(importedFontIdsInTargets(state.targets, state.fonts)).toContain("medium");
        const style = stubStyleDocument();
        new StyleManager().apply(state, new Set(["r", "medium"]));
        expect(style.textContent).toContain('font-family: "BFM_medium"');
        state.fonts = [{...font, variationAxes: {wght: {min: 120, max: 900, default: 450, name: "Weight"}}}];
        const variable = cardWeight("h2", settings, state, []);
        expect(variable).toMatchObject({min: 120, max: 900, value: 500});
        variable.set(672);
        expect(headingPane(settings, state.targets.content, state.fonts).fonts[0]).toMatchObject({weight: 672});
        expect(state.targets.content).toEqual(pane(400));
    });
});

describe("diagram weights", () => {
    it("uses one intermediate weight across the three renderers and removes the stroke at 700", () => {
        const state = parseState(null);
        state.fonts = [font];
        const loaded = new Set(["r"]);
        const style = stubStyleDocument();
        const manager = new StyleManager();
        for (const weight of [550, 700]) {
            for (const target of ["graph", "mermaid", "mindmap"] as const) state.targets[target] = pane(weight);
            manager.apply(state, loaded);
            const css = style.textContent;
            const vars = rootVars(css);
            const native = weight === 550 ? 400 : 700;
            expect(vars.get("--bfm-font-weight-graph")).toBe(String(native));
            expect(vars.get("--bfm-graph-stroke-em")).toBe(weight === 550 ? "0.0175" : undefined);
            expect(css).toContain(`.mindmap-view__editor .protyle-wysiwyg { font-weight: ${native} !important; -webkit-text-stroke-width: ${weight === 550 ? 0.0175 : 0}em;`);
            const config = mergeMermaidConfig({}, mermaidOverrides(state, loaded));
            expect(config.themeCSS).toContain(`font-weight: ${native} !important;`);
            expect(css.includes("svg text { stroke: currentColor")).toBe(weight === 550);
            expect(css.includes("svg foreignObject { -webkit-text-stroke-width: 0.0175em")).toBe(weight === 550);
        }
    });

    it("scales canvas strokes with label zoom and restores the original draw methods", () => {
        let native = "10px serif";
        const fill = vi.fn();
        const ctx = {get font() {return native;}, set font(v) {native = v;}, fillText: fill,
            save: vi.fn(), restore: vi.fn(), strokeText: vi.fn(), lineWidth: 1, fillStyle: "red", strokeStyle: ""};
        const canvas = {getContext: () => ctx} as unknown as HTMLCanvasElement;
        applyGraphCanvasFontWeight(canvas, 400, 0.02);
        ctx.font = "18px serif";
        ctx.fillText("Text", 3, 4, 200);
        expect(ctx.lineWidth).toBeCloseTo(0.36);
        expect(ctx.strokeStyle).toBe("red");
        expect(ctx.strokeText).toHaveBeenCalledWith("Text", 3, 4, 200);
        expect(ctx.restore).toHaveBeenCalledOnce();
        applyGraphCanvasFontWeight(canvas, 700);
        ctx.font = "36px serif";
        ctx.fillText("Bold", 3, 4);
        expect(ctx.font).toBe("700 36px serif");
        expect(ctx.strokeText).toHaveBeenCalledOnce();
        expect(fill).toHaveBeenCalledTimes(2);
        applyGraphCanvasFontWeight(canvas, null);
        expect(ctx.fillText).toBe(fill);
        ctx.font = "14px serif";
        expect(ctx.font).toBe("14px serif");
    });
});
