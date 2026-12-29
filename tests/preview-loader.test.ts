import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {PreviewLoader} from "../src/preview-loader";
import {readFontFile, writeFontFile} from "../src/storage";
import type {ImportedFont} from "../src/types";

vi.mock("../src/storage", () => ({readFontFile: vi.fn(), writeFontFile: vi.fn()}));
const font: ImportedFont = {
    id: "noto", fontName: "Noto", displayName: "Noto", originalName: "noto.ttf", storageName: "noto.ttf",
    sha256: "original", extension: "ttf", importedAt: "", size: 17000000,
    variationAxes: {wght: {min: 100, max: 900, default: 400, name: "Weight"}},
};
const jobs = vi.fn();
const terminate = vi.fn();
const faces = new Set<FontFace>();
let previews: PreviewLoader;

beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("document", {fonts: faces});
    vi.stubGlobal("FontFace", class {
        constructor(public family: string, public buffer: ArrayBuffer, public descriptors: FontFaceDescriptors) {}
        async load() {return this;}
    });
    vi.stubGlobal("Worker", class {
        terminate = terminate;
        onmessage!: (event: {data: unknown}) => void;
        postMessage(data: unknown) {jobs(data, this.onmessage);}
    });
    jobs.mockImplementation((_, send) => send({data: new ArrayBuffer(10)}));
    vi.mocked(readFontFile).mockRejectedValue(new Error("not cached"));
    vi.mocked(writeFontFile).mockResolvedValue();
    previews = new PreviewLoader("app");
});

afterEach(() => {
    previews.clear();
    vi.unstubAllGlobals();
});

describe("preview-only faces", () => {
    it("deduplicates loads, preserves variable weights and reopens from the small cache", async () => {
        await Promise.all([previews.ensure(font, "Noto"), previews.ensure(font, "Noto")]);
        expect(jobs).toHaveBeenCalledTimes(1);
        expect(terminate).toHaveBeenCalledOnce();
        expect([...faces]).toMatchObject([{family: "SFS_Label_BFM_noto", descriptors: {weight: "100 900"}}]);
        expect(writeFontFile).toHaveBeenCalledWith(font, expect.any(File), "app", true);
        const cache = await vi.mocked(writeFontFile).mock.calls[0][1].arrayBuffer();
        expect(cache.byteLength).toBeLessThan(100);
        previews.clear();
        expect(faces.size).toBe(0);
        vi.mocked(readFontFile).mockResolvedValue(cache);
        await previews.ensure(font, "Noto");
        expect(jobs).toHaveBeenCalledTimes(1);
        expect(previews.get(font.id)?.loaded).toBe(true);
        await previews.ensure(font, "NOTO");
        await previews.ensure({...font, sha256: "replacement"}, "NOTO");
        expect(jobs).toHaveBeenCalledTimes(3);
        expect(faces.size).toBe(1);
        expect(vi.mocked(readFontFile).mock.calls.every(([, preview]) => preview === true)).toBe(true);
    });

    it("reuses the imported file and tolerates a read-only cache", async () => {
        vi.mocked(writeFontFile).mockRejectedValue(new Error("read-only"));
        const file = new File(["font"], "noto.ttf");
        await previews.ensure(font, "Noto", file);
        expect(readFontFile).not.toHaveBeenCalled();
        expect(jobs.mock.calls[0][0]).toEqual({storageName: font.storageName, label: "Noto", file});
        expect(previews.get(font.id)?.loaded).toBe(true);
    });

    it("leaves missing glyphs and errors readable without registering the full face", async () => {
        jobs.mockImplementationOnce((_, send) => send({data: new ArrayBuffer(0)}));
        await previews.ensure(font, "Twemoji");
        expect(previews.get(font.id)).toEqual({loaded: false});
        jobs.mockImplementationOnce((_, send) => send({data: "unsupported"}));
        await previews.ensure(font, "Broken");
        expect(previews.get(font.id)?.error).toContain("unsupported");
        expect(terminate).toHaveBeenCalledTimes(2);
        expect(faces.size).toBe(0);
        expect(vi.mocked(readFontFile).mock.calls.every(([, preview]) => preview === true)).toBe(true);
    });

    it("cancels active and queued jobs on teardown", async () => {
        const started = new Promise<void>(resolve => jobs.mockImplementationOnce(() => resolve()));
        const first = previews.ensure(font, "First");
        const second = previews.ensure({...font, id: "other"}, "Other");
        await started;
        previews.clear();
        await Promise.all([first, second]);
        expect(jobs).toHaveBeenCalledOnce();
        expect(terminate).toHaveBeenCalledOnce();
        expect(writeFontFile).not.toHaveBeenCalled();
        expect(faces.size).toBe(0);
    });
});
