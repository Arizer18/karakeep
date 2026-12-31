import type { ReactNode } from "react";
import { useEffect, useId, useRef, useState } from "react";
import SidebarSectionHeading from "@/components/shared/sidebar/SidebarSectionHeading";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { useClientConfig } from "@/lib/clientConfig";
import { formatLocalDate } from "@/lib/date-format";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { Sparkles, X } from "lucide-react";

import { useTRPC } from "@karakeep/shared-react/trpc";
import type {
  ZBookmarkMetadata,
  ZFreshness,
  ZResourceStatus,
  ZResourceType,
  ZVerification,
} from "@karakeep/shared/types/bookmarkMetadata";
import {
  MAX_METADATA_APPLICATION_LENGTH,
  MAX_METADATA_SUBJECT_LENGTH,
} from "@karakeep/shared/types/bookmarkMetadata";
import type { ZBookmark } from "@karakeep/shared/types/bookmarks";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";

import { ICON_CONTROL_CLASS, IconTooltip } from "./IconControl";
import {
  AUTOMATIC,
  ResourceSelect,
  useResourceOptions,
} from "./ResourceMetadataSelect";
import { useResourceMetadata } from "./useResourceMetadata";

// Reads as plain text until it's hovered or focused, as there are many of them
const QUIET_CONTROL_CLASS =
  "h-8 border-transparent bg-transparent px-2 py-1 text-sm shadow-none hover:bg-accent dark:bg-transparent dark:hover:bg-accent max-sm:h-11 [@media(pointer:coarse)]:h-11";

function Row({
  id,
  label,
  children,
}: {
  id?: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-1">
      <label
        htmlFor={id}
        className="flex h-8 items-center text-sm text-muted-foreground max-sm:h-11 [@media(pointer:coarse)]:h-11"
      >
        {label}
      </label>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function Source({ children }: { children: ReactNode }) {
  return <span className="text-xs text-muted-foreground"> · {children}</span>;
}

/** Never looks like a value: it's only one once the user takes it over. */
function Suggestion({
  field,
  children,
  disabled,
  onUse,
}: {
  field: string;
  children: string;
  disabled: boolean;
  onUse: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="my-1 flex items-center gap-2 rounded-md border border-dashed py-1 pl-2 pr-1 text-xs text-muted-foreground">
      <Sparkles aria-hidden className="size-3 shrink-0" />
      <p className="min-w-0 flex-1 break-words py-0.5">
        {t("resource.suggestion")} {children}
      </p>
      <Button
        variant="ghost"
        size="none"
        disabled={disabled}
        aria-label={t("resource.use_suggestion_for", { field })}
        className="h-6 shrink-0 px-2 text-xs max-sm:size-11 [@media(pointer:coarse)]:size-11"
        onClick={onUse}
      >
        {t("resource.use_suggestion")}
      </Button>
    </div>
  );
}

/** Saved on leaving the field, and on unmount: Escape closes the preview. */
function useTextDraft(saved: string, onSave: (text: string | null) => void) {
  const [value, setValue] = useState(saved);
  const draftRef = useRef<string | null>(null);

  const commit = () => {
    const draft = draftRef.current?.trim();
    if (draft === undefined) {
      return;
    }
    draftRef.current = null;
    setValue(draft);
    if (draft !== saved) {
      onSave(draft || null);
    }
  };
  const commitRef = useRef(commit);
  useEffect(() => {
    commitRef.current = commit;
  });

  useEffect(() => {
    // The browser asks before a closing tab drops what's still being typed
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (draftRef.current !== null) {
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      commitRef.current();
    };
  }, []);

  useEffect(() => {
    if (draftRef.current === null) {
      setValue(saved);
    }
  }, [saved]);

  return {
    value,
    onBlur: commit,
    onChange: (text: string) => {
      draftRef.current = text;
      setValue(text);
    },
  };
}

function SubjectInput({
  id,
  saved,
  disabled,
  onSave,
}: {
  id: string;
  saved: string;
  disabled: boolean;
  onSave: (subject: string | null) => void;
}) {
  const { t } = useTranslation();
  const api = useTRPC();
  const draft = useTextDraft(saved, onSave);
  const [focused, setFocused] = useState(false);
  const { data } = useQuery(
    api.bookmarkMetadata.subjects.queryOptions(undefined, { enabled: focused }),
  );
  return (
    <>
      <Input
        id={id}
        list={`${id}-used`}
        value={draft.value}
        disabled={disabled}
        maxLength={MAX_METADATA_SUBJECT_LENGTH}
        placeholder={t("resource.subject_placeholder")}
        autoComplete="off"
        title={draft.value}
        className={cn(QUIET_CONTROL_CLASS, "text-ellipsis")}
        onFocus={() => setFocused(true)}
        onBlur={draft.onBlur}
        onChange={(e) => draft.onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            draft.onBlur();
          }
        }}
      />
      <datalist id={`${id}-used`}>
        {data?.subjects.map((subject) => (
          <option key={subject}>{subject}</option>
        ))}
      </datalist>
    </>
  );
}

