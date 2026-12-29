// Copied from https://gist.github.com/devster31/4e8c6548fd16ffb75c02e6f24e27f9b9

import type { AnyNode } from "domhandler";
import * as cheerio from "cheerio";
import { parse } from "csv-parse/sync";
import { z } from "zod";

import { BookmarkTypes } from "../types/bookmarks";
import { zExportSchema } from "./exporters";

export type ImportSource =
  | "html"
  | "pocket"
  | "matter"
  | "omnivore"
  | "karakeep"
  | "linkwarden"
  | "tab-session-manager"
  | "mymind"
  | "readwise-reader"
  | "instapaper"
  | "onetab"
  | "instagram-saved"
  | "tiktok-favorites";

export interface ParsedBookmark {
  title: string;
  content?:
    | { type: BookmarkTypes.LINK; url: string }
    | { type: BookmarkTypes.TEXT; text: string };
  tags: string[];
  addDate?: number;
  notes?: string;
  archived?: boolean;
  paths: string[][];
  // Optional list IDs from the source file (used with top-level `lists`).
  listExternalIds?: string[];
}

export interface ParsedImportList {
  externalId: string;
  name: string;
  icon?: string;
  description?: string;
  parentExternalId: string | null;
  type: "manual" | "smart";
  query?: string;
}

export interface ParsedImportFile {
  bookmarks: ParsedBookmark[];
  lists: ParsedImportList[];
  /** Entries of the export that couldn't be imported, by reason. */
  skipped?: ImportSkipCounts;
}

function parseNetscapeBookmarkFile(textContent: string): ParsedBookmark[] {
  if (!textContent.startsWith("<!DOCTYPE NETSCAPE-Bookmark-file-1>")) {
    throw Error("The uploaded html file does not seem to be a bookmark file");
  }

  const $ = cheerio.load(textContent);
  const bookmarks: ParsedBookmark[] = [];

  // Recursively traverse the bookmark hierarchy top-down
  function traverseFolder(
    element: cheerio.Cheerio<AnyNode>,
    currentPath: string[],
  ) {
    element.children().each((_index, child) => {
      const $child = $(child);

      // Check if this is a folder (DT with H3)
      const h3 = $child.children("h3").first();
      if (h3.length > 0) {
        const folderName = h3.text().trim() || "Unnamed";
        const newPath = [...currentPath, folderName];

        // Find the DL that follows this folder and recurse into it
        const dl = $child.children("dl").first();
        if (dl.length > 0) {
          traverseFolder(dl, newPath);
        }
      } else {
        // Check if this is a bookmark (DT with A)
        const anchor = $child.children("a").first();
        if (anchor.length > 0) {
          const addDate = anchor.attr("add_date");
          const tagsStr = anchor.attr("tags");
          const tags = tagsStr && tagsStr.length > 0 ? tagsStr.split(",") : [];
          const url = anchor.attr("href");

          bookmarks.push({
            title: anchor.text(),
            content: url
              ? { type: BookmarkTypes.LINK as const, url }
              : undefined,
            tags,
            addDate:
              typeof addDate === "undefined" ? undefined : parseInt(addDate),
            paths: [currentPath],
          });
        }
      }
    });
  }

  // Start traversal from the root DL element
  const rootDl = $("dl").first();
  if (rootDl.length > 0) {
    traverseFolder(rootDl, []);
  }

  return bookmarks;
}

function parsePocketBookmarkFile(textContent: string): ParsedBookmark[] {
  const records = parse(textContent, {
    columns: true,
    skip_empty_lines: true,
  }) as {
    title: string;
    url: string;
    time_added: string;
    tags: string;
    status?: string;
  }[];

  return records.map((record) => {
    return {
      title: record.title,
      content: { type: BookmarkTypes.LINK as const, url: record.url },
      tags: record.tags.length > 0 ? record.tags.split("|") : [],
      addDate: parseInt(record.time_added),
      archived: record.status === "archive",
      paths: [], // TODO
    };
  });
}

function parseMatterBookmarkFile(textContent: string): ParsedBookmark[] {
  const zMatterRecordSchema = z.object({
    Title: z.string(),
    Author: z.string(),
    Publisher: z.string(),
    URL: z.string(),
    Tags: z
      .string()
      .transform((tags) => (tags.length > 0 ? tags.split(";") : [])),
    "Word Count": z.string(),
    "In Queue": z.string().transform((inQueue) => inQueue === "False"),
    Favorited: z.string(),
    Read: z.string(),
    Highlight_Count: z.string(),
    "Last Interaction Date": z
      .string()
      .transform((date) => Date.parse(date) / 1000),
    "File Id": z.string(),
  });

  const zMatterExportSchema = z.array(zMatterRecordSchema);

  const records = parse(textContent, {
    columns: true,
    skip_empty_lines: true,
  });

  const parsed = zMatterExportSchema.safeParse(records);
  if (!parsed.success) {
    throw new Error(
      `The uploaded CSV file contains an invalid Matter bookmark file: ${parsed.error.toString()}`,
    );
  }

  return parsed.data.map((record) => {
    return {
      title: record.Title,
      content: { type: BookmarkTypes.LINK as const, url: record.URL },
      tags: record.Tags,
      addDate: record["Last Interaction Date"],
      archived: record["In Queue"],
      paths: [], // TODO
    };
  });
}

