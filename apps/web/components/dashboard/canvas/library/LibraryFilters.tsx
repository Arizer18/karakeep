"use client";

import { useState } from "react";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, Hash, List, Text, X } from "lucide-react";

import { useTRPC } from "@karakeep/shared-react/trpc";

import type { LibraryFilters, LibraryKind, LibrarySort } from "./libraryQuery";
import { LIBRARY_KINDS } from "./libraryQuery";

const chip =
  "inline-flex h-8 shrink-0 items-center gap-1 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-7";
const chipIdle =
  "border-border bg-background text-muted-foreground hover:bg-accent hover:text-accent-foreground";
const chipActive = "border-primary bg-primary text-primary-foreground";

export function KindChips({
  value,
  onChange,
}: {
  value: LibraryKind;
  onChange: (kind: LibraryKind) => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      role="radiogroup"
      aria-label={t("canvases.library.filter_type")}
      className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {LIBRARY_KINDS.map((kind) => (
        <button
          key={kind}
          type="button"
          role="radio"
          aria-checked={value === kind}
          onClick={() => onChange(kind)}
          className={cn(chip, value === kind ? chipActive : chipIdle)}
        >
          {t(`canvases.library.kinds.${kind}`)}
        </button>
      ))}
    </div>
  );
}

function PickerChip({
  icon,
  label,
  value,
  onClear,
  children,
  open,
  onOpenChange,
}: {
  icon: React.ReactNode;
  label: string;
  value: string | null;
  onClear: () => void;
  children: React.ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <div
        className={cn(
          chip,
          "max-w-[11rem] px-0",
          value ? chipActive : chipIdle,
        )}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            className={cn(
              "flex h-full min-w-0 items-center gap-1 rounded-full pl-2.5 focus-visible:outline-none",
              value ? "pr-1" : "pr-2.5",
            )}
          >
            {icon}
            <span className="truncate">{value ?? label}</span>
            {!value && <ChevronDown className="size-3 shrink-0" aria-hidden />}
          </button>
        </PopoverTrigger>
        {value && (
          <button
            type="button"
            aria-label={t("canvases.library.clear_value", { name: value })}
            onClick={onClear}
            className="mr-1 rounded-full p-0.5 hover:bg-primary-foreground/20"
          >
            <X className="size-3" aria-hidden />
          </button>
        )}
      </div>
      <PopoverContent align="start" className="w-64 p-0">
        {children}
      </PopoverContent>
    </Popover>
  );
}

function TagPicker({
  value,
  onChange,
}: {
  value: LibraryFilters["tag"];
  onChange: (tag: LibraryFilters["tag"]) => void;
}) {
  const { t } = useTranslation();
  const api = useTRPC();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const { data, isFetching } = useQuery(
    api.tags.list.queryOptions(
      {
        nameContains: search.trim() || undefined,
        sortBy: "usage",
        limit: 30,
      },
      { enabled: open, placeholderData: keepPreviousData },
    ),
  );
  return (
    <PickerChip
      icon={<Hash className="size-3 shrink-0" aria-hidden />}
      label={t("canvases.library.tag")}
      value={value?.name ?? null}
      onClear={() => onChange(null)}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setSearch("");
      }}
    >
      <Command shouldFilter={false}>
        <CommandInput
          placeholder={t("canvases.library.find_tag")}
          value={search}
          onValueChange={setSearch}
        />
        <CommandList>
          {!isFetching && (
            <CommandEmpty>{t("canvases.library.no_tags")}</CommandEmpty>
          )}
          {data?.tags.map((tag) => (
            <CommandItem
              key={tag.id}
              value={tag.id}
              onSelect={() => {
                onChange({ id: tag.id, name: tag.name });
                setOpen(false);
              }}
            >
              <Check
                className={cn(
                  "mr-2 size-4",
                  value?.id === tag.id ? "opacity-100" : "opacity-0",
                )}
              />
              <span className="flex-1 truncate">{tag.name}</span>
              <span className="text-xs text-muted-foreground">
                {tag.numBookmarks}
              </span>
            </CommandItem>
          ))}
        </CommandList>
      </Command>
    </PickerChip>
  );
}

function ListPicker({
  value,
  onChange,
}: {
  value: LibraryFilters["list"];
  onChange: (list: LibraryFilters["list"]) => void;
}) {
  const { t } = useTranslation();
  const api = useTRPC();
  const [open, setOpen] = useState(false);
  const { data } = useQuery(
    api.lists.list.queryOptions(undefined, { enabled: open }),
  );
  return (
    <PickerChip
      icon={<List className="size-3 shrink-0" aria-hidden />}
      label={t("canvases.library.list")}
      value={value?.name ?? null}
      onClear={() => onChange(null)}
      open={open}
      onOpenChange={setOpen}
    >
      <Command>
        <CommandInput placeholder={t("canvases.library.find_list")} />
        <CommandList>
          <CommandEmpty>{t("canvases.library.no_lists")}</CommandEmpty>
          {data?.lists.map((list) => (
            <CommandItem
              key={list.id}
              value={`${list.name} ${list.id}`}
              onSelect={() => {
                onChange({ id: list.id, name: list.name });
                setOpen(false);
              }}
            >
              <Check
                className={cn(
                  "mr-2 size-4",
                  value?.id === list.id ? "opacity-100" : "opacity-0",
                )}
              />
              <span className="mr-1.5">{list.icon}</span>
              <span className="truncate">{list.name}</span>
            </CommandItem>
          ))}
        </CommandList>
      </Command>
    </PickerChip>
  );
}

export function SecondaryFilters({
  filters,
  onChange,
  showDescriptions,
  onShowDescriptionsChange,
}: {
  filters: LibraryFilters;
  onChange: (patch: Partial<LibraryFilters>) => void;
  showDescriptions: boolean;
  onShowDescriptionsChange: (show: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <TagPicker value={filters.tag} onChange={(tag) => onChange({ tag })} />
      <ListPicker
        value={filters.list}
        onChange={(list) => onChange({ list })}
      />
      <div className="ml-auto flex items-center gap-1">
        <button
          type="button"
          aria-pressed={showDescriptions}
          title={t("canvases.library.show_descriptions")}
          aria-label={t("canvases.library.show_descriptions")}
          onClick={() => onShowDescriptionsChange(!showDescriptions)}
          className={cn(
            "flex size-8 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:size-7",
            showDescriptions
              ? "bg-accent text-accent-foreground"
              : "text-muted-foreground hover:bg-accent",
          )}
        >
          <Text className="size-4" aria-hidden />
        </button>
        <Select
          value={filters.sort}
          onValueChange={(sort) => onChange({ sort: sort as LibrarySort })}
        >
          <SelectTrigger
            aria-label={t("canvases.library.sort")}
            className="h-8 w-auto gap-1 border-none px-2 text-xs shadow-none sm:h-7"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            <SelectItem value="desc">
              {t("canvases.library.sort_newest")}
            </SelectItem>
            <SelectItem value="asc">
              {t("canvases.library.sort_oldest")}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