function ApplicationInput({
  id,
  saved,
  disabled,
  onSave,
}: {
  id: string;
  saved: string;
  disabled: boolean;
  onSave: (application: string | null) => void;
}) {
  const { t } = useTranslation();
  const draft = useTextDraft(saved, onSave);
  return (
    <Textarea
      id={id}
      rows={1}
      value={draft.value}
      disabled={disabled}
      maxLength={MAX_METADATA_APPLICATION_LENGTH}
      placeholder={t("resource.application_placeholder")}
      className={cn(
        QUIET_CONTROL_CLASS,
        // As tall as its text, up to a point
        "h-auto max-h-40 min-h-8 resize-none py-1.5 [field-sizing:content] max-sm:h-auto max-sm:min-h-11 max-sm:py-3 [@media(pointer:coarse)]:h-auto [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:py-3",
      )}
      onBlur={draft.onBlur}
      onChange={(e) => draft.onChange(e.target.value)}
    />
  );
}

function ReviewDate({
  id,
  date,
  isDue,
  disabled,
  onChange,
}: {
  id: string;
  date: Date | null;
  isDue: boolean;
  disabled: boolean;
  onChange: (date: Date | null) => void;
}) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [today] = useState(() => new Date());
  return (
    <div className="flex items-center">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            variant="ghost"
            size="none"
            disabled={disabled}
            className={cn(
              QUIET_CONTROL_CLASS,
              "min-w-0 flex-1 justify-start font-normal",
              !date && "text-muted-foreground",
            )}
          >
            <span className="truncate">
              {date
                ? formatLocalDate(date, "PP", i18n.language)
                : t("resource.set_date")}
              {isDue && (
                <span className="font-medium">
                  {" "}
                  · {t("resource.review_is_due")}
                </span>
              )}
            </span>
          </Button>
        </PopoverTrigger>
        <PopoverContent
          className="w-auto p-0"
          align="start"
          collisionPadding={8}
        >
          <Calendar
            mode="single"
            autoFocus
            selected={date ?? undefined}
            defaultMonth={date ?? undefined}
            startMonth={today}
            disabled={{ before: today }}
            onSelect={(day) => {
              setOpen(false);
              if (day) {
                onChange(day);
              }
            }}
          />
        </PopoverContent>
      </Popover>
      {date && (
        <IconTooltip label={t("resource.clear_date")}>
          <Button
            variant="ghost"
            size="none"
            disabled={disabled}
            aria-label={t("resource.clear_date")}
            className={ICON_CONTROL_CLASS}
            onClick={() => onChange(null)}
          >
            <X className="size-4" />
          </Button>
        </IconTooltip>
      )}
    </div>
  );
}