function parseKarakeepBookmarkFile(textContent: string): ParsedImportFile {
  const parsed = zExportSchema.safeParse(JSON.parse(textContent));
  if (!parsed.success) {
    throw new Error(
      `The uploaded JSON file contains an invalid bookmark file: ${parsed.error.toString()}`,
    );
  }

  const exportedLists = parsed.data.lists ?? [];
  const parsedLists: ParsedImportList[] = exportedLists.map((list) => ({
    externalId: list.id,
    name: list.name,
    icon: list.icon,
    description: list.description ?? undefined,
    parentExternalId: list.parentId,
    type: list.type,
    query: list.type === "smart" ? (list.query ?? undefined) : undefined,
  }));

  const manualListIds = new Set(
    exportedLists.filter((l) => l.type === "manual").map((l) => l.id),
  );

  const parsedBookmarks = parsed.data.bookmarks.map((bookmark) => {
    let content = undefined;
    if (bookmark.content?.type == BookmarkTypes.LINK) {
      content = {
        type: BookmarkTypes.LINK as const,
        url: bookmark.content.url,
      };
    } else if (bookmark.content?.type == BookmarkTypes.TEXT) {
      content = {
        type: BookmarkTypes.TEXT as const,
        text: bookmark.content.text,
      };
    }

    return {
      title: bookmark.title ?? "",
      content,
      tags: bookmark.tags,
      addDate: bookmark.createdAt,
      notes: bookmark.note ?? undefined,
      archived: bookmark.archived,
      paths: [],
      listExternalIds: (bookmark.lists ?? []).filter((listId) =>
        manualListIds.has(listId),
      ),
    };
  });

  return {
    bookmarks: parsedBookmarks,
    lists: parsedLists,
  };
}

function parseOmnivoreBookmarkFile(textContent: string): ParsedBookmark[] {
  const zOmnivoreExportSchema = z.array(
    z.object({
      title: z.string(),
      url: z.string(),
      labels: z.array(z.string()),
      savedAt: z.coerce.date(),
      state: z.string().optional(),
    }),
  );

  const parsed = zOmnivoreExportSchema.safeParse(JSON.parse(textContent));
  if (!parsed.success) {
    throw new Error(
      `The uploaded JSON file contains an invalid omnivore bookmark file: ${parsed.error.toString()}`,
    );
  }

  return parsed.data.map((bookmark) => {
    return {
      title: bookmark.title ?? "",
      content: { type: BookmarkTypes.LINK as const, url: bookmark.url },
      tags: bookmark.labels,
      addDate: bookmark.savedAt.getTime() / 1000,
      archived: bookmark.state === "Archived",
      paths: [],
    };
  });
}

function parseLinkwardenBookmarkFile(textContent: string): ParsedBookmark[] {
  const zLinkwardenExportSchema = z.object({
    collections: z.array(
      z.object({
        id: z.number(),
        name: z.string(),
        parentId: z.number().nullable(),
        links: z.array(
          z.object({
            name: z.string(),
            url: z.string(),
            tags: z.array(z.object({ name: z.string() })),
            createdAt: z.coerce.date(),
          }),
        ),
      }),
    ),
  });

  const parsed = zLinkwardenExportSchema.safeParse(JSON.parse(textContent));
  if (!parsed.success) {
    throw new Error(
      `The uploaded JSON file contains an invalid Linkwarden bookmark file: ${parsed.error.toString()}`,
    );
  }

  // Build a map of collection id -> collection for path resolution
  const collectionsById = new Map(
    parsed.data.collections.map((c) => [c.id, c]),
  );

  // Resolve the full path for a collection by walking up the parent chain
  function getCollectionPath(collectionId: number): string[] {
    const path: string[] = [];
    let currentId: number | null = collectionId;
    while (currentId !== null) {
      const collection = collectionsById.get(currentId);
      if (!collection) break;
      path.unshift(collection.name);
      currentId = collection.parentId;
    }
    return path;
  }

  return parsed.data.collections.flatMap((collection) => {
    const collectionPath = getCollectionPath(collection.id);
    return collection.links.map((bookmark) => ({
      title: bookmark.name ?? "",
      content: { type: BookmarkTypes.LINK as const, url: bookmark.url },
      tags: bookmark.tags.map((tag) => tag.name),
      addDate: bookmark.createdAt.getTime() / 1000,
      paths: [collectionPath],
    }));
  });
}

