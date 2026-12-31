import { useTranslation } from "@/lib/i18n/client";
import { TriangleAlert } from "lucide-react";

import type { ZBookmark } from "@karakeep/shared/types/bookmarks";

/**
 * What a card says about its resource: a status the user chose, and a warning if
 * it's outdated or broken. The inbox is where everything starts, archived cards
 * have a page of their own, and the card already shows what kind of thing it is.
 */
export function getCardMetadata(metadata: ZBookmark["metadata"]) {
  const status =
    metadata && metadata.status !== "inbox" && metadata.status !== "archived"
      ? metadata.status
      : null;
  const freshness =
    metadata?.freshness === "outdated" || metadata?.freshness === "broken"
      ? metadata.freshness
      : null;
  return status || freshness ? { status, freshness } : null;
}

export function ResourceMetadataBadge({ bookmark }: { bookmark: ZBookmark }) {
  const { t } = useTranslation();
  const shown = getCardMetadata(bookmark.metadata);
  if (!shown) {
    return null;
  }
  const { status, freshness } = shown;
  const freshnessLabel =
    freshness &&
    t("resource.card_freshness", {
      freshness: t(`resource.freshness.${freshness}`),
    });
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">
      {status && (
        <span
          title={t("resource.card_status", {
            status: t(`resource.status.${status}`),
          })}
        >
          {t(`resource.status.${status}`)}
        </span>
      )}
      {freshnessLabel && (
        <span
          role="img"
          aria-label={freshnessLabel}
          title={freshnessLabel}
          className="flex"
        >
          <TriangleAlert
            aria-hidden
            className="size-3.5 text-amber-700 dark:text-amber-400"
          />
        </span>
      )}
    </span>
  );
}
