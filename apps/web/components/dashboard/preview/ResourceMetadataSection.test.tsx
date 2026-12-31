// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ZBookmarkMetadata } from "@karakeep/shared/types/bookmarkMetadata";
import type { ZBookmark } from "@karakeep/shared/types/bookmarks";

import { getCardMetadata } from "./ResourceMetadataBadge";
import { ResourceMetadataSection } from "./ResourceMetadataSection";
import { applyPatch } from "./useResourceMetadata";

const mocks = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@karakeep/shared-react/hooks/bookmarkMetadata", () => ({
  useUpdateBookmarkMetadata: () => ({ mutateAsync: mocks.mutateAsync }),
}));
vi.mock("@karakeep/shared-react/trpc", () => ({
  useTRPC: () => ({
    bookmarks: { getBookmark: { queryFilter: (input: unknown) => input } },
    bookmarkMetadata: { subjects: { queryOptions: () => ({}) } },
  }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: undefined }),
  useQueryClient: () => ({
    invalidateQueries: () => Promise.resolve(),
    setQueriesData: vi.fn(),
  }),
}));
vi.mock("@/lib/clientConfig", () => ({ useClientConfig: () => ({}) }));
vi.mock("sonner", () => ({ toast: { error: mocks.toastError } }));
vi.mock("@/lib/i18n/client", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "en" },
  }),
}));

const metadata: ZBookmarkMetadata = {
  status: "inbox",
  resourceType: "repository",
  resourceTypeSource: "url",
  subject: null,
  application: null,
  freshness: "uncertain",
  freshnessSource: "default",
  verification: "unverified",
  lastReviewedAt: null,
  lastVerifiedAt: null,
  reviewDueAt: null,
  suggestions: null,
};

const view = (changes?: Partial<ZBookmarkMetadata>) => (
  <ResourceMetadataSection
    bookmark={
      {
        id: "b1",
        content: { type: "link" },
        metadata: { ...metadata, ...changes },
      } as ZBookmark
    }
  />
);
const subject = () =>
  screen.getByLabelText<HTMLInputElement>("resource.fields.subject");

beforeEach(() => {
  mocks.mutateAsync.mockReset().mockResolvedValue(undefined);
  mocks.toastError.mockReset();
});
afterEach(cleanup);

describe("ResourceMetadataSection", () => {
  it("is left out without metadata", () => {
    const { container } = render(
      <ResourceMetadataSection bookmark={{ id: "b1" } as ZBookmark} />,
    );
    expect(container.childElementCount).toBe(0);
  });

  it("says where a value that isn't the user's comes from", () => {
    const { rerender } = render(view());
    expect(screen.getByText(/resource\.source\.link/)).toBeTruthy();
    expect(screen.getByText(/resource\.source\.automatic/)).toBeTruthy();
    rerender(view({ resourceTypeSource: "user", freshnessSource: "user" }));
    expect(screen.queryByText(/resource\.source/)).toBeNull();
  });

  it("shows nothing about AI without suggestions, or where the user decided", () => {
    const suggestions = { subject: "Design" };
    const { rerender } = render(view());
    expect(screen.queryByText(/resource\.suggestion/)).toBeNull();
    rerender(view({ subject: "Mine", suggestions }));
    expect(screen.queryByText(/resource\.suggestion/)).toBeNull();
  });

  it("only makes a suggestion a value when it's used", async () => {
    render(view({ suggestions: { subject: "Design" } }));
    expect(subject().value).toBe("");
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "resource.use_suggestion_for" }),
      );
    });
    expect(mocks.mutateAsync).toHaveBeenCalledWith({
      bookmarkIds: ["b1"],
      subject: "Design",
    });
  });

  it("puts the previous value back when saving fails, and can retry", async () => {
    let fail: () => void = () => undefined;
    mocks.mutateAsync.mockImplementationOnce(
      () => new Promise((_, reject) => (fail = () => reject(new Error("no")))),
    );
    render(view({ subject: "Old" }));
    fireEvent.change(subject(), { target: { value: " New " } });
    fireEvent.blur(subject());
    expect(subject().value).toBe("New");
    expect(screen.getByRole("status").textContent).toBe("preview.saving");

    await act(async () => fail());
    expect(subject().value).toBe("Old");
    expect(screen.getByRole("status").textContent).toBe("preview.save_failed");

    await act(async () => mocks.toastError.mock.lastCall?.[1].action.onClick());
    expect(mocks.mutateAsync).toHaveBeenLastCalledWith({
      bookmarkIds: ["b1"],
      subject: "New",
    });
  });

  it("saves what's typed when the preview closes, and only then", () => {
    const { unmount } = render(view());
    fireEvent.change(subject(), { target: { value: "Design" } });
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
    unmount();
    expect(mocks.mutateAsync).toHaveBeenCalledTimes(1);
  });
});

describe("applyPatch", () => {
  const now = new Date("2026-12-31T12:00:00Z");
  const past = new Date("2026-12-01T00:00:00Z");
  const future = new Date("2027-02-01T00:00:00Z");

  it("clears a review date only once it has passed", () => {
    const review = (reviewDueAt: Date) =>
      applyPatch({ ...metadata, reviewDueAt }, { markReviewed: true }, now);
    expect(review(past)).toMatchObject({
      lastReviewedAt: now,
      reviewDueAt: null,
    });
    expect(review(future).reviewDueAt).toBe(future);
  });

  it("dates a check, and forgets it with the result", () => {
    const verified = applyPatch(metadata, { verification: "verified" }, now);
    expect(verified.lastVerifiedAt).toBe(now);
    expect(
      applyPatch(verified, { verification: "unverified" }, now).lastVerifiedAt,
    ).toBeNull();
  });
});

describe("getCardMetadata", () => {
  it.each([
    [{}, null],
    [{ status: "archived" }, null],
    [{ status: "try" }, { status: "try", freshness: null }],
    [{ freshness: "broken" }, { status: null, freshness: "broken" }],
    [{ freshness: "current" }, null],
  ] as const)("%o", (changes, expected) => {
    expect(getCardMetadata({ ...metadata, ...changes })).toEqual(expected);
  });
  it("has nothing for someone else's bookmark", () => {
    expect(getCardMetadata(undefined)).toBeNull();
  });
});
