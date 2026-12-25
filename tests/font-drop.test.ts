import {describe, expect, it, vi} from "vitest";
import {bindFontDrop} from "../src/font-drop";

function setup() {
    const child = {};
    const container = Object.assign(new EventTarget(), {
        dataset: {} as Record<string, string>,
        contains: (node: unknown) => node === child,
    });
    const receive = vi.fn();
    const unbind = bindFontDrop(container as unknown as HTMLElement, "Drop fonts", receive);
    const send = (type: string, files: File[] = [], types = ["Files"], relatedTarget: unknown = null) => {
        const dataTransfer = {types, files, dropEffect: "none"};
        const event = Object.assign(new Event(type, {cancelable: true}), {dataTransfer, relatedTarget});
        container.dispatchEvent(event);
        return event;
    };
    return {send, receive, child, unbind, dataset: container.dataset};
}

describe("settings file drop", () => {
    it("shows a copy target before the browser makes the files available", () => {
        const {send, dataset, child, receive} = setup();
        expect(send("dragenter").defaultPrevented).toBe(true);
        expect(send("dragover").dataTransfer.dropEffect).toBe("copy");
        send("dragleave", [], [], child);
        expect(dataset.sfsFontDrop).toBe("Drop fonts");
        send("dragleave", [], []);
        expect(dataset.sfsFontDrop).toBeUndefined();
        expect(receive).not.toHaveBeenCalled();
    });

    it("passes a snapshot of the whole batch to the existing importer once", () => {
        const {send, receive, dataset} = setup();
        const files = ["A.TTF", "B.woff2", "bad.txt"].map(name => new File([], name));
        send("dragover");
        const drop = send("drop", files);
        files.length = 0;
        expect(drop.defaultPrevented).toBe(true);
        expect(dataset.sfsFontDrop).toBeUndefined();
        expect(receive).toHaveBeenCalledTimes(1);
        expect(receive.mock.calls[0][0].map((file: File) => file.name)).toEqual(["A.TTF", "B.woff2", "bad.txt"]);
    });

    it("leaves internal font sorting and text drags alone", () => {
        const {send, receive, dataset} = setup();
        for (const type of ["dragenter", "dragover", "drop"]) {
            expect(send(type, [], ["text/plain"]).defaultPrevented).toBe(false);
            expect(dataset.sfsFontDrop).toBeUndefined();
        }
        expect(receive).not.toHaveBeenCalled();
    });

    it("clears the overlay on cancel, empty drops and teardown", () => {
        const {send, receive, dataset, unbind} = setup();
        for (const type of ["dragend", "drop"]) {
            send("dragenter");
            send(type);
            expect(dataset.sfsFontDrop).toBeUndefined();
        }
        send("dragenter");
        unbind();
        expect(dataset.sfsFontDrop).toBeUndefined();
        expect(send("drop", [new File([], "A.ttf")]).defaultPrevented).toBe(false);
        expect(receive).not.toHaveBeenCalled();
    });
});
