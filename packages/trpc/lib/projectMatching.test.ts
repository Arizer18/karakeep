import { describe, expect, test } from "vitest";

import type { MatchableBookmark } from "./projectMatching";
import { MAX_MATCHES, rankMatchesForGoal } from "./projectMatching";

// A made-up library: id, title, tags, description.
const LIBRARY: MatchableBookmark[] = (
  [
    [
      "whisper",
      "Whisper: speech recognition model",
      "ai,audio",
      "Transcribe audio and video into text in many languages.",
    ],
    [
      "ytdlp",
      "yt-dlp command line downloader",
      "video,cli",
      "Download videos and subtitles from thousands of sites.",
    ],
    [
      "ffmpeg",
      "FFmpeg documentation",
      "video,cli",
      "Convert, cut and stream audio and video files.",
    ],
    [
      "scenes",
      "PySceneDetect",
      "video,python",
      "Detect scene changes and split clips automatically.",
    ],
    [
      "airflow",
      "Apache Airflow",
      "python,ops",
      "Schedule and monitor data pipelines written as code.",
    ],
    [
      "postgres",
      "PostgreSQL 18 documentation",
      "database",
      "The open source relational database, SQL reference and tutorials.",
    ],
    [
      "sqlite",
      "SQLite query planner",
      "database,performance",
      "How indexes speed up SQL queries.",
    ],
    [
      "stripe",
      "Stripe Checkout",
      "payments",
      "Accept online payments with a prebuilt checkout page.",
    ],
    [
      "nextjs",
      "Next.js docs",
      "react,web",
      "Full stack framework for building websites with React.",
    ],
    [
      "trpc",
      "End-to-end typesafe APIs",
      "typescript,web",
      "Call your backend from the frontend without a schema.",
    ],
    [
      "css",
      "Learn CSS",
      "css,web",
      "An evergreen course on styling web pages.",
    ],
    [
      "grid",
      "A complete guide to CSS grid",
      "css,layout",
      "Every property for laying out a page in rows and columns.",
    ],
    [
      "type",
      "Practical Typography",
      "typography,design",
      "Choosing fonts, line length and spacing for readable text.",
    ],
    [
      "portfolio",
      "Twelve designer portfolios we love",
      "design,inspiration",
      "Personal sites with memorable layouts and case studies.",
    ],
    [
      "color",
      "Color contrast checker",
      "accessibility,design",
      "Test whether text is readable on a background.",
    ],
    [
      "wcag",
      "WCAG 2.2 quick reference",
      "accessibility",
      "Success criteria for accessible websites.",
    ],
    [
      "figma",
      "Figma auto layout tips",
      "design,figma",
      "Responsive components without manual resizing.",
    ],
    [
      "motion",
      "Animation principles for interfaces",
      "motion,design",
      "Easing, duration and when to animate.",
    ],
    [
      "sourdough",
      "Beginner sourdough bread",
      "baking,recipe",
      "Keep a starter alive and bake a crusty loaf.",
    ],
    [
      "pizza",
      "Neapolitan pizza dough",
      "baking,recipe",
      "A slow fermented dough for a very hot oven.",
    ],
    [
      "ramen",
      "Weeknight miso ramen",
      "recipe,japanese",
      "Broth, noodles and toppings in forty minutes.",
    ],
    [
      "kyoto",
      "Three days in Kyoto",
      "travel,japan",
      "Temples, gardens and quiet neighbourhoods by bus.",
    ],
    [
      "jrpass",
      "Is the Japan Rail Pass worth it?",
      "travel,japan",
      "Compare train fares between Tokyo, Kyoto and Osaka.",
    ],
    [
      "packing",
      "One bag packing list",
      "travel",
      "Everything for two weeks in a carry-on.",
    ],
    [
      "running",
      "Couch to 5k plan",
      "running,fitness",
      "Nine weeks of intervals for new runners.",
    ],
    [
      "marathon",
      "Marathon training mistakes",
      "running",
      "Pacing, long runs and recovery.",
    ],
    [
      "squat",
      "Squat form explained",
      "strength,fitness",
      "Depth, bracing and foot position.",
    ],
    [
      "sleep",
      "Why we sleep badly",
      "health",
      "Light, caffeine and a regular schedule.",
    ],
    [
      "budget",
      "Zero based budgeting",
      "finance",
      "Give every euro a job at the start of the month.",
    ],
    [
      "index",
      "Index funds for beginners",
      "finance,investing",
      "Low fees, broad markets and patience.",
    ],
    [
      "interview",
      "Running better user interviews",
      "research,ux",
      "Open questions, silence and note taking.",
    ],
    [
      "survey",
      "Survey questions that mislead",
      "research,ux",
      "Leading wording and other ways to get bad data.",
    ],
    [
      "pricing",
      "How to price a SaaS product",
      "business,saas",
      "Value metrics, tiers and packaging.",
    ],
    [
      "landing",
      "Landing page teardown",
      "marketing,web",
      "Headlines, proof and one call to action.",
    ],
    [
      "newsletter",
      "Growing a newsletter to 10,000 readers",
      "marketing,writing",
      "Referral loops and a consistent format.",
    ],
    [
      "zettel",
      "How to take smart notes",
      "notes,writing",
      "The slip box method for connecting ideas.",
    ],
    [
      "docker",
      "Docker compose in production",
      "ops,containers",
      "Restart policies, volumes and secrets.",
    ],
    [
      "backup",
      "The 3-2-1 backup rule",
      "ops",
      "Three copies on two media, one of them elsewhere.",
    ],
    [
      "camera",
      "Shooting video on a phone",
      "video,filming",
      "Light, stabilising and sound for beginners.",
    ],
    [
      "podcast",
      "Recording a podcast at home",
      "audio",
      "Microphones, room treatment and editing.",
    ],
  ] as const
).map(([id, title, tags, description]) => ({
  id,
  titles: [null, title],
  tags: tags.split(","),
  texts: [description, null],
}));

