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

/**
 * Stored URLs aren't normalised, so finding the bookmarks whose
 * normalizeBookmarkUrl() equals the input's takes a few targeted lookups on the
 * url index: exact strings, plus tight ranges for "<url>#<anything>". Callers
 * must still compare normalizeBookmarkUrl() of each candidate with the input.
 * A stored URL that only differs in scheme/host case or default port from its
 * serialised form (rare: browsers already serialise) isn't found, unless it
 * equals the input exactly.
 */
export function bookmarkUrlLookupCandidates(url: string): {
  exact: string[];
  fragmentPrefixes: string[];
} {
  const trimmed = url.trim();
  const exact = new Set([url, trimmed]);
  const fragmentPrefixes: string[] = [];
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
        fragmentPrefixes.push(`${base}#`);
      }
    }
  }
  return { exact: [...exact], fragmentPrefixes };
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
