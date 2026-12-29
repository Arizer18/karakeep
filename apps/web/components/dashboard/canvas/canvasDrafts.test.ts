import { beforeEach, describe, expect, it } from "vitest";

import type { CanvasItem } from "./CanvasItemView";
import { itemsToLoad, takeCanvasDraft, writeCanvasDraft } from "./canvasDrafts";

const note = (key: string, content: string): CanvasItem => ({
  key,
  bookmarkId: null,
  kind: "note",
  x: 0,
  y: 0,
  width: 200,
  height: 120,
  content,
});
const draft = (content: string, savedAt: number) => ({
  canvasId: "c1",
  baseVersion: 1,
  items: [note("k1", content)],
  savedAt,
});

/** A minimal in-memory Storage. */
function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
    clear: () => data.clear(),
  };
}

let localStorage: Storage;
beforeEach(() => {
  localStorage = memoryStorage();
});

describe("canvas drafts", () => {
  it("keeps one draft per tab and canvas; clearing only drops its own", () => {
    writeCanvasDraft(localStorage, "tab-a", "c1", draft("a", 1));
    writeCanvasDraft(localStorage, "tab-b", "c1", draft("b", 2));
    writeCanvasDraft(localStorage, "tab-b", "c1", null);
    expect(takeCanvasDraft(localStorage, "c1")?.items[0]!.content).toBe("a");
  });

  it("takes the newest draft for the canvas and removes it", () => {
    writeCanvasDraft(localStorage, "tab-a", "c1", draft("old", 1));
    writeCanvasDraft(localStorage, "tab-b", "c1", draft("new", 2));
    writeCanvasDraft(localStorage, "tab-a", "c2", {
      ...draft("other canvas", 3),
      canvasId: "c2",
    });
    expect(takeCanvasDraft(localStorage, "c1")?.items[0]!.content).toBe("new");
    expect(takeCanvasDraft(localStorage, "c1")?.items[0]!.content).toBe("old");
    expect(takeCanvasDraft(localStorage, "c1")).toBeNull();
    expect(takeCanvasDraft(localStorage, "c2")).not.toBeNull();
  });

  it("ignores broken entries", () => {
    localStorage.setItem("karakeep:canvasDraft:c1:tab-a", "{not json");
    expect(takeCanvasDraft(localStorage, "c1")).toBeNull();
  });

  it("loads the server's items unless the draft has other edits", () => {
    const latest = { version: 2, items: [note("k1", "server")] };
    expect(itemsToLoad(latest, null)).toEqual({ items: latest.items });
    // The server already has the draft's edits.
    expect(itemsToLoad(latest, draft("server", 1))).toEqual({
      items: latest.items,
    });
    const d = draft("unsaved", 1);
    expect(itemsToLoad(latest, d)).toEqual({ items: d.items, restored: d });
  });
});
