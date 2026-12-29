"use client";

import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { Check } from "lucide-react";

import type { CardColor } from "./cardColors";
import { CARD_COLORS, cardSwatchClass } from "./cardColors";

/** A row of colour swatches. Also for the frame's selection toolbar. */
export default function CardColorPicker({
  value,
  onChange,
  className,
}: {
  value: CardColor;
  onChange: (color: CardColor) => void;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <div
      role="radiogroup"
      aria-label={t("canvases.cards.color")}
      className={cn("grid grid-cols-5 gap-1.5", className)}
    >
      {CARD_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          role="radio"
          aria-checked={value === color}
          aria-label={t(`canvases.cards.colors.${color}`)}
          title={t(`canvases.cards.colors.${color}`)}
          // Keep the focus (and the text selection) in the editor.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onChange(color)}
          className={cn(
            "flex size-7 items-center justify-center rounded-full ring-1 ring-black/15 transition-shadow hover:ring-2 hover:ring-ring dark:ring-white/20",
            cardSwatchClass(color),
            value === color && "ring-2 ring-primary dark:ring-primary",
          )}
        >
          {value === color && <Check className="size-3.5 text-foreground" />}
        </button>
      ))}
    </div>
  );
}