function parseTabSessionManagerStateFile(
  textContent: string,
): ParsedBookmark[] {
  const zTab = z.object({
    url: z.string(),
    title: z.string(),
    lastAccessed: z.number(),
  });

  const zSession = z.object({
    windows: z.record(z.string(), z.record(z.string(), zTab)),
    date: z.number(),
  });

  const zTabSessionManagerSchema = z.array(zSession);

  const parsed = zTabSessionManagerSchema.safeParse(JSON.parse(textContent));
  if (!parsed.success) {
    throw new Error(
      `The uploaded JSON file contains an invalid Tab Session Manager bookmark file: ${parsed.error.toString()}`,
    );
  }

  // Get the object in data that has the most recent `date`
  const { windows } = parsed.data.reduce((prev, curr) =>
    prev.date > curr.date ? prev : curr,
  );

  return Object.values(windows).flatMap((window) =>
    Object.values(window).map((tab) => ({
      title: tab.title,
      content: { type: BookmarkTypes.LINK as const, url: tab.url },
      tags: [],
      // Tab Session Manager stores `lastAccessed` in milliseconds.
      addDate: tab.lastAccessed / 1000,
      paths: [], // Tab Session Manager doesn't have folders
    })),
  );
}

function parseMymindBookmarkFile(textContent: string): ParsedBookmark[] {
  const zMymindRecordSchema = z.object({
    id: z.string(),
    type: z.string(),
    title: z.string(),
    url: z.string(),
    content: z.string(),
    note: z.string(),
    tags: z.string(),
    created: z.string(),
  });

  const zMymindExportSchema = z.array(zMymindRecordSchema);

  const records = parse(textContent, {
    columns: true,
    skip_empty_lines: true,
  });

  const parsed = zMymindExportSchema.safeParse(records);
  if (!parsed.success) {
    throw new Error(
      `The uploaded CSV file contains an invalid mymind bookmark file: ${parsed.error.toString()}`,
    );
  }

  return parsed.data.map((record) => {
    // Determine content type based on presence of URL and content fields
    let content: ParsedBookmark["content"];
    if (record.url && record.url.trim().length > 0) {
      content = { type: BookmarkTypes.LINK as const, url: record.url.trim() };
    } else if (record.content && record.content.trim().length > 0) {
      content = {
        type: BookmarkTypes.TEXT as const,
        text: record.content.trim(),
      };
    }

    // Parse tags from comma-separated string
    const tags =
      record.tags && record.tags.trim().length > 0
        ? record.tags.split(",").map((tag) => tag.trim())
        : [];

    // Parse created date to timestamp (in seconds)
    const addDate = record.created
      ? new Date(record.created).getTime() / 1000
      : undefined;

    return {
      title: record.title || "",
      content,
      tags,
      addDate,
      notes:
        record.note && record.note.trim().length > 0 ? record.note : undefined,
      paths: [], // mymind doesn't have folder structure
    };
  });
}

function parseInstapaperBookmarkFile(textContent: string): ParsedBookmark[] {
  const zInstapaperRecordScheme = z.object({
    URL: z.string(),
    Title: z.string(),
    Selection: z.string(),
    Folder: z.string(),
    Timestamp: z.string(),
    Tags: z.string(),
  });

  const zInstapaperExportScheme = z.array(zInstapaperRecordScheme);

  const record = parse(textContent, {
    columns: true,
    skip_empty_lines: true,
  });

  const parsed = zInstapaperExportScheme.safeParse(record);

  if (!parsed.success) {
    throw new Error(
      `CSV file contains an invalid instapaper bookmark file: ${parsed.error.toString()}`,
    );
  }

  return parsed.data.map((record): ParsedBookmark => {
    let content: ParsedBookmark["content"];
    if (record.URL && record.URL.trim().length > 0) {
      content = { type: BookmarkTypes.LINK as const, url: record.URL.trim() };
    } else if (record.Selection && record.Selection.trim().length > 0) {
      content = {
        type: BookmarkTypes.TEXT as const,
        text: record.Selection.trim(),
      };
    }

    const addDate = parseInt(record.Timestamp);

    let tags: string[] = [];
    try {
      const parsedTags = JSON.parse(record.Tags);
      if (Array.isArray(parsedTags)) {
        tags = parsedTags.map((tag) => tag.toString().trim());
      }
    } catch {
      tags = [];
    }

    let archived = false;
    const paths = [];
    if (record.Folder === "Archive") {
      archived = true;
    } else if (record.Folder === "Unread") {
      // This maps to home feed in instapaper, do nothing.
    } else {
      // Instapaper "Starred" should map to favorites in karakeep, but
      // apparently instapaper export only includes on folder per bookmark
      // so for now, we'll treat the "Starred" as a normal folder.
      paths.push([record.Folder]);
    }

    return {
      title: record.Title || "",
      content,
      addDate,
      tags,
      paths,
      archived,
    };
  });
}

