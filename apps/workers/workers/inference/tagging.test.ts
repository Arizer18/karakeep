import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import type { ZOpenAIRequest } from "@karakeep/shared-server";
import type { InferenceClient } from "@karakeep/shared-server/inference";
import type { DequeuedJob } from "@karakeep/shared/queueing";
import {
  assets,
  AssetTypes,
  bookmarkLinks,
  bookmarks,
  bookmarkTags,
  tagsOnBookmarks,
  users,
} from "@karakeep/db/schema";
import serverConfig from "@karakeep/shared/config";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";

import { runTagging } from "./tagging";

const mocks = await vi.hoisted(async () => {
  const { getInMemoryDB } = await import("@karakeep/db/drizzle");
  return {
    db: getInMemoryDB(true),
    readAsset: vi.fn(),
  };
});

vi.mock("@karakeep/db", async (original) => ({
  ...(await original<typeof import("@karakeep/db")>()),
  db: mocks.db,
}));

vi.mock("@karakeep/shared-server", async (original) => ({
  ...(await original<typeof import("@karakeep/shared-server")>()),
  readAsset: mocks.readAsset,
  triggerSearchReindex: vi.fn(),
}));

vi.mock("@karakeep/shared/vectorStore", () => ({
  getVectorStoreClient: vi.fn(async () => null),
}));

vi.mock("@karakeep/trpc/lib/ruleEngine", () => ({
  RuleEngine: { triggerOnEvent: vi.fn() },
}));

vi.mock("@karakeep/trpc/models/webhooks.service", () => ({
  WebhooksService: class {
    triggerWebhook = vi.fn();
  },
}));

const db = mocks.db;

const IMAGE_BYTES = Buffer.from("fake-image-bytes");

function buildInferenceClient() {
  const response = { response: '{"tags":["moodboard"]}', totalTokens: 10 };
  return {
    inferFromText: vi.fn<InferenceClient["inferFromText"]>(
      async () => response,
    ),
    inferFromImage: vi.fn<InferenceClient["inferFromImage"]>(
      async () => response,
    ),
    generateEmbeddingFromText:
      vi.fn<InferenceClient["generateEmbeddingFromText"]>(),
  } satisfies InferenceClient;
}

function buildJob(bookmarkId: string): DequeuedJob<ZOpenAIRequest> {
  return {
    id: "job",
    data: { bookmarkId, type: "tag" },
    priority: 0,
    runNumber: 0,
    abortSignal: new AbortController().signal,
  };
}

async function createLink(
  opts: { htmlContent?: string; description?: string } = {},
) {
  const [user] = await db
    .insert(users)
    .values({ name: "Test", email: `${crypto.randomUUID()}@test.com` })
    .returning();
  const [bookmark] = await db
    .insert(bookmarks)
    .values({ userId: user.id, type: BookmarkTypes.LINK })
    .returning();
  await db.insert(bookmarkLinks).values({
    id: bookmark.id,
    url: "https://www.pinterest.com/pin/123",
    title: "A pin",
    description: opts.description ?? "Brutalist poster",
    htmlContent: opts.htmlContent ?? "<p>Poster design</p>",
  });
  return { userId: user.id, bookmarkId: bookmark.id };
}

async function addAsset(
  userId: string,
  bookmarkId: string,
  assetType: AssetTypes,
  contentType = "image/webp",
  size = IMAGE_BYTES.length,
) {
  const id = crypto.randomUUID();
  await db
    .insert(assets)
    .values({ id, userId, bookmarkId, assetType, contentType, size });
  return id;
}

async function aiTagNames(bookmarkId: string) {
  const rows = await db
    .select({ name: bookmarkTags.name })
    .from(tagsOnBookmarks)
    .innerJoin(bookmarkTags, eq(bookmarkTags.id, tagsOnBookmarks.tagId))
    .where(eq(tagsOnBookmarks.bookmarkId, bookmarkId));
  return rows.map((r) => r.name);
}

