import type { ReactNode } from "react";
import { useId, useState } from "react";
import { ActionButton } from "@/components/ui/action-button";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { toast } from "@/components/ui/sonner";
import { useSession } from "@/lib/auth/client";
import { formatLocalDate } from "@/lib/date-format";
import { useTranslation } from "@/lib/i18n/client";
import { CalendarIcon } from "lucide-react";

import { useUpdateBookmarkMetadata } from "@karakeep/shared-react/hooks/bookmarkMetadata";
import type {
  ZFreshness,
  ZResourceStatus,
  ZResourceType,
  ZVerification,
} from "@karakeep/shared/types/bookmarkMetadata";
import { MAX_METADATA_BULK_UPDATE } from "@karakeep/shared/types/bookmarkMetadata";
import type { ZBookmark } from "@karakeep/shared/types/bookmarks";

import {
  AUTOMATIC,
  ResourceSelect,
  useResourceOptions,
} from "../preview/ResourceMetadataSelect";
import type { MetadataPatch } from "../preview/useResourceMetadata";

const NO_CHANGE = "no_change";

/** Each request succeeds or fails as a whole. Returns the ids of the failed ones. */
export async function updateInChunks(
  bookmarkIds: string[],
  update: (bookmarkIds: string[]) => Promise<unknown>,
) {
  const failed: string[] = [];
  for (let i = 0; i < bookmarkIds.length; i += MAX_METADATA_BULK_UPDATE) {
    const chunk = bookmarkIds.slice(i, i + MAX_METADATA_BULK_UPDATE);
    try {
      await update(chunk);
    } catch {
      failed.push(...chunk);
    }
  }
  return failed;
}

