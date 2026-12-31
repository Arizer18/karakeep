"use client";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { SlidersHorizontal } from "lucide-react";

import {
  ANY,
  getTermState,
  getTermValue,
  isGroupedQuery,
  METADATA_FILTERS,
} from "../lists/smartListBuilderQuery";
import { MetadataFilterFields } from "./MetadataFilterFields";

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
  const isActive =
    getTermState(query, "is:reviewdue") !== ANY ||
    Object.entries(METADATA_FILTERS).some(([prefix, values]) =>
      (values as readonly string[]).includes(getTermValue(query, prefix)),
    );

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
      </PopoverContent>
    </Popover>
  );
}
