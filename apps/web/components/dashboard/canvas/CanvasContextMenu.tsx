"use client";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTranslation } from "@/lib/i18n/client";

import type { CanvasItem } from "./canvasTypes";
import { CARD_COLORS, colorSwatch } from "./canvasColors";
import { boardCanvasId } from "./canvasTypes";

export type CanvasCommand =
  | "edit"
  | "copy"
  | "cut"
  | "paste"
  | "duplicate"
  | "delete"
  | "front"
  | "forward"
  | "backward"
  | "back"
  | "lock"
  | "group"
  | "ungroup"
  | "open"
  | "download"
  | "new_note"
  | "select_all"
  | "fit"
  | "straighten"
  | "shortcuts"
  | { color: string };

const mod =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)
    ? "⌘"
    : "Ctrl+";

/**
 * The right-click menu for a card, the selection or the empty canvas,
 * opened at the pointer. (A dropdown anchored to an invisible point, which
 * needs no extra dependency.)
 */
export default function CanvasContextMenu({
  at,
  selection,
  canPaste,
  downloadable,
  onClose,
  onCommand,
}: {
  at: { x: number; y: number } | null;
  selection: CanvasItem[];
  canPaste: boolean;
  downloadable: boolean;
  onClose: () => void;
  onCommand: (command: CanvasCommand) => void;
}) {
  const { t } = useTranslation();
  const run = (command: CanvasCommand) => () => onCommand(command);
  const single = selection.length === 1 ? selection[0] : undefined;
  const locked =
    selection.length > 0 && selection.every((i) => i.style?.locked);
  const lines = selection.every((i) => i.kind === "connector");
  const inColumn = selection.some((i) => i.parentItemId);
  const openable =
    single && (single.kind === "bookmark" || !!boardCanvasId(single));

  return (
    <DropdownMenu
      open={!!at}
      onOpenChange={(open) => !open && onClose()}
      modal={false}
    >
      <DropdownMenuTrigger asChild>
        <span
          aria-hidden
          className="pointer-events-none fixed size-px"
          style={{ left: at?.x ?? 0, top: at?.y ?? 0 }}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56" data-canvas-ui>
        {selection.length === 0 ? (
          <>
            <DropdownMenuItem onSelect={run("new_note")}>
              {t("canvases.tools.note")}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!canPaste} onSelect={run("paste")}>
              {t("canvases.actions.paste")}
              <DropdownMenuShortcut>{mod}V</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={run("select_all")}>
              {t("canvases.actions.select_all")}
              <DropdownMenuShortcut>{mod}A</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={run("fit")}>
              {t("canvases.fit_to_content")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={run("shortcuts")}>
              {t("canvases.shortcuts.title")}
              <DropdownMenuShortcut>?</DropdownMenuShortcut>
            </DropdownMenuItem>
          </>
        ) : (
          <>
            {openable && (
              <DropdownMenuItem onSelect={run("open")}>
                {t("canvases.open_reference")}
              </DropdownMenuItem>
            )}
            {single &&
              single.kind !== "bookmark" &&
              single.kind !== "board" && (
                <DropdownMenuItem onSelect={run("edit")}>
                  {single.kind === "connector"
                    ? t("canvases.actions.edit_label")
                    : t("actions.edit")}
                  <DropdownMenuShortcut>↵</DropdownMenuShortcut>
                </DropdownMenuItem>
              )}
            {downloadable && (
              <DropdownMenuItem onSelect={run("download")}>
                {t("canvases.actions.download")}
              </DropdownMenuItem>
            )}
            {single?.kind === "connector" && single.data?.curve ? (
              <DropdownMenuItem onSelect={run("straighten")}>
                {t("canvases.actions.straighten")}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={run("cut")}>
              {t("canvases.actions.cut")}
              <DropdownMenuShortcut>{mod}X</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={run("copy")}>
              {t("canvases.actions.copy")}
              <DropdownMenuShortcut>{mod}C</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!canPaste} onSelect={run("paste")}>
              {t("canvases.actions.paste")}
              <DropdownMenuShortcut>{mod}V</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={run("duplicate")}>
              {t("canvases.actions.duplicate")}
              <DropdownMenuShortcut>{mod}D</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                {t("canvases.actions.color")}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="grid grid-cols-5 gap-1 p-2">
                {CARD_COLORS.map((c) => (
                  <DropdownMenuItem
                    key={c}
                    className="size-7 justify-center rounded-full p-0"
                    title={t(`canvases.colors.${c}`)}
                    aria-label={t(`canvases.colors.${c}`)}
                    onSelect={run({ color: c })}
                  >
                    <span
                      className="size-5 rounded-full ring-1 ring-black/10 dark:ring-white/20"
                      style={{
                        background:
                          c === "default" ? "hsl(var(--card))" : colorSwatch[c],
                      }}
                    />
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            {!lines && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  {t("canvases.actions.arrange")}
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuItem onSelect={run("front")}>
                    {t("canvases.actions.bring_to_front")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={run("forward")}>
                    {t("canvases.actions.bring_forward")}
                    <DropdownMenuShortcut>{mod}⇧↑</DropdownMenuShortcut>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={run("backward")}>
                    {t("canvases.actions.send_backward")}
                    <DropdownMenuShortcut>{mod}⇧↓</DropdownMenuShortcut>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={run("back")}>
                    {t("canvases.actions.send_to_back")}
                  </DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
            <DropdownMenuItem onSelect={run("lock")}>
              {locked
                ? t("canvases.actions.unlock")
                : t("canvases.actions.lock")}
            </DropdownMenuItem>
            {!lines && !inColumn && (
              <DropdownMenuItem onSelect={run("group")}>
                {t("canvases.actions.group_into_column")}
              </DropdownMenuItem>
            )}
            {inColumn && (
              <DropdownMenuItem onSelect={run("ungroup")}>
                {t("canvases.actions.take_out_of_column")}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onSelect={run("delete")}
            >
              {t("actions.delete")}
              <DropdownMenuShortcut>⌫</DropdownMenuShortcut>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
