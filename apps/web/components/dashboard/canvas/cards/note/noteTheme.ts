import type { EditorThemeClasses } from "lexical";

import { MarkdownEditorTheme } from "@/components/ui/markdown/theme";

// Checklist boxes are drawn with ::before so Lexical's checklist plugin (which
// toggles on clicks in the first 20px of the item) and our read-mode handler
// share one hit area.
const CHECK_ITEM =
  "relative list-none pl-6 outline-none before:absolute before:left-0 before:top-[0.2em] before:size-4 before:cursor-pointer before:rounded before:border before:border-current before:opacity-60 before:content-['']";

export const NOTE_THEME: EditorThemeClasses = {
  ...MarkdownEditorTheme,
  paragraph: "m-0",
  heading: {
    h1: "m-0 text-xl font-semibold leading-snug",
    h2: "m-0 text-lg font-semibold leading-snug",
    h3: "m-0 text-base font-semibold leading-snug",
  },
  quote:
    "m-0 border-l-2 border-black/30 dark:border-white/40 pl-3 italic opacity-80",
  list: {
    ul: "m-0 list-disc pl-5",
    ol: "m-0 list-decimal pl-5",
    checklist: "m-0 pl-0",
    listitem: "my-0",
    listitemChecked: `${CHECK_ITEM} line-through opacity-60 before:bg-current after:absolute after:left-[5px] after:top-[0.35em] after:h-2 after:w-1.5 after:rotate-45 after:border-b-2 after:border-r-2 after:border-white after:content-[''] dark:after:border-stone-900`,
    listitemUnchecked: CHECK_ITEM,
    nested: { listitem: "list-none" },
  },
  link: "text-primary underline underline-offset-2 cursor-pointer",
  text: {
    bold: "font-semibold",
    italic: "italic",
    underline: "underline",
    strikethrough: "line-through",
    underlineStrikethrough: "underline line-through",
    code: "rounded bg-black/10 px-1 font-mono text-[0.9em] dark:bg-white/10",
  },
};
