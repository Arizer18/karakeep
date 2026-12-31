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

import type { MetadataFilter } from "../lists/smartListBuilderQuery";
import {
  ANY,
  getTermState,
  getTermValue,
  METADATA_FILTERS,
  setTermState,
  setTermValue,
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

/**
 * Selects for status, type, freshness, verification and review. Like the smart
 * list builder, they read from the query and only rewrite their own terms.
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
      value: values.includes(value) ? value : ANY,
      onValueChange: (next: string) =>
        onChange(setTermValue(query, filter, next)),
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
      <FilterSelect
        id={`${idPrefix}-review-due`}
        disabled={disabled}
        label={t("search.review_due")}
        value={getTermState(query, "is:reviewdue")}
        onValueChange={(next) =>
          onChange(setTermState(query, "is:reviewdue", next))
        }
        options={[
          { value: "yes", label: t("lists.builder.yes") },
          { value: "no", label: t("lists.builder.no") },
        ]}
      />
    </>
  );
}
