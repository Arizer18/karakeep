import { beforeAll, describe, expect, it } from "vitest";

import type { SearchOptions } from "@karakeep/shared/search";
import { getInMemoryDB } from "@karakeep/db/drizzle";
import {
  bookmarkAssets,
  bookmarkLinks,
  bookmarks,
  bookmarkTags,
  bookmarkTexts,
  tagsOnBookmarks,
  users,
} from "@karakeep/db/schema";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";

import {
  DatabaseSearchIndexClient,
  MAX_FALLBACK_CANDIDATES,
  MAX_TERM_LENGTH,
  MAX_TERMS,
  parseTerms,
} from "../client";

const USER = "user1";
const OTHER_USER = "user2";

// Ordered oldest to newest.
const SEED = [
  {
    id: "link-rust",
    userId: USER,
    type: BookmarkTypes.LINK,
    link: { url: "https://example.com/rust-guide", title: "Learning Rust" },
  },
  {
    id: "text-note",
    userId: USER,
    type: BookmarkTypes.TEXT,
    title: "Grocery list",
    note: "remember the oat milk",
  },
  {
    id: "text-summary",
    userId: USER,
    type: BookmarkTypes.TEXT,
    title: "Meeting",
    summary: "Quarterly planning with Finance",
  },
  {
    id: "text-percent",
    userId: USER,
    type: BookmarkTypes.TEXT,
    title: "Growth 100% guaranteed",
  },
  {
    id: "text-underscore",
    userId: USER,
    type: BookmarkTypes.TEXT,
    title: "snake_case naming",
  },
  {
    id: "text-body",
    userId: USER,
    type: BookmarkTypes.TEXT,
    text: "Untitled thoughts about sourdough baking",
  },
  {
    id: "asset-pdf",
    userId: USER,
    type: BookmarkTypes.ASSET,
    asset: { assetType: "pdf", assetId: "asset1", fileName: "tax-return.pdf" },
  },
  {
    id: "link-described",
    userId: USER,
    type: BookmarkTypes.LINK,
    link: {
      url: "https://example.com/birds",
      title: "Birdwatching",
      description: "A field guide to warblers",
    },
  },
  {
    id: "text-tagged",
    userId: USER,
    type: BookmarkTypes.TEXT,
    title: "Weekend plans",
    tags: ["hiking", "outdoors"],
  },
  {
    id: "text-mentions-birdwatching",
    userId: USER,
    type: BookmarkTypes.TEXT,
    title: "Saturday",
    note: "birdwatching at the lake",
  },
  {
    id: "other-rust",
    userId: OTHER_USER,
    type: BookmarkTypes.TEXT,
    title: "Rust for others",
  },
] as const;

const USER_IDS_NEWEST_FIRST = SEED.filter((b) => b.userId === USER)
  .map((b) => b.id)
  .reverse();

let client: DatabaseSearchIndexClient;

beforeAll(async () => {
  const db = getInMemoryDB(true);
  await db.insert(users).values(
    [USER, OTHER_USER].map((id) => ({
      id,
      name: id,
      email: `${id}@example.com`,
    })),
  );
  for (const [i, b] of SEED.entries()) {
    await db.insert(bookmarks).values({
      id: b.id,
      userId: b.userId,
      type: b.type,
      title: "title" in b ? b.title : null,
      note: "note" in b ? b.note : null,
      summary: "summary" in b ? b.summary : null,
      createdAt: new Date(Date.UTC(2026, 0, i + 1)),
    });
    if ("link" in b) {
      await db.insert(bookmarkLinks).values({ id: b.id, ...b.link });
    }
    if ("text" in b) {
      await db.insert(bookmarkTexts).values({ id: b.id, text: b.text });
    }
    if ("asset" in b) {
      await db.insert(bookmarkAssets).values({ id: b.id, ...b.asset });
    }
    if ("tags" in b) {
      for (const name of b.tags) {
        const [tag] = await db
          .insert(bookmarkTags)
          .values({ name, userId: b.userId })
          .returning();
        await db.insert(tagsOnBookmarks).values({
          bookmarkId: b.id,
          tagId: tag!.id,
          attachedBy: "human",
        });
      }
    }
  }
  client = new DatabaseSearchIndexClient(db);
});

