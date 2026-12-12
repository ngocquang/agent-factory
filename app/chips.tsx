import type { TaskStatus, TicketStatus } from "../src/domain/model";
import { TASK_STATUS_LABEL, TICKET_STATUS_LABEL } from "../src/domain/labels";

type ChipTone = "neutral" | "flow" | "purple" | "ok" | "warn" | "danger";

const TONE_CLASS: Record<ChipTone, string> = {
  neutral: "bg-sub/12 text-sub",
  flow: "bg-flow/14 text-flow-ink",
  purple: "bg-purple/12 text-purple-ink",
  ok: "bg-ok/16 text-ok-ink",
  warn: "bg-accent/18 text-warn-ink",
  danger: "bg-brand/12 text-danger-ink",
};

const TICKET_TONE: Record<TicketStatus, ChipTone> = {
  todo: "purple",
  planning: "flow",
  running: "flow",
  done: "ok",
  failed: "danger",
};

const TASK_TONE: Record<TaskStatus, ChipTone> = {
  queued: "neutral",
  coding: "flow",
  in_review: "purple",
  in_ci: "flow",
  merging: "flow",
  rework: "warn",
  done: "ok",
  reverted: "danger",
  failed: "danger",
};

const PULSING = new Set<string>(["planning", "running", "coding", "in_review", "in_ci", "merging", "rework"]);

function Chip({ tone, label, pulse }: { tone: ChipTone; label: string; pulse: boolean }) {
  return (
    <span
      className={"inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold " + TONE_CLASS[tone]}
    >
      <span className={"size-1.5 rounded-full bg-current" + (pulse ? " pulse-dot" : "")} />
      {label}
    </span>
  );
}

export function TicketStatusChip({ status }: { status: TicketStatus }) {
  return <Chip tone={TICKET_TONE[status]} label={TICKET_STATUS_LABEL[status]} pulse={PULSING.has(status)} />;
}

export function TaskStatusChip({ status }: { status: TaskStatus }) {
  return <Chip tone={TASK_TONE[status]} label={TASK_STATUS_LABEL[status]} pulse={PULSING.has(status)} />;
}
