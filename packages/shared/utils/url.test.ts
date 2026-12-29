import { describe, expect, it } from "vitest";

import {
  bookmarkMatchKey,
  bookmarkUrlLookupCandidates,
  getDisplayDomain,
  isAllowedBookmarkUrl,
  normalizeBookmarkUrl,
  setUrlHostnameFromResolvedAddress,
} from "./url";

describe("setUrlHostnameFromResolvedAddress", () => {
  it("sets IPv4 addresses as URL hostnames", () => {
    const url = new URL("http://chrome:9222");

    setUrlHostnameFromResolvedAddress(url, "172.18.0.3");

    expect(url.toString()).toBe("http://172.18.0.3:9222/");
    expect(url.hostname).toBe("172.18.0.3");
  });

  it("brackets IPv6 addresses before assigning them to URL hostnames", () => {
    const url = new URL("http://chrome:9222");

    setUrlHostnameFromResolvedAddress(url, "fd3a:d485:7e1d:e::3");

    expect(url.toString()).toBe("http://[fd3a:d485:7e1d:e::3]:9222/");
    expect(url.hostname).toBe("[fd3a:d485:7e1d:e::3]");
  });

  it("preserves the existing path and query", () => {
    const url = new URL("http://chrome:9222/json/version?check=true");

    setUrlHostnameFromResolvedAddress(url, "fd3a:d485:7e1d:e::3");

    expect(url.toString()).toBe(
      "http://[fd3a:d485:7e1d:e::3]:9222/json/version?check=true",
    );
  });
});

describe("isAllowedBookmarkUrl", () => {
  it("accepts http and https URLs", () => {
    expect(isAllowedBookmarkUrl("http://example.com")).toBe(true);
    expect(isAllowedBookmarkUrl("https://example.com/path?q=1#frag")).toBe(
      true,
    );
  });

  it("rejects script-executing schemes", () => {
    expect(isAllowedBookmarkUrl("javascript:alert(document.cookie)")).toBe(
      false,
    );
    expect(
      isAllowedBookmarkUrl("data:text/html,<script>alert(1)</script>"),
    ).toBe(false);
    expect(isAllowedBookmarkUrl("vbscript:MsgBox(1)")).toBe(false);
  });

  it("rejects scheme casing and whitespace tricks", () => {
    expect(isAllowedBookmarkUrl("JaVaScRiPt:alert(1)")).toBe(false);
    expect(isAllowedBookmarkUrl(" javascript:alert(1)")).toBe(false);
    expect(isAllowedBookmarkUrl("java\tscript:alert(1)")).toBe(false);
  });

  it("rejects other non-web schemes", () => {
    expect(isAllowedBookmarkUrl("file:///etc/passwd")).toBe(false);
    expect(isAllowedBookmarkUrl("ftp://example.com/file")).toBe(false);
    expect(isAllowedBookmarkUrl("chrome://settings")).toBe(false);
  });

  it("rejects strings that are not URLs", () => {
    expect(isAllowedBookmarkUrl("not a url")).toBe(false);
    expect(isAllowedBookmarkUrl("")).toBe(false);
  });
});

