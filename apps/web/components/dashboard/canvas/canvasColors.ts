// Card and line colours. Stored by name, so themes can change the shades.

export const CARD_COLORS = [
  "default",
  "yellow",
  "orange",
  "red",
  "pink",
  "purple",
  "blue",
  "teal",
  "green",
  "gray",
] as const;

export type CardColor = (typeof CARD_COLORS)[number];

// Card backgrounds, light and dark.
export const cardColorClass: Record<CardColor, string> = {
  default: "bg-card",
  yellow: "bg-amber-100 dark:bg-amber-950",
  orange: "bg-orange-100 dark:bg-orange-950",
  red: "bg-red-100 dark:bg-red-950",
  pink: "bg-pink-100 dark:bg-pink-950",
  purple: "bg-violet-100 dark:bg-violet-950",
  blue: "bg-sky-100 dark:bg-sky-950",
  teal: "bg-teal-100 dark:bg-teal-950",
  green: "bg-emerald-100 dark:bg-emerald-950",
  gray: "bg-stone-200 dark:bg-stone-800",
};

// Swatches for pickers, and line strokes.
export const colorSwatch: Record<CardColor, string> = {
  default: "hsl(var(--muted-foreground))",
  yellow: "#f59e0b",
  orange: "#f97316",
  red: "#ef4444",
  pink: "#ec4899",
  purple: "#8b5cf6",
  blue: "#0ea5e9",
  teal: "#14b8a6",
  green: "#10b981",
  gray: "#78716c",
};

export const isCardColor = (c: unknown): c is CardColor =>
  typeof c === "string" && (CARD_COLORS as readonly string[]).includes(c);

/** A card's background: its colour, or its kind's default. */
export function cardBackground(kind: string, color: unknown) {
  if (isCardColor(color) && color !== "default") return cardColorClass[color];
  if (kind === "note") return cardColorClass.yellow;
  if (kind === "column") return "bg-muted/80 dark:bg-muted/60";
  return cardColorClass.default;
}
