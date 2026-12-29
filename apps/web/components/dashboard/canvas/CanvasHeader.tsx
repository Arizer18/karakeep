"use client";

import { Fragment } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import {
  ChevronRight,
  Copy,
  Keyboard,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";

import type { SaveStatus } from "./useCanvasDocument";

/**
 * The canvas switcher (top-level canvases), breadcrumbs into nested boards
 * (drop targets for moving cards up), the canvas menu and the save status.
 */
export default function CanvasHeader({
  roots,
  rootId,
  crumbs,
  boardId,
  switching,
  dropCrumbId,
  status,
  statusLabel,
  resolving,
  onSelect,
  onRename,
  onDuplicate,
  onDelete,
  onCreate,
  onRetry,
  onResolve,
  onShortcuts,
}: {
  roots: { id: string; name: string }[];
  rootId: string;
  /** Nested boards below the top-level canvas, down to the open one. */
  crumbs: { id: string; name: string }[];
  boardId: string;
  switching: boolean;
  dropCrumbId: string | null;
  status: SaveStatus;
  statusLabel: string;
  resolving: boolean;
  onSelect: (id: string) => void;
  onRename: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onCreate: () => void;
  onRetry: () => void;
  onResolve: (action: "reload" | "keepMine") => void;
  onShortcuts: () => void;
}) {
  const { t } = useTranslation();
  return (
    <header className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-2">
      <nav
        aria-label={t("canvases.breadcrumbs")}
        className="flex min-w-0 items-center gap-0.5"
      >
        <div
          data-breadcrumb-id={crumbs.length ? rootId : undefined}
          className={cn(
            "rounded-md motion-safe:transition-colors",
            dropCrumbId === rootId && "bg-primary/15 ring-2 ring-primary",
          )}
        >
          {crumbs.length ? (
            // Inside a nested board the top-level canvas is a way back up.
            <button
              type="button"
              disabled={switching}
              onClick={() => onSelect(rootId)}
              className="h-9 max-w-[12rem] truncate rounded-md px-2 text-lg font-semibold hover:bg-accent sm:max-w-[16rem]"
            >
              {roots.find((b) => b.id === rootId)?.name}
            </button>
          ) : (
            <Select
              value={rootId}
              onValueChange={onSelect}
              disabled={switching}
            >
              <SelectTrigger
                aria-label={t("canvases.canvas")}
                className="h-9 w-auto min-w-0 max-w-[12rem] border-none bg-transparent px-2 text-lg font-semibold shadow-none hover:bg-accent focus:ring-0 sm:max-w-[16rem]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {roots.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <Fragment key={c.id}>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              <button
                type="button"
                data-breadcrumb-id={last ? undefined : c.id}
                aria-current={last ? "page" : undefined}
                disabled={switching || last}
                onClick={() => onSelect(c.id)}
                className={cn(
                  "max-w-[10rem] truncate rounded-md px-2 py-1 text-sm motion-safe:transition-colors sm:max-w-[14rem]",
                  last
                    ? "font-semibold text-foreground"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground",
                  dropCrumbId === c.id && "bg-primary/15 ring-2 ring-primary",
                )}
              >
                {c.name}
              </button>
            </Fragment>
          );
        })}
      </nav>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label={t("actions.more_options")}
            disabled={!boardId}
          >
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={onRename}>
            <Pencil className="mr-2 size-4" />
            {t("actions.rename")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onDuplicate}>
            <Copy className="mr-2 size-4" />
            {t("canvases.duplicate_canvas")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onShortcuts}>
            <Keyboard className="mr-2 size-4" />
            {t("canvases.shortcuts.title")}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="text-destructive focus:text-destructive"
            onSelect={onDelete}
          >
            <Trash2 className="mr-2 size-4" />
            {t("actions.delete")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <span
        className={
          status === "error" || status === "conflict"
            ? "text-xs text-destructive"
            : "text-xs text-muted-foreground"
        }
        aria-live="polite"
      >
        {statusLabel}
      </span>
      {status === "error" && (
        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs"
          onClick={onRetry}
        >
          {t("canvases.retry_save")}
        </Button>
      )}
      {status === "conflict" && (
        <>
          <Button
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs"
            disabled={resolving}
            onClick={() => onResolve("reload")}
          >
            {t("canvases.reload")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            disabled={resolving}
            onClick={() => onResolve("keepMine")}
          >
            {t("canvases.keep_mine")}
          </Button>
        </>
      )}
      <Button
        variant="outline"
        size="sm"
        className="ml-auto"
        onClick={onCreate}
      >
        <Plus className="size-4 sm:mr-1" />
        <span className="hidden sm:inline">{t("canvases.new_canvas")}</span>
      </Button>
    </header>
  );
}
