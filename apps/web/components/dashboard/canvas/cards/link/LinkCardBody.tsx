"use client";

import type { ZBookmark } from "@karakeep/shared/types/bookmarks";
import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { ImageOff, Play } from "lucide-react";

import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";

import type { CardBodyProps, CardStyle, LinkCardData } from "../types";
import { getBookmarkPreview } from "../../bookmarkPreview";
import { useFloatingPosition } from "../useFloatingPosition";
import LinkCardDisplayToggles from "./LinkCardDisplayToggles";
import PlatformIcon from "./PlatformIcon";
import { detectPlatform, displayUrl, isVideoUrl } from "./platform";
import { getPlayback } from "./playback";
import VideoPlayer from "./VideoPlayer";

export interface LinkCardBodyProps extends CardBodyProps<LinkCardData> {
  /** Undefined while loading. */
  bookmark: ZBookmark | null | undefined;
  /** The bookmark was deleted or can't be read. */
  bookmarkMissing?: boolean;
}

export interface LinkCardModel {
  title: string;
  description: string | null;
  imageUrl: string | null;
  sourceUrl: string | null;
  url: string;
  sourceLabel: string | null;
  platform: ReturnType<typeof detectPlatform>;
  isVideo: boolean;
  playback: ReturnType<typeof getPlayback>;
  text: string | null;
}

export function linkCardModel(bookmark: ZBookmark): LinkCardModel {
  const preview = getBookmarkPreview(bookmark);
  const content = bookmark.content;
  const link = content.type === BookmarkTypes.LINK ? content : null;
  const platform = detectPlatform(preview.sourceUrl);
  return {
    title: preview.title,
    description: link?.description?.trim() || null,
    imageUrl: preview.imageUrl,
    sourceUrl: preview.sourceUrl,
    url: displayUrl(preview.sourceUrl),
    sourceLabel: link?.publisher?.trim() || preview.subtitle,
    platform,
    isVideo: !!link?.videoAssetId || isVideoUrl(preview.sourceUrl),
    playback: getPlayback(bookmark),
    text: preview.text,
  };
}

function isHidden(
  style: CardStyle,
  part: keyof NonNullable<CardStyle["hide"]>,
) {
  return !!style.hide?.[part];
}

export default function LinkCardBody({
  item,
  style,
  editing,
  readOnly,
  onChange,
  bookmark,
  bookmarkMissing,
}: LinkCardBodyProps) {
  const { t } = useTranslation();
  const rootRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const model = useMemo(
    () => (bookmark ? linkCardModel(bookmark) : null),
    [bookmark],
  );
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const showToggles = editing && !readOnly;
  const pos = useFloatingPosition(showToggles ? rootRef : undefined, barRef);

  if (!model) {
    return (
      <div
        ref={rootRef}
        data-card-body="link"
        className="flex size-full flex-col bg-card text-card-foreground"
      >
        {bookmarkMissing ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-center text-sm text-muted-foreground">
            <ImageOff className="size-5" />
            {t("canvases.cards.reference_unavailable")}
          </div>
        ) : (
          <>
            <div className="min-h-0 flex-1 animate-pulse bg-muted" />
            <div className="space-y-2 p-3">
              <div className="h-3 w-3/4 animate-pulse rounded bg-muted" />
              <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
            </div>
          </>
        )}
      </div>
    );
  }

  if (playing && model.playback) {
    return (
      <VideoPlayer
        playback={model.playback}
        title={model.title}
        width={item.width}
        height={item.height}
        onClose={() => setPlaying(false)}
      />
    );
  }

  const imageFailed = !!model.imageUrl && failedImage === model.imageUrl;
  const showImage = !isHidden(style, "image");
  const showTitle = !isHidden(style, "title") && !!model.title;
  const showDescription =
    !isHidden(style, "description") && !!model.description;
  const showUrl = !isHidden(style, "url") && !!model.url;
  const showSource = !isHidden(style, "source");
  const platformLabel = t(`canvases.cards.platforms.${model.platform}`);
  const hasText = showTitle || showDescription || showUrl || showSource;

  return (
    <div
      ref={rootRef}
      data-card-body="link"
      className="flex size-full flex-col bg-card text-card-foreground"
    >
      {showImage && (
        <div className="relative min-h-0 flex-1 overflow-hidden bg-muted">
          {model.imageUrl && !imageFailed ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className="size-full object-cover"
              src={model.imageUrl}
              alt=""
              draggable={false}
              loading="lazy"
              onError={() => setFailedImage(model.imageUrl)}
            />
          ) : model.text ? (
            <p className="line-clamp-[12] whitespace-pre-line p-4 text-sm text-muted-foreground">
              {model.text}
            </p>
          ) : (
            <div className="flex size-full min-h-16 items-center justify-center text-muted-foreground/60">
              <PlatformIcon platform={model.platform} className="size-8" />
            </div>
          )}
          {model.playback && (
            <button
              type="button"
              onClick={() => setPlaying(true)}
              aria-label={t("canvases.cards.play_video")}
              title={t("canvases.cards.play_video")}
              className="absolute left-1/2 top-1/2 flex size-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur hover:bg-black/80"
            >
              <Play className="ml-0.5 size-5 fill-current" />
            </button>
          )}
          {model.isVideo && !model.playback && (
            <div
              className="absolute bottom-2 left-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur"
              aria-label={t("canvases.cards.video")}
            >
              <Play className="size-3 fill-current" />
              {t("canvases.cards.video")}
            </div>
          )}
        </div>
      )}
      {hasText && (
        <div
          className={cn(
            "shrink-0 space-y-0.5 px-3 py-2",
            !showImage && "flex-1 overflow-hidden",
          )}
        >
          {showTitle && (
            <div className="line-clamp-2 text-sm font-medium leading-snug">
              {model.title}
            </div>
          )}
          {showDescription && (
            <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">
              {model.description}
            </p>
          )}
          {showUrl && (
            <div className="truncate text-xs text-muted-foreground/80">
              {model.url}
            </div>
          )}
          {showSource && (
            <div
              className="flex items-center gap-1.5 pt-0.5 text-xs text-muted-foreground"
              title={platformLabel}
            >
              <PlatformIcon platform={model.platform} />
              <span className="truncate">
                {model.platform === "web"
                  ? (model.sourceLabel ?? platformLabel)
                  : platformLabel}
              </span>
            </div>
          )}
        </div>
      )}
      {showToggles &&
        createPortal(
          <div
            ref={barRef}
            data-card-interactive
            onPointerDown={(e) => e.stopPropagation()}
            className={cn(
              "fixed z-50 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg",
              !pos && "invisible",
            )}
            style={pos ? { top: pos.top, left: pos.left } : undefined}
          >
            <LinkCardDisplayToggles
              style={style}
              onChange={(hide) => onChange({ style: { hide } })}
            />
          </div>,
          document.body,
        )}
    </div>
  );
}
