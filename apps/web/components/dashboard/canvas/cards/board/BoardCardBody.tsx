"use client";

import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { LayoutDashboard } from "lucide-react";

import type { CardStyle } from "../types";
import { cardBackgroundClass, resolveCardColor } from "../cardColors";

/** A board card: icon, name and item count. Presentational only. */
export default function BoardCardBody({
  name,
  itemCount,
  style,
}: {
  name: string;
  /** Undefined while unknown. */
  itemCount?: number;
  style: CardStyle;
}) {
  const { t } = useTranslation();
  return (
    <div
      data-card-body="board"
      className={cn(
        "flex size-full flex-col items-center justify-center gap-2 p-3 text-center",
        cardBackgroundClass(resolveCardColor(style.color)),
      )}
    >
      <div className="flex size-12 items-center justify-center rounded-xl bg-black/5 dark:bg-white/10">
        <LayoutDashboard className="size-6 opacity-70" aria-hidden />
      </div>
      <div className="line-clamp-2 w-full break-words text-sm font-medium">
        {name || t("canvases.cards.untitled_board")}
      </div>
      {itemCount !== undefined && (
        <div className="text-xs opacity-60">
          {t("canvases.cards.item_count", { count: itemCount })}
        </div>
      )}
    </div>
  );
}
