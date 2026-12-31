import type translation from "@/lib/i18n/locales/en/translation.json";
import type { TFunction } from "i18next";
import type { LucideIcon } from "lucide-react";
import { useCallback, useMemo } from "react";
import {
  BadgeCheck,
  BookOpen,
  CircleDot,
  Globe,
  History,
  LayoutDashboard,
  Leaf,
  ListTree,
  RssIcon,
  Shapes,
  Sparkles,
  Tag as TagIcon,
} from "lucide-react";

import type { SearchSuggestion } from "@karakeep/shared-react/hooks/search-suggestions";
import type { SearchQualifier } from "@karakeep/shared/searchQueryAutocomplete";
import { useSearchSuggestions } from "@karakeep/shared-react/hooks/search-suggestions";
import { applySearchSuggestion } from "@karakeep/shared/searchQueryAutocomplete";

const MAX_DISPLAY_SUGGESTIONS = 5;

type SearchTranslationKey = `search.${keyof typeof translation.search}`;

const QUALIFIER_DESCRIPTIONS: Partial<
  Record<
    SearchQualifier,
    { description: SearchTranslationKey; negated?: SearchTranslationKey }
  >
> = {
  "is:fav": {
    description: "search.is_favorited",
    negated: "search.is_not_favorited",
  },
  "is:archived": {
    description: "search.is_archived",
    negated: "search.is_not_archived",
  },
  "is:tagged": {
    description: "search.has_any_tag",
    negated: "search.has_no_tags",
  },
  "is:inlist": {
    description: "search.is_in_any_list",
    negated: "search.is_not_in_any_list",
  },
  "is:oncanvas": {
    description: "search.is_on_any_canvas",
    negated: "search.is_not_on_any_canvas",
  },
  "has:notes": {
    description: "search.has_notes",
    negated: "search.has_no_notes",
  },
  "has:highlights": {
    description: "search.has_highlights",
    negated: "search.has_no_highlights",
  },
  "is:broken": {
    description: "search.is_broken_link",
    negated: "search.is_not_broken_link",
  },
  "url:": {
    description: "search.url_contains",
  },
  "title:": {
    description: "search.title_contains",
  },
  "list:": {
    description: "search.is_in_list",
  },
  "canvas:": {
    description: "search.is_on_canvas",
  },
  "after:": {
    description: "search.created_on_or_after",
  },
  "before:": {
    description: "search.created_on_or_before",
  },
  "feed:": {
    description: "search.is_from_feed",
  },
  "age:": {
    description: "search.created_within",
  },
  "source:": {
    description: "search.is_from_source",
  },
  "status:": {
    description: "search.status_is",
    negated: "search.status_is_not",
  },
  "type:": {
    description: "search.resource_type_is",
    negated: "search.resource_type_is_not",
  },
  "freshness:": {
    description: "search.freshness_is",
    negated: "search.freshness_is_not",
  },
  "verification:": {
    description: "search.verification_is",
    negated: "search.verification_is_not",
  },
  "subject:": {
    description: "search.subject_is",
    negated: "search.subject_is_not",
  },
  "is:reviewdue": {
    description: "search.is_review_due",
    negated: "search.is_not_review_due",
  },
};

const SUGGESTION_GROUPS: Record<
  SearchSuggestion["type"],
  { id: string; labelKey: SearchTranslationKey; Icon: LucideIcon }
> = {
  tag: { id: "tags", labelKey: "search.tags", Icon: TagIcon },
  list: { id: "lists", labelKey: "search.lists", Icon: ListTree },
  canvas: {
    id: "canvases",
    labelKey: "search.canvases",
    Icon: LayoutDashboard,
  },
  feed: { id: "feeds", labelKey: "search.feeds", Icon: RssIcon },
  source: { id: "sources", labelKey: "search.is_from_source", Icon: Globe },
  status: { id: "statuses", labelKey: "search.status", Icon: CircleDot },
  resourceType: {
    id: "resource-types",
    labelKey: "search.resource_type",
    Icon: Shapes,
  },
  freshness: { id: "freshness", labelKey: "search.freshness", Icon: Leaf },
  verification: {
    id: "verification",
    labelKey: "search.verification",
    Icon: BadgeCheck,
  },
  subject: { id: "subjects", labelKey: "search.subject", Icon: BookOpen },
  qualifier: { id: "qualifiers", labelKey: "search.filters", Icon: Sparkles },
};

export interface AutocompleteSuggestionItem {
  type: SearchSuggestion["type"];
  id: string;
  label: string;
  insertText: string;
  appendSpace: boolean;
  description?: string;
  Icon: LucideIcon;
}