describe("normalizeBookmarkUrl", () => {
  const same = (a: string, b: string) =>
    expect(normalizeBookmarkUrl(a)).toBe(normalizeBookmarkUrl(b));
  const different = (a: string, b: string) =>
    expect(normalizeBookmarkUrl(a)).not.toBe(normalizeBookmarkUrl(b));

  it("ignores plain fragments", () => {
    expect(normalizeBookmarkUrl("https://a.com/x#section")).toBe(
      "https://a.com/x",
    );
    same("https://a.com/x#", "https://a.com/x");
    same("https://a.com/x?q=1#top", "https://a.com/x?q=1");
  });

  it("keeps route fragments", () => {
    expect(normalizeBookmarkUrl("https://a.com/app#/settings")).toBe(
      "https://a.com/app#/settings",
    );
    different("https://a.com/app#/settings", "https://a.com/app#/profile");
    different("https://a.com/app#!/inbox", "https://a.com/app");
    same("https://a.com/app/#/settings", "https://a.com/app#/settings");
  });

  it("ignores a trailing slash on non-root paths", () => {
    same("https://a.com/x/", "https://a.com/x");
    same("https://a.com/x/?q=1", "https://a.com/x?q=1");
    same("https://a.com", "https://a.com/");
    expect(normalizeBookmarkUrl("https://a.com")).toBe("https://a.com/");
  });

  it("ignores scheme and host case and default ports", () => {
    same("HTTPS://Example.COM/x", "https://example.com/x");
    same("https://a.com:443/x", "https://a.com/x");
    same("http://a.com:80/x", "http://a.com/x");
    same("  https://a.com/x  ", "https://a.com/x");
  });

  it("keeps everything that can change the page", () => {
    different("https://a.com/X", "https://a.com/x");
    different("https://a.com/x?id=1", "https://a.com/x?id=2");
    different("https://a.com/x?a=1&b=2", "https://a.com/x?b=2&a=1");
    different("https://a.com/x?utm_source=foo", "https://a.com/x");
    different("https://www.a.com/x", "https://a.com/x");
    different("http://a.com/x", "https://a.com/x");
    different("https://a.com:8443/x", "https://a.com/x");
    different("https://a.com/x//", "https://a.com/x");
  });

  it("returns null for invalid or non-http URLs", () => {
    expect(normalizeBookmarkUrl("not a url")).toBeNull();
    expect(normalizeBookmarkUrl("ftp://a.com/x")).toBeNull();
    expect(normalizeBookmarkUrl("javascript:alert(1)")).toBeNull();
  });
});

