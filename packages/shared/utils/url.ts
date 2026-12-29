export function setUrlHostnameFromResolvedAddress(url: URL, address: string) {
  url.hostname = address.includes(":") ? `[${address}]` : address;
}

const ALLOWED_BOOKMARK_URL_PROTOCOLS: readonly string[] = ["http:", "https:"];

/**
 * Bookmark link URLs are reflected in HTML exports, RSS feeds and anchor tags,
 * so schemes like javascript:, data: and vbscript: must never be accepted.
 */
export function isAllowedBookmarkUrl(url: string): boolean {
  try {
    return ALLOWED_BOOKMARK_URL_PROTOCOLS.includes(new URL(url).protocol);
  } catch {
    return false;
  }
}

// Fragments like "#/settings" or "#!/inbox" are client-side routes in single
// page apps and point at different content, so they are kept.
function isRouteFragment(hash: string): boolean {
  return hash.startsWith("#/") || hash.startsWith("#!");
}

function parseHttpUrl(url: string): URL | null {
  try {
    const u = new URL(url.trim());
    return ALLOWED_BOOKMARK_URL_PROTOCOLS.includes(u.protocol) ? u : null;
  } catch {
    return null;
  }
}

function withPathAndHash(u: URL, pathname: string, hash: string): string {
  const copy = new URL(u.href);
  copy.pathname = pathname;
  copy.hash = hash;
  return copy.href;
}

function stripTrailingSlash(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith("/")
    ? pathname.slice(0, -1)
    : pathname;
}

/**
 * Returns the key used to decide whether two link bookmarks point at the same
 * page, or null when the URL isn't a valid http(s) URL.
 *
 * Equivalent: scheme and host case, default ports and other WHATWG URL
 * serialisation differences, a trailing slash on a non-root path, and a plain
 * fragment ("#section"). Everything else is significant: path case, the query
 * string (including its order and tracking params), www vs bare host, http vs
 * https, and route fragments ("#/route", "#!route").
 */
export function normalizeBookmarkUrl(url: string): string | null {
  const u = parseHttpUrl(url);
  if (!u) {
    return null;
  }
  return withPathAndHash(
    u,
    stripTrailingSlash(u.pathname),
    isRouteFragment(u.hash) ? u.hash : "",
  );
}

// Apps share posts with tracking params (?igsh=, ?si=, ?share_id=, ?s=&t=) and
// in several URL shapes, so for these sites two links are the same bookmark when
// they name the same post. `bases` are the stored URL shapes worth looking up:
// a bounded list, so lookups stay a few index seeks. Stored shapes that aren't
// listed (another username in the path, extra params before YouTube's "v=",
// regional Pinterest hosts other than the input's) are only found when they
// match the input exactly or after normalizeBookmarkUrl().
interface PlatformMatch {
  key: string;
  bases: string[];
}

const ID = "[A-Za-z0-9_-]+";

function hostsFor(prefixes: string[], domain: string): string[] {
  return prefixes.map((p) => `https://${p}${domain}`);
}

function instagramMatch(u: URL): PlatformMatch | null {
  if (!/^(www\.|m\.)?instagram\.com$/.test(u.hostname)) {
    return null;
  }
  // /p/ID, /reel/ID, /reels/ID, /tv/ID, optionally after a username. Reels and
  // posts share one shortcode space.
  const m = new RegExp(`^(/[A-Za-z0-9._]+)?/(p|reels?|tv)/(${ID})/?$`).exec(
    u.pathname,
  );
  if (!m) {
    return null;
  }
  const [, user, , id] = m;
  const users = user ? ["", user] : [""];
  const bases = hostsFor(["www.", "", "m."], "instagram.com").flatMap((h) =>
    users.flatMap((usr) =>
      ["p", "reel", "reels", "tv"].map((kind) => `${h}${usr}/${kind}/${id}`),
    ),
  );
  return { key: `instagram:${id}`, bases };
}

function youtubeMatch(u: URL): PlatformMatch | null {
  // The video id is the bookmark: start time (t), playlist (list), share (si,
  // feature, pp) and utm_* params all play the same video.
  const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
  let id: string | null = null;
  if (u.hostname === "youtu.be") {
    id = /^\/([^/]+)\/?$/.exec(u.pathname)?.[1] ?? null;
  } else if (/^(www\.|m\.|music\.)?youtube\.com$/.test(u.hostname)) {
    if (u.pathname === "/watch") {
      id = u.searchParams.get("v");
    } else {
      id = /^\/(?:shorts|live)\/([^/]+)\/?$/.exec(u.pathname)?.[1] ?? null;
    }
  }
  if (!id || !VIDEO_ID.test(id)) {
    return null;
  }
  const hosts = hostsFor(["www.", "", "m.", "music."], "youtube.com");
  const bases = [
    `https://youtu.be/${id}`,
    ...hosts.flatMap((h) => [
      `${h}/watch?v=${id}`,
      `${h}/shorts/${id}`,
      `${h}/live/${id}`,
    ]),
  ];
  return { key: `youtube:${id}`, bases };
}

