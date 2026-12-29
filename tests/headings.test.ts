import {afterEach, describe, expect, it, vi} from "vitest";
import {DEFAULT_STATE, HEADING_LEVELS, HEADING_TARGETS} from "../src/types";
import {activatePreset, parseState, syncActivePreset} from "../src/state";
import {parsePresetConfig, serializePreset} from "../src/preset-io";
import {StyleManager} from "../src/style-manager";
import {EDITOR_FAMILY, stubStyleDocument} from "./style-helpers";

const UNSET_HEADING = {fonts: [], size: null};

afterEach(() => vi.unstubAllGlobals());

describe("heading settings", () => {
    it("lists the document title first in the heading group", () => {
        expect(HEADING_TARGETS).toEqual(["documentTitle", "h1", "h2", "h3", "h4", "h5", "h6"]);
    });

    it("loads old states and presets with inherited headings", () => {
        const state = parseState({version: 3, targets: {content: {fonts: [], size: 20}}});
        const portable = JSON.parse(serializePreset(state.presets[0], [], "Legacy"));
        for (const target of HEADING_TARGETS) delete portable.targets[target];
        const imported = parsePresetConfig(portable, []);
        for (const target of HEADING_TARGETS) {
            expect(state.targets[target]).toEqual(UNSET_HEADING);
            expect(imported.targets[target]).toEqual(UNSET_HEADING);
        }
        expect(state.targets.content.size).toBe(20);
    });

    it("preserves existing H1 and editor overrides when only the document title is missing", () => {
        const targets = {content: {fonts: [], size: 20}, h1: {fonts: [], size: 39, defaultFontWeight: 650}};
        const state = parseState({version: 3, targets, presets: [{id: "old", name: "Old", targets}]});
        const portable = JSON.parse(serializePreset(state.presets[0], []));
        delete portable.targets.documentTitle;
        const imported = parsePresetConfig(portable, []);
        for (const settings of [state.targets, state.presets[0].targets, imported.targets]) {
            expect(settings.documentTitle).toEqual(UNSET_HEADING);
            expect(settings).toMatchObject(targets);
        }
        const style = stubStyleDocument();
        new StyleManager().apply(state, new Set());
        expect(style.textContent).not.toContain("protyle-title__input");
    });

    it("keeps the document title and all six levels through save, export, import and preset switching", () => {
        const state = parseState(null);
        state.presets[0].name = "Headings";
        for (const [index, target] of HEADING_TARGETS.entries()) {
            state.targets[target] = {fonts: [{kind: "system", family: `Heading ${index}`, displayName: `Heading ${index}`, weight: 600}], size: 40 - index * 4};
        }
        syncActivePreset(state);
        expect(parseState(JSON.parse(JSON.stringify(state))).targets).toEqual(state.targets);
        const imported = parsePresetConfig(JSON.parse(serializePreset(state.presets[0], [])), []);
        expect(imported.targets).toEqual(state.targets);
        state.targets = structuredClone(DEFAULT_STATE.targets);
        expect(activatePreset(state, state.presets[0].id)).toBe(true);
        expect(state.targets).toEqual(imported.targets);
    });

    it("styles only the document name and restores the original CSS on reset", () => {
        const style = stubStyleDocument();
        const manager = new StyleManager();
        const state = parseState(null);
        state.targets.content.fonts = [{kind: "system", family: "Body", displayName: "Body", weight: 400}];
        state.targets.h1.size = 37;
        manager.apply(state, new Set());
        const original = style.textContent;
        state.targets.documentTitle = {fonts: [{kind: "system", family: "Title", displayName: "Title", weight: 600}], size: 33};
        manager.apply(state, new Set());
        const rule = `.protyle-title .protyle-title__input { font-family: "Title", ${EDITOR_FAMILY} !important; font-size: 33px !important; font-weight: 600 !important; }`;
        expect(style.textContent).toContain(rule);
        expect(style.textContent.replace(rule + "\n", "")).toBe(original);
        state.targets.documentTitle = {fonts: [], size: null};
        manager.apply(state, new Set());
        expect(style.textContent).toBe(original);
    });

    it("isolates each level and removes overrides on reset", () => {
        const style = stubStyleDocument();
        const manager = new StyleManager();
        const state = structuredClone(DEFAULT_STATE);
        manager.apply(state, new Set());
        expect(style.textContent).toBe("");
        for (const target of HEADING_LEVELS) {
            state.targets[target] = {fonts: [{kind: "system", family: "Heading Font", displayName: "Heading Font", weight: 700}], size: 32};
            manager.apply(state, new Set());
            expect(style.textContent).toContain(`[data-type="NodeHeading"][data-subtype="${target}"]`);
            expect(style.textContent).toContain(`.b3-typography:not(.b3-typography--default) ${target}`);
            expect(style.textContent).toContain(`font-family: "Heading Font", ${EDITOR_FAMILY} !important;`);
            expect(style.textContent).toContain("font-size: 32px !important;");
            expect(style.textContent).not.toContain(".protyle-title");
            for (const other of HEADING_LEVELS.filter((item) => item !== target)) expect(style.textContent).not.toContain(`[data-subtype="${other}"]`);
            state.targets[target] = {fonts: [], size: null};
        }
        manager.apply(state, new Set());
        expect(style.textContent).toBe("");
        state.targets.h1 = {fonts: [{kind: "default"}], size: 35};
        manager.apply(state, new Set());
        expect(style.textContent).not.toContain("font-family:");
        expect(style.textContent).toContain("font-size: 35px");
    });
});

