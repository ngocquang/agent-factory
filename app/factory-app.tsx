"use client";

import { createConfirm } from "@ui-sdk/react/alert-dialog";
import { AlertDialog, AlertDialogBackdrop, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "@ui-sdk/react/alert-dialog";
import { Button } from "@ui-sdk/react/button";
import { ToastRegion, toast } from "@ui-sdk/react/toast";
import { useEffect, useEffectEvent, useReducer, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { initialState, reduce, ticketCounts } from "../src/domain/live-state";
import type { EventView, Overview, StreamMessage } from "../src/domain/views";
import { api, errorMessage } from "./api-client";
import type { TicketInput } from "./api-client";
import { Canvas } from "./canvas";
import { PlusIcon, SidebarIcon } from "./icons";
import { KpiCards } from "./kpi-cards";
import { SIDEBAR_COOKIE } from "./sidebar-state";
import type { SidebarState } from "./sidebar-state";
import { ThemeToggle } from "./theme-toggle";
import type { DetailTab } from "./ticket-detail";
import { TicketDetail } from "./ticket-detail";
import { TicketDialog } from "./ticket-dialog";
import type { TicketFormState } from "./ticket-dialog";
import { Brand, TicketList } from "./ticket-list";
import { canEditTicket } from "../src/domain/transitions";

interface FactoryAppProps {
  initialSidebar: SidebarState;
  initial: Overview;
  initialEvents: Record<number, EventView[]>;
  reworkLimit: number;
  githubRepo: string;
  baseBranch: string;
}

type Connection = "connecting" | "live" | "down";

const CONNECTION_LABEL: Record<Connection, string> = {
  connecting: "Connecting",
  live: "Live",
  down: "Connection lost, retrying",
};

const ICON_BUTTON = "size-9 shrink-0 rounded-xl border-transparent bg-transparent p-0 text-[20px] text-sub hover:bg-sub/8 hover:text-brand dark:hover:text-accent";

export function FactoryApp({ initialSidebar, initial, initialEvents, reworkLimit, githubRepo, baseBranch }: FactoryAppProps) {
  const [state, dispatch] = useReducer(reduce, undefined, () => initialState(initial, initialEvents));
  const [selectedId, setSelectedId] = useState<number | null>(initial.tickets[0]?.id ?? null);
  const [tabPref, setTabPref] = useState<DetailTab | null>(null);
  const [connection, setConnection] = useState<Connection>("connecting");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<TicketFormState>({ open: false, session: 0, ticket: null });
  const [confirmDelete] = useState(() => createConfirm<{ id: number; title: string }>());
  const rev = useRef(0);
  const [sidebar, setSidebar] = useState<SidebarState>(initialSidebar);
  const hideButton = useRef<HTMLButtonElement>(null);
  const showButton = useRef<HTMLButtonElement>(null);

  const selected = state.tickets.find((ticket) => ticket.id === selectedId) ?? null;
  const selectedTasks = state.tasks.filter((task) => task.ticketId === selectedId);
  const tab: DetailTab = tabPref ?? (selected?.status === "done" ? "completion" : "tasks");

  async function loadTasks(ticketId: number) {
    const since = rev.current;
    try {
      dispatch({ type: "tasks_loaded", ticketId, tasks: await api.tasks(ticketId), since });
    } catch (error) {
      toast.error("Could not load tasks", { description: errorMessage(error) });
    }
  }

  async function loadEvents(ticketId: number) {
    try {
      dispatch({ type: "events_loaded", ticketId, events: await api.events(ticketId) });
    } catch (error) {
      toast.error("Could not load the event log", { description: errorMessage(error) });
    }
  }

  function select(ticketId: number | null) {
    setSelectedId(ticketId);
    setTabPref(null);
    if (ticketId === null) return;
    if (state.events[ticketId] === undefined) void loadEvents(ticketId);
    void loadTasks(ticketId);
  }

  const onStream = useEffectEvent((message: StreamMessage) => {
    rev.current += 1;
    dispatch({ type: "stream", message, rev: rev.current });
    if (message.event.type === "plan.ready" || message.ticket.id === selectedId) void loadTasks(message.ticket.id);
  });

  const onOpen = useEffectEvent(async () => {
    setConnection("live");
    const since = rev.current;
    try {
      dispatch({ type: "snapshot", overview: await api.overview(), since });
      if (selectedId !== null) {
        void loadEvents(selectedId);
        void loadTasks(selectedId);
      }
    } catch {
      setConnection("down");
    }
  });

  useEffect(() => {
    const source = new EventSource("/api/events/stream");
    source.onopen = () => void onOpen();
    source.onerror = () => setConnection("down");
    source.onmessage = (event) => onStream(JSON.parse(event.data) as StreamMessage);
    return () => source.close();
  }, []);

  function toggleSidebar() {
    const next: SidebarState = sidebar === "open" ? "collapsed" : "open";
    document.cookie = SIDEBAR_COOKIE + "=" + next + "; path=/; max-age=31536000; samesite=lax";
    flushSync(() => setSidebar(next));
    (next === "open" ? hideButton : showButton).current?.focus();
  }

  function openCreate() {
    setForm((current) => ({ open: true, session: current.session + 1, ticket: null }));
  }

  function openEdit() {
    if (!selected) return;
    const { id, title, body } = selected;
    setForm((current) => ({ open: true, session: current.session + 1, ticket: { id, title, body } }));
  }

  async function submitTicket(input: TicketInput): Promise<boolean> {
    const since = rev.current;
    try {
      if (form.ticket) {
        const ticket = await api.updateTicket(form.ticket.id, input);
        dispatch({ type: "ticket_saved", ticket, since });
        toast.success("Saved ticket #" + ticket.id);
      } else {
        const ticket = await api.createTicket(input);
        dispatch({ type: "ticket_saved", ticket, since });
        select(ticket.id);
        toast.success("Created ticket #" + ticket.id, { description: "Orchestrator will pick up this ticket." });
      }
      setForm((current) => ({ ...current, open: false }));
      return true;
    } catch (error) {
      toast.error("Could not save the ticket", { description: errorMessage(error) });
      return false;
    }
  }

  async function removeSelected() {
    if (!selected) return;
    const { id, title } = selected;
    if (!(await confirmDelete({ id, title }))) return;
    setBusy(true);
    try {
      await api.deleteTicket(id);
      dispatch({ type: "ticket_removed", id });
      select(state.tickets.find((ticket) => ticket.id !== id)?.id ?? null);
      toast.success("Deleted ticket #" + id);
    } catch (error) {
      toast.error("Could not delete the ticket", { description: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  async function reopenSelected() {
    if (!selected) return;
    const since = rev.current;
    setBusy(true);
    try {
      const ticket = await api.reopenTicket(selected.id);
      dispatch({ type: "ticket_saved", ticket, since });
      dispatch({ type: "tasks_loaded", ticketId: ticket.id, tasks: [], since });
      void loadEvents(ticket.id);
      setTabPref(null);
      toast.success("Reopened ticket #" + ticket.id, { description: "The ticket is back in To do." });
    } catch (error) {
      toast.error("Could not reopen the ticket", { description: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  const counts = ticketCounts(state.tickets);

  return (
    <div className="app-shell min-h-dvh" data-sidebar={sidebar}>
      <aside id="sidebar" className="sidebar border-b border-line bg-sidebar lg:sticky lg:top-0 lg:h-dvh lg:border-r lg:border-b-0" inert={sidebar === "collapsed"}>
        <div className="flex flex-col gap-4 lg:w-[340px]">
          <div className="flex items-center justify-between gap-2 pt-5 pr-5 pl-3">
            <Brand />
            <Button ref={hideButton} aria-label="Hide sidebar" aria-controls="sidebar" aria-expanded={true} onClick={toggleSidebar} className={ICON_BUTTON}>
              <SidebarIcon />
            </Button>
          </div>
          <div className="mx-5 rounded-xl border border-line bg-surface px-3 py-2.5">
            <p className="text-[11px] font-bold tracking-[0.1em] text-sub uppercase opacity-80">Repo</p>
            <a
              href={"https://github.com/" + githubRepo}
              target="_blank"
              rel="noreferrer"
              title={githubRepo}
              className="mt-0.5 block truncate font-mono text-[13px] font-semibold hover:underline"
            >
              {githubRepo}
            </a>
            <p className="mt-0.5 text-xs text-sub">
              Branch <span className="font-mono">{baseBranch}</span>
            </p>
          </div>
          <div className="flex items-center justify-between gap-2 px-5">
            <div className="flex items-center gap-2">
              <h2 className="text-[11px] font-bold tracking-[0.1em] text-sub uppercase opacity-80">Tickets</h2>
              <span className="rounded-full bg-brand px-2 py-0.5 text-[11px] font-bold text-white">{state.tickets.length}</span>
            </div>
            <Button data-variant="solid" onClick={openCreate} className="h-9">
              <PlusIcon className="size-4" />
              <span>Create ticket</span>
            </Button>
          </div>
          <div className="flex max-h-[420px] min-h-0 flex-1 flex-col lg:max-h-none">
            <TicketList tickets={state.tickets} tasks={state.tasks} selectedId={selectedId} onSelect={select} onCreate={openCreate} />
          </div>
          <div className="mt-auto flex flex-col gap-1 border-t border-line px-3 pt-3 pb-5">
            <ThemeToggle />
            <p className="flex items-center gap-3 px-4 py-1 text-xs font-medium text-sub" role="status">
              <span className="live-dot size-2.5 rounded-full" data-state={connection === "live" ? "live" : "down"} />
              {CONNECTION_LABEL[connection]}
            </p>
          </div>
        </div>
      </aside>

      <main className="flex min-w-0 flex-col gap-6 p-5 md:p-8">
        <header>
          <div className="flex items-center gap-3">
            <Button
              ref={showButton}
              aria-label="Show sidebar"
              aria-controls="sidebar"
              aria-expanded={false}
              hidden={sidebar === "open"}
              onClick={toggleSidebar}
              className={ICON_BUTTON}
            >
              <SidebarIcon />
            </Button>
            <h1 className="text-[28px] leading-tight font-extrabold">Dashboard</h1>
          </div>
          <p className="mt-1.5 text-sm text-sub">Track tickets as they move through Orchestrator, Claude Code, Reviewer Bot and CI/CD.</p>
        </header>
        <KpiCards counts={counts} />
        <section className="rounded-2xl border border-line bg-surface p-5 shadow-card" aria-label="Processing flow canvas">
          <h2 className="mb-3 text-lg font-bold">Live processing flow</h2>
          <Canvas tickets={state.tickets} tasks={state.tasks} lit={state.lit} selectedTicketId={selectedId} onSelectTicket={select} />
        </section>
        <TicketDetail
          ticket={selected}
          tasks={selectedTasks}
          events={selectedId === null ? undefined : state.events[selectedId]}
          reworkLimit={reworkLimit}
          tab={tab}
          canEdit={selected ? canEditTicket(selected.status) : false}
          busy={busy}
          onTabChange={setTabPref}
          onEdit={openEdit}
          onDelete={() => void removeSelected()}
          onReopen={() => void reopenSelected()}
        />
      </main>

      <TicketDialog form={form} onOpenChange={(open) => setForm((current) => ({ ...current, open }))} onSubmit={submitTicket} />

      <AlertDialog controller={confirmDelete.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent<{ id: number; title: string }>>
          {(dialog) => (
            <>
              <div className="flex flex-col gap-2">
                <AlertDialogTitle className="text-xl font-bold">Delete ticket #{dialog.payload?.id}?</AlertDialogTitle>
                <AlertDialogDescription className="text-[13px] text-sub">
                  Ticket “{dialog.payload?.title}” will be permanently deleted.
                </AlertDialogDescription>
              </div>
              <div className="flex justify-end gap-2">
                <AlertDialogClose>Cancel</AlertDialogClose>
                <AlertDialogClose data-variant="destructive" value="confirm">
                  Delete ticket
                </AlertDialogClose>
              </div>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>

      <ToastRegion />
    </div>
  );
}
