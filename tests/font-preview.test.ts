import {afterEach, describe, expect, it, vi} from "vitest";
import {bindFontPreviews, firstLibraryFaces} from "../src/font-preview";
import type {FontRuntimeStatus, ImportedFont} from "../src/types";

afterEach(() => vi.unstubAllGlobals());

describe("preparing the library before opening", () => {
    const face = (id: string, size = 1, fontWeight = 400): ImportedFont => ({
        id, displayName: id, originalName: id, storageName: id, extension: "ttf",
        size: size * 1024 * 1024, sha256: id, importedAt: "", fontWeight,
    });

    it("prepares one face per initial row and respects the selected variant", () => {
        const groups = Array.from({length: 100}, (_, i) => ({
            key: String(i), familyName: String(i), fonts: [face(i + "-light", 1, 300), face(i + "-regular")],
        }));
        const first = firstLibraryFaces(groups, new Map([["1", "1-light"]]), 520);
        expect(first.map(({font}) => font.id)).toEqual(["0-regular", "1-light", "2-regular", "3-regular", "4-regular", "5-regular", "6-regular"]);
        expect(firstLibraryFaces(groups, new Map(), 900).length).toBeGreaterThan(first.length);
    });

});

function setup() {
    const label = (dataset: DOMStringMap) => ({dataset, style: {}, isConnected: true} as HTMLElement);
    const cached = label({previewFontId: "cached", previewWeight: "500"});
    const cold = label({previewFontId: "cold", previewWeight: "400"});
    const system = label({previewFamily: "System Font"});
    const root = {querySelectorAll: () => [cached, cold, system]} as unknown as HTMLElement;
    const statuses = new Map<string, FontRuntimeStatus>([["cached", {loaded: true}]]);
    const observe = vi.fn(), unobserve = vi.fn();
    let intersect!: (target: HTMLElement, visible?: boolean) => void;
    vi.stubGlobal("IntersectionObserver", class {
        observe = observe;
        unobserve = unobserve;
        constructor(callback: IntersectionObserverCallback) {
            intersect = (target, isIntersecting = true) => callback(
                [{target, isIntersecting} as unknown as IntersectionObserverEntry], this as unknown as IntersectionObserver);
        }
    });
    const load = vi.fn(async (id: string) => { statuses.set(id, {loaded: true}); });
    const bind = () => bindFontPreviews(root, id => statuses.get(id), load);
    return {cached, cold, system, statuses, load, bind, observe, unobserve,
        enter: (target: HTMLElement, visible = true) => intersect(target, visible)};
}

describe("font previews", () => {
    it("paints cached faces synchronously and never exposes the fallback while a cold face loads", async () => {
        const {cached, cold, load, bind, observe, unobserve, enter} = setup();
        bind();
        expect(cached.style).toMatchObject({fontFamily: '"BFM_cached", var(--b3-font-family)', fontWeight: "500", opacity: ""});
        expect(observe).not.toHaveBeenCalledWith(cached);
        expect(cold.style.opacity).toBe("0");
        enter(cold, false);
        expect(load).not.toHaveBeenCalled();
        enter(cold);
        expect(unobserve).toHaveBeenCalledWith(cold);
        expect(cold.style.opacity).toBe("0");
        cold.style.fontWeight = "625";
        await load.mock.results[0].value;
        expect(cold.style).toMatchObject({fontFamily: '"BFM_cold", var(--b3-font-family)', fontWeight: "625", opacity: ""});
        enter(cold, false);
        expect(cold.style.opacity).toBe("");
        expect(cold.style.fontFamily).toContain("BFM_cold");
    });

    it("shows failed fonts in the UI font, including after a re-render", async () => {
        const {cold, load, bind, statuses, enter} = setup();
        load.mockImplementationOnce(async id => { statuses.set(id, {loaded: false, error: "missing"}); });
        bind();
        enter(cold);
        await load.mock.results[0].value;
        expect(cold.style.opacity).toBe("");
        expect(cold.style.fontFamily).toBeFalsy();
        bind();
        expect(cold.style.opacity).toBe("");
        expect(load).toHaveBeenCalledTimes(1);
    });

    it("styles system font options on first intersection without loading files", () => {
        const {system, load, bind, enter} = setup();
        bind();
        enter(system);
        expect(system.style).toMatchObject({fontFamily: '"System Font"', fontWeight: "400", opacity: ""});
        expect(load).not.toHaveBeenCalled();
    });

    it("also waits for registration without IntersectionObserver", async () => {
        const {cold, load, bind} = setup();
        vi.stubGlobal("IntersectionObserver", undefined);
        expect(bind()).toBeUndefined();
        expect(cold.style.opacity).toBe("0");
        await load.mock.results[0].value;
        expect(cold.style.opacity).toBe("");
        expect(cold.style.fontFamily).toContain("BFM_cold");
    });
});
