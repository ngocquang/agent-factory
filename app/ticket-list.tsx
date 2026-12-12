"use client";

import { Button } from "@ui-sdk/react/button";
import Image from "next/image";
import type { TaskView, TicketView } from "../src/domain/views";
import { TicketStatusChip } from "./chips";
import { CheckCircleIcon, InboxIcon, PlusIcon } from "./icons";

interface TicketListProps {
  tickets: TicketView[];
  tasks: TaskView[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  onCreate: () => void;
}

function progressOf(tasks: TaskView[]): string | null {
  if (tasks.length === 0) return null;
  return tasks.filter((task) => task.status === "done").length + "/" + tasks.length + " tasks";
}

export function TicketList({ tickets, tasks, selectedId, onSelect, onCreate }: TicketListProps) {
  const byTicket = new Map<number, TaskView[]>();
  for (const task of tasks) byTicket.set(task.ticketId, [...(byTicket.get(task.ticketId) ?? []), task]);

  if (tickets.length === 0) {
    return (
      <div className="enter mx-3 flex flex-col items-center gap-3 rounded-2xl bg-gradient-to-br from-purple/12 to-purple/3 px-6 py-10 text-center">
        <InboxIcon className="size-14 text-purple" />
        <p className="text-base font-bold">No tickets yet</p>
        <p className="text-[13px] text-sub">Create the first ticket. Orchestrator will pick it up and split it into tasks.</p>
        <Button data-variant="solid" onClick={onCreate} className="mt-1">
          <PlusIcon className="size-4" />
          <span>Create ticket</span>
        </Button>
      </div>
    );
  }

  return (
    <ul className="factory-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 pb-3">
      {tickets.map((ticket, index) => {
        const selected = ticket.id === selectedId;
        const progress = progressOf(byTicket.get(ticket.id) ?? []);
        return (
          <li key={ticket.id} className="enter" style={{ "--i": Math.min(index, 8) } as React.CSSProperties}>
            <button
              type="button"
              onClick={() => onSelect(ticket.id)}
              aria-pressed={selected}
              className={
                "t-lift relative block w-full rounded-xl border bg-surface p-3.5 text-left shadow-card " +
                (selected ? "border-2 border-accent p-[13px]" : "border-line hover:border-line-strong")
              }
            >
              {selected ? <CheckCircleIcon className="absolute top-2.5 right-2.5 size-4 text-accent" /> : null}
              <p className="pr-6 text-[13px] leading-snug font-semibold break-words">{ticket.title}</p>
              <div className="mt-2 flex items-center justify-between gap-2">
                <TicketStatusChip status={ticket.status} />
                <span className="text-[11px] font-medium text-sub">
                  #{ticket.id}
                  {progress ? " · " + progress : ""}
                </span>
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function Brand() {
  return (
    <div className="flex items-center gap-3 px-2 py-1">
      <Image src="/logo.svg" alt="" width={40} height={40} priority unoptimized className="rounded-[10px] drop-shadow-[0_2px_8px_rgba(0,0,0,0.1)]" />
      <div className="leading-tight">
        <p className="factory-gradient-text text-lg font-extrabold">Agent Factory</p>
        <p className="text-[11px] font-medium text-sub">One factory per repository</p>
      </div>
    </div>
  );
}
