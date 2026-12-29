"use client";

import { useState } from "react";
import { ActionButton } from "@/components/ui/action-button";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTranslation } from "@/lib/i18n/client";

// Used for both creating and renaming a canvas. Enter submits (it's a form),
// Escape and Cancel close (Radix Dialog).
export default function CanvasNameDialog({
  open,
  onOpenChange,
  title,
  submitLabel,
  initialName = "",
  pending,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  submitLabel: string;
  initialName?: string;
  pending: boolean;
  onSubmit: (name: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !pending && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        {/* Content unmounts when closed, so the name resets on every open. */}
        <NameForm
          title={title}
          submitLabel={submitLabel}
          initialName={initialName}
          pending={pending}
          onSubmit={onSubmit}
        />
      </DialogContent>
    </Dialog>
  );
}

function NameForm({
  title,
  submitLabel,
  initialName,
  pending,
  onSubmit,
}: {
  title: string;
  submitLabel: string;
  initialName: string;
  pending: boolean;
  onSubmit: (name: string) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(initialName);
  const trimmed = name.trim();

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!trimmed || pending) return;
        onSubmit(trimmed);
      }}
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
      </DialogHeader>
      <div className="flex flex-col gap-2">
        <Label htmlFor="canvas-name">{t("canvases.canvas_name")}</Label>
        <Input
          id="canvas-name"
          autoFocus
          autoComplete="off"
          maxLength={100}
          placeholder={t("canvases.canvas_name_placeholder")}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <DialogFooter className="gap-2 sm:justify-end">
        <DialogClose asChild>
          <Button type="button" variant="outline" disabled={pending}>
            {t("actions.cancel")}
          </Button>
        </DialogClose>
        <ActionButton type="submit" loading={pending} disabled={!trimmed}>
          {submitLabel}
        </ActionButton>
      </DialogFooter>
    </form>
  );
}
