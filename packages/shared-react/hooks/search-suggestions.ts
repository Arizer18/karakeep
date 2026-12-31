import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import type { SearchQualifier } from "@karakeep/shared/searchQueryAutocomplete";
import {
  formatSearchValue,
  getActiveSearchToken,
  SEARCH_QUALIFIERS,
} from "@karakeep/shared/searchQueryAutocomplete";
import {
  zFreshnessSchema,
  zResourceStatusSchema,
  zResourceTypeSchema,
  zVerificationSchema,
} from "@karakeep/shared/types/bookmarkMetadata";
import { zBookmarkSourceSchema } from "@karakeep/shared/types/bookmarks";

import { useTRPC } from "../trpc";
import { useBookmarkLists } from "./lists";
import { useTagAutocomplete } from "./tags";
import { useDebounce } from "./use-debounce";

const MAX_SUGGESTIONS = 5;

const NAME_FILTERS = [
  { type: "tag", prefix: "#" },
  { type: "list", prefix: "list:" },
  { type: "canvas", prefix: "canvas:" },
  { type: "feed", prefix: "feed:" },
  { type: "source", prefix: "source:" },
  { type: "status", prefix: "status:" },
  { type: "resourceType", prefix: "type:" },
  { type: "freshness", prefix: "freshness:" },
  { type: "verification", prefix: "verification:" },
  { type: "subject", prefix: "subject:" },
] as const;

const METADATA_VALUES = {
  status: zResourceStatusSchema.options,
  resourceType: zResourceTypeSchema.options,
  freshness: zFreshnessSchema.options,
  verification: zVerificationSchema.options,
};

export type SearchSuggestion = {
  id: string;
  insertText: string;
  appendSpace: boolean;
  negated: boolean;
} & (
  | { type: (typeof NAME_FILTERS)[number]["type"]; name: string }
  | { type: "qualifier"; qualifier: SearchQualifier }
);

/**
 * Suggests completions for the token at the end of a search query. They're all
 * of the same type.
 */
export function useSearchSuggestions(query: string): SearchSuggestion[] {
  const api = useTRPC();
  const { token } = getActiveSearchToken(query);
  const negated = token.startsWith("-");
  const word = negated ? token.slice(1) : token;
  const filter = NAME_FILTERS.find(({ prefix }) =>
    word.toLowerCase().startsWith(prefix),
  );
  const typedName = filter
    ? word.slice(filter.prefix.length).replace(/^"|"$/g, "")
    : "";

  const { data: tags } = useTagAutocomplete({
    nameContains: useDebounce(filter?.type === "tag" ? typedName : "", 200),
    select: (data) => data.tags,
    enabled: filter?.type === "tag",
  });
  const { data: lists } = useBookmarkLists(undefined, {
    enabled: filter?.type === "list",
  });
  const { data: canvases } = useQuery(
    api.canvases.list.queryOptions(undefined, {
      enabled: filter?.type === "canvas",
      // A key without the canvases scope gets a 403: don't retry it.
      retry: false,
    }),
  );
  const { data: feeds } = useQuery(
    api.feeds.list.queryOptions(undefined, {
      enabled: filter?.type === "feed",
    }),
  );
  const { data: subjects } = useQuery(
    api.bookmarkMetadata.subjects.queryOptions(undefined, {
      enabled: filter?.type === "subject",
      // Older servers don't have this: don't retry it.
      retry: false,
    }),
  );

  return useMemo(() => {
    const sign = negated ? "-" : "";

    const suggestNames = (
      items: { id: string; name: string }[],
      limit = MAX_SUGGESTIONS,
    ) => {
      const valid: SearchSuggestion[] = [];
      for (const { id, name } of items) {
        const value = formatSearchValue(name);
        if (!filter || value === null) {
          continue;
        }
        valid.push({
          type: filter.type,
          id: `${filter.type}-${id}`,
          name,
          negated,
          insertText: `${sign}${filter.prefix}${value}`,
          appendSpace: true,
        });
        // Checking a name isn't free, so don't go through all of them.
        if (valid.length === limit) {
          break;
        }
      }
      return valid;
    };
    const matchesTyped = ({ name }: { name: string }) =>
      name.toLowerCase().includes(typedName.toLowerCase());

    let suggestions: SearchSuggestion[] = [];
    switch (filter?.type) {
      case "tag":
        suggestions = suggestNames(tags ?? []);
        break;
      case "list": {
        const seenNames = new Set<string>();
        suggestions = suggestNames(
          (lists?.data ?? []).filter(matchesTyped).filter((list) => {
            const name = list.name.trim().toLowerCase();
            const isNew = !seenNames.has(name);
            seenNames.add(name);
            return isNew;
          }),
        );
        break;
      }
      case "canvas": {
        // canvas: matches every canvas with the name, ignoring case, so
        // suggest each name once.
        const seenNames = new Set<string>();
        suggestions = suggestNames(
          (canvases ?? []).filter(matchesTyped).filter((canvas) => {
            const name = canvas.name.toLowerCase();
            const isNew = !seenNames.has(name);
            seenNames.add(name);
            return isNew;
          }),
        );
        break;
      }
      case "feed":
        suggestions = suggestNames((feeds?.feeds ?? []).filter(matchesTyped));
        break;
      case "source":
        suggestions = suggestNames(
          zBookmarkSourceSchema.options
            .filter((source) => source.startsWith(typedName.toLowerCase()))
            .map((source) => ({ id: source, name: source })),
        );
        break;
      case "subject": {
        // Like canvas:, subject: ignores case.
        const seenNames = new Set<string>();
        suggestions = suggestNames(
          (subjects?.subjects ?? [])
            .map((subject) => ({ id: subject, name: subject }))
            .filter(matchesTyped)
            .filter(({ name }) => {
              const isNew = !seenNames.has(name.toLowerCase());
              seenNames.add(name.toLowerCase());
              return isNew;
            }),
        );
        break;
      }
      case "status":
      case "resourceType":
      case "freshness":
      case "verification": {
        // Short fixed lists, so show all the values there are to pick from.
        const values: readonly string[] = METADATA_VALUES[filter.type];
        suggestions = suggestNames(
          values
            .filter((value) => value.startsWith(typedName.toLowerCase()))
            .map((value) => ({ id: value, name: value })),
          values.length,
        );
        break;
      }
    }
    if (suggestions.length > 0 || word.length === 0) {
      return suggestions;
    }

    return SEARCH_QUALIFIERS.filter((qualifier) =>
      qualifier.startsWith(word.toLowerCase()),
    )
      .slice(0, MAX_SUGGESTIONS)
      .map((qualifier) => ({
        type: "qualifier",
        id: `qualifier-${qualifier}`,
        qualifier,
        negated,
        insertText: `${sign}${qualifier}`,
        appendSpace: !qualifier.endsWith(":"),
      }));
  }, [
    word,
    negated,
    filter,
    typedName,
    tags,
    lists,
    canvases,
    feeds,
    subjects,
  ]);
}