function parseReadwiseReaderBookmarkFile(
  textContent: string,
): ParsedBookmark[] {
  const zReadwiseReaderRecordScheme = z.object({
    Title: z.string(),
    URL: z.string(),
    ID: z.string(),
    "Document tags": z.string(),
    "Saved date": z.string(),
    "Reading progress": z.string(),
    Location: z.string(),
    Seen: z.enum(["True", "False"]),
  });

  const zReadwiseReaderExportScheme = z.array(zReadwiseReaderRecordScheme);

  const record = parse(textContent, {
    columns: true,
    skip_empty_lines: true,
    cast: function (value, context) {
      //Replace for json parsing; original comes with \' instead of \" so it's not json parsable.
      if (context.column === "Document tags") {
        return value
          .replace(/\\'/g, "'")
          .replace(/(^|\[|,)\s*'/g, '$1"')
          .replace(/'\s*(]|,|$)/g, '"$1')
          .replace(/""/g, '"');
      }
      return value;
    },
  });

  const parsed = zReadwiseReaderExportScheme.safeParse(record);

  if (!parsed.success) {
    throw new Error(
      `CSV file contains an invalid Readwise Reader bookmark file: ${parsed.error.toString()}`,
    );
  }

  //Feed (RSS) articles are included automatically, so filter them. Only include actively added links.
  const feedFilteredArticles = parsed.data.filter(
    (record) => record.Location !== "feed",
  );
  const emptyFilteredArticles = feedFilteredArticles.filter(
    (record) => record.URL && record.URL.trim().length > 0,
  );

  return emptyFilteredArticles.map((record) => {
    let content: ParsedBookmark["content"] = {
      type: BookmarkTypes.LINK as const,
      url: record.URL.trim(),
    };

    const addDate = new Date(record["Saved date"]).getTime() / 1000;

    let tags: string[] = [];
    try {
      const documentTags = record["Document tags"];
      if (documentTags) {
        const parsedTags = JSON.parse(documentTags);
        if (Array.isArray(parsedTags)) {
          tags = parsedTags.map((tag) => tag.toString().trim());
        }
      }
    } catch {
      tags = [];
    }

    return {
      title: record.Title || "",
      content,
      addDate,
      tags,
      paths: [], // TODO
      archived: record.Location === "archive",
    };
  });
}

function parseOneTabFile(textContent: string): ParsedBookmark[] {
  const bookmarks: ParsedBookmark[] = [];

  for (const line of textContent.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    // OneTab format: "URL | Title" or just "URL"
    const pipeIndex = trimmed.indexOf(" | ");
    let url: string;
    let title: string;

    if (pipeIndex !== -1) {
      url = trimmed.substring(0, pipeIndex).trim();
      title = trimmed.substring(pipeIndex + 3).trim();
    } else {
      url = trimmed;
      title = "";
    }

    // Skip lines that don't look like URLs (group headers, timestamps, etc.)
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
      continue;
    }

    bookmarks.push({
      title,
      content: { type: BookmarkTypes.LINK as const, url },
      tags: [],
      paths: [],
    });
  }

  return bookmarks;
}

// Posts (/p/), reels (/reel/, /reels/) and IGTV videos (/tv/), with or
// without the owner's username in front, as the web app links them.
const INSTAGRAM_POST_LINK_REGEX =
  /^https?:\/\/(?:www\.|m\.)?instagram\.com\/(?:[A-Za-z0-9._]+\/)?(reels?|p|tv)\/([A-Za-z0-9_-]+)\/?/;

export type InstagramItemKind = "post" | "reel" | "video";

/** The kind of a saved Instagram item, from its URL. */
export function getInstagramItemKind(
  url: string,
): InstagramItemKind | undefined {
  const kind = url.match(INSTAGRAM_POST_LINK_REGEX)?.[1];
  if (!kind) {
    return undefined;
  }
  return kind === "p" ? "post" : kind === "tv" ? "video" : "reel";
}

function normalizeInstagramPostUrl(url: string): string | undefined {
  const match = url.match(INSTAGRAM_POST_LINK_REGEX);
  return match
    ? `https://www.instagram.com/${match[1]}/${match[2]}/`
    : undefined;
}

const INSTAGRAM_SAVED_PATH = ["Instagram Saved"];
const instagramCollectionPath = (name: string) => [
  "Instagram Collections",
  name,
];

/** Why an entry of an export wasn't imported. */
export type ImportSkipReason =
  /** A link, but not to something that can be saved as a bookmark. */
  | "unsupported_link"
  /** An entry without any link. */
  | "missing_link";

export type ImportSkipCounts = Partial<Record<ImportSkipReason, number>>;

class InstagramSavedCollector {
  bookmarks: ParsedBookmark[] = [];
  skipped: ImportSkipCounts = {};

  skip(reason: ImportSkipReason) {
    this.skipped[reason] = (this.skipped[reason] ?? 0) + 1;
  }

  /** Adds the post at `link`, or counts why it can't be added. */
  add(link: string | undefined, path: string[], timestamp?: number) {
    if (!link) {
      this.skip("missing_link");
      return;
    }
    const url = normalizeInstagramPostUrl(link);
    if (!url) {
      this.skip("unsupported_link");
      return;
    }
    this.bookmarks.push({
      title: "",
      content: { type: BookmarkTypes.LINK as const, url },
      tags: [],
      addDate: instagramTimestamp(timestamp),
      paths: [path],
    });
  }
}

// Meta exports seconds. Anything that isn't a plausible date is dropped rather
// than imported as a wrong one.
function instagramTimestamp(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return undefined;
  }
  const seconds = value > 1e11 ? value / 1000 : value;
  return seconds * 1000 > Date.now() + 24 * 60 * 60 * 1000
    ? undefined
    : seconds;
}

// Meta's JSON exports write UTF-8 bytes as if they were Latin-1 characters, so
// "é" arrives as "Ã©". Repair a string only when its characters decode cleanly
// as UTF-8 bytes.
function repairMetaText(text: string): string {
  // oxlint-disable-next-line no-control-regex
  if (!/[\u0080-\u00ff]/.test(text) || /[^\u0000-\u00ff]/.test(text)) {
    return text;
  }
  try {
    const bytes = Uint8Array.from(text, (c) => c.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return text;
  }
}

type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const asArray = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : [];

const linkOf = (field: unknown): string | undefined => {
  if (!isObject(field)) {
    return undefined;
  }
  for (const candidate of [field.href, field.value]) {
    if (typeof candidate === "string" && /^https?:\/\//.test(candidate)) {
      return candidate;
    }
  }
  return undefined;
};

/** The fields of an entry in the older format, whatever their (localized) labels. */
const legacyFields = (entry: JsonObject): JsonObject[] =>
  [
    ...(isObject(entry.string_map_data)
      ? Object.values(entry.string_map_data)
      : []),
    ...asArray(entry.string_list_data),
  ].filter(isObject);

const timestampOf = (fields: JsonObject[], preferred?: JsonObject) =>
  [preferred, ...fields].find((field) => typeof field?.timestamp === "number")
    ?.timestamp as number | undefined;

// saved_posts.json before Meta's newer format:
// {"saved_saved_media": [{"title": <owner>, "string_map_data": {"Saved on":
// {"href", "timestamp"}}}]}, or "string_list_data": [{"href", "timestamp"}].
function collectLegacySavedMedia(
  entries: unknown[],
  collector: InstagramSavedCollector,
) {
  for (const entry of entries) {
    const fields = isObject(entry) ? legacyFields(entry) : [];
    const linkField = fields.find((field) => linkOf(field));
    collector.add(
      linkField && linkOf(linkField),
      INSTAGRAM_SAVED_PATH,
      timestampOf(fields, linkField),
    );
  }
}

// saved_collections.json before Meta's newer format: a flat list in which a
// collection's header (its name, no link) comes before the posts in it
// ({"Name": {"value": <owner>, "href"}, "Added Time": {"timestamp"}}).
function collectLegacySavedCollections(
  entries: unknown[],
  collector: InstagramSavedCollector,
) {
  let collection: string | undefined;
  for (const entry of entries) {
    const fields = isObject(entry) ? legacyFields(entry) : [];
    const linkField = fields.find((field) => linkOf(field));
    if (!linkField) {
      const name = fields.find(
        (field) => typeof field.value === "string" && field.value.trim(),
      )?.value as string | undefined;
      if (name) {
        collection = repairMetaText(name.trim());
      } else {
        collector.skip("missing_link");
      }
      continue;
    }
    collector.add(
      linkOf(linkField),
      collection ? instagramCollectionPath(collection) : INSTAGRAM_SAVED_PATH,
      timestampOf(fields, linkField),
    );
  }
}

/** The first link to an Instagram post anywhere inside `node`. */
function findPostLink(node: unknown, depth = 0): string | undefined {
  if (depth > 8) {
    return undefined;
  }
  if (Array.isArray(node)) {
    for (const child of node) {
      const link = findPostLink(child, depth + 1);
      if (link) return link;
    }
    return undefined;
  }
  if (!isObject(node)) {
    return undefined;
  }
  const link = linkOf(node);
  if (link && normalizeInstagramPostUrl(link)) {
    return link;
  }
  for (const value of Object.values(node)) {
    if (typeof value === "object") {
      const found = findPostLink(value, depth + 1);
      if (found) return found;
    }
  }
  return undefined;
}

// Meta's newer format: a list of entries with "label_values". A saved post has
// its link at the top ({"label": "URL", "value", "href"}) and "timestamp" on
// the entry. A collection has its name at the top ({"label": "Name"}) and its
// posts in a group ({"title": "Media", "dict": [...]}).
function collectLabelValueEntries(
  entries: unknown[],
  collector: InstagramSavedCollector,
) {
  for (const entry of entries) {
    if (!isObject(entry)) {
      collector.skip("missing_link");
      continue;
    }
    const labelValues = asArray(entry.label_values).filter(isObject);
    // The owner of a post is a group too, but it links to a profile, so only
    // the items of a collection have post links.
    const collectionItems = labelValues
      .filter((lv) => Array.isArray(lv.dict))
      .flatMap((group) => asArray(group.dict))
      .filter((item) => findPostLink(item));
    const isCollection =
      collectionItems.length > 0 ||
      labelValues.some((lv) => lv.label === "Name");
    if (!isCollection) {
      collector.add(
        labelValues.map(linkOf).find(Boolean),
        INSTAGRAM_SAVED_PATH,
        entry.timestamp as number,
      );
      continue;
    }
    // Labels can be localized, so fall back on the first text.
    const nameField =
      labelValues.find(
        (lv) => lv.label === "Name" && typeof lv.value === "string",
      ) ??
      labelValues.find(
        (lv) => typeof lv.value === "string" && lv.value && !linkOf(lv),
      );
    const name =
      typeof nameField?.value === "string" && nameField.value.trim()
        ? repairMetaText(nameField.value.trim())
        : undefined;
    const path = name ? instagramCollectionPath(name) : INSTAGRAM_SAVED_PATH;
    for (const item of collectionItems) {
      collector.add(
        findPostLink(item),
        path,
        isObject(item) ? findTimestamp(item) : undefined,
      );
    }
  }
}

function findTimestamp(node: JsonObject, depth = 0): number | undefined {
  if (typeof node.timestamp === "number") {
    return node.timestamp;
  }
  if (depth > 4) {
    return undefined;
  }
  for (const value of Object.values(node)) {
    for (const child of Array.isArray(value) ? value : [value]) {
      if (isObject(child)) {
        const found = findTimestamp(child, depth + 1);
        if (found !== undefined) return found;
      }
    }
  }
  return undefined;
}

function parseInstagramSavedJson(
  textContent: string,
  collector: InstagramSavedCollector,
) {
  let data: unknown;
  try {
    data = JSON.parse(textContent);
  } catch {
    throw new Error("The uploaded Instagram file is not valid JSON.");
  }
  if (isObject(data) && Array.isArray(data.saved_saved_media)) {
    collectLegacySavedMedia(data.saved_saved_media, collector);
  } else if (isObject(data) && Array.isArray(data.saved_saved_collections)) {
    collectLegacySavedCollections(data.saved_saved_collections, collector);
  } else {
    // The newer format, either as the whole file or under one key.
    const entries = Array.isArray(data)
      ? data
      : isObject(data)
        ? Object.values(data).find(
            (value) =>
              Array.isArray(value) &&
              value.some((e) => isObject(e) && "label_values" in e),
          )
        : undefined;
    if (
      !Array.isArray(entries) ||
      (entries.length > 0 &&
        !entries.some((e) => isObject(e) && "label_values" in e))
    ) {
      throw new Error(
        "The uploaded JSON file isn't an Instagram saved posts or collections file.",
      );
    }
    collectLabelValueEntries(entries, collector);
  }
}

// Handles both files of Instagram's "Saved" export: saved_posts.html and
// saved_collections.html. Their labels are localized to the account's language,
// so we only rely on the links and on the structure. Titles are left blank for
// the crawler to fill in.
function parseInstagramSavedHtml(
  textContent: string,
  collector: InstagramSavedCollector,
) {
  const $ = cheerio.load(textContent);

  $("a[href]").each((_index, el) => {
    const href = $(el).attr("href");
    if (!href || !normalizeInstagramPostUrl(href)) {
      // The page also links to profiles and Instagram's own pages.
      return;
    }
    // A post is a table. In saved_collections.html, it's nested inside the
    // table of its collection, whose first row is the collection's name.
    const outerTable = $(el).parents("table").last();
    const collectionName = outerTable.is($(el).closest("table"))
      ? ""
      : outerTable.find("tr").first().children("td").eq(1).text().trim();

    collector.add(
      href,
      collectionName
        ? instagramCollectionPath(collectionName)
        : INSTAGRAM_SAVED_PATH,
    );
  });
}

/**
 * Instagram's saved posts and collections, from the JSON or the HTML version of
 * its "Download your information" export. Entries that can't be imported are
 * counted in `skipped`. Throws only for a file that isn't such an export.
 */
function parseInstagramSavedFile(textContent: string): {
  bookmarks: ParsedBookmark[];
  skipped: ImportSkipCounts;
} {
  const collector = new InstagramSavedCollector();
  const trimmed = textContent.trimStart();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    parseInstagramSavedJson(trimmed, collector);
  } else if (/<html|<table|<a\s/i.test(textContent.slice(0, 100_000))) {
    parseInstagramSavedHtml(textContent, collector);
  } else {
    throw new Error(
      "The uploaded file isn't an Instagram saved posts or collections file.",
    );
  }
  return { bookmarks: collector.bookmarks, skipped: collector.skipped };
}

const NO_INSTAGRAM_POSTS_ERROR =
  "No saved Instagram posts or reels were found. Make sure you're uploading your Instagram data export, or saved_posts and saved_collections from your_instagram_activity/saved/ in it.";

const zTikTokFavoriteVideoSchema = z.object({
  Date: z.string().optional(),
  Link: z.string(),
});

// TikTok's "Favorite Videos" export (user_data_tiktok.json, under
// "Likes and Favorites" > "Favorite Videos" > "FavoriteVideoList") is the
// user's bookmarked videos, distinct from the much larger "Like List". Some
// export versions nest it under an "Activity" wrapper, so both shapes are
// checked.
function parseTikTokFavoritesFile(textContent: string): ParsedBookmark[] {
  let data: unknown;
  try {
    data = JSON.parse(textContent);
  } catch {
    throw new Error(
      "The uploaded file is not valid JSON. Make sure you're uploading the user_data_tiktok.json file from your TikTok data export.",
    );
  }

  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    data = {};
  }
  const root = data as Record<string, unknown>;
  const likesAndFavorites =
    (root["Likes and Favorites"] as Record<string, unknown> | undefined) ??
    ((root["Activity"] as Record<string, unknown> | undefined)?.[
      "Likes and Favorites"
    ] as Record<string, unknown> | undefined);
  const favoriteVideos = (
    likesAndFavorites?.["Favorite Videos"] as
      | Record<string, unknown>
      | undefined
  )?.["FavoriteVideoList"];

  const bookmarks: ParsedBookmark[] = [];
  for (const entry of Array.isArray(favoriteVideos) ? favoriteVideos : []) {
    const fav = zTikTokFavoriteVideoSchema.safeParse(entry);
    // Skip entries without a usable link instead of failing the whole file.
    if (!fav.success || !/^https?:\/\//.test(fav.data.Link)) {
      continue;
    }
    let addDate: number | undefined;
    if (fav.data.Date) {
      // TikTok exports dates as "YYYY-MM-DD HH:mm:ss" in UTC.
      const parsedMs = Date.parse(`${fav.data.Date.replace(" ", "T")}Z`);
      if (!Number.isNaN(parsedMs)) {
        addDate = parsedMs / 1000;
      }
    }
    bookmarks.push({
      title: "",
      content: { type: BookmarkTypes.LINK as const, url: fav.data.Link },
      tags: [],
      addDate,
      paths: [["TikTok Favorites"]],
    });
  }

  if (bookmarks.length === 0) {
    throw new Error(
      "No favorited TikTok videos were found. Make sure you're uploading the user_data_tiktok.json file from a TikTok data export that includes 'Favorite Videos'.",
    );
  }

  return bookmarks;
}

function deduplicateBookmarks(bookmarks: ParsedBookmark[]): ParsedBookmark[] {
  const deduplicatedBookmarksMap = new Map<string, ParsedBookmark>();
  const textBookmarks: ParsedBookmark[] = [];

  for (const bookmark of bookmarks) {
    if (bookmark.content?.type === BookmarkTypes.LINK) {
      const url = bookmark.content.url;
      if (deduplicatedBookmarksMap.has(url)) {
        const existing = deduplicatedBookmarksMap.get(url)!;
        // Merge tags
        existing.tags = [...new Set([...existing.tags, ...bookmark.tags])];
        // Merge paths
        existing.paths = [...existing.paths, ...bookmark.paths];
        if (existing.listExternalIds || bookmark.listExternalIds) {
          existing.listExternalIds = [
            ...new Set([
              ...(existing.listExternalIds ?? []),
              ...(bookmark.listExternalIds ?? []),
            ]),
          ];
        }
        const existingDate = existing.addDate ?? Infinity;
        const newDate = bookmark.addDate ?? Infinity;
        if (newDate < existingDate) {
          existing.addDate = bookmark.addDate;
        }
        // Append notes if both exist
        if (existing.notes && bookmark.notes) {
          existing.notes = `${existing.notes}\n---\n${bookmark.notes}`;
        } else if (bookmark.notes) {
          existing.notes = bookmark.notes;
        }
        // For archived status, prefer archived if either is archived
        if (bookmark.archived === true) {
          existing.archived = true;
        }
        // Title: keep existing one for simplicity
      } else {
        deduplicatedBookmarksMap.set(url, bookmark);
      }
    } else {
      // Keep text bookmarks as they are (no URL to dedupe on)
      textBookmarks.push(bookmark);
    }
  }

  return [...deduplicatedBookmarksMap.values(), ...textBookmarks];
}

/** Parses one file, without failing when it holds no bookmarks. */
function parseOneImportFile(
  source: ImportSource,
  textContent: string,
): ParsedImportFile {
  if (source === "karakeep") {
    const parsed = parseKarakeepBookmarkFile(textContent);
    return {
      bookmarks: deduplicateBookmarks(parsed.bookmarks),
      lists: parsed.lists,
    };
  }
  if (source === "instagram-saved") {
    const { bookmarks, skipped } = parseInstagramSavedFile(textContent);
    return { bookmarks: deduplicateBookmarks(bookmarks), lists: [], skipped };
  }

  let result: ParsedBookmark[];
  switch (source) {
    case "html":
      result = parseNetscapeBookmarkFile(textContent);
      break;
    case "pocket":
      result = parsePocketBookmarkFile(textContent);
      break;
    case "matter":
      result = parseMatterBookmarkFile(textContent);
      break;
    case "omnivore":
      result = parseOmnivoreBookmarkFile(textContent);
      break;
    case "linkwarden":
      result = parseLinkwardenBookmarkFile(textContent);
      break;
    case "tab-session-manager":
      result = parseTabSessionManagerStateFile(textContent);
      break;
    case "mymind":
      result = parseMymindBookmarkFile(textContent);
      break;
    case "instapaper":
      result = parseInstapaperBookmarkFile(textContent);
      break;
    case "readwise-reader":
      result = parseReadwiseReaderBookmarkFile(textContent);
      break;
    case "onetab":
      result = parseOneTabFile(textContent);
      break;
    case "tiktok-favorites":
      result = parseTikTokFavoritesFile(textContent);
      break;
  }
  return { bookmarks: deduplicateBookmarks(result), lists: [] };
}

export function parseImportFile(
  source: ImportSource,
  textContent: string,
): ParsedImportFile {
  const parsed = parseOneImportFile(source, textContent);
  if (source === "instagram-saved" && parsed.bookmarks.length === 0) {
    throw new Error(NO_INSTAGRAM_POSTS_ERROR);
  }
  return parsed;
}

/**
 * The files of an export archive that a source reads, by their path in it.
 * Paths are matched at their end, since a repacked archive has an extra
 * folder. A source without an entry doesn't accept archives.
 */
export const IMPORT_ARCHIVE_ENTRIES: Partial<Record<ImportSource, RegExp>> = {
  "instagram-saved":
    /(?:^|\/)saved\/saved_(?:posts|collections)(?:_\d+)?\.(?:json|html)$/i,
};

export interface ImportFileInput {
  /** The file's name, or its path in an archive. */
  name: string;
  text: string;
}

export interface ParsedImportFiles extends ParsedImportFile {
  /** Files that were left out, and why. */
  ignoredFiles: { name: string; reason: string }[];
}

/**
 * For the sources whose export is split over several files, also when they
 * come out of one or more archives. A file that can't be read is left out
 * and reported, unless no file can be read.
 */
export function parseImportFiles(
  source: ImportSource,
  files: ImportFileInput[],
): ParsedImportFiles {
  const ignoredFiles: ParsedImportFiles["ignoredFiles"] = [];
  let inputs = files;
  // An export holds one format, so both mean the same saves twice. Only the
  // JSON files have the dates.
  if (
    source === "instagram-saved" &&
    files.some((f) => f.name.toLowerCase().endsWith(".json"))
  ) {
    inputs = files.filter((f) => !/\.html?$/i.test(f.name));
    for (const f of files) {
      if (!inputs.includes(f)) {
        ignoredFiles.push({ name: f.name, reason: "json_preferred" });
      }
    }
  }

  const parsed: ParsedImportFile[] = [];
  let firstError: unknown;
  for (const file of inputs) {
    try {
      parsed.push(parseOneImportFile(source, file.text));
    } catch (error) {
      firstError ??= error;
      ignoredFiles.push({ name: file.name, reason: "invalid_file" });
    }
  }
  if (parsed.length === 0) {
    throw firstError ?? new Error("No files to import");
  }

  const skipped: ImportSkipCounts = {};
  for (const p of parsed) {
    for (const [reason, count] of Object.entries(p.skipped ?? {})) {
      const key = reason as ImportSkipReason;
      skipped[key] = (skipped[key] ?? 0) + count;
    }
  }
  const bookmarks = deduplicateBookmarks(parsed.flatMap((p) => p.bookmarks));
  if (source === "instagram-saved" && bookmarks.length === 0) {
    throw new Error(NO_INSTAGRAM_POSTS_ERROR);
  }
  return {
    bookmarks,
    lists: parsed.flatMap((p) => p.lists),
    skipped,
    ignoredFiles,
  };
}
