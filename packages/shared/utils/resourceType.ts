import type { ZResourceType } from "../types/bookmarkMetadata";
import { BookmarkTypes } from "../types/bookmarks";

// Which resource type follows from a bookmark's URL. Filtering happens in SQL
// and display in JS, and the two must agree, so the rules are data: every
// pattern is an SQLite GLOB limited to `*`, `[^/]` and `[0-9]`, matched against
// the lowercase host (without "www.") and path (without query and fragment).
// The SQL side is in packages/trpc/lib/bookmarkMetadata.ts.
export interface ResourceTypeRule {
  // null stops the search: the URL looks like a later rule but isn't one.
  type: ZResourceType | null;
  hosts: readonly string[];
  // Any path when left out
  paths?: readonly string[];
  notPaths?: readonly string[];
}

const under = (segments: string[]) => segments.map((s) => `/${s}/*`);

// GitHub's own pages, which look like /owner/repo.
const GITHUB_RESERVED = under([
  "about",
  "accelerator",
  "account",
  "apps",
  "codespaces",
  "collections",
  "contact",
  "copilot",
  "customer-stories",
  "dashboard",
  "discussions",
  "edu",
  "education",
  "enterprise",
  "events",
  "explore",
  "features",
  "git-guides",
  "issues",
  "join",
  "login",
  "logout",
  "marketplace",
  "mobile",
  "models",
  "new",
  "newsroom",
  "nonprofit",
  "notifications",
  "open-source",
  "organizations",
  "orgs",
  "partners",
  "premium-support",
  "pricing",
  "pulls",
  "readme",
  "resources",
  "search",
  "security",
  "sessions",
  "settings",
  "signup",
  "site",
  "solutions",
  "sponsors",
  "stars",
  "team",
  "topics",
  "trending",
  "users",
  "watching",
  "why-github",
]);

const GIT_HOST_RESERVED = under([
  "-",
  "account",
  "admin",
  "api",
  "assets",
  "blog",
  "dashboard",
  "explore",
  "groups",
  "help",
  "org",
  "product",
  "search",
  "user",
  "users",
]);

const TWO_SEGMENTS = "/[^/]*/[^/]*";

