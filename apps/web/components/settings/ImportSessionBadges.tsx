"use client";

import { Badge } from "@/components/ui/badge";
import { useTranslation } from "@/lib/i18n/client";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Copy,
  ImageOff,
  Loader2,
} from "lucide-react";

import type { ZImportSessionWithStats } from "@karakeep/shared/types/importSessions";

const tone = {
  green:
    "bg-green-500/10 text-green-700 hover:bg-green-500/10 dark:text-green-400",
  amber:
    "bg-amber-500/10 text-amber-700 hover:bg-amber-500/10 dark:text-amber-400",
  blue: "bg-blue-500/10 text-blue-700 hover:bg-blue-500/10 dark:text-blue-400",
  red: "bg-destructive/10 text-destructive hover:bg-destructive/10",
  muted: "bg-muted text-muted-foreground hover:bg-muted",
};

/**
 * What an import did so far: imported, already saved, failed, and what's still
 * to come. Older servers and archived sessions only count by status.
 */
export function ImportSessionBadges({
  stats,
}: {
  stats: ZImportSessionWithStats;
}) {
  const { t } = useTranslation();
  const byResult = stats.importedBookmarks !== undefined;

  const badges: {
    count: number | undefined;
    className: string;
    icon: React.ReactNode;
    label: (count: number) => string;
  }[] = [
    {
      count: stats.pendingBookmarks,
      className: tone.amber,
      icon: <Clock className="mr-1.5 h-3 w-3" />,
      label: (count) => t("settings.import_sessions.badges.pending", { count }),
    },
    {
      count: stats.processingBookmarks,
      className: tone.blue,
      icon: <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />,
      label: (count) =>
        t("settings.import_sessions.badges.processing", { count }),
    },
    ...(byResult
      ? [
          {
            count: stats.importedBookmarks,
            className: tone.green,
            icon: <CheckCircle2 className="mr-1.5 h-3 w-3" />,
            label: (count: number) =>
              t("settings.import_sessions.badges.imported", { count }),
          },
          {
            count: stats.previewFailedBookmarks,
            className: tone.muted,
            icon: <ImageOff className="mr-1.5 h-3 w-3" />,
            label: (count: number) =>
              t("settings.import_sessions.badges.preview_failed", { count }),
          },
          {
            count: stats.duplicateBookmarks,
            className: tone.amber,
            icon: <Copy className="mr-1.5 h-3 w-3" />,
            label: (count: number) =>
              t("settings.import_sessions.badges.duplicates", { count }),
          },
          {
            count: stats.rejectedBookmarks,
            className: tone.red,
            icon: <AlertCircle className="mr-1.5 h-3 w-3" />,
            label: (count: number) =>
              t("settings.import_sessions.badges.failed", { count }),
          },
        ]
      : [
          {
            count: stats.completedBookmarks,
            className: tone.green,
            icon: <CheckCircle2 className="mr-1.5 h-3 w-3" />,
            label: (count: number) =>
              t("settings.import_sessions.badges.completed", { count }),
          },
          {
            count: stats.failedBookmarks,
            className: tone.red,
            icon: <AlertCircle className="mr-1.5 h-3 w-3" />,
            label: (count: number) =>
              t("settings.import_sessions.badges.failed", { count }),
          },
        ]),
  ];

  return (
    <div className="flex flex-wrap gap-2">
      {badges.map(
        ({ count, className, icon, label }) =>
          !!count && (
            <Badge
              key={className + label(count)}
              variant="secondary"
              className={className}
            >
              {icon}
              {label(count)}
            </Badge>
          ),
      )}
    </div>
  );
}
