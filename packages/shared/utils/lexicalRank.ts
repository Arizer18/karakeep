/**
 * Ranks text against a natural-language query without any search index: a
 * document scores for every distinct query word it contains, rarer words
 * counting more.
 */

export interface LexicalField {
  text: string | null | undefined;
  // How much a match in this field counts, relative to the others.
  weight?: number;
}

export interface LexicalMatch {
  // Only comparable between documents ranked with the same words and rarities.
  score: number;
  // The query words that were found, in query order and as returned by
  // extractSearchWords.
  matchedWords: string[];
}

// Words that carry no meaning in an English query. Kept short on purpose:
// words of other languages are kept, and get a low rarity where they're common.
const STOP_WORDS = new Set(
  (
    "a about an and any are as at be by can do does for from how i in into is " +
    "it its me my of on or our that the their these this those to us was we " +
    "were what when where which who why will with you your"
  ).split(" "),
);

const SENTENCE_PUNCTUATION = String.raw`[\s.,;:!?¿¡()\[\]{}"'“”‘’«»…]+`;
const EDGE_PUNCTUATION = new RegExp(
  `^${SENTENCE_PUNCTUATION}|${SENTENCE_PUNCTUATION}$`,
  "gu",
);
const WORD_CHAR = /[\p{L}\p{M}\p{N}]/u;
// Scripts written without spaces, where words have no visible boundaries.
const UNSPACED_SCRIPT =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
// Shorter words have to match a whole word, so "ui" doesn't find "uint".
const MIN_PREFIX_LENGTH = 4;

/**
 * Splits a query into its distinct, lowercased, meaningful words. A plural "s"
 * is dropped ("payments" -> "payment"), as words also match longer ones.
 */
export function extractSearchWords(query: string): string[] {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .map((word) => word.replace(EDGE_PUNCTUATION, ""))
    .filter((word) => WORD_CHAR.test(word) && !STOP_WORDS.has(word))
    .map((word) =>
      word.length > MIN_PREFIX_LENGTH
        ? word.replace(/^(\p{L}+)s$/u, "$1")
        : word,
    );
  return [...new Set(words)];
}

/**
 * Whether the text has a word that is, or for longer words starts with, `word`
 * (so "browser" finds "browsers"). `word` must be lowercase.
 */
function containsWord(lowercaseText: string, word: string): boolean {
  if (UNSPACED_SCRIPT.test(word)) {
    return lowercaseText.includes(word);
  }
  for (
    let start = lowercaseText.indexOf(word);
    start !== -1;
    start = lowercaseText.indexOf(word, start + 1)
  ) {
    const end = start + word.length;
    if (
      !WORD_CHAR.test(lowercaseText.charAt(start - 1)) &&
      (word.length >= MIN_PREFIX_LENGTH ||
        !WORD_CHAR.test(lowercaseText.charAt(end)))
    ) {
      return true;
    }
  }
  return false;
}

/**
 * How much a word found in `matching` out of `total` documents tells them
 * apart (inverse document frequency). Always positive.
 */
export function wordRarity(matching: number, total: number): number {
  return Math.log(1 + (total - matching + 0.5) / (matching + 0.5));
}

/**
 * Scores one document. `words` come from `extractSearchWords`; `rarity`
 * defaults to counting every word the same.
 */
export function scoreLexicalMatch(
  words: readonly string[],
  fields: readonly LexicalField[],
  rarity: (word: string) => number = () => 1,
): LexicalMatch {
  const texts = fields.flatMap(({ text, weight = 1 }) =>
    text ? [{ text: text.toLowerCase(), weight }] : [],
  );
  const matchedWords: string[] = [];
  let score = 0;
  for (const word of words) {
    // A word counts once, in the field where it matters most.
    const weight = Math.max(
      0,
      ...texts
        .filter(({ text }) => containsWord(text, word))
        .map((field) => field.weight),
    );
    if (weight > 0) {
      matchedWords.push(word);
      score += weight * rarity(word);
    }
  }
  return { score, matchedWords };
}