function FieldRow({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

export function BulkMetadataModal({
  bookmarks,
  open,
  setOpen,
  onDone,
}: {
  bookmarks: ZBookmark[];
  open: boolean;
  setOpen: (open: boolean) => void;
  onDone: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { data: session } = useSession();
  const id = useId();
  const options = useResourceOptions();
  // Kept from the opening, as saving can take bookmarks off the page behind
  // this. One that isn't the user's would fail the whole request.
  const [selected] = useState(() => {
    const own = bookmarks.filter((b) => b.userId === session?.user?.id);
    return {
      ids: own.map((b) => b.id),
      foreignCount: bookmarks.length - own.length,
    };
  });
  const [failedIds, setFailedIds] = useState<string[]>([]);
  const [patch, setPatch] = useState<MetadataPatch>({});
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [today] = useState(() => new Date());
  const [isSaving, setIsSaving] = useState(false);
  const { mutateAsync } = useUpdateBookmarkMetadata();

  const total = selected.ids.length;
  const disabled = isSaving || total === 0;

  const change = <K extends keyof MetadataPatch>(
    field: K,
    value: MetadataPatch[K],
  ) => {
    setPatch((previous) => {
      const next = { ...previous };
      if (value === undefined) {
        delete next[field];
      } else {
        next[field] = value;
      }
      return next;
    });
    // A different change is for the whole selection again
    setFailedIds([]);
  };

  const selectProps = (field: keyof typeof options) => ({
    id: `${id}-${field}`,
    value: patch[field] === undefined ? NO_CHANGE : (patch[field] ?? AUTOMATIC),
    options: [
      { value: NO_CHANGE, label: t("resource.bulk.no_change") },
      ...options[field],
    ],
    disabled,
    onChange: (value: string) =>
      change(
        field,
        value === NO_CHANGE
          ? undefined
          : value === AUTOMATIC
            ? null
            : (value as ZResourceStatus &
                ZResourceType &
                ZFreshness &
                ZVerification),
      ),
  });

  const onApply = async () => {
    setIsSaving(true);
    const failed = await updateInChunks(
      failedIds.length > 0 ? failedIds : selected.ids,
      (bookmarkIds) => mutateAsync({ bookmarkIds, ...patch }),
    );
    setIsSaving(false);
    setFailedIds(failed);
    if (failed.length > 0) {
      return;
    }
    toast({ description: t("resource.bulk.updated", { count: total }) });
    setOpen(false);
    onDone();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !isSaving && setOpen(next)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {t("resource.bulk.title", { count: total })}
          </DialogTitle>
          <DialogDescription>
            {total === 0
              ? t("resource.bulk.none_yours")
              : t("resource.bulk.description")}
            {total > 0 &&
              selected.foreignCount > 0 &&
              ` ${t("resource.bulk.not_yours", { count: selected.foreignCount })}`}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-3">
          <FieldRow id={`${id}-status`} label={t("resource.fields.status")}>
            <ResourceSelect {...selectProps("status")} />
          </FieldRow>
          <FieldRow id={`${id}-resourceType`} label={t("resource.fields.type")}>
            <ResourceSelect {...selectProps("resourceType")} />
          </FieldRow>
          <FieldRow
            id={`${id}-freshness`}
            label={t("resource.fields.freshness")}
          >
            <ResourceSelect {...selectProps("freshness")} />
          </FieldRow>
          <FieldRow
            id={`${id}-verification`}
            label={t("resource.fields.verification")}
          >
            <ResourceSelect {...selectProps("verification")} />
          </FieldRow>
          <FieldRow id={`${id}-due`} label={t("resource.fields.review_due")}>
            <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
              <PopoverTrigger asChild>
                <Button
                  id={`${id}-due`}
                  variant="outline"
                  disabled={disabled}
                  className="justify-between px-3 font-normal max-sm:h-11"
                >
                  {patch.reviewDueAt
                    ? formatLocalDate(patch.reviewDueAt, "PP", i18n.language)
                    : patch.reviewDueAt === null
                      ? t("resource.bulk.clear_date")
                      : t("resource.bulk.no_change")}
                  <CalendarIcon className="size-4 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                className="w-auto p-0"
                align="end"
                collisionPadding={8}
              >
                <Calendar
                  mode="single"
                  autoFocus
                  selected={patch.reviewDueAt ?? undefined}
                  startMonth={today}
                  disabled={{ before: today }}
                  onSelect={(day) => {
                    if (day) {
                      change("reviewDueAt", day);
                    }
                    setCalendarOpen(false);
                  }}
                />
                <div className="flex gap-2 border-t p-2">
                  {(
                    [
                      ["resource.bulk.no_change", undefined],
                      ["resource.bulk.clear_date", null],
                    ] as const
                  ).map(([label, value]) => (
                    <Button
                      key={label}
                      variant="ghost"
                      size="sm"
                      className="flex-1 max-sm:h-11"
                      onClick={() => {
                        change("reviewDueAt", value);
                        setCalendarOpen(false);
                      }}
                    >
                      {t(label)}
                    </Button>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
          </FieldRow>
          <label className="flex w-fit items-center gap-2 text-sm font-medium max-sm:min-h-11">
            <input
              type="checkbox"
              className="size-4 shrink-0 accent-primary"
              checked={!!patch.markReviewed}
              disabled={disabled}
              onChange={(e) =>
                change("markReviewed", e.target.checked || undefined)
              }
            />
            {t("resource.mark_reviewed")}
          </label>
          {failedIds.length > 0 && !isSaving && (
            <p role="alert" className="text-sm text-destructive">
              {t("resource.bulk.partly_failed", {
                updated: total - failedIds.length,
                total,
              })}
            </p>
          )}
        </DialogBody>
        <DialogFooter>
          <Button
            variant="outline"
            className="max-sm:h-11"
            disabled={isSaving}
            onClick={() => setOpen(false)}
          >
            {t("actions.cancel")}
          </Button>
          <ActionButton
            className="max-sm:h-11"
            loading={isSaving}
            disabled={disabled || Object.keys(patch).length === 0}
            onClick={onApply}
          >
            {failedIds.length > 0
              ? t("resource.bulk.try_again")
              : t("resource.bulk.apply")}
          </ActionButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
