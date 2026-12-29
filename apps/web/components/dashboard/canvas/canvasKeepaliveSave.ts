import superjson from "superjson";

import type { CanvasItemsSaveInput } from "./canvasSaveQueue";

// Browsers cap the bodies of all in-flight keepalive requests at 64 KiB.
export const KEEPALIVE_BODY_LIMIT = 60 * 1024;

// The same endpoint and wire format as the app's tRPC link: a single,
// unbatched mutation whose body is the superjson-serialized input.
const SAVE_URL = "/api/trpc/canvases.save";

/** The keepalive request for a canvas save, or null if it's too large. */
export function buildKeepaliveSaveRequest(
  input: CanvasItemsSaveInput,
): { url: string; init: RequestInit } | null {
  const body = JSON.stringify(superjson.serialize(input));
  if (new TextEncoder().encode(body).length > KEEPALIVE_BODY_LIMIT) {
    return null;
  }
  return {
    url: SAVE_URL,
    init: {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      keepalive: true,
      body,
    },
  };
}

/**
 * Send a canvas save that outlives the page, or return null if the payload
 * is too large for keepalive and the normal path has to be used instead.
 */
export function sendKeepaliveSave(
  input: CanvasItemsSaveInput,
): Promise<void> | null {
  const request = buildKeepaliveSaveRequest(input);
  if (!request) return null;
  return fetch(request.url, request.init).then(async (res) => {
    if (res.ok) return;
    const body = (await res.json().catch(() => null)) as {
      error?: { json?: { message?: string } };
    } | null;
    throw new Error(body?.error?.json?.message ?? res.statusText);
  });
}
