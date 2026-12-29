import superjson from "superjson";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildKeepaliveSaveRequest,
  KEEPALIVE_BODY_LIMIT,
  sendKeepaliveSave,
} from "./canvasKeepaliveSave";

const input = {
  canvasId: "canvas-a",
  items: [
    {
      id: "item-1",
      bookmarkId: null,
      kind: "note" as const,
      x: 1.5,
      y: -2,
      width: 240,
      height: 180,
      content: "café ✓",
    },
  ],
};

afterEach(() => vi.unstubAllGlobals());

describe("buildKeepaliveSaveRequest", () => {
  it("builds an unbatched tRPC mutation with a superjson body", () => {
    const request = buildKeepaliveSaveRequest(input)!;
    expect(request.url).toBe("/api/trpc/canvases.save");
    expect(request.init).toMatchObject({
      method: "POST",
      keepalive: true,
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
    });
    const body = JSON.parse(request.init.body as string);
    expect(body).toEqual({ json: input });
    expect(superjson.deserialize(body)).toEqual(input);
  });

  it("returns null when the body is over the keepalive limit", () => {
    // Multi-byte characters: the limit is in bytes, not string length.
    const content = "é".repeat(KEEPALIVE_BODY_LIMIT / 2);
    expect(
      buildKeepaliveSaveRequest({
        ...input,
        items: [{ ...input.items[0]!, content }],
      }),
    ).toBeNull();
  });
});

describe("sendKeepaliveSave", () => {
  it("resolves to the mutation result", async () => {
    const result = { ok: true, version: 3, itemIds: ["item-1"] };
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ result: { data: { json: result } } })),
      );
    vi.stubGlobal("fetch", fetchMock);
    await expect(sendKeepaliveSave(input)).resolves.toEqual(result);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/trpc/canvases.save",
      expect.objectContaining({ keepalive: true }),
    );
  });

  it("rejects with the tRPC error message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: { json: { message: "Canvas not found" } },
          }),
          { status: 404 },
        ),
      ),
    );
    await expect(sendKeepaliveSave(input)).rejects.toThrow("Canvas not found");
  });
});
