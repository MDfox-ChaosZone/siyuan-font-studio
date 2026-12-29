import {unzlibSync} from "fflate";
import decompress from "woff2-encoder/decompress";

const MAX_SFNT = 128 * 1024 * 1024;
const MAX_PREVIEW = 512 * 1024;

// WOFF1 stores individually compressed SFNT tables. HarfBuzz needs their directory
// and uncompressed data, not the optional metadata or private blocks.
function unpackWoff(bytes: Uint8Array, header: DataView, length: number): Uint8Array {
    const count = header.getUint16(12);
    if (!count || count > 4095 || 44 + count * 20 > bytes.length) throw new Error("Invalid WOFF directory");
    const result = new Uint8Array(length);
    const view = new DataView(result.buffer);
    const power = Math.floor(Math.log2(count));
    view.setUint32(0, header.getUint32(4));
    view.setUint16(4, count);
    view.setUint16(6, 16 << power);
    view.setUint16(8, power);
    view.setUint16(10, count * 16 - (16 << power));
    let offset = 12 + count * 16;
    for (let i = 0; i < count; i++) {
        const src = 44 + i * 20, dst = 12 + i * 16;
        const start = header.getUint32(src + 4), size = header.getUint32(src + 8), raw = header.getUint32(src + 12);
        if (size > raw || start + size > bytes.length || offset + raw > length) throw new Error("Invalid WOFF table");
        view.setUint32(dst, header.getUint32(src));
        view.setUint32(dst + 4, header.getUint32(src + 16));
        view.setUint32(dst + 8, offset);
        view.setUint32(dst + 12, raw);
        const data = bytes.subarray(start, start + size);
        if (size === raw) result.set(data, offset);
        else if (unzlibSync(data, {out: result.subarray(offset, offset + raw)}).length !== raw) throw new Error("Truncated WOFF table");
        offset += (raw + 3) & ~3;
    }
    if (offset !== length) throw new Error("Invalid WOFF length");
    return result;
}

async function sfnt(buffer: ArrayBuffer): Promise<Uint8Array> {
    const header = new DataView(buffer);
    const signature = header.getUint32(0);
    const bytes = new Uint8Array(buffer);
    if (signature === 0x00010000 || signature === 0x4f54544f) return bytes; // TrueType or OTTO
    const length = header.getUint32(16);
    if (!length || length > MAX_SFNT) throw new Error("Invalid webfont size");
    if (signature === 0x774f4646) return unpackWoff(bytes, header, length);
    if (signature === 0x774f4632) return decompress(bytes);
    throw new Error("Unsupported font");
}

type Subsetter = {memory: WebAssembly.Memory} & Record<string, (...args: number[]) => number>;

// One WASM instance per job. No objects or memory views outlive the worker.
export async function subsetName(wasm: Uint8Array<ArrayBuffer>, buffer: ArrayBuffer, label: string): Promise<ArrayBuffer> {
    if (!label.trim() || label.length > 512 || buffer.byteLength > MAX_SFNT) throw new Error("Invalid preview input");
    const bytes = await sfnt(buffer);
    const {instance} = await WebAssembly.instantiate(wasm);
    const hb = instance.exports as unknown as Subsetter;
    hb._initialize();
    const address = hb.malloc(bytes.length);
    if (!address) throw new Error("Font allocation failed");
    new Uint8Array(hb.memory.buffer, address, bytes.length).set(bytes);
    const blob = hb.hb_blob_create(address, bytes.length, 2, 0, 0);
    const face = hb.hb_face_create(blob, 0);
    const input = hb.hb_subset_input_create_or_fail();
    if (!input || face === hb.hb_face_get_empty()) throw new Error("Invalid font face");
    const characters = hb.hb_subset_input_unicode_set(input);
    for (const char of label) hb.hb_set_add(characters, char.codePointAt(0)!);
    // The library and the picker truncate long names with text-overflow: ellipsis.
    hb.hb_set_add(characters, 0x2026);
    // Preserve shaping, composite glyph dependencies, and variable axes for the weight slider.
    const subset = hb.hb_subset_or_fail(face, input);
    if (!subset) throw new Error("Unable to subset font");
    const output = hb.hb_face_reference_blob(subset);
    const length = hb.hb_blob_get_length(output);
    if (!length || length > MAX_PREVIEW) throw new Error("Invalid preview size");
    const start = hb.hb_blob_get_data(output, 0);
    // A symbol/emoji font may have no glyphs for its own name. An empty cmap
    // would be rejected by browsers. Cache this case as a zero-length payload.
    const directory = new DataView(hb.memory.buffer, start, length);
    for (let i = 0; i < directory.getUint16(4); i++) {
        const offset = 12 + i * 16;
        if (directory.getUint32(offset) === 0x636d6170 && directory.getUint32(offset + 12) > 4) {
            return hb.memory.buffer.slice(start, start + length);
        }
    }
    return new ArrayBuffer(0);
}
