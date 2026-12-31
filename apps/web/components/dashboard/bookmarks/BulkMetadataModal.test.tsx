// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MAX_METADATA_BULK_UPDATE } from "@karakeep/shared/types/bookmarkMetadata";
import type { ZBookmark } from "@karakeep/shared/types/bookmarks";

import { BulkMetadataModal, updateInChunks } from "./BulkMetadataModal";

const mocks = vi.hoisted(() => ({ mutateAsync: vi.fn(), toast: vi.fn() }));

vi.mock("@karakeep/shared-react/hooks/bookmarkMetadata", () => ({
  useUpdateBookmarkMetadata: () => ({ mutateAsync: mocks.mutateAsync }),
}));
vi.mock("@/lib/auth/client", () => ({
  useSession: () => ({ data: { user: { id: "me" } } }),
}));
vi.mock("@/lib/clientConfig", () => ({ useClientConfig: () => ({}) }));
vi.mock("@/components/ui/sonner", () => ({ toast: mocks.toast }));
vi.mock("@/lib/i18n/client", () => ({
  useTranslation: () => ({
    t: (key: string, options?: object) =>
      options ? `${key} ${JSON.stringify(options)}` : key,
    i18n: { language: "en" },
  }),
}));

const bookmarks = (count: number, userId = "me") =>
  Array.from({ length: count }, (_, i) => ({
    id: `${userId}-${i}`,
    userId,
  })) as ZBookmark[];

function open(selection: ZBookmark[]) {
  const setOpen = vi.fn();
  const onDone = vi.fn();
  render(
    <BulkMetadataModal
      bookmarks={selection}
      open
      setOpen={setOpen}
      onDone={onDone}
    />,
  );
  return { setOpen, onDone };
}
const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });

beforeEach(() => {
  mocks.mutateAsync.mockReset().mockResolvedValue(undefined);
  mocks.toast.mockReset();
});
afterEach(cleanup);

describe("updateInChunks", () => {
  it("stays within the limit and returns what failed", async () => {
    const ids = bookmarks(MAX_METADATA_BULK_UPDATE * 2 + 1).map((b) => b.id);
    const update = vi
      .fn<(ids: string[]) => Promise<void>>()
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(new Error("no"))
      .mockResolvedValueOnce();
    const failed = await updateInChunks(ids, update);
    expect(update.mock.calls.map(([chunk]) => chunk.length)).toEqual([
      MAX_METADATA_BULK_UPDATE,
      MAX_METADATA_BULK_UPDATE,
      1,
    ]);
    expect(failed).toEqual(
      ids.slice(MAX_METADATA_BULK_UPDATE, MAX_METADATA_BULK_UPDATE * 2),
    );
  });
});

describe("BulkMetadataModal", () => {
  it("sends only what was picked, for the user's own bookmarks", async () => {
    const { onDone } = open([...bookmarks(2), ...bookmarks(1, "other")]);
    expect(screen.getByText(/bulk\.not_yours \{"count":1\}/)).toBeTruthy();
    expect(button("resource.bulk.apply").disabled).toBe(true);

    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(button("resource.bulk.apply"));
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(mocks.mutateAsync.mock.calls).toEqual([
      [{ bookmarkIds: ["me-0", "me-1"], markReviewed: true }],
    ]);
  });

  it("changes nothing when none are the user's", () => {
    open(bookmarks(2, "other"));
    expect(screen.getByText("resource.bulk.none_yours")).toBeTruthy();
    expect(button("resource.bulk.apply").disabled).toBe(true);
    expect(screen.getByRole<HTMLInputElement>("checkbox").disabled).toBe(true);
  });

  it("says how many failed, and only retries those", async () => {
    mocks.mutateAsync
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("no"));
    const { onDone, setOpen } = open(bookmarks(MAX_METADATA_BULK_UPDATE + 3));
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(button("resource.bulk.apply"));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      `{"updated":${MAX_METADATA_BULK_UPDATE},"total":${MAX_METADATA_BULK_UPDATE + 3}}`,
    );
    expect(setOpen).not.toHaveBeenCalled();
    expect(mocks.toast).not.toHaveBeenCalled();

    fireEvent.click(button("resource.bulk.try_again"));
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(mocks.mutateAsync.mock.lastCall?.[0].bookmarkIds).toHaveLength(3);
  });
});
