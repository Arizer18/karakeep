import { useState } from "react";
import { ActionButton } from "@/components/ui/action-button";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  useFormErrors,
} from "@/components/ui/form";
import { toast } from "@/components/ui/sonner";
import { Textarea } from "@/components/ui/textarea";
import { useTranslation } from "@/lib/i18n/client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { useTRPC } from "@karakeep/shared-react/trpc";
import { limitConcurrency } from "@karakeep/shared/concurrency";
import {
  createExecutionPackId,
  EXECUTION_PACK_MAX_FIELD_CHARS,
  EXECUTION_PACK_MAX_RESOURCES,
  renderExecutionPack,
} from "@karakeep/shared/import-export/executionPack";
import type { ZBookmark } from "@karakeep/shared/types/bookmarks";
import type { ZBookmarkList } from "@karakeep/shared/types/lists";
import { getBookmarkDisplayTitle } from "@karakeep/shared/utils/bookmarkUtils";

const MAX_CONCURRENT_FETCHES = 5;
const CHARS_PER_TOKEN = 4;

const newPack = () => ({
  packId: createExecutionPackId(),
  createdAt: new Date(),
});

const zOptionalText = z.string().max(EXECUTION_PACK_MAX_FIELD_CHARS);
const formSchema = z.object({
  objective: zOptionalText.trim().min(1),
  context: zOptionalText,
  constraints: zOptionalText,
  expectedOutcome: zOptionalText,
  includeNotes: z.boolean(),
});
type FormValues = z.infer<typeof formSchema>;

const TEXT_FIELDS = [
  { name: "objective", label: "dialogs.export_pack.objective" },
  { name: "context", label: "dialogs.export_pack.context" },
  { name: "constraints", label: "dialogs.export_pack.constraints" },
  { name: "expectedOutcome", label: "dialogs.export_pack.expected_outcome" },
] as const;

/** Each bookmark's saved text and highlights, null for what failed to load. */
function usePackContents(bookmarkIds: string[]) {
  const api = useTRPC();
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ["executionPackContents", bookmarkIds],
    queryFn: () =>
      Promise.all(
        limitConcurrency(
          bookmarkIds.map((bookmarkId) => async () => {
            const [content, highlights] = await Promise.allSettled([
              queryClient.fetchQuery(
                api.bookmarks.getBookmarkReadableContent.queryOptions(
                  { bookmarkId },
                  { staleTime: 0, gcTime: 0 },
                ),
              ),
              queryClient.fetchQuery(
                api.highlights.getForBookmark.queryOptions(
                  { bookmarkId },
                  { staleTime: 0 },
                ),
              ),
            ]);
            return {
              content: content.status === "fulfilled" ? content.value : null,
              highlights:
                highlights.status === "fulfilled"
                  ? highlights.value.highlights
                  : null,
            };
          }),
          MAX_CONCURRENT_FETCHES,
        ),
      ),
    // Loaded once per opening, so that the file matches the size shown
    staleTime: Infinity,
    gcTime: 0,
  });
}

