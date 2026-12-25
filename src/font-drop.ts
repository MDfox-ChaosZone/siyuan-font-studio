// Bind once to the non-scrolling settings container. The controls inside it
// are replaced whenever the manager re-renders.
export function bindFontDrop(container: HTMLElement, hint: string, importFiles: (files: File[]) => void): () => void {
    const controller = new AbortController();
    const options = {capture: true, signal: controller.signal};
    const clear = () => { delete container.dataset.sfsFontDrop; };

    function handleFiles(event: DragEvent): void {
        const transfer = event.dataTransfer;
        // During dragover the browser exposes types only. Ignore internal sort drags.
        if (!transfer || (!transfer.types.includes("Files") && !transfer.files.length)) return;
        event.preventDefault();
        event.stopPropagation();

        if (event.type === "drop") {
            clear();
            // The browser revokes access to the file list as soon as drop returns.
            const files = Array.from(transfer.files);
            if (files.length) importFiles(files);
            return;
        }
        transfer.dropEffect = "copy";
        if (!container.dataset.sfsFontDrop) container.dataset.sfsFontDrop = hint;
    }

    container.addEventListener("dragenter", handleFiles, options);
    container.addEventListener("dragover", handleFiles, options);
    container.addEventListener("drop", handleFiles, options);
    container.addEventListener("dragleave", event => {
        if (!container.contains(event.relatedTarget as Node | null)) clear();
    }, options);
    container.addEventListener("dragend", clear, options);
    return () => {
        controller.abort();
        clear();
    };
}