// The first match wins. A URL that fits none has no type: a wrong guess is
// worse than none.
export const RESOURCE_TYPE_RULES: readonly ResourceTypeRule[] = [
  // Documents people write, not documentation
  { type: null, hosts: ["docs.google.com"] },

  {
    type: "repository",
    hosts: ["github.com"],
    paths: [TWO_SEGMENTS],
    notPaths: GITHUB_RESERVED,
  },
  {
    type: "repository",
    hosts: ["gitlab.com", "codeberg.org", "bitbucket.org"],
    paths: [TWO_SEGMENTS],
    notPaths: GIT_HOST_RESERVED,
  },
  { type: "repository", hosts: ["npmjs.com"], paths: ["/package/[^/]*"] },
  { type: "repository", hosts: ["pypi.org"], paths: ["/project/[^/]*"] },
  { type: "repository", hosts: ["crates.io"], paths: ["/crates/[^/]*"] },

  {
    type: "video",
    hosts: ["youtube.com", "m.youtube.com", "music.youtube.com"],
    paths: ["/watch", "/watch/*", "/shorts/[^/]*", "/live/[^/]*"],
  },
  { type: "video", hosts: ["youtu.be", "vm.tiktok.com"], paths: ["/[^/]*"] },
  {
    type: "video",
    hosts: ["vimeo.com", "player.vimeo.com"],
    paths: ["/[0-9]*", "/video/[0-9]*"],
  },
  {
    type: "video",
    hosts: ["tiktok.com", "m.tiktok.com"],
    paths: ["/[^/]*/video/[^/]*"],
  },
  {
    type: "video",
    hosts: ["instagram.com", "m.instagram.com"],
    paths: [
      "/reel/[^/]*",
      "/reels/[^/]*",
      "/tv/[^/]*",
      "/[^/]*/reel/[^/]*",
      "/[^/]*/tv/[^/]*",
    ],
  },
  { type: "video", hosts: ["twitch.tv"], paths: ["/videos/[^/]*"] },
  { type: "video", hosts: ["clips.twitch.tv"], paths: ["/[^/]*"] },
  { type: "video", hosts: ["dailymotion.com"], paths: ["/video/[^/]*"] },
  { type: "video", hosts: ["loom.com"], paths: ["/share/[^/]*"] },

  {
    type: "paper",
    hosts: ["arxiv.org"],
    paths: ["/abs/[^/]*", "/pdf/[^/]*", "/html/[^/]*"],
  },
  { type: "paper", hosts: ["openreview.net"], paths: ["/forum", "/pdf"] },
  { type: "paper", hosts: ["doi.org", "dx.doi.org"], paths: ["/10.*"] },
  { type: "paper", hosts: ["dl.acm.org"], paths: ["/doi/[^/]*"] },
  {
    type: "paper",
    hosts: ["ieeexplore.ieee.org"],
    paths: ["/document/[^/]*"],
  },
  {
    type: "paper",
    hosts: ["biorxiv.org", "medrxiv.org"],
    paths: ["/content/[^/]*"],
  },
  {
    type: "paper",
    hosts: ["pubmed.ncbi.nlm.nih.gov"],
    paths: ["/[0-9]*"],
  },

  {
    type: "documentation",
    hosts: [
      "docs.*",
      "developer.*",
      "developers.*",
      "learn.microsoft.com",
      "devdocs.io",
      "*.readthedocs.io",
      "*.readthedocs.org",
    ],
  },
  {
    type: "documentation",
    hosts: ["*"],
    paths: ["/docs", "/docs/*", "/documentation", "/documentation/*"],
  },
];

function globToRegExp(glob: string): RegExp {
  const source = glob
    .split(/(\*|\[\^\/\]|\[0-9\])/)
    .map((part, i) => {
      if (i % 2 === 0) {
        return part.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
      }
      return part === "*" ? "[^]*" : part;
    })
    .join("");
  return new RegExp(`^${source}$`);
}

const COMPILED_RULES = RESOURCE_TYPE_RULES.map((rule) => ({
  type: rule.type,
  hosts: rule.hosts.map(globToRegExp),
  paths: rule.paths?.map(globToRegExp),
  notPaths: rule.notPaths?.map(globToRegExp),
}));

export function resourceTypeFromUrl(url: string): ZResourceType | null {
  // Plain string steps rather than `new URL`, as SQL has to do the same. Only
  // ASCII is lowercased, like SQLite's lower().
  const location = /^https?:\/\/(?:www\.)?([^?#]*)/.exec(
    url.replace(/[A-Z]/g, (c) => c.toLowerCase()),
  )?.[1];
  if (location === undefined) {
    return null;
  }
  const slash = location.indexOf("/");
  const host = slash === -1 ? location : location.slice(0, slash);
  const path = slash === -1 ? "" : location.slice(slash);

  const matches = (patterns: RegExp[], value: string) =>
    patterns.some((p) => p.test(value));
  return (
    COMPILED_RULES.find(
      (rule) =>
        matches(rule.hosts, host) &&
        (!rule.paths || matches(rule.paths, path)) &&
        !(rule.notPaths && matches(rule.notPaths, path)),
    )?.type ?? null
  );
}

/** The type a bookmark has until the user picks one. */
export function defaultResourceType(bookmark: {
  type: BookmarkTypes;
  url?: string | null;
}): ZResourceType | null {
  switch (bookmark.type) {
    case BookmarkTypes.TEXT:
      return "note";
    case BookmarkTypes.LINK:
      return bookmark.url ? resourceTypeFromUrl(bookmark.url) : null;
    default:
      return null;
  }
}
