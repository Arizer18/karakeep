"use client";

import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTranslation } from "@/lib/i18n/client";
import { useQuery } from "@tanstack/react-query";

import { useTRPC } from "@karakeep/shared-react/trpc";
import { formatSearchValue } from "@karakeep/shared/searchQueryAutocomplete";

import type { MetadataFilter } from "../lists/smartListBuilderQuery";
import {
  ANY,
  getTermState,
  getTermValue,
  METADATA_FILTERS,
  setTermState,
  setTermValue,
  tokenize,
} from "../lists/smartListBuilderQuery";

function FilterSelect({
  id,
  label,
  value,
  onValueChange,
  options,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  options: { value: string; label: string }[];
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select disabled={disabled} value={value} onValueChange={onValueChange}>
        <SelectTrigger id={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ANY}>{t("lists.builder.any")}</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

const REVIEW_DUE = "is:reviewdue";

// Subjects are any text, so the prefix keeps one named "any" apart from ANY.
const SUBJECT = "subject:";

function SubjectSelect({
  id,
  query,
  onChange,
  disabled,
}: {
  id: string;
  query: string;
  onChange: (query: string) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const api = useTRPC();
  const { data } = useQuery(api.bookmarkMetadata.subjects.queryOptions());

  const current = getTermValue(query, SUBJECT);
  // Matching ignores case, so one option stands for all spellings.
  const names = new Map<string, string>();
  for (const name of [
    ...(data?.subjects ?? []),
    ...(current ? [current] : []),
  ]) {
    const key = name.toLowerCase();
    // The query language can't express every name with a quote in it.
    if (!names.has(key) && !name.includes('"')) {
      names.set(key, name);
    }
  }
  if (names.size === 0) {
    return null;
  }

  return (
    <FilterSelect
      id={id}
      disabled={disabled}
      label={t("search.subject")}
      value={current ? `${SUBJECT}${current.toLowerCase()}` : ANY}
      onValueChange={(next) => {
        const name = names.get(next.slice(SUBJECT.length));
        onChange(
          setTermValue(
            query,
            SUBJECT,
            next === ANY || !name ? null : formatSearchValue(name),
          ),
        );
      }}
      options={[...names].map(([key, name]) => ({
        value: `${SUBJECT}${key}`,
        label: name,
      }))}
    />
  );
}

/** Whether the query has any term that MetadataFilterFields shows. */
export const hasMetadataFilters = (query: string) =>
  clearMetadataFilters(query) !== tokenize(query).join(" ");

export const clearMetadataFilters = (query: string) =>
  setTermState(
    tokenize(query)
      .filter(
        (tok) =>
          !(tok.startsWith(SUBJECT) && tok.length > SUBJECT.length) &&
          !Object.entries(METADATA_FILTERS).some(([prefix, values]) =>
            values.some((value) => tok === `${prefix}${value}`),
          ),
      )
      .join(" "),
    REVIEW_DUE,
    ANY,
  );

/**
 * Selects for status, type, freshness, verification, subject and review. Like
 * the smart list builder, they read from the query and only rewrite their own
 * terms.
 */
export function MetadataFilterFields({
  idPrefix,
  query,
  onChange,
  disabled,
}: {
  idPrefix: string;
  query: string;
  onChange: (query: string) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();

  const fieldProps = (filter: MetadataFilter) => {
    const value = getTermValue(query, filter);
    const values: readonly string[] = METADATA_FILTERS[filter];
    return {
      id: `${idPrefix}-${filter.slice(0, -1)}`,
      disabled,
      // An unknown value typed by hand is plain text, not a filter.
      value: value !== null && values.includes(value) ? value : ANY,
      onValueChange: (next: string) =>
        onChange(setTermValue(query, filter, next === ANY ? null : next)),
    };
  };

  return (
    <>
      <FilterSelect
        {...fieldProps("status:")}
        label={t("search.status")}
        options={METADATA_FILTERS["status:"].map((value) => ({
          value,
          label: t(`resource.status.${value}`),
        }))}
      />
      <FilterSelect
        {...fieldProps("type:")}
        label={t("search.resource_type")}
        options={METADATA_FILTERS["type:"].map((value) => ({
          value,
          label: t(`resource.type.${value}`),
        }))}
      />
      <FilterSelect
        {...fieldProps("freshness:")}
        label={t("search.freshness")}
        options={METADATA_FILTERS["freshness:"].map((value) => ({
          value,
          label: t(`resource.freshness.${value}`),
        }))}
      />
      <FilterSelect
        {...fieldProps("verification:")}
        label={t("search.verification")}
        options={METADATA_FILTERS["verification:"].map((value) => ({
          value,
          label: t(`resource.verification.${value}`),
        }))}
      />
      <SubjectSelect
        id={`${idPrefix}-subject`}
        query={query}
        onChange={onChange}
        disabled={disabled}
      />
      <FilterSelect
        id={`${idPrefix}-review-due`}
        disabled={disabled}
        label={t("search.review_due")}
        value={getTermState(query, REVIEW_DUE)}
        onValueChange={(next) =>
          onChange(setTermState(query, REVIEW_DUE, next))
        }
        options={[
          { value: "yes", label: t("lists.builder.yes") },
          { value: "no", label: t("lists.builder.no") },
        ]}
      />
    </>
  );
}
