// What a recrawl does to the previously saved page. The crawler (everything
// that talks to the website) and the queues are mocked.
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

import type { ZCrawlLinkRequest } from "@karakeep/shared-server";
import type { Queue, RunnerFuncs } from "@karakeep/shared/queueing";
import {
  assets,
  AssetTypes,
  bookmarkLinks,
  bookmarks,
  users,
} from "@karakeep/db/schema";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";

import type { ParseSubprocessOutput } from "./utils/html/parseHtmlSubprocessIpc";
import { localCrawler } from "./crawler/localCrawler";
import { CrawlerWorker } from "./crawlerWorker";

const mocks = await vi.hoisted(async () => {
  const { getInMemoryDB } = await import("@karakeep/db/drizzle");
  return {
    db: getInMemoryDB(true),
    createRunner: vi.fn(),
    inferenceEnqueue: vi.fn(),
    silentDeleteAsset: vi.fn(),
  };
});

vi.mock("@karakeep/db", async (original) => ({
  ...(await original<typeof import("@karakeep/db")>()),
  db: mocks.db,
}));
vi.mock("@karakeep/shared-server", async (original) => ({
  ...(await original<typeof import("@karakeep/shared-server")>()),
  OpenAIQueue: { enqueue: mocks.inferenceEnqueue },
  silentDeleteAsset: mocks.silentDeleteAsset,
  triggerSearchReindex: vi.fn(),
}));
vi.mock("@karakeep/shared/queueing", async (original) => ({
  ...(await original<typeof import("@karakeep/shared/queueing")>()),
  getQueueClient: async () => ({ createRunner: mocks.createRunner }),
}));
vi.mock("./crawler/localCrawler", () => ({
  localCrawler: {
    init: vi.fn(),
    getContentTypeAndMetadata: vi.fn(),
    fetchPage: vi.fn(),
  },
}));

const db = mocks.db;
const url = "https://example.com/article";
const saved = {
  title: "Saved title",
  description: "Saved description",
  contentAssetId: "saved-content",
  readerViewStatus: "readable" as const,
};

let run: RunnerFuncs<ZCrawlLinkRequest, unknown>["run"];
beforeAll(async () => {
  await CrawlerWorker.build({
    opts: { defaultJobArgs: { numRetries: 0 }, keepFailedJobs: false },
  } as Queue<ZCrawlLinkRequest>);
  run = mocks.createRunner.mock.calls[0][1].run;
});
beforeEach(() => {
  mocks.inferenceEnqueue.mockClear();
  mocks.silentDeleteAsset.mockClear();
});

async function crawl(opts: {
  statusCode?: number;
  finalUrl?: string;
  content?: string | null;
  contentProvidedByAdapter?: boolean;
  firstCrawl?: boolean;
  withoutSavedContent?: boolean;
}) {
  const [user] = await db
    .insert(users)
    .values({ name: "Test", email: `${crypto.randomUUID()}@test.com` })
    .returning();
  const [bookmark] = await db
    .insert(bookmarks)
    .values({ userId: user.id, type: BookmarkTypes.LINK })
    .returning();
  const contentAssetId = `saved-content-${bookmark.id}`;
  const hasContent = !opts.firstCrawl && !opts.withoutSavedContent;
  await db.insert(bookmarkLinks).values({
    id: bookmark.id,
    url,
    ...(opts.firstCrawl
      ? {}
      : {
          ...saved,
          contentAssetId: hasContent ? contentAssetId : null,
          crawledAt: new Date(0),
        }),
  });
  if (hasContent) {
    await db.insert(assets).values({
      id: contentAssetId,
      assetType: AssetTypes.LINK_HTML_CONTENT,
      bookmarkId: bookmark.id,
      userId: user.id,
    });
  }

  const metadata = { title: "New title" } as ParseSubprocessOutput["metadata"];
  const content = opts.content === undefined ? "<p>New text</p>" : opts.content;
  vi.mocked(localCrawler.getContentTypeAndMetadata).mockResolvedValue({
    contentType: "text/html",
    metadata: Promise.resolve(metadata),
  });
  vi.mocked(localCrawler.fetchPage).mockResolvedValue({
    htmlContent: "<html></html>",
    statusCode: opts.statusCode ?? 200,
    url: opts.finalUrl ?? url,
    screenshot: undefined,
    pdf: undefined,
    parsed: Promise.resolve({
      metadata,
      readableContent: content === null ? null : { content },
      contentProvidedByAdapter: opts.contentProvidedByAdapter ?? false,
      readerViewAssessment: null,
    } as unknown as ParseSubprocessOutput),
  });
  await run({
    id: "job",
    data: { bookmarkId: bookmark.id },
    priority: 0,
    runNumber: 0,
    abortSignal: new AbortController().signal,
  });

  const link = await db.query.bookmarkLinks.findFirst({
    where: eq(bookmarkLinks.id, bookmark.id),
  });
  const savedAsset = await db.query.assets.findFirst({
    where: eq(assets.id, contentAssetId),
  });
  return { link: link!, contentAssetId, savedAsset };
}

describe("recrawling a saved page", () => {
  test.each([
    ["404", { statusCode: 404 }],
    ["410", { statusCode: 410 }],
    ["401", { statusCode: 401 }],
    ["a redirect to the homepage", { finalUrl: "https://example.com/" }],
    ["a page without readable content", { content: null }],
  ])("keeps the saved page on %s", async (_, page) => {
    const { link, contentAssetId, savedAsset } = await crawl(page);
    expect(link).toMatchObject({
      ...saved,
      contentAssetId,
      htmlContent: null,
      crawlStatusCode: "statusCode" in page ? page.statusCode : 200,
    });
    expect(link.crawledAt!.getTime()).toBeGreaterThan(0);
    expect(savedAsset).toBeDefined();
    expect(mocks.silentDeleteAsset).not.toHaveBeenCalledWith(
      expect.anything(),
      contentAssetId,
    );
    expect(mocks.inferenceEnqueue).not.toHaveBeenCalled();
  });

  test.each([
    ["the page has new content", {}],
    [
      "a site adapter provides the content of an error page",
      { statusCode: 404, contentProvidedByAdapter: true },
    ],
  ])("replaces the saved page when %s", async (_, page) => {
    const { link, savedAsset } = await crawl(page);
    expect(link).toMatchObject({
      title: "New title",
      htmlContent: "<p>New text</p>",
      contentAssetId: null,
    });
    expect(savedAsset).toBeUndefined();
    expect(mocks.inferenceEnqueue).toHaveBeenCalled();
  });

  test("updates the metadata of a page that never had readable content", async () => {
    const { link } = await crawl({ content: null, withoutSavedContent: true });
    expect(link.title).toBe("New title");
  });
});

test("the first crawl of a page that returns a 404 stores what it finds", async () => {
  const { link } = await crawl({ statusCode: 404, firstCrawl: true });
  expect(link).toMatchObject({
    title: "New title",
    htmlContent: "<p>New text</p>",
    crawlStatusCode: 404,
  });
  expect(mocks.inferenceEnqueue).toHaveBeenCalled();
});