export function ExportPackDialog({
  bookmarks,
  list,
  open,
  setOpen,
}: {
  bookmarks: ZBookmark[];
  list?: ZBookmarkList;
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const included = bookmarks.slice(0, EXECUTION_PACK_MAX_RESOURCES);
  const {
    data: contents,
    isFetching,
    refetch,
  } = usePackContents(included.map((b) => b.id));

  const form = useForm<FormValues>({
    resolver: zodResolver(
      formSchema,
      useFormErrors({ objective: t("dialogs.export_pack.objective_required") }),
    ),
    defaultValues: {
      objective: "",
      // The pack treats this as the user's own words, so a list that someone
      // else described isn't used.
      context:
        list?.userRole === "owner"
          ? [list.name, list.description].filter(Boolean).join("\n\n")
          : "",
      constraints: "",
      expectedOutcome: "",
      includeNotes: false,
    },
  });

  const render = (values: FormValues, pack: ReturnType<typeof newPack>) =>
    renderExecutionPack({
      ...values,
      ...pack,
      resources: bookmarks.map((bookmark, i) => ({
        bookmark,
        content: contents?.[i]?.content ?? null,
        highlights: contents?.[i]?.highlights ?? null,
      })),
    });

  const watched = useWatch({ control: form.control });
  const values = { ...form.getValues(), ...watched };
  const [previewPack] = useState(newPack);
  const preview = contents ? render(values, previewPack) : null;
  const failedTitles = included
    .filter(
      (_, i) =>
        contents?.[i] && !(contents[i].content && contents[i].highlights),
    )
    .map((b) => getBookmarkDisplayTitle(b) ?? b.id);
  const formatNumber = (n: number) => n.toLocaleString(i18n.language);

  const onCopy = async (values: FormValues) => {
    try {
      await navigator.clipboard.writeText(render(values, newPack()).markdown);
      toast({ description: t("dialogs.export_pack.copied") });
    } catch {
      // Browsers only allow it on https pages and localhost
      toast({
        variant: "destructive",
        description: t("dialogs.export_pack.copy_failed"),
      });
    }
  };

  const onDownload = (values: FormValues) => {
    const { markdown } = render(values, newPack());
    const url = URL.createObjectURL(
      new Blob([markdown], { type: "text/markdown;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `karakeep-pack-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
    toast({ description: t("dialogs.export_pack.downloaded") });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <Form {...form}>
          <form
            className="contents"
            onSubmit={(e) => form.handleSubmit(onDownload)(e)}
            noValidate
          >
            <DialogHeader>
              <DialogTitle>
                {t("dialogs.export_pack.title", { count: bookmarks.length })}
              </DialogTitle>
              <DialogDescription>
                {t("dialogs.export_pack.description")}
              </DialogDescription>
            </DialogHeader>
            <DialogBody className="space-y-4">
              {TEXT_FIELDS.map(({ name, label }) => (
                <FormField
                  key={name}
                  control={form.control}
                  name={name}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t(label)}</FormLabel>
                      <FormControl>
                        <Textarea
                          rows={2}
                          className="min-h-16"
                          required={name === "objective"}
                          placeholder={
                            name === "objective"
                              ? t("dialogs.export_pack.objective_placeholder")
                              : undefined
                          }
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ))}
              <FormField
                control={form.control}
                name="includeNotes"
                render={({ field: { value, onChange, ...field } }) => (
                  <FormItem>
                    <div className="flex items-center gap-2 max-sm:min-h-11">
                      <FormControl>
                        <input
                          {...field}
                          type="checkbox"
                          className="size-4 shrink-0 accent-primary"
                          checked={value}
                          onChange={(e) => onChange(e.target.checked)}
                        />
                      </FormControl>
                      <FormLabel>
                        {t("dialogs.export_pack.include_notes")}
                      </FormLabel>
                    </div>
                    <FormDescription>
                      {t("dialogs.export_pack.include_notes_help")}
                    </FormDescription>
                  </FormItem>
                )}
              />
              <div
                aria-live="polite"
                className="space-y-1 text-sm text-muted-foreground"
              >
                <p>
                  {preview && !isFetching
                    ? t("dialogs.export_pack.size", {
                        characters: formatNumber(preview.markdown.length),
                        tokens: formatNumber(
                          Math.ceil(preview.markdown.length / CHARS_PER_TOKEN),
                        ),
                      })
                    : t("dialogs.export_pack.loading")}
                </p>
                {!!preview?.truncatedCount && (
                  <p>
                    {t("dialogs.export_pack.truncated", {
                      count: preview.truncatedCount,
                    })}
                  </p>
                )}
                {!!preview?.omittedCount && (
                  <p>
                    {t("dialogs.export_pack.omitted", {
                      count: preview.omittedCount,
                      max: EXECUTION_PACK_MAX_RESOURCES,
                    })}
                  </p>
                )}
                {failedTitles.length > 0 && !isFetching && (
                  <p className="text-destructive">
                    {t("dialogs.export_pack.failed", {
                      titles: failedTitles.join(", "),
                    })}{" "}
                    <button
                      type="button"
                      className="font-medium underline underline-offset-4"
                      onClick={() => refetch()}
                    >
                      {t("dialogs.export_pack.try_again")}
                    </button>
                  </p>
                )}
              </div>
            </DialogBody>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={!preview || isFetching}
                onClick={(e) => form.handleSubmit(onCopy)(e)}
              >
                {t("actions.copy")}
              </Button>
              <ActionButton
                type="submit"
                ignoreDemoMode
                loading={!preview || isFetching}
              >
                {t("actions.download")}
              </ActionButton>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
