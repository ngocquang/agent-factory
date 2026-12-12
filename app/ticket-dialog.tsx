"use client";

import { Button } from "@ui-sdk/react/button";
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@ui-sdk/react/dialog";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { Textarea } from "@ui-sdk/react/textarea";
import { useState } from "react";
import type { TicketInput } from "./api-client";

export interface TicketFormState {
  open: boolean;
  session: number;
  ticket: { id: number; title: string; body: string } | null;
}

interface TicketDialogProps {
  form: TicketFormState;
  onOpenChange: (open: boolean) => void;
  onSubmit: (input: TicketInput) => Promise<boolean>;
}

export function TicketDialog({ form, onOpenChange, onSubmit }: TicketDialogProps) {
  const [pending, setPending] = useState(false);
  const editing = form.ticket !== null;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    try {
      await onSubmit({ title: String(data.get("title") ?? ""), body: String(data.get("body") ?? "") });
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={form.open} onOpenChange={(open) => onOpenChange(open)}>
      <DialogBackdrop />
      <DialogContent className="w-[min(34rem,calc(100%-2rem))]">
        <form key={form.session} onSubmit={submit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <DialogTitle className="text-xl font-bold">
              {editing ? "Edit ticket #" + form.ticket?.id : "New ticket"}
            </DialogTitle>
            <DialogDescription className="text-[13px] text-sub">
              Orchestrator picks up To do tickets and splits them into tasks.
            </DialogDescription>
          </div>
          <Field name="title">
            <FieldLabel>Title</FieldLabel>
            <Input defaultValue={form.ticket?.title ?? ""} required maxLength={255} placeholder="Example: Add a search box" autoComplete="off" />
          </Field>
          <Field name="body">
            <FieldLabel>Description</FieldLabel>
            <Textarea defaultValue={form.ticket?.body ?? ""} rows={6} placeholder="Describe the work to do" />
          </Field>
          <div className="flex justify-end gap-2">
            <DialogClose type="button">Cancel</DialogClose>
            <Button type="submit" data-variant="solid" disabled={pending}>
              <span>{pending ? "Saving…" : editing ? "Save changes" : "Create ticket"}</span>
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