describe("DatabaseSearchIndexClient.search", () => {
  const cases: {
    name: string;
    options: Omit<SearchOptions, "userId">;
    expected: string[];
  }[] = [
    {
      name: "matches link title",
      options: { query: "learning" },
      expected: ["link-rust"],
    },
    {
      name: "matches URL",
      options: { query: "rust-guide" },
      expected: ["link-rust"],
    },
    {
      name: "matches bookmark title",
      options: { query: "grocery" },
      expected: ["text-note"],
    },
    {
      name: "matches note",
      options: { query: "oat" },
      expected: ["text-note"],
    },
    {
      name: "matches summary",
      options: { query: "quarterly" },
      expected: ["text-summary"],
    },
    {
      name: "matches text bookmark body",
      options: { query: "sourdough" },
      expected: ["text-body"],
    },
    {
      name: "matches asset file name",
      options: { query: "tax-return" },
      expected: ["asset-pdf"],
    },
    {
      name: "matches link description",
      options: { query: "warblers" },
      expected: ["link-described"],
    },
    {
      name: "matches tag name",
      options: { query: "hiking" },
      expected: ["text-tagged"],
    },
    {
      name: "excludes by tag name",
      options: { query: "-outdoors" },
      expected: USER_IDS_NEWEST_FIRST.filter((id) => id !== "text-tagged"),
    },
    {
      name: "matches quoted phrase",
      options: { query: '"learning rust"' },
      expected: ["link-rust"],
    },
    {
      name: "quoted phrase requires adjacent words",
      options: { query: '"rust learning"' },
      expected: [],
    },
    {
      name: "unterminated quote is a phrase to the end",
      options: { query: '"sourdough baking' },
      expected: ["text-body"],
    },
    {
      name: "excludes -term, including rows with NULL columns",
      options: { query: "-rust" },
      expected: USER_IDS_NEWEST_FIRST.filter((id) => id !== "link-rust"),
    },
    {
      name: "combines include and excluded phrase",
      options: { query: 'oat -"grocery list"' },
      expected: [],
    },
    {
      name: "is case-insensitive",
      options: { query: "FINANCE" },
      expected: ["text-summary"],
    },
    {
      name: "ANDs multiple terms across columns",
      options: { query: "grocery  milk" },
      expected: ["text-note"],
    },
    {
      name: "returns nothing when one term misses",
      options: { query: "grocery rust" },
      expected: [],
    },
    {
      name: "treats % literally",
      options: { query: "%" },
      expected: ["text-percent"],
    },
    {
      name: "treats _ literally",
      options: { query: "_" },
      expected: ["text-underscore"],
    },
    {
      name: "never returns other users' bookmarks",
      options: { query: "rust" },
      expected: ["link-rust"],
    },
    {
      name: "empty query returns everything newest first",
      options: { query: "  " },
      expected: USER_IDS_NEWEST_FIRST,
    },
    {
      name: "sorts ascending",
      options: { query: "", sort: [{ field: "createdAt", order: "asc" }] },
      expected: [...USER_IDS_NEWEST_FIRST].reverse(),
    },
    {
      name: "applies limit and offset",
      options: { query: "", limit: 2, offset: 1 },
      expected: USER_IDS_NEWEST_FIRST.slice(1, 3),
    },
    {
      name: "applies eq filter",
      options: {
        query: "",
        filter: [{ type: "eq", field: "id", value: "text-note" }],
      },
      expected: ["text-note"],
    },
    {
      name: "applies in filter",
      options: {
        query: "",
        filter: [
          { type: "in", field: "id", values: ["link-rust", "other-rust"] },
        ],
      },
      expected: ["link-rust"],
    },
    {
      name: "empty in filter matches nothing",
      options: { query: "", filter: [{ type: "in", field: "id", values: [] }] },
      expected: [],
    },
  ];

  it.each(cases)("$name", async ({ options, expected }) => {
    const res = await client.search({ userId: USER, ...options });
    expect(res.hits.map((h) => h.id)).toEqual(expected);
  });
});

