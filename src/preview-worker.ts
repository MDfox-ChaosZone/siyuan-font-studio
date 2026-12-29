import wasm from "harfbuzzjs/dist/harfbuzz-subset.wasm";
import {subsetName} from "./preview-subset";
import {readFontFile} from "./storage";

// Read legacy fonts here so their source buffers never reach the settings window.
self.onmessage = async ({data}: MessageEvent<{storageName: string; label: string; file?: File}>) => {
    try {
        const bytes = data.file ? await data.file.arrayBuffer() : await readFontFile(data);
        const result = await subsetName(wasm, bytes, data.label);
        self.postMessage(result, {transfer: [result]});
    } catch (error) {
        self.postMessage(error instanceof Error ? error.message : String(error));
    }
};
