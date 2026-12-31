"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/sonner";
import LoadingSpinner from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useClientConfig } from "@/lib/clientConfig";
import { useTranslation } from "@/lib/i18n/client";
import { useQuery } from "@tanstack/react-query";
import { Check, ListPlus } from "lucide-react";

import { useAddBookmarkToList } from "@karakeep/shared-react/hooks/lists";
import { useTRPC } from "@karakeep/shared-react/trpc";
import {
  MAX_LIST_DESCRIPTION_LENGTH,
  ZBookmarkList,
} from "@karakeep/shared/types/lists";

/**
 * Finds the user's bookmarks that share words with what a manual list is for.
 * Nothing is remembered: every opening starts over from the list's description.
 */
export function ListSuggestions({ list }: { list: ZBookmarkList }) {
  const { t } = useTranslation();
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          className="gap-2 max-sm:w-11 max-sm:px-0"
          aria-label={t("lists.matches.find")}
        >
          <ListPlus className="size-4 shrink-0" />
          <span className="max-sm:hidden">{t("lists.matches.find")}</span>
        </Button>
      </DialogTrigger>
      <DialogContent
        size="lg"
        onOpenAutoFocus={(e) => {
          // With matches on their way, focusing the text would only bring up a
          // phone's keyboard over them.
          if (
            list.description?.trim() &&
            e.currentTarget instanceof HTMLElement
          ) {
            e.preventDefault();
            e.currentTarget.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("lists.matches.title")}</DialogTitle>
          <DialogDescription>
            {t("lists.matches.description")}
          </DialogDescription>
        </DialogHeader>
        <MatchFinder list={list} />
      </DialogContent>
    </Dialog>
  );
}

function MatchFinder({ list }: { list: ZBookmarkList }) {
  const { t } = useTranslation();
  const [text, setText] = useState(list.description ?? "");
  const [goal, setGoal] = useState(text.trim());
  const api = useTRPC();
  const { data, isError, isFetching, refetch } = useQuery(
    api.lists.findMatches.queryOptions(
      { listId: list.id, goal },
      {
        enabled: goal.length > 0,
        // Added bookmarks stop matching, so results only change when asked to
        // and are never reused.
        gcTime: 0,
        staleTime: Infinity,
        retry: false,
      },
    ),
  );

  const find = () => {
    const nextGoal = text.trim();
    if (nextGoal === goal) {
      refetch();
    } else {
      setGoal(nextGoal);
    }
  };

  return (
    // The text scrolls with the matches, to leave room for them on low screens.
    <DialogBody className="space-y-4">
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          find();
        }}
      >
        <Label htmlFor="list-goal">{t("lists.matches.goal")}</Label>
        <Textarea
          id="list-goal"
          rows={3}
          value={text}
          maxLength={MAX_LIST_DESCRIPTION_LENGTH}
          placeholder={t("lists.matches.goal_placeholder")}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            {t("lists.matches.goal_not_saved")}
          </p>
          <Button
            type="submit"
            className="shrink-0 [@media(pointer:coarse)]:h-11"
            disabled={!text.trim() || isFetching}
          >
            {t("lists.matches.find")}
          </Button>
        </div>
      </form>
      <div aria-live="polite" aria-busy={isFetching}>
        {!goal ? (
          <Message title={t("lists.matches.no_goal")} />
        ) : isFetching ? (
          <LoadingSpinner className="mx-auto my-8" />
        ) : isError || !data ? (
          <Message title={t("lists.matches.failed")}>
            <Button
              variant="outline"
              className="mt-3 [@media(pointer:coarse)]:h-11"
              onClick={() => refetch()}
            >
              {t("actions.retry")}
            </Button>
          </Message>
        ) : (
          <>
            {data.matches.length === 0 ? (
              <Message title={t("lists.matches.none")}>
                {t("lists.matches.none_description")}
              </Message>
            ) : (
              <>
                {(list.hasCollaborators || list.public) && (
                  <p className="pb-2 text-xs text-muted-foreground">
                    {t("lists.matches.shared_list")}
                  </p>
                )}
                <ul className="divide-y">
                  {data.matches.map((match) => (
                    <MatchRow
                      key={match.bookmarkId}
                      listId={list.id}
                      match={match}
                    />
                  ))}
                </ul>
              </>
            )}
            {data.onlyRecent && (
              <p className="pt-2 text-xs text-muted-foreground">
                {t("lists.matches.only_recent")}
              </p>
            )}
          </>
        )}
      </div>
    </DialogBody>
  );
}

function Message({
  title,
  children,
}: {
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="py-6 text-center text-sm text-muted-foreground">
      <p className="font-medium text-foreground">{title}</p>
      {children}
    </div>
  );
}

function MatchRow({
  listId,
  match,
}: {
  listId: string;
  match: {
    bookmarkId: string;
    title?: string | null;
    url: string | null;
    matchedWords: string[];
  };
}) {
  const { t } = useTranslation();
  const demoMode = !!useClientConfig().demoMode;
  const {
    mutate: addToList,
    isPending,
    isSuccess,
  } = useAddBookmarkToList({
    onError: () => {
      toast({
        variant: "destructive",
        title: t("common.something_went_wrong"),
      });
    },
  });
  const title = match.title || match.url || t("common.untitled");
  return (
    <li className="flex items-center gap-3 py-2">
      <div className="min-w-0 flex-1">
        <Link
          href={`/dashboard/preview/${match.bookmarkId}`}
          target="_blank"
          className="flex items-center rounded-sm text-sm font-medium outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 max-sm:min-h-11 [@media(pointer:coarse)]:min-h-11"
        >
          <span className="line-clamp-2 break-words">{title}</span>
        </Link>
        <p className="break-words text-xs text-muted-foreground">
          {t("lists.matches.matched_words", {
            words: match.matchedWords.join(", "),
          })}
        </p>
      </div>
      <Button
        variant={isSuccess ? "ghost" : "outline"}
        className="shrink-0 gap-1 aria-disabled:cursor-default aria-disabled:opacity-60 [@media(pointer:coarse)]:h-11"
        disabled={demoMode}
        // Not `disabled`, which would drop the keyboard focus on every add.
        aria-disabled={isPending || isSuccess}
        aria-label={t(
          isSuccess ? "lists.matches.added_named" : "lists.matches.add_named",
          { name: title },
        )}
        onClick={() => {
          if (!isPending && !isSuccess) {
            addToList({ listId, bookmarkId: match.bookmarkId });
          }
        }}
      >
        {isSuccess && <Check className="size-4" />}
        {isSuccess ? t("lists.matches.added") : t("actions.add")}
      </Button>
    </li>
  );
}
