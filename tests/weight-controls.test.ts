import {describe, expect, it} from "vitest";
import {effectiveWeight, resolveWeight, supportsAssignedWeight} from "../src/weight-controls";

describe("assigned font weight controls", () => {
    it.each(["ui", "content", "mono", "math", "graph", "mermaid", "mindmap", "documentTitle", "h1", "h2", "h3", "h4", "h5", "h6"] as const)(
        "allows weight selection for the %s target",
        (target) => {
            expect(supportsAssignedWeight(target)).toBe(true);
        },
    );

    it("does not offer a weight control for emoji fonts", () => {
        expect(supportsAssignedWeight("emoji")).toBe(false);
    });
});


describe("weight reconciliation", () => {
    const base = {id: "regular", fontName: "Test", displayName: "Test", storageName: "r.ttf",
        originalName: "r.ttf", extension: "ttf", size: 10, sha256: "r", importedAt: "", fontWeight: 400};
    const pane = {fonts: [{kind: "imported" as const, id: base.id, weight: 550}], size: null};

    it("keeps independently selectable upright and italic styles off each other's weight sliders", () => {
        const italic = {...base, id: "italic", fontStyle: "Italic"};
        const faces = [italic, base, {...base, id: "bold", fontWeight: 700}];
        const regular = {fonts: [{kind: "imported" as const, id: base.id}], size: null};
        const model = resolveWeight(regular, faces, []);
        expect(model.weights).toEqual([400, 700]);
        model.set(1);
        expect(regular.fonts[0].id).toBe("bold");
        model.set(model.reset);
        expect(regular.fonts[0].id).toBe(base.id);
    });

    it("keeps the selected file when a previously simulated family gains a real face", () => {
        expect(resolveWeight(pane, [base], []).synthetic).toBe(true);
        const faces = [base, {...base, id: "medium", fontWeight: 500}];
        const model = resolveWeight(pane, faces, []);
        expect(model.synthetic).toBeUndefined();
        expect(model.weights?.[model.value]).toBe(400);
        expect(effectiveWeight(pane, faces)).toBe(400);
    });

    it("passes the requested system weight through until the catalog confirms a single face", () => {
        const face = {family: "Example", displayName: "Example", weight: 500};
        const pane = {fonts: [{kind: "system" as const, ...face}], size: null};
        expect(resolveWeight(pane, [], []).synthetic).toBeUndefined();
        expect(effectiveWeight(pane, [])).toBe(500);
        expect(resolveWeight(pane, [], [{...face, weight: 400}]).synthetic).toBe(true);
    });
});
