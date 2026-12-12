"use client";

import { Button } from "@ui-sdk/react/button";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { describeEvent, eventTone, shortSha } from "../src/domain/labels";
import type { CheckResult, TicketCompletion } from "../src/domain/model";
import type { EventView, TaskView, TicketView } from "../src/domain/views";
import { TaskStatusChip, TicketStatusChip } from "./chips";
import { formatDateTime, formatTime } from "./format";
import { AlertIcon, CheckCircleIcon, CrossCircleIcon, InboxIcon, PencilIcon, ReopenIcon, TrashIcon } from "./icons";

export type DetailTab = "tasks" | "events" | "completion";

interface TicketDetailProps {
  ticket: TicketView | null;
  tasks: TaskView[];
  events: EventView[] | undefined;
  reworkLimit: number;
  tab: DetailTab;
  canEdit: boolean;
  busy: boolean;
  onTabChange: (tab: DetailTab) => void;
  onEdit: () => void;
  onDelete: () => void;
  onReopen: () => void;
}

const EVENT_DOT: Record<ReturnType<typeof eventTone>, string> = {
  flow: "bg-flow",
  merged: "bg-ok",
  rework: "bg-accent",
  revert: "bg-brand",
};

function Checks({ checks }: { checks: CheckResult[] }) {
  if (checks.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {checks.map((check) => (
        <li
          key={check.name}
          className={
            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold " +
            (check.ok ? "bg-ok/16 text-ok-ink" : "bg-brand/12 text-danger-ink")
          }
        >
          {check.ok ? <CheckCircleIcon className="size-3" /> : <CrossCircleIcon className="size-3" />}
          {check.name}
        </li>
      ))}
    </ul>
  );
}

function TaskCard({ task, reworkLimit, index }: { task: TaskView; reworkLimit: number; index: number }) {
  const checks = task.result?.checks ?? [];
  const failing = task.status === "rework" || task.status === "reverted" || task.status === "failed";
  return (
    <li
      className="enter rounded-xl border border-line bg-surface p-4 shadow-card"
      style={{ "--i": Math.min(index, 8) } as React.CSSProperties}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-elevated text-xs font-extrabold text-sub">
            {task.seq}
          </span>
          <p className="pt-0.5 text-sm leading-snug font-semibold break-words">{task.title}</p>
        </div>
        <TaskStatusChip status={task.status} />
      </div>
      <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-sub">
        <div className="flex gap-1.5">
          <dt>Rework</dt>
          <dd className={"font-bold " + (task.reworkCount > 0 ? "text-warn-ink" : "text-fg")}>
            {task.reworkCount}/{reworkLimit}
          </dd>
        </div>
        <div className="flex gap-1.5">
          <dt>PR</dt>
          <dd className="font-bold text-fg">{task.prNumber === null ? "none yet" : "#" + task.prNumber}</dd>
        </div>
        {task.branch ? (
          <div className="flex min-w-0 gap-1.5">
            <dt>Branch</dt>
            <dd className="truncate font-mono font-semibold text-fg">{task.branch}</dd>
          </div>
        ) : null}
        {task.dependsOn.length > 0 ? (
          <div className="flex gap-1.5">
            <dt>Dependencies</dt>
            <dd className="font-bold text-fg">{task.dependsOn.length}</dd>
          </div>
        ) : null}
      </dl>
      {checks.length > 0 ? (
        <div className="mt-3">
          <Checks checks={checks} />
        </div>
      ) : null}
      {failing && task.lastFailure ? (
        <p className="mt-3 flex gap-2 rounded-lg bg-brand/8 px-3 py-2 text-xs text-danger-ink">
          <AlertIcon className="mt-0.5 size-3.5 shrink-0" />
          <span className="break-words">{task.lastFailure}</span>
        </p>
      ) : null}
    </li>
  );
}

function EmptyState({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl bg-gradient-to-br from-purple/10 to-purple/2 px-6 py-10 text-center">
      <InboxIcon className="size-12 text-purple" />
      <p className="font-bold">{title}</p>
      <p className="max-w-sm text-[13px] text-sub">{hint}</p>
    </div>
  );
}

