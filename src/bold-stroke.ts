import {quoteFamily} from "./font-utils";

// Close to Chromium's synthetic bold at typical editor sizes. Also used when
// the host blocks canvas readback or the selected face hasn't loaded yet.
export const PROBE_STROKE_EM = 0.035;

// Compare alpha coverage on transparent pixels. Only a fixed sample is drawn,
// never document text. This estimates perceived thickness, not glyph outlines.
function measureStroke(family: string, weight: number, size: number, sample: string): number {
    try {
        const canvas = document.createElement("canvas");
        canvas.width = size * (sample.length + 1);
        canvas.height = size * 2;
        const ctx = canvas.getContext?.("2d", {willReadFrequently: true});
        if (!ctx) return PROBE_STROKE_EM;
        const coverage = (fontWeight: number, outline = false) => {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.font = `${fontWeight} ${size}px ${quoteFamily(family)}`;
            ctx.fillText(sample, size / 2, size * 1.35);
            if (outline) {
                ctx.lineWidth = size * PROBE_STROKE_EM;
                ctx.strokeText(sample, size / 2, size * 1.35);
            }
            const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
            let ink = 0;
            for (let i = 3; i < pixels.length; i += 4) ink += pixels[i];
            return ink;
        };
        const regular = coverage(weight);
        const boldGain = coverage(700) - regular;
        const strokeGain = coverage(weight, true) - regular;
        if (boldGain <= 0 || strokeGain <= 0) return PROBE_STROKE_EM;
        const width = PROBE_STROKE_EM * boldGain / strokeGain;
        // Reject outliers from substituted fonts or noisy canvas readback.
        return width >= 0.01 && width <= 0.06 ? width : PROBE_STROKE_EM;
    } catch {
        return PROBE_STROKE_EM;
    }
}

export class BoldStrokeCache {
    private readonly widths = new Map<string, number>();

    get(family: string, weight: number, fontSize: number, latinOnly: boolean): number {
        const size = Math.max(8, Math.min(96, Math.round(fontSize * (globalThis.window?.devicePixelRatio || 1))));
        const sample = latinOnly ? "AaBb 0123" : "思源字体加粗 Aa08";
        const key = `${size}:${weight}:${sample}:${family}`;
        const cached = this.widths.get(key);
        if (cached !== undefined) return cached;
        const width = measureStroke(family, weight, size, sample);
        if (this.widths.size >= 128) this.widths.clear();
        this.widths.set(key, width);
        return width;
    }
}
