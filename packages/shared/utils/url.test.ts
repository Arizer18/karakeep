import { describe, expect, it } from "vitest";

import {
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

describe("bookmarkUrlLookupCandidates", () => {
  it("covers slash and fragment variants of the input", () => {
    expect(bookmarkUrlLookupCandidates("https://A.com/x#top")).toEqual({
      exact: ["https://A.com/x#top", "https://a.com/x", "https://a.com/x/"],
      fragmentPrefixes: ["https://a.com/x#", "https://a.com/x/#"],
    });
  });

  it("looks up route fragments exactly", () => {
    expect(bookmarkUrlLookupCandidates("https://a.com/app#/s")).toEqual({
      exact: ["https://a.com/app#/s", "https://a.com/app/#/s"],
      fragmentPrefixes: [],
    });
  });

  it("covers the root with and without its slash", () => {
    expect(bookmarkUrlLookupCandidates("https://a.com/")).toEqual({
      exact: ["https://a.com/", "https://a.com"],
      fragmentPrefixes: ["https://a.com/#", "https://a.com#"],
    });
  });

  it("falls back to the raw string for invalid URLs", () => {
    expect(bookmarkUrlLookupCandidates(" nope ")).toEqual({
      exact: [" nope ", "nope"],
      fragmentPrefixes: [],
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
