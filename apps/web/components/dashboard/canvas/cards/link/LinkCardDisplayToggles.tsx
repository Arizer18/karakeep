"use client";

import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { AlignLeft, Globe, Heading, Image, Link2 } from "lucide-react";

import type { CardStyle } from "../types";

type Part = keyof NonNullable<CardStyle["hide"]>;

const PARTS: { part: Part; Icon: typeof Image }[] = [
  { part: "image", Icon: Image },
  { part: "title", Icon: Heading },
  { part: "description", Icon: AlignLeft },
  { part: "url", Icon: Link2 },
  { part: "source", Icon: Globe },
];

/** Show/hide toggles for a link card. Also for the frame's selection toolbar. */
export default function LinkCardDisplayToggles({
  style,
  onChange,
}: {
  style: CardStyle;
  onChange: (hide: NonNullable<CardStyle["hide"]>) => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      role="group"
      aria-label={t("canvases.cards.show_on_card")}
      className="flex items-center gap-0.5"
    >
      {PARTS.map(({ part, Icon }) => {
        const shown = !style.hide?.[part];
        const label = t(`canvases.cards.show.${part}`);
        return (
          <button
            key={part}
            type="button"
            aria-pressed={shown}
            title={label}
            aria-label={label}
            onClick={() => onChange({ ...style.hide, [part]: shown })}
            className={cn(
              "flex size-7 items-center justify-center rounded-md hover:bg-accent [@media(pointer:coarse)]:size-9",
              shown ? "bg-accent text-foreground" : "text-muted-foreground/60",
            )}
          >
            <Icon className="size-4" />
          </button>
        );
      })}
    </div>
  );
}
