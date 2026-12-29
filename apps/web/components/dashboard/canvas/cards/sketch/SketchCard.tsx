"use client";

import { useRef } from "react";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

import type { CardBodyProps, SketchData } from "../types";
import { cardBackgroundClass, resolveCardColor } from "../cardColors";
import SketchSurface from "./SketchSurface";

export default function SketchCard({
  item,
  data,
  style,
  editing,
  readOnly,
  onChange,
  onExitEdit,
}: CardBodyProps<SketchData>) {
  const { t } = useTranslation();
  const rootRef = useRef<HTMLDivElement>(null);
  const empty = !data.strokes?.length;
  return (
    <div
      ref={rootRef}
      data-card-body="sketch"
      className={cn(
        "relative size-full overflow-hidden",
        cardBackgroundClass(resolveCardColor(style.color)),
      )}
    >
      <SketchSurface
        data={data}
        editing={editing}
        readOnly={readOnly}
        width={item.width}
        height={item.height}
        onChange={(next) => onChange({ data: next })}
        onExitEdit={onExitEdit}
        anchorRef={rootRef}
      />
      {empty && !editing && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm opacity-50">
          {t("canvases.cards.empty_sketch")}
        </div>
      )}
    </div>
  );
}
