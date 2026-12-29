"use client";

import { Button } from "@/components/ui/button";
import { StatTile } from "@/components/ui/stat-tile";
import { formatLocalDate } from "@/lib/date-format";
import { useTranslation } from "@/lib/i18n/client";
import { CalendarRange, FileWarning, Folder, Upload } from "lucide-react";

import type {
  ImportSkipReason,
  ImportSummary,
} from "@karakeep/shared/import-export";

export interface ImportPreviewData {
  name: string;
  summary: ImportSummary;
  /** Files left out of the import, with a reason key. */
  ignoredFiles: { name: string; reason: string }[];
}

const MAX_LISTS_SHOWN = 3;

/** What the export held that won't be imported, one line per reason. */
export function useNotImportedLines() {
  const { t } = useTranslation();
  const skippedLine = (reason: ImportSkipReason, count: number) =>
    reason === "missing_link"
      ? t("settings.import.skipped_missing_link", { count })
      : t("settings.import.skipped_unsupported_link", { count });
  const ignoredLine = (file: { name: string; reason: string }) => {
    const name = file.name;
    switch (file.reason) {
      case "json_preferred":
        return t("settings.import.ignored_json_preferred", { name });
      case "encrypted":
        return t("settings.import.ignored_encrypted", { name });
      case "unsupported_compression":
        return t("settings.import.ignored_unsupported_compression", { name });
      case "too_large":
        return t("settings.import.ignored_too_large", { name });
      case "corrupt":
        return t("settings.import.ignored_corrupt", { name });
      default:
        return t("settings.import.ignored_invalid_file", { name });
    }
  };
  return ({ summary, ignoredFiles }: ImportPreviewData) => [
    ...Object.entries(summary.skipped)
      .filter(([, count]) => count > 0)
      .map(([reason, count]) => skippedLine(reason as ImportSkipReason, count)),
    ...ignoredFiles.map(ignoredLine),
  ];
}

/** What an import will add, shown before anything is staged. */
export function ImportPreview({
  preview,
  onImport,
  onCancel,
}: {
  preview: ImportPreviewData;
  onImport: () => void;
  onCancel: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { summary } = preview;
  const formatDate = (seconds: number) =>
    formatLocalDate(new Date(seconds * 1000), "PP", i18n.language);

  const notImported = useNotImportedLines()(preview);

  const shownLists = summary.lists.slice(0, MAX_LISTS_SHOWN).join(", ");
  const moreLists = summary.lists.length - MAX_LISTS_SHOWN;

  return (
    <section
      aria-labelledby="import-preview-title"
      className="space-y-4 rounded-lg border bg-muted/30 p-4"
    >
      <div className="space-y-1">
        <h3 id="import-preview-title" className="text-sm font-medium">
          {t("settings.import.preview_title")}
          <span className="font-normal text-muted-foreground">
            {" "}
            · {preview.name}
          </span>
        </h3>
        <p className="text-[13px] leading-[18px] text-muted-foreground">
          {t("settings.import.preview_description")}
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <StatTile
          label={t("settings.import.preview_items")}
          icon={Upload}
          value={summary.total}
          helper={
            summary.kinds &&
            [
              t("settings.import.preview_posts", { count: summary.kinds.post }),
              t("settings.import.preview_reels", { count: summary.kinds.reel }),
              t("settings.import.preview_videos", {
                count: summary.kinds.video,
              }),
            ].join(", ")
          }
        />
        <StatTile
          label={t("settings.import.preview_lists")}
          icon={Folder}
          value={summary.lists.length}
          helper={
            summary.lists.length > 0 &&
            (moreLists > 0 ? `${shownLists}, +${moreLists}` : shownLists)
          }
        />
        <StatTile
          label={t("settings.import.preview_saved_dates")}
          icon={CalendarRange}
          value={
            summary.dateRange ? (
              <span className="text-base">
                {formatDate(summary.dateRange.first)} –{" "}
                {formatDate(summary.dateRange.last)}
              </span>
            ) : (
              <span className="text-base">
                {t("settings.import.preview_no_dates")}
              </span>
            )
          }
          helper={
            summary.dateRange
              ? summary.undated > 0 &&
                t("settings.import.preview_undated", {
                  count: summary.undated,
                })
              : summary.kinds && t("settings.import.preview_no_dates_helper")
          }
        />
      </div>
      {notImported.length > 0 && (
        <div className="space-y-1 text-sm">
          <p className="flex items-center gap-2 font-medium">
            <FileWarning className="size-4 text-muted-foreground" />
            {t("settings.import.preview_not_imported")}
          </p>
          <ul className="list-disc space-y-0.5 pl-10 text-muted-foreground">
            {notImported.map((line) => (
              <li key={line} className="break-words">
                {line}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onCancel}>
          {t("actions.cancel")}
        </Button>
        <Button onClick={onImport} disabled={summary.total === 0}>
          {t("settings.import.import_action")}
        </Button>
      </div>
    </section>
  );
}
