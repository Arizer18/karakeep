export type SourcePlatform =
  | "instagram"
  | "youtube"
  | "pinterest"
  | "reddit"
  | "x"
  | "web";

function parse(url: string | null | undefined) {
  if (!url) return null;
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

function hostIs(host: string, domain: string) {
  return host === domain || host.endsWith(`.${domain}`);
}

export function detectPlatform(url: string | null | undefined): SourcePlatform {
  const parsed = parse(url);
  if (!parsed) return "web";
  const host = parsed.hostname.toLowerCase();
  if (hostIs(host, "instagram.com")) return "instagram";
  if (hostIs(host, "youtube.com") || hostIs(host, "youtu.be")) return "youtube";
  if (/(^|\.)pinterest\.[a-z.]+$/.test(host) || hostIs(host, "pin.it"))
    return "pinterest";
  if (hostIs(host, "reddit.com") || hostIs(host, "redd.it")) return "reddit";
  if (hostIs(host, "x.com") || hostIs(host, "twitter.com")) return "x";
  return "web";
}

/** Whether the URL points at a video (not a channel, profile or feed). */
export function isVideoUrl(url: string | null | undefined) {
  const parsed = parse(url);
  if (!parsed) return false;
  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname.toLowerCase();
  if (hostIs(host, "youtu.be")) return path.length > 1;
  if (hostIs(host, "youtube.com"))
    return (
      (path === "/watch" && parsed.searchParams.has("v")) ||
      /^\/(shorts|live|embed)\/[^/]+/.test(path)
    );
  if (hostIs(host, "instagram.com")) return /^\/(reels?|tv)\/[^/]+/.test(path);
  if (hostIs(host, "tiktok.com")) return /\/video\//.test(path);
  if (hostIs(host, "vimeo.com")) return /^\/\d+/.test(path);
  return false;
}

/** "example.com/path" for display. */
export function displayUrl(url: string | null | undefined) {
  const parsed = parse(url);
  if (!parsed) return url ?? "";
  const host = parsed.hostname.replace(/^www\./, "");
  const path = parsed.pathname === "/" ? "" : parsed.pathname;
  return `${host}${path}`;
}
