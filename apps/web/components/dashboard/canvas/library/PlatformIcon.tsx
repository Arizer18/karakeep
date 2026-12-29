import { cn } from "@/lib/utils";
import { Globe, Instagram, Youtube } from "lucide-react";

import type { Platform } from "./libraryQuery";

// Brand colours for badges and empty thumbnails. X is monochrome, so it
// follows the theme's foreground.
export const PLATFORM_STYLES: Record<
  Platform,
  { badge: string; placeholder: string }
> = {
  instagram: {
    badge:
      "bg-gradient-to-tr from-[#f9ce34] via-[#ee2a7b] to-[#6228d7] text-white",
    placeholder:
      "bg-gradient-to-br from-[#f9ce34]/25 via-[#ee2a7b]/25 to-[#6228d7]/25 text-[#c13584] dark:text-[#f77fb5]",
  },
  youtube: {
    badge: "bg-[#ff0000] text-white",
    placeholder: "bg-[#ff0000]/15 text-[#cc0000] dark:text-[#ff6b6b]",
  },
  pinterest: {
    badge: "bg-[#e60023] text-white",
    placeholder: "bg-[#e60023]/15 text-[#b8001c] dark:text-[#ff6b81]",
  },
  reddit: {
    badge: "bg-[#ff4500] text-white",
    placeholder: "bg-[#ff4500]/15 text-[#cc3700] dark:text-[#ff8a5c]",
  },
  x: {
    badge: "bg-foreground text-background",
    placeholder: "bg-foreground/10 text-foreground",
  },
  web: {
    badge: "bg-background text-muted-foreground",
    placeholder: "bg-muted text-muted-foreground",
  },
};

function Glyph({
  platform,
  className,
}: {
  platform: Platform;
  className?: string;
}) {
  switch (platform) {
    case "instagram":
      return <Instagram className={className} aria-hidden />;
    case "youtube":
      return <Youtube className={className} aria-hidden />;
    case "x":
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          aria-hidden
          fill="currentColor"
        >
          <path d="M17.75 3h3.07l-6.7 7.66L22 21h-6.17l-4.83-6.32L5.47 21H2.4l7.17-8.2L2 3h6.33l4.37 5.77L17.75 3Zm-1.08 16.2h1.7L7.4 4.73H5.58L16.67 19.2Z" />
        </svg>
      );
    case "pinterest":
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          aria-hidden
          fill="currentColor"
        >
          <path d="M12.3 2C6.8 2 4 5.9 4 9.2c0 2 .8 3.7 2.4 4.4.3.1.5 0 .6-.3l.2-1c.1-.3 0-.4-.2-.7-.5-.6-.8-1.3-.8-2.4 0-3.1 2.3-5.8 6-5.8 3.3 0 5.1 2 5.1 4.7 0 3.5-1.6 6.5-3.9 6.5-1.3 0-2.2-1-1.9-2.3.4-1.5 1.1-3.2 1.1-4.3 0-1-.5-1.8-1.6-1.8-1.3 0-2.3 1.3-2.3 3.1 0 1.1.4 1.9.4 1.9l-1.5 6.4c-.4 1.9-.1 4.2 0 4.4 0 .1.2.2.3.1.1-.2 1.5-1.9 2-3.6l.8-3c.4.7 1.5 1.4 2.7 1.4 3.6 0 6-3.3 6-7.6C19.5 5.1 16.7 2 12.3 2Z" />
        </svg>
      );
    case "reddit":
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          aria-hidden
          fill="currentColor"
        >
          <path d="M22 12.1a2.2 2.2 0 0 0-3.7-1.6 10.7 10.7 0 0 0-5.8-1.8l1-4.6 3.2.7a1.6 1.6 0 1 0 .2-1l-3.6-.8a.5.5 0 0 0-.6.4l-1.1 5.3c-2.2 0-4.3.7-5.9 1.8a2.2 2.2 0 1 0-2.4 3.6v.6c0 3.4 3.9 6.1 8.7 6.1s8.7-2.7 8.7-6.1v-.6c.8-.4 1.3-1.2 1.3-2Zm-14.9 1.6a1.6 1.6 0 1 1 3.2 0 1.6 1.6 0 0 1-3.2 0Zm8.8 4.2c-1 .8-2.4 1.2-3.9 1.2s-2.9-.4-3.9-1.2a.4.4 0 1 1 .5-.6c.8.6 2 1 3.4 1s2.6-.4 3.4-1a.4.4 0 1 1 .5.6Zm-.3-2.6a1.6 1.6 0 1 1 0-3.2 1.6 1.6 0 0 1 0 3.2Z" />
        </svg>
      );
    case "web":
      return <Globe className={className} aria-hidden />;
  }
}

/** A small round platform badge; generic links show their favicon. */
export function PlatformBadge({
  platform,
  favicon,
  className,
}: {
  platform: Platform;
  favicon?: string | null;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "flex size-5 shrink-0 items-center justify-center overflow-hidden rounded-full shadow-sm ring-1 ring-black/5",
        PLATFORM_STYLES[platform].badge,
        className,
      )}
    >
      {platform === "web" && favicon ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={favicon}
          alt=""
          className="size-3.5"
          loading="lazy"
          draggable={false}
          onError={(e) => {
            e.currentTarget.style.display = "none";
          }}
        />
      ) : (
        <Glyph platform={platform} className="size-3" />
      )}
    </span>
  );
}

export function PlatformGlyph({
  platform,
  className,
}: {
  platform: Platform;
  className?: string;
}) {
  return <Glyph platform={platform} className={className} />;
}