describe("DatabaseSearchIndexClient relevance", () => {
  it("ranks title matches before pagination and preserves explicit date sorting", async () => {
    const options: SearchOptions = {
      userId: USER,
      query: "birdwatching",
      sort: [{ field: "createdAt", order: "desc" }],
      rankByRelevance: true,
    };
    const { hits } = await client.search(options);
    expect(hits).toEqual([
      { id: "link-described", score: 1 },
      { id: "text-mentions-birdwatching", score: 0 },
    ]);
    const first = await client.search({ ...options, limit: 1 });
    const second = await client.search({ ...options, limit: 1, offset: 1 });
    expect([...first.hits, ...second.hits]).toEqual(hits);
    const newest = await client.search({ ...options, rankByRelevance: false });
    expect(newest.hits).toEqual([...hits].reverse());
  });

  it("counts each included term found in a title", async () => {
    const res = await client.search({
      userId: USER,
      query: "learning rust -grocery",
    });
    expect(res.hits).toEqual([{ id: "link-rust", score: 2 }]);
  });

  it("scores exclusion-only queries as zero", async () => {
    const res = await client.search({ userId: USER, query: "-rust" });
    expect(res.hits.every((hit) => hit.score === 0)).toBe(true);
  });
});

describe("DatabaseSearchIndexClient fallback", () => {
  // Ordered oldest to newest.
  const LIBRARY = [
    { id: "both-old", title: "Tomato soup", note: "a slow recipe" },
    { id: "three", title: "Tomato soup recipe", note: "for winter" },
    { id: "one-word", title: "Winter tyres" },
    { id: "both-new", title: "Notes", note: "soup recipe" },
    { id: "inside-words", title: "Souped-up preciped" },
    { id: "cyrillic", title: "Рецепт супа", note: "Томаты" },
    { id: "chinese", title: "关系数据库教程" },
    { id: "foreign", title: "Tomato soup recipe", userId: OTHER_USER },
  ];
  const SENTENCE = "a tomato soup recipe from grandmother";
  let fallback: DatabaseSearchIndexClient;

  async function buildClient(
    rows: { id: string; title: string; note?: string; userId?: string }[],
  ) {
    const db = getInMemoryDB(true);
    await db.insert(users).values(
      [USER, OTHER_USER].map((id) => ({
        id,
        name: id,
        email: `${id}@example.com`,
      })),
    );
    await db.insert(bookmarks).values(
      rows.map((row, i) => ({
        userId: USER,
        type: BookmarkTypes.TEXT as const,
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
        ...row,
      })),
    );
    return new DatabaseSearchIndexClient(db);
  }

  async function searchIds(
    query: string,
    options: Partial<SearchOptions> = {},
    client = fallback,
  ) {
    const { hits } = await client.search({
      userId: USER,
      query,
      rankByRelevance: true,
      ...options,
    });
    return hits.map((hit) => hit.id);
  }

  beforeAll(async () => {
    fallback = await buildClient(LIBRARY);
  });

  it("ranks bookmarks matching several words when nothing matches all", async () => {
    expect(await searchIds(SENTENCE)).toEqual([
      "three",
      "both-old",
      "both-new",
    ]);
  });

  it("isn't used when a bookmark matches every term", async () => {
    expect(await searchIds("tomato soup winter")).toEqual(["three"]);
  });

  it("isn't used for a page past the last strict match", async () => {
    // One bookmark has all three words, others have two of them.
    const query = "tomato soup winter";
    expect(await searchIds(query, { limit: 1, offset: 0 })).toEqual(["three"]);
    expect(await searchIds(query, { limit: 1, offset: 1 })).toEqual([]);
    expect(await searchIds(`${query} grandmother`)).toContain("both-old");
  });

  it("pages through its results without repeats", async () => {
    const pages = [];
    for (let offset = 0; offset < 6; offset++) {
      pages.push(...(await searchIds(SENTENCE, { limit: 1, offset })));
    }
    expect(pages).toEqual(["three", "both-old", "both-new"]);
  });

  it("sorts the same results by date when asked to", async () => {
    expect(
      await searchIds(SENTENCE, {
        rankByRelevance: false,
        sort: [{ field: "createdAt", order: "desc" }],
      }),
    ).toEqual(["both-new", "three", "both-old"]);
    expect(
      await searchIds(SENTENCE, {
        rankByRelevance: false,
        sort: [{ field: "createdAt", order: "asc" }],
      }),
    ).toEqual(["both-old", "three", "both-new"]);
  });

  it("keeps filters, exclusions and quoted phrases", async () => {
    expect(
      await searchIds(SENTENCE, {
        filter: [{ type: "in", field: "id", values: ["both-new", "foreign"] }],
      }),
    ).toEqual(["both-new"]);
    expect(await searchIds(`${SENTENCE} -winter`)).toEqual([
      "both-old",
      "both-new",
    ]);
    expect(await searchIds(`${SENTENCE} "slow recipe"`)).toEqual(["both-old"]);
    expect(await searchIds(`${SENTENCE} "fast recipe"`)).toEqual([]);
  });

  it.each([
    ["a single unknown word", "grandmother"],
    ["one shared word", "winter holidays abroad"],
    ["no shared word", "purple elephant dancing"],
    ["shared stop words only", "what is for a the"],
  ])("finds nothing for %s", async (_name, query) => {
    expect(await searchIds(query)).toEqual([]);
  });

  it("matches tags and other fields together", async () => {
    // Title "Weekend plans", tagged "hiking" and "outdoors".
    expect(await searchIds("weekend hiking snow", {}, client)).toEqual([
      "text-tagged",
    ]);
  });

  it("works in other languages", async () => {
    expect(await searchIds("рецепт томаты бабушка")).toEqual(["cyrillic"]);
    expect(await searchIds("数据库 教程 视频")).toEqual(["chinese"]);
  });

  it("bounds what it ranks, preferring rarer matches", async () => {
    const crowded = await buildClient([
      { id: "rare", title: "Tomato soup recipe" },
      ...Array.from({ length: MAX_FALLBACK_CANDIDATES + 20 }, (_, i) => ({
        id: `common-${i}`,
        title: "soup recipe",
      })),
    ]);
    const ids = await searchIds(SENTENCE, {}, crowded);
    expect(ids).toHaveLength(MAX_FALLBACK_CANDIDATES);
    expect(ids[0]).toBe("rare");
  });
});

describe("parseTerms", () => {
  it("parses words, phrases and exclusions", () => {
    expect(parseTerms(' foo -bar "a b" -"c d" - ""')).toEqual([
      { text: "foo", exclude: false, phrase: false },
      { text: "bar", exclude: true, phrase: false },
      { text: "a b", exclude: false, phrase: true },
      { text: "c d", exclude: true, phrase: true },
      { text: "-", exclude: false, phrase: false },
    ]);
  });

  it("truncates long terms", () => {
    const [term] = parseTerms("x".repeat(MAX_TERM_LENGTH * 2));
    expect(term?.text.length).toBe(MAX_TERM_LENGTH);
  });
});

describe("DatabaseSearchIndexClient limits", () => {
  it("ignores terms beyond the limit instead of failing", async () => {
    const query = ["grocery", ...Array(MAX_TERMS * 100).fill("zzz")].join(" ");
    const res = await client.search({ userId: USER, query });
    expect(res.hits).toEqual([]);
  });

  it("serves a very long single term", async () => {
    const res = await client.search({
      userId: USER,
      query: "%".repeat(100000),
    });
    expect(res.hits).toEqual([]);
  });
});
