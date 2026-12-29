import {faceDescriptors} from "./font-loader";
import {runtimeFamily} from "./font-utils";
import {readFontFile, writeFontFile} from "./storage";
import type {FontRuntimeStatus, ImportedFont} from "./types";

export type PreviewStatus = FontRuntimeStatus & {family?: string};

interface Preview {
    key: string;
    ready: Promise<void>;
    status?: PreviewStatus;
    face?: FontFace;
    cancel?: () => void;
}

// One job at a time, each with its own disposable worker. Even a very large
// library never needs more than one original file in the subsetter at once.
export class PreviewLoader {
    private entries = new Map<string, Preview>();
    private queue = Promise.resolve();

    constructor(private readonly appId: string) {}

    get(id: string): PreviewStatus | undefined {
        return this.entries.get(id)?.status;
    }

    ensure(font: ImportedFont, label: string, file?: File): Promise<void> {
        const key = JSON.stringify([1, font.sha256, label]) + "\n";
        const existing = this.entries.get(font.id);
        if (existing?.key === key) return existing.ready;
        this.remove(font.id);
        const entry: Preview = {key, ready: Promise.resolve()};
        this.entries.set(font.id, entry);
        const current = () => this.entries.get(font.id) === entry;
        const register = async (bytes: ArrayBuffer) => {
            if (!current()) return;
            if (!bytes.byteLength) {
                entry.status = {loaded: false}; // No name glyphs, e.g. an emoji font.
                return;
            }
            const family = "SFS_Label_" + runtimeFamily(font.id);
            const face = new FontFace(family, bytes, faceDescriptors(font));
            await face.load();
            if (!current()) return;
            document.fonts.add(face);
            entry.face = face;
            entry.status = {loaded: true, family};
        };
        const load = async () => {
            const header = new TextEncoder().encode(key);
            if (!file) {
                try {
                    const cached = await readFontFile(font, true);
                    const prefix = new Uint8Array(cached, 0, header.length);
                    if (header.every((byte, i) => byte === prefix[i])) {
                        await register(cached.slice(header.length));
                        return;
                    }
                } catch {
                    // A missing or invalid cache is rebuilt from the original below.
                }
            }
            const task = this.queue.then(async () => {
                if (!current()) return;
                const bytes = await this.generate(entry, font.storageName, label, file);
                await register(bytes);
                if (!current()) return;
                const cache = new File([header, bytes], font.storageName + ".bin");
                await writeFontFile(font, cache, this.appId, true).catch(() => undefined);
            });
            this.queue = task.catch(() => undefined);
            await task;
        };
        entry.ready = load().catch(error => {
            // Never fall back to loading an entire font for the sake of its name.
            entry.status = {loaded: false, error: String(error)};
        });
        return entry.ready;
    }

    private async generate(entry: Preview, storageName: string, label: string, file?: File): Promise<ArrayBuffer> {
        const worker = new Worker("/plugins/siyuan-font-studio/preview-worker.js");
        let timer: number | undefined;
        try {
            return await new Promise<ArrayBuffer>((resolve, reject) => {
                worker.onmessage = ({data}) => data instanceof ArrayBuffer ? resolve(data) : reject(new Error(String(data)));
                worker.onerror = event => reject(new Error(event.message));
                entry.cancel = () => reject(new Error("Preview cancelled"));
                timer = window.setTimeout(entry.cancel, 30000);
                worker.postMessage({storageName, label, file});
            });
        } finally {
            window.clearTimeout(timer);
            entry.cancel = undefined;
            worker.terminate();
        }
    }

    remove(id: string): void {
        const entry = this.entries.get(id);
        this.entries.delete(id);
        entry?.cancel?.();
        if (entry?.face) document.fonts.delete(entry.face);
    }

    clear(): void {
        for (const id of this.entries.keys()) this.remove(id);
    }
}
