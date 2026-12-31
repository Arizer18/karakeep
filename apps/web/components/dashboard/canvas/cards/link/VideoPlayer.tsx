"use client";

import { useTranslation } from "@/lib/i18n/client";
import { X } from "lucide-react";

import type { Playback } from "./playback";

const BAR_HEIGHT = 28;

/**
 * Plays a card's video, filling the card. Players keep the pointer to
 * themselves, so the bar above is what moves the card meanwhile.
 */
export default function VideoPlayer({
  playback,
  title,
  width,
  height,
  onClose,
}: {
  playback: Playback;
  title: string;
  /** The card's size. */
  width: number;
  height: number;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { size } = playback;
  return (
    <div className="flex size-full flex-col bg-black text-white">
      <div
        className="flex shrink-0 items-center gap-1 pl-3"
        style={{ height: BAR_HEIGHT }}
      >
        <span className="min-w-0 flex-1 truncate text-xs text-white/80">
          {title}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("canvases.cards.stop_video")}
          title={t("canvases.cards.stop_video")}
          className="flex h-full w-8 shrink-0 items-center justify-center text-white/80 hover:text-white"
        >
          <X className="size-4" />
        </button>
      </div>
      <div
        data-card-interactive
        className="flex min-h-0 flex-1 items-center justify-center overflow-hidden"
      >
        {playback.type === "file" ? (
          // eslint-disable-next-line jsx-a11y/media-has-caption -- captions not (yet) available
          <video
            className="size-full"
            src={playback.src}
            controls
            autoPlay
            playsInline
          />
        ) : (
          <iframe
            className="size-full shrink-0 border-0"
            style={
              size && {
                ...size,
                scale: Math.min(
                  width / size.width,
                  (height - BAR_HEIGHT) / size.height,
                ),
              }
            }
            src={playback.src}
            title={title}
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
            referrerPolicy="strict-origin-when-cross-origin"
            sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation"
          />
        )}
      </div>
    </div>
  );
}
