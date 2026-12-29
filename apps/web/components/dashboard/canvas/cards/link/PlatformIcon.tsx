import { cn } from "@/lib/utils";
import { Globe, Instagram, Youtube } from "lucide-react";

import type { SourcePlatform } from "./platform";

// Simple monochrome marks drawn for this app (lucide has no Pinterest,
// Reddit or X icons). They follow the text colour.
function PinterestMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden fill="none">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" />
      <path
        d="M10.5 20.5 12.4 12.6M10.2 13.4c-.5-.6-.7-1.3-.7-2.1a3 3 0 0 1 3-3c1.8 0 2.9 1.2 2.9 2.8 0 2-1 3.6-2.5 3.6-.8 0-1.3-.6-1.1-1.4"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function RedditMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden fill="none">
      <ellipse
        cx="12"
        cy="14.5"
        rx="8"
        ry="5.5"
        stroke="currentColor"
        strokeWidth="2"
      />
      <circle cx="9" cy="14" r="1.1" fill="currentColor" />
      <circle cx="15" cy="14" r="1.1" fill="currentColor" />
      <path
        d="M9.5 17c1.5.8 3.5.8 5 0M12 9l1.2-4.5 3.3.8"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx="18"
        cy="5.5"
        r="1.4"
        stroke="currentColor"
        strokeWidth="1.5"
      />
    </svg>
  );
}

function XMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden fill="none">
      <path
        d="M4.5 4h4.2l10.8 16h-4.2zM19 4l-5.8 6.6M5 20l5.9-6.7"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

export default function PlatformIcon({
  platform,
  className,
}: {
  platform: SourcePlatform;
  className?: string;
}) {
  const cls = cn("size-3.5 shrink-0", className);
  switch (platform) {
    case "instagram":
      return <Instagram className={cls} aria-hidden />;
    case "youtube":
      return <Youtube className={cls} aria-hidden />;
    case "pinterest":
      return <PinterestMark className={cls} />;
    case "reddit":
      return <RedditMark className={cls} />;
    case "x":
      return <XMark className={cls} />;
    default:
      return <Globe className={cls} aria-hidden />;
  }
}
