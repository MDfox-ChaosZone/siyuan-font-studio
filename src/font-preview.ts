import {preferredImportedFont} from "./font-menu";
import {ImportedFontGroup, quoteFamily, runtimeFamily} from "./font-utils";
import type {PreviewStatus} from "./preview-loader";
import type {ImportedFont} from "./types";

export function libraryFace(group: ImportedFontGroup, variants: ReadonlyMap<string, string>): ImportedFont {
    const selectedId = variants.get(group.key);
    return group.fonts.find(font => font.id === selectedId) ?? preferredImportedFont(group.fonts);
}

// Use the full panel height at ~80 px per row. The controls above the library
// leave room in this estimate for rows just below the fold.
export function firstLibraryFaces(groups: ImportedFontGroup[], variants: ReadonlyMap<string, string>, height: number) {
    const rows = Math.max(1, Math.ceil(height / 80));
    return groups.slice(0, rows).map(group => ({font: libraryFace(group, variants), label: group.familyName}));
}

export function bindFontPreviews(root: HTMLElement, status: (id: string) => PreviewStatus | undefined,
    load: (id: string, text: string) => Promise<void>): IntersectionObserver | undefined {
    let observer: IntersectionObserver | undefined;
    const reveal = async (label: HTMLElement) => {
        const {previewFontId: id, previewFamily} = label.dataset;
        try {
            if (id && !status(id)) await load(id, label.textContent || "");
            const face = id && status(id);
            if (id && face && face.loaded) {
                label.style.fontFamily = `${quoteFamily(face.family ?? runtimeFamily(id))}, var(--b3-font-family)`;
            } else if (face && !face.error) {
                label.style.fontFamily = "var(--b3-font-family)";
            } else if (previewFamily) {
                label.style.fontFamily = quoteFamily(previewFamily);
            }
        } finally {
            // A missing file must leave its name readable in the UI font.
            label.style.opacity = "";
        }
    };

    root.querySelectorAll<HTMLElement>("[data-preview-font-id], [data-preview-family]").forEach(label => {
        const {previewFontId: id, previewWeight} = label.dataset;
        label.style.fontWeight = previewWeight || "400";
        // Cached faces must be styled before first paint, including on settings re-renders.
        if (id && status(id)) {
            void reveal(label);
            return;
        }
        // Keep the label in layout and in the accessibility tree while waiting.
        label.style.opacity = "0";
        if (typeof IntersectionObserver === "undefined") {
            void reveal(label);
            return;
        }
        observer ??= new IntersectionObserver((entries, current) => {
            for (const entry of entries) {
                if (!entry.isIntersecting || !entry.target.isConnected) continue;
                // Keep the preview when scrolling away and back within this dialog.
                current.unobserve(entry.target);
                void reveal(entry.target as HTMLElement);
            }
        }, {root, rootMargin: "240px 0px"});
        observer.observe(label);
    });
    return observer;
}
