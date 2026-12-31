import { describe, expect, it } from "vitest";

import {
  extractSearchWords,
  scoreLexicalMatch,
  wordRarity,
} from "./lexicalRank";

const matchedWords = (query: string, text: string) =>
  scoreLexicalMatch(extractSearchWords(query), [{ text }]).matchedWords;

describe("extractSearchWords", () => {
  it("drops stop words, punctuation, plurals and repeats", () => {
    expect(
      extractSearchWords("How do I take payments (online)? Payment, API!"),
    ).toEqual(["take", "payment", "online", "api"]);
  });

  it("keeps symbols inside and at the end of words", () => {
    expect(extractSearchWords("c++ rust-guide node.js.")).toEqual([
      "c++",
      "rust-guide",
      "node.js",
    ]);
  });

  it("keeps words of other languages", () => {
    expect(extractSearchWords("Рецепт борща с мясом")).toEqual([
      "рецепт",
      "борща",
      "с",
      "мясом",
    ]);
    expect(extractSearchWords("数据库 教程")).toEqual(["数据库", "教程"]);
  });

  it("returns nothing for a query without meaningful words", () => {
    expect(extractSearchWords("what is the - ?")).toEqual([]);
  });
});

describe("scoreLexicalMatch", () => {
  it.each([
    ["whole words", "design tool", "A Design tool", ["design", "tool"]],
    ["longer words", "browser", "All browsers", ["browser"]],
    ["singulars for plurals", "deploys", "Deploy it", ["deploy"]],
    ["not the inside of a word", "port", "Support", []],
    ["not the start for short words", "ui", "uint", []],
    ["a later whole word", "ui", "build a UI", ["ui"]],
    ["words with symbols", "c++", "Modern C++ guide", ["c++"]],
    ["unspaced scripts anywhere", "数据库 教程", "关系数据库", ["数据库"]],
  ])("matches %s", (_name, query, text, expected) => {
    expect(matchedWords(query, text)).toEqual(expected);
  });

  it("counts a word once, in its heaviest field, times its rarity", () => {
    const match = scoreLexicalMatch(
      ["rust", "guide"],
      [
        { text: "rust rust guide" },
        { text: "Rust", weight: 2 },
        { text: null, weight: 9 },
      ],
      (word) => (word === "rust" ? 3 : 1),
    );
    expect(match).toEqual({ score: 7, matchedWords: ["rust", "guide"] });
  });

  it("scores zero without a match or without fields", () => {
    const nothing = { score: 0, matchedWords: [] };
    expect(scoreLexicalMatch(["rust"], [{ text: "go" }])).toEqual(nothing);
    expect(scoreLexicalMatch(["rust"], [])).toEqual(nothing);
  });
});

describe("wordRarity", () => {
  it("is higher for rarer words and stays positive", () => {
    expect(wordRarity(1, 100)).toBeGreaterThan(wordRarity(50, 100));
    expect(wordRarity(100, 100)).toBeGreaterThan(0);
  });
});