function TasksPanel({ tasks, reworkLimit, ticket }: { tasks: TaskView[]; reworkLimit: number; ticket: TicketView }) {
  if (tasks.length === 0) {
    const hint =
      ticket.status === "todo"
        ? "Orchestrator will pick up this ticket and split it into tasks."
        : ticket.status === "planning"
          ? "Orchestrator is planning."
          : "This ticket has no tasks yet.";
    return <EmptyState title="No tasks yet" hint={hint} />;
  }
  return (
    <ul className="flex flex-col gap-3">
      {tasks.map((task, index) => (
        <TaskCard key={task.id} task={task} reworkLimit={reworkLimit} index={index} />
      ))}
    </ul>
  );
}

function EventsPanel({ events, tasks }: { events: EventView[] | undefined; tasks: TaskView[] }) {
  if (events === undefined) {
    return (
      <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading event log">
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className="skeleton h-11" />
        ))}
      </div>
    );
  }
  if (events.length === 0) {
    return <EmptyState title="No events yet" hint="Events will appear here as soon as Orchestrator picks up the ticket." />;
  }
  const seqOf = new Map(tasks.map((task) => [task.id, task.seq]));
  return (
    <ol className="flex flex-col">
      {[...events].reverse().map((event, index) => {
        const seq = event.taskId === null ? null : seqOf.get(event.taskId);
        return (
          <li
            key={event.id}
            className="enter flex items-start gap-3 border-b border-line py-2.5 last:border-b-0"
            style={{ "--i": Math.min(index, 6) } as React.CSSProperties}
          >
            <span className={"mt-1.5 size-2.5 shrink-0 rounded-[3px] " + EVENT_DOT[eventTone(event.type)]} />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] leading-snug break-words">{describeEvent(event)}</p>
              <p className="mt-0.5 font-mono text-[11px] text-sub">{event.type}</p>
            </div>
            {seq ? (
              <span className="shrink-0 rounded-full bg-elevated px-2 py-0.5 text-[11px] font-bold text-sub">Task {seq}</span>
            ) : null}
            <time dateTime={event.createdAt} suppressHydrationWarning className="shrink-0 font-mono text-[11px] text-sub">
              {formatTime(event.createdAt)}
            </time>
          </li>
        );
      })}
    </ol>
  );
}