describe("bookmarkMatchKey", () => {
  const same = (a: string, b: string) => {
    expect(bookmarkMatchKey(a)).not.toBeNull();
    expect(bookmarkMatchKey(a)).toBe(bookmarkMatchKey(b));
  };
  const different = (a: string, b: string) =>
    expect(bookmarkMatchKey(a)).not.toBe(bookmarkMatchKey(b));

  it("keys Instagram posts and reels by shortcode", () => {
    const id = "DAbc123XyZ_";
    const key = bookmarkMatchKey(`https://www.instagram.com/p/${id}/`);
    expect(key).toBe(`instagram:${id}`);
    for (const url of [
      `https://www.instagram.com/reel/${id}/?igsh=MWQ1ZGUxMzBkMA==`,
      `https://instagram.com/reels/${id}?utm_source=ig_web_copy_link`,
      `https://m.instagram.com/tv/${id}/`,
      `https://www.instagram.com/p/${id}/?img_index=3&igshid=abc`,
      `https://www.instagram.com/some.user/p/${id}/`,
      `https://www.instagram.com/some_user/reel/${id}/?igsh=x`,
      `http://www.instagram.com/p/${id}#comments`,
    ]) {
      expect(bookmarkMatchKey(url)).toBe(key);
    }
    different(
      `https://www.instagram.com/p/${id}/`,
      "https://www.instagram.com/p/DAbc123XyZ-/",
    );
    // Profiles, stories and the reels feed aren't posts.
    expect(bookmarkMatchKey("https://www.instagram.com/some.user/")).toBe(
      "https://www.instagram.com/some.user",
    );
    expect(bookmarkMatchKey("https://www.instagram.com/reels/")).toBe(
      "https://www.instagram.com/reels",
    );
    different(
      "https://www.instagram.com/stories/user/123/",
      "https://www.instagram.com/stories/user/123/?igsh=x",
    );
  });

  it("keys YouTube videos by video id", () => {
    const key = "youtube:dQw4w9WgXcQ";
    for (const url of [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://youtube.com/watch?v=dQw4w9WgXcQ&si=abc&pp=ygU",
      "https://m.youtube.com/watch?feature=share&v=dQw4w9WgXcQ",
      "https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RDAMVM",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s&utm_source=x",
      "https://youtu.be/dQw4w9WgXcQ?si=AbCdEf123",
      "https://youtu.be/dQw4w9WgXcQ?t=10",
      "https://www.youtube.com/shorts/dQw4w9WgXcQ?feature=share",
      "https://youtube.com/live/dQw4w9WgXcQ?si=x",
    ]) {
      expect(bookmarkMatchKey(url)).toBe(key);
    }
    different("https://youtu.be/dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcR");
    // Not videos: playlists, channels, malformed ids.
    different(
      "https://www.youtube.com/playlist?list=PL1",
      "https://www.youtube.com/playlist?list=PL1&si=x",
    );
    expect(bookmarkMatchKey("https://www.youtube.com/@channel")).toBe(
      "https://www.youtube.com/@channel",
    );
    expect(bookmarkMatchKey("https://www.youtube.com/watch?v=short")).toBe(
      "https://www.youtube.com/watch?v=short",
    );
  });

  it("keys Reddit posts by post id", () => {
    const key = "reddit:1abc2d";
    for (const url of [
      "https://www.reddit.com/r/design/comments/1abc2d/some_title/",
      "https://www.reddit.com/r/design/comments/1abc2d/some_title/?share_id=Xy&utm_medium=android_app&utm_source=share",
      "https://old.reddit.com/r/design/comments/1abc2d/other_slug",
      "https://new.reddit.com/r/Design/comments/1abc2d/?context=3",
      "https://m.reddit.com/comments/1abc2d",
      "https://reddit.com/comments/1abc2d/",
      "https://redd.it/1abc2d",
    ]) {
      expect(bookmarkMatchKey(url)).toBe(key);
    }
    different("https://redd.it/1abc2d", "https://redd.it/1abc2e");
    // Comment permalinks and app share links (/s/...) stay generic.
    expect(
      bookmarkMatchKey(
        "https://www.reddit.com/r/design/comments/1abc2d/t/kx1y2z3/",
      ),
    ).toBe("https://www.reddit.com/r/design/comments/1abc2d/t/kx1y2z3");
    expect(bookmarkMatchKey("https://www.reddit.com/r/design/s/AbCdEf")).toBe(
      "https://www.reddit.com/r/design/s/AbCdEf",
    );
  });

  it("keys X and Twitter posts by status id", () => {
    const key = "x:1790000000000000001";
    for (const url of [
      "https://x.com/someone/status/1790000000000000001",
      "https://x.com/someone/status/1790000000000000001?s=20&t=abc",
      "https://twitter.com/Someone/status/1790000000000000001?ref_src=twsrc",
      "https://mobile.twitter.com/someone/status/1790000000000000001",
      "https://mobile.x.com/other/status/1790000000000000001/",
      "https://x.com/i/web/status/1790000000000000001",
      "https://x.com/someone/status/1790000000000000001/photo/1",
    ]) {
      expect(bookmarkMatchKey(url)).toBe(key);
    }
    different(
      "https://x.com/someone/status/179000000000000000",
      "https://x.com/someone/status/1790000000000000001",
    );
    expect(bookmarkMatchKey("https://x.com/someone")).toBe(
      "https://x.com/someone",
    );
  });

  it("keys Pinterest pins by pin id", () => {
    const key = "pinterest:123456789012345678";
    for (const url of [
      "https://www.pinterest.com/pin/123456789012345678/",
      "https://pinterest.com/pin/123456789012345678/?utm_source=app&invite_code=abc&sender=1",
      "https://in.pinterest.com/pin/123456789012345678/",
      "https://www.pinterest.co.uk/pin/123456789012345678",
    ]) {
      expect(bookmarkMatchKey(url)).toBe(key);
    }
    different(
      "https://www.pinterest.com/pin/123/",
      "https://www.pinterest.com/pin/1234/",
    );
    // pin.it short links need a network request to resolve.
    expect(bookmarkMatchKey("https://pin.it/AbCdEf")).toBe(
      "https://pin.it/AbCdEf",
    );
  });

  it("leaves other sites to normalizeBookmarkUrl", () => {
    same(
      "https://example.com/p/DAbc123XyZ_/",
      "https://example.com/p/DAbc123XyZ_",
    );
    different(
      "https://example.com/p/DAbc123XyZ_/",
      "https://example.com/p/DAbc123XyZ_/?igsh=x&utm_source=y",
    );
    different(
      "https://example.com/watch?v=dQw4w9WgXcQ",
      "https://example.com/watch?v=dQw4w9WgXcQ&si=x",
    );
    different(
      "https://notinstagram.com/p/DAbc123XyZ_/",
      "https://notinstagram.com/p/DAbc123XyZ_/?igsh=x",
    );
    expect(bookmarkMatchKey("not a url")).toBeNull();
  });
});

