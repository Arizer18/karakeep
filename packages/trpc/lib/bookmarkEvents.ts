import { logEvent, triggerSearchReindex } from "@karakeep/shared-server";

import type { AuthedContext } from "../index";
import { WebhooksService } from "../models/webhooks.service";
import { RuleEngine } from "./ruleEngine";

/**
 * What follows from a user's edit of their own bookmark, once it's saved: rule
 * events, search reindexing and webhooks. `changes` has the flags the user set.
 */
export async function triggerBookmarkEdited(
  ctx: AuthedContext,
  bookmarkId: string,
  changes: { archived?: boolean; favourited?: boolean },
) {
  if (changes.archived !== undefined) {
    logEvent({
      "event.name": "bookmark.archive",
      "bookmark.id": bookmarkId,
      "user.id": ctx.user.id,
      "bookmark.archived": changes.archived,
    });
  }
  if (changes.favourited !== undefined) {
    logEvent({
      "event.name": "bookmark.favorite",
      "bookmark.id": bookmarkId,
      "user.id": ctx.user.id,
      "bookmark.favorited": changes.favourited,
    });
  }

  if (changes.favourited === true || changes.archived === true) {
    await RuleEngine.triggerOnEvent(
      ctx.user.id,
      bookmarkId,
      [
        ...(changes.favourited === true ? ["favourited" as const] : []),
        ...(changes.archived === true ? ["archived" as const] : []),
      ].map((t) => ({
        type: t,
      })),
      undefined,
      ctx.db,
    );
  }
  await Promise.all([
    triggerSearchReindex(bookmarkId, {
      groupId: ctx.user.id,
    }),
    new WebhooksService(ctx.db).triggerWebhook(
      bookmarkId,
      "edited",
      ctx.user.id,
      {
        groupId: ctx.user.id,
      },
    ),
  ]);
}