function CompletionPanel({ completion, tasks }: { completion: TicketCompletion; tasks: TaskView[] }) {
  const titleOf = new Map(tasks.map((task) => [task.id, task.title]));
  const rework = completion.tasks.reduce((sum, item) => sum + item.reworkCount, 0);
  const checks = completion.tasks.flatMap((item) => item.checks);
  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-2xl bg-gradient-to-br from-ok/16 to-ok/3 p-5 shadow-[0_8px_24px_rgba(0,214,143,0.14)]">
        <div className="flex items-center gap-2 text-ok-ink">
          <CheckCircleIcon className="size-5" />
          <p className="text-[11px] font-bold tracking-[0.08em] uppercase">Completion summary</p>
        </div>
        <p className="mt-2 text-base leading-snug font-semibold">{completion.summary}</p>
        <dl className="mt-4 grid grid-cols-3 gap-3 text-center">
          <div className="rounded-xl bg-surface/70 p-3">
            <dd className="text-2xl font-extrabold">{completion.tasks.length}</dd>
            <dt className="text-[11px] text-sub">Merged PRs</dt>
          </div>
          <div className="rounded-xl bg-surface/70 p-3">
            <dd className="text-2xl font-extrabold">
              {checks.filter((check) => check.ok).length}/{checks.length}
            </dd>
            <dt className="text-[11px] text-sub">Checks passed</dt>
          </div>
          <div className="rounded-xl bg-surface/70 p-3">
            <dd className="text-2xl font-extrabold">{rework}</dd>
            <dt className="text-[11px] text-sub">Rework rounds</dt>
          </div>
        </dl>
      </div>
      <ul className="flex flex-col gap-3">
        {completion.tasks.map((item) => (
          <li key={item.taskId} className="rounded-xl border border-line bg-surface p-4 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 text-sm font-semibold break-words">{titleOf.get(item.taskId) ?? "Task " + item.taskId}</p>
              <span className="rounded-full bg-ok/16 px-2.5 py-0.5 text-[11px] font-bold text-ok-ink">PR #{item.prNumber}</span>
            </div>
            <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-sub">
              <div className="flex gap-1.5">
                <dt>Merge SHA</dt>
                <dd className="font-mono font-semibold text-fg" title={item.mergeSha}>
                  {shortSha(item.mergeSha)}
                </dd>
              </div>
              <div className="flex gap-1.5">
                <dt>Rework</dt>
                <dd className="font-bold text-fg">{item.reworkCount}</dd>
              </div>
            </dl>
            <div className="mt-3">
              <Checks checks={item.checks} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function failureOf(tasks: TaskView[], events: EventView[] | undefined): string | null {
  const failing = tasks.filter((task) => task.lastFailure);
  const cause = failing.find((task) => task.status === "reverted") ?? failing[0];
  if (cause?.lastFailure) return cause.lastFailure;
  const planFailed = events?.findLast((event) => event.type === "plan.failed");
  return planFailed ? describeEvent(planFailed) : null;
}

export function TicketDetail(props: TicketDetailProps) {
  const { ticket, tasks, events, reworkLimit, tab, canEdit, busy } = props;
  if (!ticket) {
    return (
      <section className="rounded-2xl border border-line bg-surface p-6 shadow-card">
        <EmptyState title="No ticket selected" hint="Select a ticket in the list on the left to see its tasks, event log and completion summary." />
      </section>
    );
  }
  const completion = ticket.status === "done" ? ticket.completion : null;
  const failure = ticket.status === "failed" ? failureOf(tasks, events) : null;
  const active = tab === "completion" && !completion ? "tasks" : tab;

  return (
    <section key={ticket.id} className="enter rounded-2xl border border-line bg-surface p-6 shadow-card">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-semibold text-sub">Ticket #{ticket.id}</p>
            <TicketStatusChip status={ticket.status} />
          </div>
          <h2 className="mt-1 text-[22px] leading-tight font-bold break-words">{ticket.title}</h2>
          <p className="mt-1 text-xs text-sub" suppressHydrationWarning>
            Created at {formatDateTime(ticket.createdAt)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canEdit ? (
            <>
              <Button onClick={props.onEdit} disabled={busy}>
                <PencilIcon className="size-4" />
                <span>Edit</span>
              </Button>
              <Button data-variant="destructive" onClick={props.onDelete} disabled={busy}>
                <TrashIcon className="size-4" />
                <span>Delete</span>
              </Button>
            </>
          ) : null}
          {ticket.status === "failed" ? (
            <Button data-variant="solid" onClick={props.onReopen} disabled={busy}>
              <ReopenIcon className="size-4" />
              <span>Reopen</span>
            </Button>
          ) : null}
          {!canEdit && ticket.status !== "failed" ? (
            <p className="self-center text-xs text-sub">Only tickets in To do can be edited or deleted.</p>
          ) : null}
        </div>
      </header>

      {ticket.body ? (
        <p className="mt-4 rounded-xl bg-elevated px-4 py-3 text-[13px] leading-relaxed whitespace-pre-wrap break-words">{ticket.body}</p>
      ) : null}

      {failure ? (
        <div className="mt-4 flex gap-3 rounded-xl bg-gradient-to-br from-brand/12 to-brand/3 p-4 text-danger-ink shadow-[0_8px_24px_rgba(232,52,26,0.14)]">
          <AlertIcon className="mt-0.5 size-5 shrink-0" />
          <div>
            <p className="text-sm font-bold">Ticket failed</p>
            <p className="mt-0.5 text-[13px] break-words">{failure}</p>
            <p className="mt-1 text-xs opacity-80">Click Reopen to move the ticket back to To do and run it again from the start.</p>
          </div>
        </div>
      ) : null}

      <Tabs value={active} onValueChange={(value) => props.onTabChange(value as DetailTab)} className="mt-5">
        <TabsList aria-label="Ticket details">
          <TabsTab value="tasks">Task ({tasks.length})</TabsTab>
          <TabsTab value="events">Event log ({events?.length ?? "…"})</TabsTab>
          {completion ? <TabsTab value="completion">Done</TabsTab> : null}
        </TabsList>
        <TabsPanel value="tasks" className="pt-4">
          <TasksPanel tasks={tasks} reworkLimit={reworkLimit} ticket={ticket} />
        </TabsPanel>
        <TabsPanel value="events" className="pt-4">
          <EventsPanel events={events} tasks={tasks} />
        </TabsPanel>
        {completion ? (
          <TabsPanel value="completion" className="pt-4">
            <CompletionPanel completion={completion} tasks={tasks} />
          </TabsPanel>
        ) : null}
      </Tabs>
    </section>
  );
}
