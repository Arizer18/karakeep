import { and, eq, isNull } from "drizzle-orm";

import { db } from "@karakeep/db";
import { bookmarks, customPrompts, users } from "@karakeep/db/schema";
import {
  addLogFields,
  setSpanAttributes,
  triggerSearchReindex,
  ZOpenAIRequest,
} from "@karakeep/shared-server";
import serverConfig from "@karakeep/shared/config";
import { InferenceClient } from "@karakeep/shared-server/inference";
import logger from "@karakeep/shared/logger";
import { buildSummaryPrompt } from "@karakeep/shared-server/prompts";
import { DequeuedJob } from "@karakeep/shared/queueing";
import { buildSummarizationInput } from "@karakeep/shared-server/summarization";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";
import { Bookmark } from "@karakeep/trpc/models/bookmarks";

import { getBookmarkDomain } from "../../network";

async function fetchBookmarkDetailsForSummary(bookmarkId: string) {
  const bookmark = await db.query.bookmarks.findFirst({
    where: eq(bookmarks.id, bookmarkId),
    columns: { id: true, userId: true, type: true, summary: true },
    with: {
      link: {
        columns: {
          title: true,
          description: true,
          htmlContent: true,
          contentAssetId: true,
          crawlStatusCode: true,
          publisher: true,
          author: true,
          url: true,
        },
      },
      text: {
        columns: {
          text: true,
        },
      },
      asset: {
        columns: {
          content: true,
          fileName: true,
        },
      },
    },
  });

  if (!bookmark) {
    throw new Error(`Bookmark with id ${bookmarkId} not found`);
  }
  return bookmark;
}

/**
 * Whether a summarization job actually produced a summary.
 *
 * A skipped job must not be recorded as a successful summarization: that is what
 * left asset bookmarks with `summarizationStatus = 'success'` and no summary.
 */
export type SummarizationOutcome = "summarized" | "skipped";

export async function runSummarization(
  bookmarkId: string,
  job: DequeuedJob<ZOpenAIRequest>,
  inferenceClient: InferenceClient,
): Promise<SummarizationOutcome> {
  if (!serverConfig.inference.enableAutoSummarization) {
    logger.debug(
      `[inference][${job.id}] Skipping summarization job for bookmark with id "${bookmarkId}" because it's disabled in the config.`,
    );
    return "skipped";
  }
  const jobId = job.id;

  logger.info(
    `[inference][${jobId}] Starting a summary job for bookmark with id "${bookmarkId}"`,
  );

  const bookmarkData = await fetchBookmarkDetailsForSummary(bookmarkId);

  if (bookmarkData.summary?.trim() && !job.data.overwriteExisting) {
    logger.info(
      `[inference][${jobId}] Bookmark ${bookmarkId} already has a summary. Skipping summary.`,
    );
    return "skipped";
  }

  // Check user-level preference
  const userSettings = await db.query.users.findFirst({
    where: eq(users.id, bookmarkData.userId),
    columns: {
      autoSummarizationEnabled: true,
      inferredTagLang: true,
    },
  });

  setSpanAttributes({
    "user.id": bookmarkData.userId,
    "bookmark.id": bookmarkData.id,
    "inference.type": "summarization",
  });
  addLogFields<"inferenceWorker.run">({
    "user.id": bookmarkData.userId,
    "bookmark.url": bookmarkData.link?.url,
    "bookmark.domain": getBookmarkDomain(bookmarkData.link?.url),
    "bookmark.content_type": bookmarkData.type,
    "crawler.status_code": bookmarkData.link?.crawlStatusCode ?? undefined,
    "inference.model": serverConfig.inference.textModel,
  });

  if (userSettings?.autoSummarizationEnabled === false) {
    logger.debug(
      `[inference][${jobId}] Skipping summarization job for bookmark with id "${bookmarkId}" because user has disabled auto-summarization.`,
    );
    return "skipped";
  }

  // Extracting the plain text content of a link hits the asset store, so it's
  // only resolved for the bookmark type that needs it.
  const linkPlainTextContent =
    bookmarkData.type === BookmarkTypes.LINK && bookmarkData.link
      ? ((await Bookmark.getBookmarkPlainTextContent(
          bookmarkData.link,
          bookmarkData.userId,
        )) ?? "")
      : "";

  const textToSummarize = buildSummarizationInput(
    bookmarkData,
    linkPlainTextContent,
  );

  if (!textToSummarize) {
    logger.info(
      `[inference][${jobId}] No content to summarize for bookmark ${bookmarkId} (type: ${bookmarkData.type}). Skipping summary.`,
    );
    return "skipped";
  }

  const prompts = await db.query.customPrompts.findMany({
    where: and(
      eq(customPrompts.userId, bookmarkData.userId),
      eq(customPrompts.appliesTo, "summary"),
    ),
    columns: {
      text: true,
    },
  });

  addLogFields<"inferenceWorker.run">({
    "inference.prompt.custom_count": prompts.length,
  });

  const summaryPrompt = await buildSummaryPrompt(
    userSettings?.inferredTagLang ?? serverConfig.inference.inferredTagLang,
    prompts.map((p) => p.text),
    textToSummarize,
    serverConfig.inference.contextLength,
  );

  addLogFields<"inferenceWorker.run">({
    "inference.prompt.size": Buffer.byteLength(summaryPrompt, "utf8"),
  });

  const summaryResult = await inferenceClient.inferFromText(summaryPrompt, {
    schema: null, // Summaries are typically free-form text
    abortSignal: job.abortSignal,
  });

  if (!summaryResult.response) {
    throw new Error(
      `[inference][${jobId}] Failed to summarize bookmark ${bookmarkId}, empty response from inference client.`,
    );
  }

  addLogFields<"inferenceWorker.run">({
    "inference.summary.size": Buffer.byteLength(summaryResult.response, "utf8"),
    "inference.total_tokens": summaryResult.totalTokens,
  });

  logger.info(
    `[inference][${jobId}] Generated summary for bookmark "${bookmarkId}" using ${summaryResult.totalTokens} tokens.`,
  );

  // The user might have edited the summary while the model was running, so only
  // replace the one this job started from.
  const updated = await db
    .update(bookmarks)
    .set({
      summary: summaryResult.response,
      modifiedAt: new Date(),
    })
    .where(
      and(
        eq(bookmarks.id, bookmarkId),
        bookmarkData.summary === null
          ? isNull(bookmarks.summary)
          : eq(bookmarks.summary, bookmarkData.summary),
      ),
    )
    .returning({ id: bookmarks.id });
  if (updated.length === 0) {
    logger.info(
      `[inference][${jobId}] The summary of bookmark ${bookmarkId} changed while generating a new one. Keeping the current one.`,
    );
    return "skipped";
  }

  await triggerSearchReindex(bookmarkId, {
    priority: job.priority,
    groupId: bookmarkData.userId,
  });

  return "summarized";
}
