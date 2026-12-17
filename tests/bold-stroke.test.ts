import {afterEach, describe, expect, it, vi} from "vitest";
import {BoldStrokeCache, PROBE_STROKE_EM} from "../src/bold-stroke";

afterEach(() => vi.unstubAllGlobals());

function stubCanvas(ink: number[]) {
    const ctx = {
        clearRect: vi.fn(), fillText: vi.fn(), strokeText: vi.fn(),
        getImageData: vi.fn(() => ({data: new Uint8ClampedArray([0, 0, 0, ink.shift()!])})),
    };
    vi.stubGlobal("window", {devicePixelRatio: 1});
    vi.stubGlobal("document", {createElement: () => ({getContext: () => ctx})});
    return ctx;
}

describe("native bold calibration", () => {
    it("scales the probe by the measured gain and reuses it across slider changes", () => {
        const ctx = stubCanvas([100, 130, 140, 100, 140, 130, 100, 140, 140]);
        const cache = new BoldStrokeCache();
        expect(cache.get("A", 400, 16, false)).toBeCloseTo(PROBE_STROKE_EM * 3 / 4);
        expect(cache.get("A", 400, 16, false)).toBeCloseTo(PROBE_STROKE_EM * 3 / 4);
        expect(ctx.getImageData).toHaveBeenCalledTimes(3);
        expect(cache.get("B", 400, 16, true)).toBeCloseTo(PROBE_STROKE_EM * 4 / 3);
        window.devicePixelRatio = 2;
        expect(cache.get("A", 400, 16, false)).toBeCloseTo(PROBE_STROKE_EM);
        expect(ctx.getImageData).toHaveBeenCalledTimes(9);
    });

    it("uses a finite fallback for blocked, empty or unreliable readback", () => {
        const ctx = stubCanvas([0, 0, 0, 100, 150, 101]);
        const cache = new BoldStrokeCache();
        expect(cache.get("A", 400, 16, false)).toBe(PROBE_STROKE_EM);
        expect(cache.get("B", 400, 16, false)).toBe(PROBE_STROKE_EM);
        ctx.getImageData.mockImplementation(() => { throw new Error("Canvas blocked"); });
        expect(cache.get("C", 400, 16, false)).toBe(PROBE_STROKE_EM);
    });
});