export interface HistorySuggestionItem {
  type: "history";
  id: string;
  term: string;
  label: string;
  Icon: LucideIcon;
}

export type SuggestionItem = AutocompleteSuggestionItem | HistorySuggestionItem;

export interface SuggestionGroup {
  id: string;
  label: string;
  items: SuggestionItem[];
}

interface UseSearchAutocompleteParams {
  value: string;
  onValueChange: (value: string) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
  isPopoverOpen: boolean;
  setIsPopoverOpen: React.Dispatch<React.SetStateAction<boolean>>;
  t: TFunction;
  history: string[];
}

const describeSuggestion = (suggestion: SearchSuggestion, t: TFunction) => {
  if (suggestion.type !== "qualifier") {
    return undefined;
  }
  const keys = QUALIFIER_DESCRIPTIONS[suggestion.qualifier];
  return (
    keys &&
    t(
      suggestion.negated
        ? (keys.negated ?? keys.description)
        : keys.description,
    )
  );
};

const useHistorySuggestions = (
  value: string,
  history: string[],
): HistorySuggestionItem[] => {
  const historyItems = useMemo<HistorySuggestionItem[]>(() => {
    const trimmedValue = value.trim();
    const seenTerms = new Set<string>();
    const results =
      trimmedValue.length === 0
        ? history
        : history.filter((item) =>
            item.toLowerCase().includes(trimmedValue.toLowerCase()),
          );

    return results
      .filter((term) => {
        const normalizedTerm = term.trim().toLowerCase();
        if (seenTerms.has(normalizedTerm)) {
          return false;
        }

        seenTerms.add(normalizedTerm);
        return true;
      })
      .slice(0, MAX_DISPLAY_SUGGESTIONS)
      .map(
        (term) =>
          ({
            type: "history" as const,
            id: `history-${term}`,
            term,
            label: term,
            Icon: History,
          }) satisfies HistorySuggestionItem,
      );
  }, [history, value]);

  return historyItems;
};

export const useSearchAutocomplete = ({
  value,
  onValueChange,
  inputRef,
  isPopoverOpen,
  setIsPopoverOpen,
  t,
  history,
}: UseSearchAutocompleteParams) => {
  const suggestions = useSearchSuggestions(value);
  const historyItems = useHistorySuggestions(value, history);

  const suggestionGroups = useMemo<SuggestionGroup[]>(() => {
    const groups: SuggestionGroup[] = [];

    if (suggestions.length > 0) {
      const { id, labelKey, Icon } = SUGGESTION_GROUPS[suggestions[0].type];
      groups.push({
        id,
        label: t(labelKey),
        items: suggestions.map((suggestion) => ({
          type: suggestion.type,
          id: suggestion.id,
          label: suggestion.insertText,
          insertText: suggestion.insertText,
          appendSpace: suggestion.appendSpace,
          description: describeSuggestion(suggestion, t),
          Icon,
        })),
      });
    }

    if (historyItems.length > 0) {
      groups.push({
        id: "history",
        label: t("search.history"),
        items: historyItems,
      });
    }

    return groups;
  }, [suggestions, historyItems, t]);

  const hasSuggestions = suggestionGroups.length > 0;
  const isPopoverVisible = isPopoverOpen && hasSuggestions;

  const handleSuggestionSelect = useCallback(
    (item: AutocompleteSuggestionItem) => {
      const input = inputRef.current;
      const selectionStart = input?.selectionStart ?? value.length;
      const selectionEnd = input?.selectionEnd ?? selectionStart;
      const { query, cursor } = applySearchSuggestion(
        value,
        item,
        selectionStart,
        selectionEnd,
      );

      onValueChange(query);

      requestAnimationFrame(() => {
        const target = inputRef.current;
        if (!target) {
          return;
        }
        target.focus();
        target.setSelectionRange(cursor, cursor);
      });

      setIsPopoverOpen(true);
    },
    [onValueChange, value, inputRef, setIsPopoverOpen],
  );

  const handleCommandKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter") {
        const selectedItem = document.querySelector(
          '[cmdk-item][data-selected="true"]',
        );
        const isPlaceholderSelected =
          selectedItem?.getAttribute("data-value") === "-";
        if (!selectedItem || isPlaceholderSelected) {
          e.preventDefault();
          setIsPopoverOpen(false);
          inputRef.current?.blur();
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        setIsPopoverOpen(false);
        inputRef.current?.blur();
      }
    },
    [setIsPopoverOpen, inputRef],
  );

  return {
    suggestionGroups,
    hasSuggestions,
    isPopoverVisible,
    handleSuggestionSelect,
    handleCommandKeyDown,
  };
};
