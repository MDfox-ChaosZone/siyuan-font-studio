import {readFileSync} from "node:fs";
import {create} from "fontkit";
import {describe, expect, it} from "vitest";
import {subsetName} from "../src/preview-subset";

const wasm = new Uint8Array(readFileSync(require.resolve("harfbuzzjs/dist/harfbuzz-subset.wasm")));
// Synthetic triangles of different heights mapped to A, B, 汉 and 😀.
const fixture = (ext: string) => new Uint8Array(readFileSync(`tests/fixtures/triangle.${ext}`)).buffer;

describe("name glyph subsetting", () => {
    it.each(["woff", "woff2"])("keeps only requested code points and supports supplementary characters in %s", async ext => {
        const output = await subsetName(wasm, fixture(ext), "A汉😀A");
        const font = create(new Uint8Array(output)) as {hasGlyphForCodePoint: (cp: number) => boolean};
        const has = (s: string) => font.hasGlyphForCodePoint(s.codePointAt(0)!);
        expect(["A", "汉", "😀"].every(has)).toBe(true);
        expect(has("B")).toBe(false);
        // The output is itself a usable SFNT, even when none of the next label is covered.
        expect((await subsetName(wasm, output, "B")).byteLength).toBe(0);
    });

    it("rejects bad webfont lengths before allocating output", async () => {
        const input = fixture("woff");
        new DataView(input).setUint32(16, 0xffffffff);
        await expect(subsetName(wasm, input, "A")).rejects.toThrow("Invalid webfont size");
        await expect(subsetName(wasm, input, " ")).rejects.toThrow("Invalid preview input");
    });
});