function redditMatch(u: URL): PlatformMatch | null {
  let id: string | null = null;
  let sub: string | null = null;
  if (u.hostname === "redd.it") {
    id = /^\/([a-z0-9]+)\/?$/.exec(u.pathname)?.[1] ?? null;
  } else if (/^(www\.|old\.|new\.|m\.)?reddit\.com$/.test(u.hostname)) {
    // /r/SUB/comments/ID[/slug][/]; deeper paths are comment permalinks.
    const m =
      /^(?:\/r\/([A-Za-z0-9_]+))?\/comments\/([a-z0-9]+)(?:\/[^/]*)?\/?$/.exec(
        u.pathname,
      );
    if (m) {
      sub = m[1] ?? null;
      id = m[2];
    }
  }
  if (!id) {
    return null;
  }
  const hosts = hostsFor(["www.", "old.", "new.", "m.", ""], "reddit.com");
  const bases = [
    `https://redd.it/${id}`,
    ...hosts.flatMap((h) => [
      `${h}/comments/${id}`,
      ...(sub ? [`${h}/r/${sub}/comments/${id}`] : []),
    ]),
  ];
  return { key: `reddit:${id}`, bases };
}

function xMatch(u: URL): PlatformMatch | null {
  if (!/^(www\.|mobile\.)?(x|twitter)\.com$/.test(u.hostname)) {
    return null;
  }
  // The username in the path is cosmetic: any one resolves to the post.
  const m =
    /^\/([A-Za-z0-9_]+|i\/web|i)\/status(?:es)?\/(\d+)(?:\/(?:photo|video)\/\d+)?\/?$/.exec(
      u.pathname,
    );
  if (!m) {
    return null;
  }
  const [, user, id] = m;
  const users = [...new Set([user, "i/web", "i"])];
  const hosts = [
    ...hostsFor(["", "mobile.", "www."], "x.com"),
    ...hostsFor(["", "mobile.", "www."], "twitter.com"),
  ];
  const bases = hosts.flatMap((h) =>
    users.map((usr) => `${h}/${usr}/status/${id}`),
  );
  return { key: `x:${id}`, bases };
}

function pinterestMatch(u: URL): PlatformMatch | null {
  // pinterest.com, pinterest.co.uk, in.pinterest.com, ... Short pin.it links
  // only resolve with a network request, so they're left alone.
  if (!/^([a-z]{2,3}\.)?pinterest(\.[a-z]{2,3}){1,2}$/.test(u.hostname)) {
    return null;
  }
  const id = new RegExp(`^/pin/(${ID})/?$`).exec(u.pathname)?.[1];
  if (!id) {
    return null;
  }
  const hosts = [
    ...new Set([
      `https://${u.hostname}`,
      "https://www.pinterest.com",
      "https://pinterest.com",
    ]),
  ];
  return { key: `pinterest:${id}`, bases: hosts.map((h) => `${h}/pin/${id}`) };
}

function platformMatch(url: string): PlatformMatch | null {
  const u = parseHttpUrl(url);
  if (!u) {
    return null;
  }
  return (
    instagramMatch(u) ??
    youtubeMatch(u) ??
    redditMatch(u) ??
    xMatch(u) ??
    pinterestMatch(u)
  );
}

/**
 * Like normalizeBookmarkUrl(), but posts on Instagram, YouTube, Reddit, X and
 * Pinterest are keyed by their post id, so share links with tracking params
 * and other URL shapes of the same post match. Only use it to compare URLs:
 * bookmarks keep the URL as saved.
 */
export function bookmarkMatchKey(url: string): string | null {
  return platformMatch(url)?.key ?? normalizeBookmarkUrl(url);
}

/**
 * Stored URLs aren't normalised, so finding the bookmarks whose
 * bookmarkMatchKey() equals the input's takes a few targeted lookups on the
 * url index: exact strings, plus tight ranges for strings starting with each
 * of `prefixes` (one character after the prefix's last is the range end).
 * Callers must still compare bookmarkMatchKey() of each candidate with the
 * input's. A stored URL that only differs in scheme/host case or default port
 * from its serialised form (rare: browsers already serialise) isn't found,
 * unless it equals the input exactly.
 */
export function bookmarkUrlLookupCandidates(url: string): {
  exact: string[];
  prefixes: string[];
} {
  const trimmed = url.trim();
  const exact = new Set([url, trimmed]);
  const prefixes = new Set<string>();
  const u = parseHttpUrl(trimmed);
  if (u) {
    const path = stripTrailingSlash(u.pathname);
    const paths = path === "/" ? [path] : [path, `${path}/`];
    const routeHash = isRouteFragment(u.hash) ? u.hash : null;
    const bases = paths.map((p) => withPathAndHash(u, p, ""));
    if (path === "/" && !u.search) {
      // "https://a.com" as typed, without the slash URL serialisation adds.
      bases.push(bases[0].slice(0, -1));
    }
    for (const base of bases) {
      if (routeHash) {
        exact.add(base + routeHash);
      } else {
        exact.add(base);
        prefixes.add(`${base}#`);
      }
    }
  }
  for (const base of platformMatch(trimmed)?.bases ?? []) {
    exact.add(base);
    // A base with a query continues with more params; a path base with a
    // slash (and maybe a slug), a query or a fragment.
    const next = base.includes("?") ? ["&", "#"] : ["/", "?", "#"];
    for (const c of next) {
      prefixes.add(base + c);
    }
  }
  return { exact: [...exact], prefixes: [...prefixes] };
}

export function getDisplayDomain(
  url: string,
  options?: { includePort?: boolean },
): string {
  try {
    const parsed = new URL(url);
    const raw = options?.includePort ? parsed.host : parsed.hostname;
    return raw.replace(/^www\./, "");
  } catch {
    return url;
  }
}
