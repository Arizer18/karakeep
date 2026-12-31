import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useTRPC } from "../trpc";
import { scheduleInvalidateQueries } from "./query-invalidation";

type TRPCApi = ReturnType<typeof useTRPC>;

export function useUpdateBookmarkMetadata(
  opts?: Parameters<
    TRPCApi["bookmarkMetadata"]["update"]["mutationOptions"]
  >[0],
) {
  const api = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    api.bookmarkMetadata.update.mutationOptions({
      ...opts,
      onSuccess: (res, req, meta, context) => {
        scheduleInvalidateQueries(
          queryClient,
          api.bookmarks.getBookmarks.pathFilter(),
        );
        scheduleInvalidateQueries(
          queryClient,
          api.bookmarks.searchBookmarks.pathFilter(),
        );
        for (const bookmarkId of req.bookmarkIds) {
          queryClient.invalidateQueries(
            api.bookmarks.getBookmark.queryFilter({ bookmarkId }),
          );
        }
        // Smart lists can filter on metadata, which changes their counts.
        scheduleInvalidateQueries(queryClient, api.lists.stats.pathFilter());
        if (req.subject !== undefined) {
          queryClient.invalidateQueries(
            api.bookmarkMetadata.subjects.pathFilter(),
          );
        }
        return opts?.onSuccess?.(res, req, meta, context);
      },
    }),
  );
}
