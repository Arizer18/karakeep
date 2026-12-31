import type { ReactNode } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

import {
  zFreshnessSchema,
  zResourceStatusSchema,
  zResourceTypeSchema,
  zVerificationSchema,
} from "@karakeep/shared/types/bookmarkMetadata";

/** Stands for null in the update: back to what follows from the bookmark. */
export const AUTOMATIC = "automatic";

export interface ResourceOption {
  value: string;
  label: string;
  help?: string;
}

export function useResourceOptions() {
  const { t } = useTranslation();
  return {
    status: zResourceStatusSchema.options.map((value) => ({
      value,
      label: t(`resource.status.${value}`),
      help: t(`resource.status_help.${value}`),
    })),
    resourceType: [
      {
        value: AUTOMATIC,
        label: t("resource.automatic"),
        help: t("resource.type_automatic_help"),
      },
      ...zResourceTypeSchema.options.map((value) => ({
        value,
        label: t(`resource.type.${value}`),
      })),
    ],
    freshness: [
      {
        value: AUTOMATIC,
        label: t("resource.automatic"),
        help: t("resource.freshness_automatic_help"),
      },
      ...zFreshnessSchema.options.map((value) => ({
        value,
        label: t(`resource.freshness.${value}`),
        help: t(`resource.freshness_help.${value}`),
      })),
    ],
    verification: zVerificationSchema.options.map((value) => ({
      value,
      label: t(`resource.verification.${value}`),
      help: t(`resource.verification_help.${value}`),
    })),
  } satisfies Record<string, ResourceOption[]>;
}

export function ResourceSelect({
  id,
  value,
  options,
  onChange,
  disabled,
  className,
  children,
}: {
  id: string;
  value: string;
  options: ResourceOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  /** What the closed select shows, if not the option's label. */
  children?: ReactNode;
}) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger id={id} className={className}>
        <SelectValue>
          {children ?? options.find((o) => o.value === value)?.label}
        </SelectValue>
      </SelectTrigger>
      <SelectContent
        collisionPadding={8}
        className="max-h-[min(24rem,var(--radix-select-content-available-height))] max-w-[calc(100vw-1rem)]"
      >
        {options.map(({ value, label, help }) => (
          <SelectItem
            key={value}
            value={value}
            textValue={label}
            className={cn(
              "max-sm:min-h-11 [@media(pointer:coarse)]:min-h-11",
              // The item's own style puts them side by side
              help &&
                "[&>span:last-child]:flex-col [&>span:last-child]:items-start [&>span:last-child]:gap-0",
            )}
          >
            <span>{label}</span>
            {help && (
              <span className="text-xs text-muted-foreground">{help}</span>
            )}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