describe("runTagging for links", () => {
  const originalFlag = serverConfig.inference.tagLinkImages;

  beforeEach(() => {
    mocks.readAsset.mockReset();
    mocks.readAsset.mockImplementation(async () => ({
      asset: IMAGE_BYTES,
      metadata: { contentType: "image/webp", fileName: null },
    }));
  });

  afterEach(() => {
    serverConfig.inference.tagLinkImages = originalFlag;
  });

  test("defaults to off", () => {
    expect(originalFlag).toBe(false);
  });

  test("flag off: tags from text only, even with a banner image", async () => {
    serverConfig.inference.tagLinkImages = false;
    const { userId, bookmarkId } = await createLink();
    await addAsset(userId, bookmarkId, AssetTypes.LINK_BANNER_IMAGE);
    const client = buildInferenceClient();

    await runTagging(bookmarkId, buildJob(bookmarkId), client);

    expect(client.inferFromImage).not.toHaveBeenCalled();
    expect(client.inferFromText).toHaveBeenCalledTimes(1);
    expect(mocks.readAsset).not.toHaveBeenCalled();
    expect(await aiTagNames(bookmarkId)).toEqual(["moodboard"]);
  });

  test("flag on: sends the banner image with the page text", async () => {
    serverConfig.inference.tagLinkImages = true;
    const { userId, bookmarkId } = await createLink();
    await addAsset(userId, bookmarkId, AssetTypes.LINK_SCREENSHOT, "image/png");
    const bannerId = await addAsset(
      userId,
      bookmarkId,
      AssetTypes.LINK_BANNER_IMAGE,
    );
    const client = buildInferenceClient();

    await runTagging(bookmarkId, buildJob(bookmarkId), client);

    expect(client.inferFromText).not.toHaveBeenCalled();
    expect(client.inferFromImage).toHaveBeenCalledTimes(1);
    expect(mocks.readAsset).toHaveBeenCalledWith({
      userId,
      assetId: bannerId,
    });
    const [prompt, contentType, image] = client.inferFromImage.mock.calls[0];
    expect(contentType).toBe("image/webp");
    expect(image).toBe(IMAGE_BYTES.toString("base64"));
    expect(prompt).toContain("Analyze the attached image");
    expect(prompt).toContain("URL: https://www.pinterest.com/pin/123");
    expect(prompt).toContain("Description: Brutalist poster");
    expect(prompt).toContain("Content: Poster design");
    expect(await aiTagNames(bookmarkId)).toEqual(["moodboard"]);
  });

  test("flag on: falls back to the screenshot without a banner", async () => {
    serverConfig.inference.tagLinkImages = true;
    const { userId, bookmarkId } = await createLink();
    const screenshotId = await addAsset(
      userId,
      bookmarkId,
      AssetTypes.LINK_SCREENSHOT,
      "image/png",
    );
    mocks.readAsset.mockImplementation(async () => ({
      asset: IMAGE_BYTES,
      metadata: { contentType: "image/png", fileName: null },
    }));
    const client = buildInferenceClient();

    await runTagging(bookmarkId, buildJob(bookmarkId), client);

    expect(mocks.readAsset).toHaveBeenCalledWith({
      userId,
      assetId: screenshotId,
    });
    expect(client.inferFromImage).toHaveBeenCalledTimes(1);
    expect(client.inferFromImage.mock.calls[0][1]).toBe("image/png");
  });

  test("flag on: tags an image-only link that has no text", async () => {
    serverConfig.inference.tagLinkImages = true;
    const { userId, bookmarkId } = await createLink({
      htmlContent: "",
      description: "",
    });
    await addAsset(userId, bookmarkId, AssetTypes.LINK_BANNER_IMAGE);
    const client = buildInferenceClient();

    await runTagging(bookmarkId, buildJob(bookmarkId), client);

    expect(client.inferFromImage).toHaveBeenCalledTimes(1);
    expect(await aiTagNames(bookmarkId)).toEqual(["moodboard"]);
  });

  test("flag on, no image: uses the text path", async () => {
    serverConfig.inference.tagLinkImages = true;
    const { bookmarkId } = await createLink();
    const client = buildInferenceClient();

    await runTagging(bookmarkId, buildJob(bookmarkId), client);

    expect(mocks.readAsset).not.toHaveBeenCalled();
    expect(client.inferFromImage).not.toHaveBeenCalled();
    expect(client.inferFromText).toHaveBeenCalledTimes(1);
  });

  test("flag on, unsupported or oversized images: uses the text path", async () => {
    serverConfig.inference.tagLinkImages = true;
    const { userId, bookmarkId } = await createLink();
    await addAsset(
      userId,
      bookmarkId,
      AssetTypes.LINK_BANNER_IMAGE,
      "image/gif",
    );
    await addAsset(
      userId,
      bookmarkId,
      AssetTypes.LINK_SCREENSHOT,
      "image/png",
      6 * 1024 * 1024,
    );
    const client = buildInferenceClient();

    await runTagging(bookmarkId, buildJob(bookmarkId), client);

    expect(mocks.readAsset).not.toHaveBeenCalled();
    expect(client.inferFromImage).not.toHaveBeenCalled();
    expect(client.inferFromText).toHaveBeenCalledTimes(1);
  });

  test("flag on, image read fails: uses the text path", async () => {
    serverConfig.inference.tagLinkImages = true;
    const { userId, bookmarkId } = await createLink();
    await addAsset(userId, bookmarkId, AssetTypes.LINK_BANNER_IMAGE);
    mocks.readAsset.mockRejectedValue(new Error("ENOENT"));
    const client = buildInferenceClient();

    await runTagging(bookmarkId, buildJob(bookmarkId), client);

    expect(mocks.readAsset).toHaveBeenCalledTimes(1);
    expect(client.inferFromImage).not.toHaveBeenCalled();
    expect(client.inferFromText).toHaveBeenCalledTimes(1);
    expect(await aiTagNames(bookmarkId)).toEqual(["moodboard"]);
  });

  test("flag on, user disabled auto-tagging: does nothing", async () => {
    serverConfig.inference.tagLinkImages = true;
    const { userId, bookmarkId } = await createLink();
    await db
      .update(users)
      .set({ autoTaggingEnabled: false })
      .where(eq(users.id, userId));
    await addAsset(userId, bookmarkId, AssetTypes.LINK_BANNER_IMAGE);
    const client = buildInferenceClient();

    await runTagging(bookmarkId, buildJob(bookmarkId), client);

    expect(mocks.readAsset).not.toHaveBeenCalled();
    expect(client.inferFromImage).not.toHaveBeenCalled();
    expect(client.inferFromText).not.toHaveBeenCalled();
  });
});
