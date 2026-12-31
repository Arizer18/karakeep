import { useState } from "react";
import { useTranslation } from "@/lib/i18n/client";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useUpdateBookmarkMetadata } from "@karakeep/shared-react/hooks/bookmarkMetadata";
import { useTRPC } from "@karakeep/shared-react/trpc";
import type {
  ZBookmarkMetadata,
  ZUpdateBookmarkMetadataRequest,
} from "@karakeep/shared/types/bookmarkMetadata";

export type MetadataPatch = Omit<ZUpdateBookmarkMetadataRequest, "bookmarkIds">;

/**
 * What the metadata will be once the patch is saved. Going back to automatic
 * isn't in here, as only the server knows what that gives.
 */
export function applyPatch(
  metadata: ZBookmarkMetadata,
  patch: MetadataPatch,
  now = new Date(),
): ZBookmarkMetadata {
  const next = { ...metadata };
  if (patch.status) {
    next.status = patch.status;
  }
  if (patch.resourceType) {
    next.resourceType = patch.resourceType;
    next.resourceTypeSource = "user";
  }
  if (patch.freshness) {
    next.freshness = patch.freshness;
    next.freshnessSource = "user";
  }
  if (patch.subject !== undefined) {
    next.subject = patch.subject;
  }
  if (patch.application !== undefined) {
    next.application = patch.application;
  }
  if (patch.verification) {
    next.verification = patch.verification;
    next.lastVerifiedAt = patch.verification === "unverified" ? null : now;
  }
  if (patch.markReviewed) {
    next.lastReviewedAt = now;
    if (next.reviewDueAt && next.reviewDueAt <= now) {
      next.reviewDueAt = null;
    }
  }
  if (patch.reviewDueAt !== undefined) {
    next.reviewDueAt = patch.reviewDueAt;
  }
  return next;
}

/** Shows changes at once, and takes them back if they couldn't be saved. */
export function useResourceMetadata(
  bookmarkId: string,
  saved: ZBookmarkMetadata,
) {
  const { t } = useTranslation();
  const api = useTRPC();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<MetadataPatch[]>([]);
  const [status, setStatus] = useState<"idle" | "saved" | "failed">("idle");
  const { mutateAsync } = useUpdateBookmarkMetadata({
    // One at a time, so an older change never lands after a newer one
    scope: { id: `metadata-${bookmarkId}` },
  });

  // The archive button and the archived badge go by the bookmark itself
  const setArchived = (archived: boolean) =>
    queryClient.setQueriesData(
      api.bookmarks.getBookmark.queryFilter({ bookmarkId }),
      (bookmark) => bookmark && { ...bookmark, archived },
    );

  const save = async (patch: MetadataPatch) => {
    setPending((patches) => [...patches, patch]);
    if (patch.status) {
      setArchived(patch.status === "archived");
    }
    try {
      await mutateAsync({ bookmarkIds: [bookmarkId], ...patch });
      setStatus("saved");
      // The change is shown from here until the bookmark has it
      await queryClient.invalidateQueries(
        api.bookmarks.getBookmark.queryFilter({ bookmarkId }),
        { cancelRefetch: false },
      );
    } catch {
      setStatus("failed");
      if (patch.status) {
        setArchived(saved.status === "archived");
      }
      toast.error(t("resource.save_failed"), {
        // Long enough to not lose a text that was just typed
        duration: 15000,
        action: { label: t("actions.retry"), onClick: () => void save(patch) },
      });
    } finally {
      setPending((patches) => patches.filter((p) => p !== patch));
    }
  };

  return {
    metadata: pending.reduce((m, patch) => applyPatch(m, patch), saved),
    status: pending.length > 0 ? ("saving" as const) : status,
    save,
  };
}
