"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { SlidersHorizontal } from "lucide-react";

import { isGroupedQuery } from "../lists/smartListBuilderQuery";
import {
  clearMetadataFilters,
  hasMetadataFilters,
  MetadataFilterFields,
} from "./MetadataFilterFields";

export const SEARCH_QUERY_HELP_URL =
  "https://docs.karakeep.com/help/search-query-language";

/**
 * Filters a search by a bookmark's status, type, freshness and so on, for
 * people who don't know the search syntax. It only writes the query's terms.
 */
export function SearchFilterMenu({
  query,
  onChange,
}: {
  query: string;
  onChange: (query: string) => void;
}) {
  const { t } = useTranslation();
  const isGrouped = isGroupedQuery(query);
  const isActive = hasMetadataFilters(query);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="none"
          size="none"
          title={t("search.filter_menu")}
          aria-label={t("search.filter_menu")}
          className={cn(
            "size-7 shrink-0 rounded-md transition-colors hover:bg-background/80",
            isActive ? "bg-primary/10 text-primary" : "text-muted-foreground",
          )}
        >
          <SlidersHorizontal className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={8}
        className="grid w-80 max-w-[calc(100vw-2rem)] grid-cols-2 gap-3"
      >
        {isGrouped && (
          <p className="col-span-2 text-sm text-muted-foreground">
            {t("search.filter_menu_grouped")}
          </p>
        )}
        <MetadataFilterFields
          idPrefix="search-filter"
          query={query}
          onChange={onChange}
          disabled={isGrouped}
        />
        {isActive && !isGrouped && (
          <Button
            type="button"
            variant="outline"
            className="col-span-2"
            onClick={() => onChange(clearMetadataFilters(query))}
          >
            {t("search.clear_filters")}
          </Button>
        )}
        <Link
          href={SEARCH_QUERY_HELP_URL}
          target="_blank"
          className="col-span-2 py-2 text-center text-sm text-muted-foreground underline sm:hidden"
        >
          {t("search.query_language_help")}
        </Link>
      </PopoverContent>
    </Popover>
  );
}
