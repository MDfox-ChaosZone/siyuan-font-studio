import {describe, expect, it} from "vitest";
import {strToU8, unzipSync, zipSync} from "fflate";
import {createPresetPackage, importedFontIdsInTargets, MAX_PRESET_CONFIG_BYTES, readPresetContainer, serializePreset, uniquePresetName} from "../src/preset-io";
import {parseState} from "../src/state";

const regular = {id: "r", displayName: "Demo", originalName: "Demo.woff2", extension: "woff2",
    storageName: "demo.woff2", sha256: "demo", size: 3, importedAt: "", fontWeight: 400};
const fonts = [regular, {...regular, id: "bold", fontWeight: 700}, {...regular, id: "italic", fontStyle: "Italic"},
    {...regular, id: "unrelated", fontName: "Other"}];
const preset = {...parseState(null).presets[0], name: "Reading"};
const descriptor = {...regular, path: "fonts/demo.woff2"};
const data = new Uint8Array([1, 2, 3]);
function archive(bundledFonts: unknown[]) {
    const config = {...JSON.parse(serializePreset(preset, fonts)), bundledFonts};
    return zipSync({[descriptor.path]: data, "preset.json": strToU8(JSON.stringify(config))});
}

describe("preset package handling", () => {
    it("keeps the suffix when importing duplicate names at the length limit", () => {
        const name = "a".repeat(100);
        const second = uniquePresetName(name, [name.toUpperCase()]);
        expect(second).toBe("a".repeat(96) + " (2)");
        expect(uniquePresetName(name, [name, second])).toBe("a".repeat(96) + " (3)");
    });

    it("includes implicit bold and italic companions, including dormant panels but excluding emoji", () => {
        const {targets} = parseState(null);
        targets.emoji.fonts = [{kind: "imported", id: "r"}];
        expect(importedFontIdsInTargets(targets, fonts)).toEqual(new Set(["r"]));
        targets.mono.secondary!.fonts = [{kind: "imported", id: "r"}];
        expect(importedFontIdsInTargets(targets, fonts)).toEqual(new Set(["r", "bold", "italic"]));
    });

    it("handles manifests after fonts and ignores undeclared entries", () => {
        expect(readPresetContainer(archive([]), "demo.zip").bundledFonts).toEqual([]);
        expect(readPresetContainer(archive([descriptor]), "demo.zip").bundledFonts[0].data).toEqual(data);
    });

    it("stores already compressed fonts without a second compression pass", async () => {
        const bytes = await createPresetPackage(preset, fonts, [{font: regular, data: data.buffer}]);
        const methods: number[] = [];
        unzipSync(bytes, {filter: file => { if (file.name === descriptor.path) methods.push(file.compression); return false; }});
        expect(methods).toEqual([0]);
        expect(readPresetContainer(bytes, "demo.zip").bundledFonts[0].data).toEqual(data);
    });

    it.each([
        [descriptor, descriptor], [{...descriptor, size: 4}], [{...descriptor, extension: "jpg"}],
        [{...descriptor, size: -1}], [{...descriptor, path: "fonts/missing.ttf"}],
    ])("rejects duplicate, mismatched or missing files", (...descriptors) => {
        expect(() => readPresetContainer(archive(descriptors), "demo.zip")).toThrow("invalid-preset");
    });

    it("limits standalone and compressed manifests before decoding JSON", () => {
        const huge = new Uint8Array(MAX_PRESET_CONFIG_BYTES + 1);
        expect(() => readPresetContainer(huge, "demo.json")).toThrow("package-too-large");
        const zipped = zipSync({"preset.json": huge}, {level: 1});
        expect(() => readPresetContainer(zipped, "demo.zip")).toThrow("package-too-large");
    });
});
