"use client";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { useTranslation } from "@/lib/i18n/client";

const mac =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.platform);
const M = mac ? "⌘" : "Ctrl";

// [translation key, keys]
const SECTIONS = [
  [
    "canvases.shortcuts.canvas",
    [
      ["canvases.shortcuts.new_note", ["@double_click"]],
      ["canvases.shortcuts.another", [M, "Enter"]],
      ["canvases.shortcuts.pan", ["@space", "@drag"]],
      ["canvases.shortcuts.zoom", [M, "@scroll"]],
      ["canvases.shortcuts.fit", ["Z"]],
      ["canvases.shortcuts.parent", [M, "U"]],
      ["canvases.shortcuts.sheet", ["?"]],
    ],
  ],
  [
    "canvases.shortcuts.selection",
    [
      ["canvases.shortcuts.select_all", [M, "A"]],
      ["canvases.shortcuts.add_to_selection", ["Shift", "@click"]],
      ["canvases.shortcuts.deselect", ["Esc"]],
      ["canvases.shortcuts.edit", ["Enter"]],
      ["canvases.shortcuts.delete", ["Delete"]],
      ["canvases.shortcuts.nudge", ["←↑→↓"]],
      ["canvases.shortcuts.nudge_more", ["Shift", "←↑→↓"]],
      ["canvases.shortcuts.layer", [M, "Shift", "↑/↓"]],
    ],
  ],
  [
    "canvases.shortcuts.editing",
    [
      ["canvases.shortcuts.undo", [M, "Z"]],
      ["canvases.shortcuts.redo", [M, "Shift", "Z"]],
      ["canvases.shortcuts.copy", [M, "C"]],
      ["canvases.shortcuts.cut", [M, "X"]],
      ["canvases.shortcuts.paste", [M, "V"]],
      ["canvases.shortcuts.duplicate", [M, "D"]],
      ["canvases.shortcuts.alt_drag", [mac ? "⌥" : "Alt", "@drag"]],
    ],
  ],
  [
    "canvases.shortcuts.text",
    [
      ["canvases.shortcuts.bold", [M, "B"]],
      ["canvases.shortcuts.italic", [M, "I"]],
      ["canvases.shortcuts.underline", [M, "U"]],
      ["canvases.shortcuts.strike", [M, "Shift", "X"]],
      ["canvases.shortcuts.link", [M, "K"]],
      ["canvases.shortcuts.headings", [M, "Shift", "1/2"]],
      ["canvases.shortcuts.bullets", [M, "Shift", "U"]],
      ["canvases.shortcuts.numbered", [M, "Shift", "O"]],
    ],
  ],
] as const;

const WORDS = {
  "@double_click": "canvases.shortcuts.keys.double_click",
  "@drag": "canvases.shortcuts.keys.drag",
  "@click": "canvases.shortcuts.keys.click",
  "@scroll": "canvases.shortcuts.keys.scroll",
  "@space": "canvases.shortcuts.keys.space",
} as const;

export default function CanvasShortcutsSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("canvases.shortcuts.title")}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-6 sm:grid-cols-2">
          {SECTIONS.map(([title, rows]) => (
            <section key={title}>
              <h3 className="mb-2 text-sm font-semibold">{t(title)}</h3>
              <dl className="space-y-1.5 text-sm">
                {rows.map(([label, keys]) => (
                  <div
                    key={label}
                    className="flex items-center justify-between gap-3"
                  >
                    <dt className="text-muted-foreground">{t(label)}</dt>
                    <dd>
                      <KbdGroup>
                        {keys.map((k: string) => (
                          <Kbd key={k}>
                            {k in WORDS ? t(WORDS[k as keyof typeof WORDS]) : k}
                          </Kbd>
                        ))}
                      </KbdGroup>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