describe("bookmarkUrlLookupCandidates", () => {
  it("covers stored shapes of a platform post with tight prefixes", () => {
    const { exact, prefixes } = bookmarkUrlLookupCandidates(
      "https://www.instagram.com/reel/DAbc123XyZ_/?igsh=x",
    );
    // The imported shape and its share-link variants.
    expect(exact).toContain("https://www.instagram.com/reel/DAbc123XyZ_");
    expect(prefixes).toContain("https://www.instagram.com/reel/DAbc123XyZ_/");
    expect(prefixes).toContain("https://instagram.com/p/DAbc123XyZ_?");
    // Every prefix ends with a delimiter, so other ids aren't in range.
    for (const p of prefixes) {
      expect(["/", "?", "#", "&"]).toContain(p.at(-1));
    }
    expect(exact.length + prefixes.length).toBeLessThan(100);
  });

  it("continues YouTube watch links with more params", () => {
    const { prefixes } = bookmarkUrlLookupCandidates(
      "https://youtu.be/dQw4w9WgXcQ",
    );
    expect(prefixes).toContain("https://www.youtube.com/watch?v=dQw4w9WgXcQ&");
    expect(prefixes).not.toContain(
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ?",
    );
  });

  it("keeps the lookup bounded for every platform", () => {
    for (const url of [
      "https://www.instagram.com/some.user/p/DAbc123XyZ_/",
      "https://youtu.be/dQw4w9WgXcQ",
      "https://www.reddit.com/r/design/comments/1abc2d/t/",
      "https://x.com/someone/status/1790000000000000001",
      "https://in.pinterest.com/pin/123/",
    ]) {
      const { exact, prefixes } = bookmarkUrlLookupCandidates(url);
      expect(exact.length + prefixes.length).toBeLessThan(150);
    }
  });

  it("covers slash and fragment variants of the input", () => {
    expect(bookmarkUrlLookupCandidates("https://A.com/x#top")).toEqual({
      exact: ["https://A.com/x#top", "https://a.com/x", "https://a.com/x/"],
      prefixes: ["https://a.com/x#", "https://a.com/x/#"],
    });
  });

  it("looks up route fragments exactly", () => {
    expect(bookmarkUrlLookupCandidates("https://a.com/app#/s")).toEqual({
      exact: ["https://a.com/app#/s", "https://a.com/app/#/s"],
      prefixes: [],
    });
  });

  it("covers the root with and without its slash", () => {
    expect(bookmarkUrlLookupCandidates("https://a.com/")).toEqual({
      exact: ["https://a.com/", "https://a.com"],
      prefixes: ["https://a.com/#", "https://a.com#"],
    });
  });

  it("falls back to the raw string for invalid URLs", () => {
    expect(bookmarkUrlLookupCandidates(" nope ")).toEqual({
      exact: [" nope ", "nope"],
      prefixes: [],
    });
  });
});

describe("getDisplayDomain", () => {
  it("strips leading www. from hostnames", () => {
    expect(getDisplayDomain("https://www.example.com/path")).toBe(
      "example.com",
    );
    expect(getDisplayDomain("https://sub.example.com/path")).toBe(
      "sub.example.com",
    );
  });

  it("optionally includes non-default ports", () => {
    expect(getDisplayDomain("http://www.example.com:8080/path")).toBe(
      "example.com",
    );
    expect(
      getDisplayDomain("http://www.example.com:8080/path", {
        includePort: true,
      }),
    ).toBe("example.com:8080");
  });

  it("falls back to the original string for invalid URLs", () => {
    expect(getDisplayDomain("not-a-url")).toBe("not-a-url");
  });
});
