import { describe, expect, it } from "vitest";

import {
  ANY,
  getTermState,
  getTermValue,
  isGroupedQuery,
  isQueryRepresentableInBuilder,
  setTermState,
  setTermValue,
} from "./smartListBuilderQuery";

describe("isQueryRepresentableInBuilder", () => {
  it.each([
    "",
    "is:fav",
    "-is:archived",
    "is:fav -is:archived tag:docs",
    '-tag:"two words" tag:docs age:<30d',
    "age:<2w",
    'list:"Reading Queue" -list:Archive',
    'url:example.com title:"release notes"',
    "status:try type:article freshness:outdated verification:failed",
    "-is:reviewdue",
    'subject:"web design"',
  ])("accepts %s", (query) => {
    expect(isQueryRepresentableInBuilder(query)).toBe(true);
  });

  it.each([
    "free text",
    "has:notes",
    "-url:example.com",
    "title:a title:b",
    "list:",
    "is:fav or is:archived",
    "(is:fav)",
    "is:fav -is:fav",
    "age:<7d age:>1y",
    "-age:<7d",
    "tag:",
    'title:"a',
    "status:done",
    "-status:try",
    "status:try status:active",
    "subject:a subject:b",
  ])("rejects %s", (query) => {
    expect(isQueryRepresentableInBuilder(query)).toBe(false);
  });
});

describe("metadata terms", () => {
  it("writes, replaces and removes a value without touching other terms", () => {
    const query = 'grid "a b" -status:archived #type:x';
    const picked = setTermValue(query, "status:", "try");
    expect(picked).toBe(`${query} status:try`);
    expect(getTermValue(picked, "status:")).toBe("try");
    expect(setTermValue(picked, "status:", "active")).toBe(
      `${query} status:active`,
    );
    expect(setTermValue(picked, "status:", null)).toBe(query);
    expect(getTermValue(query, "status:")).toBeNull();
    expect(getTermValue(query, "type:")).toBeNull();
  });

  it.each(['5" screen', '"a b', 'say "hi there" 5"'])(
    "keeps the quotes in %s",
    (text) => {
      const picked = setTermValue(text, "status:", "try");
      expect(picked).toBe(`${text} status:try`);
      expect(setTermValue(picked, "status:", null)).toBe(text);
    },
  );

  it("switches a term between yes, no and any", () => {
    expect(getTermState("a -is:reviewdue", "is:reviewdue")).toBe("no");
    expect(setTermState("a -is:reviewdue", "is:reviewdue", "yes")).toBe(
      "a is:reviewdue",
    );
    expect(setTermState("a is:reviewdue", "is:reviewdue", ANY)).toBe("a");
  });

  it.each([
    ["a or b", true],
    ["(status:try)", true],
    ['title:"a or (b)"', false],
    ["android status:try", false],
  ])("%s is grouped: %s", (query, expected) => {
    expect(isGroupedQuery(query)).toBe(expected);
  });
});
