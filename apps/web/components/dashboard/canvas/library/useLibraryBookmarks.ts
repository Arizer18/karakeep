import { useMemo } from "react";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";

import { useTRPC } from "@karakeep/shared-react/trpc";

import type { LibraryFilters } from "./libraryQuery";
import { buildLibraryQuery, matchesClientFilter } from "./libraryQuery";

const PAGE_SIZE = 40;

/** The library's bookmarks for `filters`, one infinite query at a time. */
export function useLibraryBookmarks(filters: LibraryFilters, enabled: boolean) {
  const api = useTRPC();
  const query = buildLibraryQuery(filters);

  const listQuery = useInfiniteQuery(
    api.bookmarks.getBookmarks.infiniteQueryOptions(
      query.type === "list"
        ? { ...query.input, limit: PAGE_SIZE, useCursorV2: true }
        : { limit: PAGE_SIZE, useCursorV2: true },
      {
        enabled: enabled && query.type === "list",
        initialCursor: null,
        getNextPageParam: (lastPage) => lastPage.nextCursor,
        placeholderData: keepPreviousData,
      },
    ),
  );
  const searchQuery = useInfiniteQuery(
    api.bookmarks.searchBookmarks.infiniteQueryOptions(
      query.type === "search"
        ? { ...query.input, limit: PAGE_SIZE }
        : { text: "", limit: PAGE_SIZE },
      {
        enabled: enabled && query.type === "search",
        initialCursor: null,
        getNextPageParam: (lastPage) => lastPage.nextCursor,
        placeholderData: keepPreviousData,
      },
    ),
  );

  const active = query.type === "list" ? listQuery : searchQuery;
  const pages = active.data?.pages;
  const kind = filters.kind;
  const bookmarks = useMemo(
    () =>
      (pages ?? [])
        .flatMap((p) => p.bookmarks)
        .filter((b) => matchesClientFilter(b, { kind })),
    [pages, kind],
  );

  return {
    bookmarks,
    isPending: active.isPending,
    // Showing the previous filter's results while the new ones load.
    isRefreshing: active.isPlaceholderData && active.isFetching,
    isError: active.isError,
    refetch: active.refetch,
    hasNextPage: active.hasNextPage,
    isFetchingNextPage: active.isFetchingNextPage,
    fetchNextPage: active.fetchNextPage,
  };
}
