import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import type { ZOpenAIRequest } from "@karakeep/shared-server";
import { triggerSearchReindex } from "@karakeep/shared-server";
import type { InferenceClient } from "@karakeep/shared-server/inference";
import type { DequeuedJob } from "@karakeep/shared/queueing";
import { bookmarks, bookmarkTexts, users } from "@karakeep/db/schema";
import serverConfig from "@karakeep/shared/config";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";

import { OpenAiWorker } from "./inferenceWorker";

const mocks = await vi.hoisted(async () => {
  const { getInMemoryDB } = await import("@karakeep/db/drizzle");
  return {
    db: getInMemoryDB(true),
    createRunner: vi.fn(),
    buildInferenceClient: vi.fn(),
  };
});

vi.mock("@karakeep/db", async (original) => ({
  ...(await original<typeof import("@karakeep/db")>()),
  db: mocks.db,
}));

vi.mock("@karakeep/shared-server", async (original) => ({
  ...(await original<typeof import("@karakeep/shared-server")>()),
  triggerSearchReindex: vi.fn(),
}));

vi.mock("@karakeep/shared/queueing", async (original) => ({
  ...(await original<typeof import("@karakeep/shared/queueing")>()),
  getQueueClient: vi.fn(async () => ({ createRunner: mocks.createRunner })),
}));

vi.mock("@karakeep/shared-server/inference", async (original) => ({
  ...(await original<typeof import("@karakeep/shared-server/inference")>()),
  InferenceClientFactory: { build: mocks.buildInferenceClient },
}));

const db = mocks.db;
const inferFromText = vi.fn<InferenceClient["inferFromText"]>();

async function createBookmark(
  summary: string | null,
  summarizationStatus: "pending" | "success" | "failure" | null = "pending",
) {
  const [user] = await db
    .insert(users)
    .values({ name: "Test", email: `${Math.random()}@example.com` })
    .returning();
  const [bookmark] = await db
    .insert(bookmarks)
    .values({
      userId: user.id,
      type: BookmarkTypes.TEXT,
      summary,
      summarizationStatus,
    })
    .returning();
  await db
    .insert(bookmarkTexts)
    .values({ id: bookmark.id, text: "Some text to summarize" });
  return bookmark.id;
}

async function readBookmark(id: string) {
  return await db.query.bookmarks.findFirst({
    where: eq(bookmarks.id, id),
    columns: { summary: true, summarizationStatus: true },
  });
}

/** Runs a job through the real worker callbacks, including status updates. */
async function runJob(data: ZOpenAIRequest) {
  await OpenAiWorker.build();
  const [, callbacks] = mocks.createRunner.mock.lastCall!;
  const job: DequeuedJob<ZOpenAIRequest> = {
    id: "job",
    data,
    priority: 0,
    runNumber: 0,
    abortSignal: new AbortController().signal,
  };
  await callbacks.onComplete(job, await callbacks.run(job));
}

describe("summarization jobs", () => {
  const originalEnabled = serverConfig.inference.enableAutoSummarization;

  beforeEach(() => {
    vi.clearAllMocks();
    serverConfig.inference.enableAutoSummarization = true;
    inferFromText.mockReset();
    inferFromText.mockResolvedValue({ response: "AI summary", totalTokens: 1 });
    mocks.buildInferenceClient.mockReturnValue({ inferFromText });
  });

  afterEach(() => {
    serverConfig.inference.enableAutoSummarization = originalEnabled;
  });

  // Also the shape of jobs queued before `overwriteExisting` existed.
  test.each([
    ["pending", null],
    ["success", "success"],
    ["failure", "failure"],
  ] as const)(
    "keeps an existing summary without calling the model (%s -> %s)",
    async (before, after) => {
      const bookmarkId = await createBookmark("My summary", before);
      await runJob({ bookmarkId, type: "summarize" });

      expect(inferFromText).not.toHaveBeenCalled();
      expect(triggerSearchReindex).not.toHaveBeenCalled();
      expect(await readBookmark(bookmarkId)).toEqual({
        summary: "My summary",
        summarizationStatus: after,
      });
    },
  );

  test.each([null, "", "  "])("fills a missing summary (%j)", async (empty) => {
    const bookmarkId = await createBookmark(empty);
    await runJob({ bookmarkId, type: "summarize" });

    expect(triggerSearchReindex).toHaveBeenCalledTimes(1);
    expect(await readBookmark(bookmarkId)).toEqual({
      summary: "AI summary",
      summarizationStatus: "success",
    });
  });

  test("replaces an existing summary when asked to", async () => {
    const bookmarkId = await createBookmark("Old summary", "success");
    await runJob({ bookmarkId, type: "summarize", overwriteExisting: true });

    expect(await readBookmark(bookmarkId)).toEqual({
      summary: "AI summary",
      summarizationStatus: "success",
    });
  });

  test.each([
    { before: null, overwriteExisting: undefined },
    { before: "Old summary", overwriteExisting: true },
  ])(
    "keeps a summary typed while the model runs ($before)",
    async ({ before, overwriteExisting }) => {
      const bookmarkId = await createBookmark(before);
      inferFromText.mockImplementation(async () => {
        await db
          .update(bookmarks)
          .set({ summary: "Typed meanwhile" })
          .where(eq(bookmarks.id, bookmarkId));
        return { response: "AI summary", totalTokens: 1 };
      });
      await runJob({ bookmarkId, type: "summarize", overwriteExisting });

      expect(inferFromText).toHaveBeenCalledTimes(1);
      expect(triggerSearchReindex).not.toHaveBeenCalled();
      expect(await readBookmark(bookmarkId)).toEqual({
        summary: "Typed meanwhile",
        summarizationStatus: null,
      });
    },
  );
});
