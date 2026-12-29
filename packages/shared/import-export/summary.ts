import type {
  ImportSkipCounts,
  ImportSource,
  InstagramItemKind,
  ParsedImportFile,
} from "./parsers";
import { getInstagramItemKind } from "./parsers";

/** What an import will add, shown before anything is imported. */
export interface ImportSummary {
  total: number;
  /** For sources whose items are of several kinds. */
  kinds?: Record<InstagramItemKind, number>;
  /** The lists the bookmarks go into, as "Parent / Child". */
  lists: string[];
  /** The earliest and latest saved dates, in seconds. */
  dateRange?: { first: number; last: number };
  undated: number;
  skipped: ImportSkipCounts;
}

export function summarizeImport(
  source: ImportSource,
  parsed: ParsedImportFile,
): ImportSummary {
  const lists = new Set<string>(parsed.lists.map((list) => list.name));
  let first = Infinity;
  let last = -Infinity;
  let undated = 0;
  const kinds: Record<InstagramItemKind, number> = {
    post: 0,
    reel: 0,
    video: 0,
  };

  for (const bookmark of parsed.bookmarks) {
    for (const path of bookmark.paths) {
      if (path.length > 0) {
        lists.add(path.join(" / "));
      }
    }
    if (bookmark.addDate === undefined || Number.isNaN(bookmark.addDate)) {
      undated++;
    } else {
      first = Math.min(first, bookmark.addDate);
      last = Math.max(last, bookmark.addDate);
    }
    if (source === "instagram-saved" && bookmark.content?.type === "link") {
      const kind = getInstagramItemKind(bookmark.content.url);
      if (kind) {
        kinds[kind]++;
      }
    }
  }

  return {
    total: parsed.bookmarks.length,
    kinds: source === "instagram-saved" ? kinds : undefined,
    lists: [...lists].sort((a, b) => a.localeCompare(b)),
    dateRange: first <= last ? { first, last } : undefined,
    undated,
    skipped: parsed.skipped ?? {},
  };
}
