"use client";

import { useEffect, useRef } from "react";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { ChevronDown } from "lucide-react";

/** A column's title bar: editable title, card count, collapse toggle. */
export default function ColumnHeader({
  title,
  count,
  collapsed,
  editing,
  readOnly,
  onTitleChange,
  onToggleCollapse,
  onExitEdit,
}: {
  title: string;
  count: number;
  collapsed: boolean;
  editing: boolean;
  readOnly?: boolean;
  onTitleChange: (title: string) => void;
  onToggleCollapse: () => void;
  onExitEdit: () => void;
}) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const canEdit = editing && !readOnly;

  useEffect(() => {
    if (canEdit) inputRef.current?.select();
  }, [canEdit]);

  return (
    <div className="flex h-10 items-center gap-1 px-2">
      <button
        type="button"
        data-card-interactive
        aria-expanded={!collapsed}
        title={
          collapsed
            ? t("canvases.cards.expand_column")
            : t("canvases.cards.collapse_column")
        }
        aria-label={
          collapsed
            ? t("canvases.cards.expand_column")
            : t("canvases.cards.collapse_column")
        }
        onPointerDown={(e) => e.stopPropagation()}
        onClick={onToggleCollapse}
        className="flex size-6 shrink-0 items-center justify-center rounded hover:bg-black/10 dark:hover:bg-white/10"
      >
        <ChevronDown
          className={cn(
            "size-4 transition-transform",
            collapsed && "-rotate-90",
          )}
        />
      </button>
      {canEdit ? (
        <input
          ref={inputRef}
          // Uncontrolled while editing, so typing isn't reset by re-renders.
          defaultValue={title}
          maxLength={200}
          aria-label={t("canvases.cards.column_title")}
          placeholder={t("canvases.cards.untitled_column")}
          onPointerDown={(e) => e.stopPropagation()}
          onChange={(e) => onTitleChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === "Escape") {
              e.preventDefault();
              onExitEdit();
            }
          }}
          className="h-7 min-w-0 flex-1 rounded bg-transparent px-1 text-sm font-semibold outline-none ring-1 ring-ring/40"
        />
      ) : (
        <div className="min-w-0 flex-1 truncate px-1 text-sm font-semibold">
          {title || t("canvases.cards.untitled_column")}
        </div>
      )}
      <span className="shrink-0 text-xs tabular-nums opacity-60">{count}</span>
    </div>
  );
}