type Goal = [goal: string, relevant: string[]];

// The rules and word lists were adjusted while looking at these.
const TUNING_GOALS: Goal[] = [
  [
    "I want to build an automated video research pipeline that can transcribe clips",
    ["whisper", "ytdlp", "ffmpeg", "scenes", "airflow"],
  ],
  [
    "Build a website with a SQL database and take online payments",
    ["postgres", "sqlite", "stripe", "nextjs"],
  ],
  [
    "Redesign my portfolio with better typography and CSS layout",
    ["css", "grid", "type", "portfolio", "figma"],
  ],
  ["Plan a two week trip to Japan by train", ["kyoto", "jrpass", "packing"]],
  ["Learn to bake bread and pizza at home", ["sourdough", "pizza"]],
  ["Grow tomatoes on a small balcony", []],
  ["Restore an old wooden sailing boat", []],
];

// Written before any adjusting and never adjusted for.
const HELD_OUT_GOALS: Goal[] = [
  ["Make our website accessible for people with low vision", ["color", "wcag"]],
  [
    "Train for my first marathon without getting injured",
    ["marathon", "running"],
  ],
  [
    "Start a podcast and edit the audio myself",
    ["podcast", "ffmpeg", "whisper"],
  ],
  [
    "Launch a small SaaS product with a landing page and clear pricing",
    ["pricing", "landing", "stripe"],
  ],
  [
    "Interview users and run a survey before we design anything",
    ["interview", "survey"],
  ],
  ["Teach my dog to stop barking at the postman", []],
  ["Write a wedding speech for my sister", []],
];

function evaluate(goals: Goal[]) {
  let shown = 0;
  let correct = 0;
  let relevant = 0;
  let falseMatches = 0;
  for (const [goal, expected] of goals) {
    const ids = rankMatchesForGoal(goal, LIBRARY)
      .slice(0, MAX_MATCHES)
      .map((match) => match.id);
    if (expected.length === 0) {
      falseMatches += ids.length;
      continue;
    }
    shown += ids.length;
    correct += ids.filter((id) => expected.includes(id)).length;
    relevant += expected.length;
  }
  return {
    precision: correct / shown,
    recall: correct / relevant,
    falseMatches,
  };
}

// The floors sit just below what's measured, to notice a change that makes
// matching worse. They don't say how good it is on a real library.
describe("rankMatchesForGoal quality", () => {
  test("tuning goals", () => {
    const { precision, recall, falseMatches } = evaluate(TUNING_GOALS);
    expect(precision).toBeGreaterThanOrEqual(0.7);
    expect(recall).toBeGreaterThanOrEqual(0.85);
    expect(falseMatches).toBeLessThanOrEqual(1);
  });

  test("held-out goals", () => {
    const { precision, recall, falseMatches } = evaluate(HELD_OUT_GOALS);
    expect(precision).toBeGreaterThanOrEqual(0.55);
    expect(recall).toBeGreaterThanOrEqual(0.65);
    expect(falseMatches).toBeLessThanOrEqual(1);
  });
});

describe("rankMatchesForGoal", () => {
  const bookmark = (
    id: string,
    parts: Partial<MatchableBookmark>,
  ): MatchableBookmark => ({ id, titles: [], tags: [], texts: [], ...parts });

  test("names the matched words as the goal spells them", () => {
    expect(
      rankMatchesForGoal("Online Payments, (subscriptions) and C++!", [
        bookmark("a", {
          titles: ["Payment subscription basics"],
          texts: ["Written in C++"],
        }),
      ]),
    ).toEqual([
      { id: "a", matchedWords: ["payments", "subscriptions", "c++"] },
    ]);
  });

  test("one word is enough in a title or tag, but not in other text", () => {
    const matches = rankMatchesForGoal("woodworking bench", [
      bookmark("title", { titles: ["Woodworking"] }),
      bookmark("tag", { tags: ["woodworking"] }),
      bookmark("text", { texts: ["Some woodworking"] }),
      bookmark("two in text", { texts: ["A bench for woodworking"] }),
    ]);
    expect(matches.map((match) => match.id).sort()).toEqual([
      "tag",
      "title",
      "two in text",
    ]);
  });

  test("a word most bookmarks have isn't a match by itself", () => {
    const library = Array.from({ length: 12 }, (_, i) =>
      bookmark(`${i}`, { titles: [i === 0 ? "Design tokens" : "Design"] }),
    );
    expect(rankMatchesForGoal("design tokens", library)).toEqual([
      { id: "0", matchedWords: ["design", "tokens"] },
    ]);
  });

  test("a goal without meaningful words matches nothing", () => {
    expect(
      rankMatchesForGoal("I want to build a new project", [
        bookmark("a", { titles: ["Build a new project"] }),
      ]),
    ).toEqual([]);
  });
});
