// Card background colours. Stored as names so each one can have its own light
// and dark mode shade. Notes without a colour stay yellow, as they always were.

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

const BACKGROUNDS: Record<CardColor, string> = {
  default: "bg-card text-card-foreground",
  yellow: "bg-amber-100 text-stone-900 dark:bg-amber-950 dark:text-amber-50",
  orange: "bg-orange-100 text-stone-900 dark:bg-orange-950 dark:text-orange-50",
  red: "bg-red-100 text-stone-900 dark:bg-red-950 dark:text-red-50",
  pink: "bg-pink-100 text-stone-900 dark:bg-pink-950 dark:text-pink-50",
  purple: "bg-violet-100 text-stone-900 dark:bg-violet-950 dark:text-violet-50",
  blue: "bg-sky-100 text-stone-900 dark:bg-sky-950 dark:text-sky-50",
  teal: "bg-teal-100 text-stone-900 dark:bg-teal-950 dark:text-teal-50",
  green:
    "bg-emerald-100 text-stone-900 dark:bg-emerald-950 dark:text-emerald-50",
  gray: "bg-stone-200 text-stone-900 dark:bg-stone-800 dark:text-stone-50",
};

// The picker swatches: a little stronger than the backgrounds so they're easy
// to tell apart.
const SWATCHES: Record<CardColor, string> = {
  default: "bg-card",
  yellow: "bg-amber-200 dark:bg-amber-800",
  orange: "bg-orange-200 dark:bg-orange-800",
  red: "bg-red-200 dark:bg-red-800",
  pink: "bg-pink-200 dark:bg-pink-800",
  purple: "bg-violet-200 dark:bg-violet-800",
  blue: "bg-sky-200 dark:bg-sky-800",
  teal: "bg-teal-200 dark:bg-teal-800",
  green: "bg-emerald-200 dark:bg-emerald-800",
  gray: "bg-stone-300 dark:bg-stone-600",
};

export function isCardColor(value: unknown): value is CardColor {
  return (
    typeof value === "string" &&
    (CARD_COLORS as readonly string[]).includes(value)
  );
}

/** The colour a card shows: its own, or its kind's default. */
export function resolveCardColor(
  color: unknown,
  fallback: CardColor = "default",
): CardColor {
  return isCardColor(color) ? color : fallback;
}

export function cardBackgroundClass(color: CardColor) {
  return BACKGROUNDS[color];
}

export function cardSwatchClass(color: CardColor) {
  return SWATCHES[color];
}
