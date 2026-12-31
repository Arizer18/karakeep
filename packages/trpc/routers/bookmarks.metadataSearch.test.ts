import { beforeEach, describe, expect, test, vi } from "vitest";

import { bookmarkMetadata } from "@karakeep/db/schema";
import serverConfig from "@karakeep/shared/config";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";
import type { FilterQuery } from "@karakeep/shared/search";

import type { APICallerType, CustomTestContext } from "../testUtils";
import { defaultBeforeEach } from "../testUtils";

const mocks = vi.hoisted(() => ({
  search: vi.fn(),
  vectorSearch: vi.fn(),
}));

vi.mock("@karakeep/shared-server/inference", () => ({
  EmbeddingClientFactory: {
    build: () => ({
      generateEmbeddingFromText: async () => ({ embeddings: [[0.1]] }),
    }),
  },
}));

vi.mock("@karakeep/shared/search", async (original) => ({
  ...(await original<typeof import("@karakeep/shared/search")>()),
  getSearchClient: async () => ({ search: mocks.search }),
}));

vi.mock("@karakeep/shared/vectorStore", async (original) => ({
  ...(await original<typeof import("@karakeep/shared/vectorStore")>()),
  getVectorStoreClient: async () => ({ search: mocks.vectorSearch }),
}));

// An index that matches any text and only applies the filter, as every search
// backend has to.
function searchIndex({ filter }: { filter: FilterQuery[] }) {
  const hits = filter.flatMap((f) =>
    f.type === "in" ? f.values.map((id) => ({ id, score: 1 })) : [],
  );
  return Promise.resolve({ hits, totalHits: hits.length, processingTimeMs: 1 });
}

beforeEach<CustomTestContext>(async (context) => {
  await defaultBeforeEach(true)(context);
  mocks.search.mockReset().mockImplementation(searchIndex);
  mocks.vectorSearch.mockReset().mockImplementation(searchIndex);
});

const createText = async (api: APICallerType, text: string) =>
  (await api.bookmarks.createBookmark({ type: BookmarkTypes.TEXT, text })).id;

describe("metadata filters", () => {
  // The owner shares a list holding one bookmark of each user. Only the
  // owner's bookmark has metadata.
  async function setup({ apiCallers, db }: CustomTestContext) {
    const [ownerApi, viewerApi] = apiCallers;
    const owner = await ownerApi.users.whoami();
    const viewer = await viewerApi.users.whoami();
    const list = await ownerApi.lists.create({
      name: "Shared",
      icon: "📚",
      type: "manual",
    });
    const { invitationId } = await ownerApi.lists.addCollaborator({
      listId: list.id,
      email: viewer.email!,
      role: "editor",
    });
    await viewerApi.lists.acceptInvitation({ invitationId });

    const ownerBookmark = await createText(ownerApi, "owner's");
    const viewerBookmark = await createText(viewerApi, "viewer's");
    await ownerApi.lists.addToList({
      listId: list.id,
      bookmarkId: ownerBookmark,
    });
    await viewerApi.lists.addToList({
      listId: list.id,
      bookmarkId: viewerBookmark,
    });
    await db.insert(bookmarkMetadata).values({
      bookmarkId: ownerBookmark,
      userId: owner.id,
      status: "try",
      resourceType: "article",
      freshness: "outdated",
      verification: "verified",
      subject: "Secret",
      reviewDueAt: new Date("2020-01-01"),
    });
    return { ownerApi, viewerApi, list, ownerBookmark, viewerBookmark };
  }

  const OWNER_TERMS = [
    "status:try",
    "type:article",
    "freshness:outdated",
    "verification:verified",
    "subject:secret",
    "is:reviewdue",
  ];

  test<CustomTestContext>("never reveal the owner's metadata in a shared list", async (ctx) => {
    const { ownerApi, viewerApi, list, ownerBookmark, viewerBookmark } =
      await setup(ctx);
    const scope = { type: "list" as const, id: list.id };
    const search = async (api: APICallerType, text: string, scoped = true) =>
      (
        await api.bookmarks.searchBookmarks({
          text,
          ...(scoped ? { scope } : {}),
        })
      ).bookmarks.map((b) => b.id);

    for (const term of OWNER_TERMS) {
      expect(await search(ownerApi, term)).toEqual([ownerBookmark]);

      // Neither the term nor its negation says anything about the owner's
      // bookmark: search only covers the viewer's own.
      for (const scoped of [true, false]) {
        expect(await search(viewerApi, term, scoped)).toEqual([]);
        expect(await search(viewerApi, `-${term}`, scoped)).toEqual([
          viewerBookmark,
        ]);
      }

      const preview = await viewerApi.lists.previewSmartQuery({ query: term });
      expect(preview).toEqual({ count: 0, sample: [] });
    }
  });

  test<CustomTestContext>("never reveal the owner's metadata through the viewer's smart lists", async (ctx) => {
    const { viewerApi, viewerBookmark } = await setup(ctx);
    for (const term of OWNER_TERMS) {
      for (const [query, expected] of [
        [term, []],
        [`-${term}`, [viewerBookmark]],
      ] as const) {
        const smart = await viewerApi.lists.create({
          name: query,
          icon: "🔎",
          type: "smart",
          query,
        });
        const { bookmarks } = await viewerApi.bookmarks.getBookmarks({
          listId: smart.id,
        });
        expect(bookmarks.map((b) => b.id)).toEqual(expected);
        const { stats } = await viewerApi.lists.stats();
        expect(stats.get(smart.id)).toBe(expected.length);
      }
    }
  });

  test<CustomTestContext>("apply to keyword, semantic and hybrid search with text", async (ctx) => {
    const { ownerApi, ownerBookmark } = await setup(ctx);
    await createText(ownerApi, "without metadata");
    const { semanticSearch } = serverConfig.experimentalFeatures;
    const { enableAutoIndexing } = serverConfig.embedding;
    serverConfig.experimentalFeatures.semanticSearch = true;
    serverConfig.embedding.enableAutoIndexing = true;
    try {
      for (const searchMode of ["fts", "semantic", "hybrid"] as const) {
        const { bookmarks } = await ownerApi.bookmarks.searchBookmarks({
          text: "some words status:try",
          searchMode,
        });
        expect(bookmarks.map((b) => b.id)).toEqual([ownerBookmark]);
      }
      const filter = [{ type: "in", field: "id", values: [ownerBookmark] }];
      expect(mocks.search).toHaveBeenCalledTimes(2);
      expect(mocks.vectorSearch).toHaveBeenCalledTimes(2);
      for (const [request] of [
        ...mocks.search.mock.calls,
        ...mocks.vectorSearch.mock.calls,
      ]) {
        expect(request.filter).toEqual(filter);
      }
    } finally {
      serverConfig.experimentalFeatures.semanticSearch = semanticSearch;
      serverConfig.embedding.enableAutoIndexing = enableAutoIndexing;
    }
  });
});
