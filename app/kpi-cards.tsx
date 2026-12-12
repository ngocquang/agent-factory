import type { ReactNode } from "react";
import type { TicketStatus } from "../src/domain/model";
import { DoneKpiIcon, FailKpiIcon, RunKpiIcon, TicketsKpiIcon } from "./icons";

interface Kpi {
  key: string;
  label: string;
  value: number;
  gradient: string;
  glow: string;
  icon: ReactNode;
}

function Digits({ value }: { value: number }) {
  const chars = String(value).split("");
  return (
    <span key={value} className="t-digit-group is-animating" aria-label={String(value)}>
      {chars.map((char, index) => (
        <span key={index} className="t-digit" aria-hidden="true">
          {char}
        </span>
      ))}
    </span>
  );
}

export function KpiCards({ counts }: { counts: Record<TicketStatus, number> }) {
  const cards: Kpi[] = [
    {
      key: "todo",
      label: "To do",
      value: counts.todo,
      gradient: "linear-gradient(135deg, #7C4DFF 0%, #B47AFF 55%, #E8341A 130%)",
      glow: "rgba(124,77,255,0.35)",
      icon: <TicketsKpiIcon />,
    },
    {
      key: "active",
      label: "Running",
      value: counts.planning + counts.running,
      gradient: "linear-gradient(135deg, #4A90D9 0%, #7C4DFF 100%)",
      glow: "rgba(74,144,217,0.35)",
      icon: <RunKpiIcon />,
    },
    {
      key: "done",
      label: "Done",
      value: counts.done,
      gradient: "linear-gradient(135deg, #00D68F 0%, #4A90D9 100%)",
      glow: "rgba(0,214,143,0.35)",
      icon: <DoneKpiIcon />,
    },
    {
      key: "failed",
      label: "Failed",
      value: counts.failed,
      gradient: "linear-gradient(135deg, #E8341A 0%, #F5A623 100%)",
      glow: "rgba(232,52,26,0.35)",
      icon: <FailKpiIcon />,
    },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {cards.map((card, index) => (
        <div
          key={card.key}
          className="enter group relative flex items-center gap-3 overflow-hidden rounded-xl px-4 py-3 text-white transition-[transform,box-shadow] duration-250 ease-[var(--ease-bounce)] hover:-translate-y-0.5 hover:scale-[1.04] motion-reduce:transition-none"
          style={
            {
              background: card.gradient,
              boxShadow: "0 4px 16px " + card.glow,
              "--i": index,
            } as React.CSSProperties
          }
        >
          <span className="pointer-events-none absolute -top-4 -right-4 size-[56px] rounded-full bg-white/12" />
          <div className="relative flex items-center text-[22px]">{card.icon}</div>
          <div className="relative min-w-0">
            <p className="truncate text-[10px] font-semibold tracking-[0.08em] text-white/75 uppercase">{card.label}</p>
            <p className="text-[24px] leading-[1.1] font-extrabold [text-shadow:0_1px_8px_rgba(0,0,0,0.18)]">
              <Digits value={card.value} />
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}