function MetadataFields({
  bookmark,
  saved,
}: {
  bookmark: ZBookmark;
  saved: ZBookmarkMetadata;
}) {
  const { t, i18n } = useTranslation();
  const disabled = !!useClientConfig().demoMode;
  const id = useId();
  const options = useResourceOptions();
  const [now] = useState(() => new Date());
  const { metadata, status, save } = useResourceMetadata(bookmark.id, saved);
  const formatDate = (date: Date) => formatLocalDate(date, "PP", i18n.language);

  const isTypeAutomatic = metadata.resourceTypeSource !== "user";
  const isFreshnessAutomatic = metadata.freshnessSource !== "user";
  const { suggestions } = metadata;
  // Only where the user hasn't decided
  const suggestedType =
    isTypeAutomatic && suggestions?.resourceType !== metadata.resourceType
      ? suggestions?.resourceType
      : null;
  const suggestedSubject = !metadata.subject && suggestions?.subject;
  const suggestedApplication =
    !metadata.application && suggestions?.application;

  const statusText = {
    idle: "",
    saving: t("preview.saving"),
    saved: t("preview.saved"),
    failed: t("preview.save_failed"),
  }[status];

  return (
    <section className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <SidebarSectionHeading>{t("resource.title")}</SidebarSectionHeading>
        <span
          role="status"
          className={cn(
            "text-xs",
            status === "failed" ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {statusText}
        </span>
      </div>

      <Row id={`${id}-status`} label={t("resource.fields.status")}>
        <ResourceSelect
          id={`${id}-status`}
          value={metadata.status}
          options={options.status}
          disabled={disabled}
          className={QUIET_CONTROL_CLASS}
          onChange={(value) => save({ status: value as ZResourceStatus })}
        />
      </Row>

      <Row id={`${id}-type`} label={t("resource.fields.type")}>
        <ResourceSelect
          id={`${id}-type`}
          value={
            isTypeAutomatic ? AUTOMATIC : (metadata.resourceType ?? AUTOMATIC)
          }
          options={options.resourceType}
          disabled={disabled}
          className={QUIET_CONTROL_CLASS}
          onChange={(value) =>
            save({
              resourceType:
                value === AUTOMATIC ? null : (value as ZResourceType),
            })
          }
        >
          {metadata.resourceType ? (
            <>
              {t(`resource.type.${metadata.resourceType}`)}
              {isTypeAutomatic && (
                <Source>
                  {bookmark.content.type === BookmarkTypes.LINK
                    ? t("resource.source.link")
                    : t("resource.source.automatic")}
                </Source>
              )}
            </>
          ) : (
            <span className="text-muted-foreground">
              {t("resource.not_set")}
            </span>
          )}
        </ResourceSelect>
        {suggestedType && (
          <Suggestion
            field={t("resource.fields.type")}
            disabled={disabled}
            onUse={() => save({ resourceType: suggestedType })}
          >
            {t(`resource.type.${suggestedType}`)}
          </Suggestion>
        )}
      </Row>

      <Row id={`${id}-subject`} label={t("resource.fields.subject")}>
        <SubjectInput
          id={`${id}-subject`}
          saved={metadata.subject ?? ""}
          disabled={disabled}
          onSave={(subject) => save({ subject })}
        />
        {suggestedSubject && (
          <Suggestion
            field={t("resource.fields.subject")}
            disabled={disabled}
            onUse={() => save({ subject: suggestedSubject })}
          >
            {suggestedSubject}
          </Suggestion>
        )}
      </Row>

      <Row id={`${id}-application`} label={t("resource.fields.application")}>
        <ApplicationInput
          id={`${id}-application`}
          saved={metadata.application ?? ""}
          disabled={disabled}
          onSave={(application) => save({ application })}
        />
        {suggestedApplication && (
          <Suggestion
            field={t("resource.fields.application")}
            disabled={disabled}
            onUse={() => save({ application: suggestedApplication })}
          >
            {suggestedApplication}
          </Suggestion>
        )}
      </Row>

      <Row id={`${id}-freshness`} label={t("resource.fields.freshness")}>
        <ResourceSelect
          id={`${id}-freshness`}
          value={isFreshnessAutomatic ? AUTOMATIC : metadata.freshness}
          options={options.freshness}
          disabled={disabled}
          className={QUIET_CONTROL_CLASS}
          onChange={(value) =>
            save({
              freshness: value === AUTOMATIC ? null : (value as ZFreshness),
            })
          }
        >
          {t(`resource.freshness.${metadata.freshness}`)}
          {isFreshnessAutomatic && (
            <Source>
              {metadata.freshnessSource === "crawl"
                ? t("resource.source.crawl")
                : t("resource.source.automatic")}
            </Source>
          )}
        </ResourceSelect>
      </Row>

      <Row id={`${id}-verification`} label={t("resource.fields.verification")}>
        <ResourceSelect
          id={`${id}-verification`}
          value={metadata.verification}
          options={options.verification}
          disabled={disabled}
          className={QUIET_CONTROL_CLASS}
          onChange={(value) => save({ verification: value as ZVerification })}
        >
          {t(`resource.verification.${metadata.verification}`)}
          {metadata.lastVerifiedAt && (
            <Source>{formatDate(metadata.lastVerifiedAt)}</Source>
          )}
        </ResourceSelect>
      </Row>

      <Row label={t("resource.fields.reviewed")}>
        <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-2 pl-2 text-sm max-sm:min-h-11">
          <span
            className={cn(!metadata.lastReviewedAt && "text-muted-foreground")}
          >
            {metadata.lastReviewedAt
              ? formatDate(metadata.lastReviewedAt)
              : t("resource.never")}
          </span>
          <Button
            variant="ghost"
            size="none"
            disabled={disabled}
            className="h-8 px-2 text-xs font-medium max-sm:h-11 [@media(pointer:coarse)]:h-11"
            onClick={() => save({ markReviewed: true })}
          >
            {t("resource.mark_reviewed")}
          </Button>
        </div>
      </Row>

      <Row id={`${id}-due`} label={t("resource.fields.review_due")}>
        <ReviewDate
          id={`${id}-due`}
          date={metadata.reviewDueAt}
          // What's archived doesn't ask for a review
          isDue={
            metadata.status !== "archived" &&
            !!metadata.reviewDueAt &&
            metadata.reviewDueAt <= now
          }
          disabled={disabled}
          onChange={(reviewDueAt) => save({ reviewDueAt })}
        />
      </Row>
    </section>
  );
}

/** Left out when there's no metadata: it's private to the owner, and old servers have none. */
export function ResourceMetadataSection({ bookmark }: { bookmark: ZBookmark }) {
  if (!bookmark.metadata) {
    return null;
  }
  return (
    <>
      <MetadataFields bookmark={bookmark} saved={bookmark.metadata} />
      <Separator />
    </>
  );
}
