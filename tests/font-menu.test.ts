import {describe, expect, it} from "vitest";
import {fontMenuGroups, fontMenuHtml} from "../src/font-menu";
import {groupImportedFonts, groupSystemFonts} from "../src/font-utils";

const labels = {
    defaultFonts: "Default", importedFonts: "Imported", systemFonts: "Installed",
    noMatchingFonts: "No matches", fontWeightsCount: "${count} weights", fontVariantsCount: "${count} styles",
};
const imported = {id: "r", displayName: "Example <script>", originalName: "Demo.ttf", extension: "ttf",
    storageName: "demo.ttf", sha256: "demo", size: 12, importedAt: "", fontWeight: 400};
const groups = fontMenuGroups("Follow editor", groupImportedFonts([
    {...imported, id: "b", fontWeight: 700, originalName: "Demo-Bold.ttf"}, imported,
]), groupSystemFonts([
    {family: "Example", displayName: "Bold", aliases: ["别名"], weight: 700},
    {family: "Example", displayName: "Regular", weight: 400},
]));

describe("font menu", () => {
    it("finds a family by a variant filename and escapes labels", () => {
        const html = fontMenuHtml(groups, new Map([["imported:r", 2]]), " DEMO-bold ", labels);
        expect(html).toContain('data-font-value="imported:r" aria-pressed="true"');
        expect(html).toContain('bfm-font-option__order">2<');
        expect(html).toContain("Example &lt;script&gt;");
        expect(html).toContain("2 styles");
        expect(html).not.toContain("Installed");
    });

    it("keeps original list indices and selection order when filtering by a localized alias", () => {
        const html = fontMenuHtml(groups, new Map([["system:1", 3]]), "别名", labels);
        expect(html).toContain('data-font-value="system:1" aria-pressed="true"');
        expect(html).toContain("2 weights");
        expect(html).toContain('bfm-font-option__order">3<');
        expect(html).not.toContain("Follow editor");
    });

    it("shows an accessible empty result and restores all groups after clearing search", () => {
        expect(fontMenuHtml(groups, new Map(), "unknown", labels)).toContain('role="status">No matches');
        expect(fontMenuHtml(groups, new Map(), "", labels).match(/<section/g)).toHaveLength(3);
    });
});
