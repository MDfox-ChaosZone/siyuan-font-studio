interface PatchedContextState {
    weight: number | null;
    descriptor: PropertyDescriptor;
    strokeEm: number;
    fillText: CanvasRenderingContext2D["fillText"];
    ownFillText?: PropertyDescriptor;
    ownFont?: PropertyDescriptor;
}

const patchedContexts = new WeakMap<CanvasRenderingContext2D, PatchedContextState>();

export function applyGraphCanvasFontWeight(canvas: HTMLCanvasElement, weight: number | null, strokeEm = 0): void {
    const context = canvas.getContext("2d");
    if (!context) return;
    const existing = patchedContexts.get(context);
    if (existing) {
        if (weight === null) {
            if (existing.ownFont) Object.defineProperty(context, "font", existing.ownFont);
            else Reflect.deleteProperty(context, "font");
            if (existing.ownFillText) Object.defineProperty(context, "fillText", existing.ownFillText);
            else Reflect.deleteProperty(context, "fillText");
            patchedContexts.delete(context);
            return;
        }
        existing.weight = weight;
        existing.strokeEm = strokeEm;
        return;
    }
    if (weight === null) return;

    const descriptor = findPropertyDescriptor(context, "font");
    if (!descriptor?.get || !descriptor.set) return;
    const state: PatchedContextState = {
        weight, descriptor, strokeEm, fillText: context.fillText,
        ownFillText: Object.getOwnPropertyDescriptor(context, "fillText"),
        ownFont: Object.getOwnPropertyDescriptor(context, "font"),
    };
    // SiYuan computes a new label size for each zoom level. Scale the outline
    // per draw and restore the canvas paint settings before the next label.
    context.fillText = function (...args: Parameters<CanvasRenderingContext2D["fillText"]>) {
        state.fillText.apply(this, args);
        if (!state.strokeEm) return;
        const match = /(?:^|\s)([\d.]+)px\b/.exec(this.font);
        if (!match) return;
        this.save();
        try {
            this.strokeStyle = this.fillStyle;
            this.lineWidth = Number(match[1]) * state.strokeEm;
            this.strokeText(...args);
        } finally {
            this.restore();
        }
    };
    patchedContexts.set(context, state);
    Object.defineProperty(context, "font", {
        configurable: true,
        get() {
            return state.descriptor.get!.call(this);
        },
        set(value: string) {
            const weighted = state.weight === null ? value : injectCanvasFontWeight(value, state.weight);
            state.descriptor.set!.call(this, weighted);
        },
    });
}

function findPropertyDescriptor(value: object, property: PropertyKey): PropertyDescriptor | undefined {
    let current: object | null = value;
    while (current) {
        const descriptor = Object.getOwnPropertyDescriptor(current, property);
        if (descriptor) return descriptor;
        current = Object.getPrototypeOf(current) as object | null;
    }
    return undefined;
}

function injectCanvasFontWeight(font: string, weight: number): string {
    return /^\s*\d+(?:\.\d+)?px(?:\/\S+)?\s/.test(font) ? `${weight} ${font.trimStart()}` : font;
}
