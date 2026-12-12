"use client";

import type { CSSProperties } from "react";
import type { EdgeId, NodeId, Tone } from "../src/domain/canvas";
import { EDGE_IDS, NODE_IDS, TONE_FOR_TASK_STATUS, nodeCounts, placeMarkers } from "../src/domain/canvas";
import { TASK_STATUS_LABEL } from "../src/domain/labels";
import type { LiveState } from "../src/domain/live-state";
import type { TaskView, TicketView } from "../src/domain/views";
import type { ChipColor } from "./canvas-layout";
import {
  DIAMOND,
  EDGE_GEOMETRY,
  EDGE_LABELS,
  EDGE_TARGET,
  LEGEND_BOX,
  MARKER_H,
  MARKER_W,
  NODE_BOX,
  NODE_H,
  NODE_META,
  NODE_W,
  STEP_BADGES,
  VIEW,
  ZONES,
  diamondPath,
  markerPosition,
} from "./canvas-layout";
import { NodeGlyph } from "./node-glyph";

const TONES: Tone[] = ["flow", "merged", "rework", "revert"];

const TERMINAL_NODES: ReadonlySet<NodeId> = new Set(["complete", "revert"]);

const TONE_COLOR: Record<Tone, string> = {
  flow: "var(--factory-blue)",
  merged: "var(--factory-green)",
  rework: "var(--factory-brand-orange)",
  revert: "var(--factory-brand-red)",
};

const CHIP_FILL: Record<ChipColor, string> = {
  brand: "url(#cv-chip-brand)",
  purple: "var(--factory-purple)",
  blue: "var(--factory-blue)",
  green: "var(--factory-green)",
  orange: "var(--factory-brand-orange)",
  red: "var(--factory-brand-red)",
};

const CHIP_GLOW: Record<ChipColor, string> = {
  brand: "var(--factory-brand-red)",
  purple: "var(--factory-purple)",
  blue: "var(--factory-blue)",
  green: "var(--factory-green)",
  orange: "var(--factory-brand-orange)",
  red: "var(--factory-brand-red)",
};

const GLYPH_FILL: Record<ChipColor, string> = {
  brand: "#ffffff",
  purple: "#ffffff",
  blue: "#ffffff",
  green: "#04281c",
  orange: "#2d1b14",
  red: "#ffffff",
};

const LEGEND: { tone: Tone; label: string }[] = [
  { tone: "flow", label: "Active flow" },
  { tone: "merged", label: "Merged / done" },
  { tone: "rework", label: "Rework" },
  { tone: "revert", label: "Revert" },
];

interface CanvasProps {
  tickets: TicketView[];
  tasks: TaskView[];
  lit: LiveState["lit"];
  selectedTicketId: number | null;
  onSelectTicket: (id: number) => void;
}

function Arrowheads() {
  return (
    <>
      {TONES.flatMap((tone) =>
        [false, true].map((idle) => (
          <marker
            key={tone + String(idle)}
            id={"cv-arrow-" + tone + (idle ? "-idle" : "")}
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="10"
            markerHeight="10"
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path d="M0,0 L10,5 L0,10 z" fill={TONE_COLOR[tone]} opacity={idle ? 0.55 : 1} />
          </marker>
        )),
      )}
    </>
  );
}

function Node({ id, count }: { id: NodeId; count: number }) {
  const meta = NODE_META[id];
  const box = NODE_BOX[id];
  const chipStyle = { "--chip": CHIP_GLOW[meta.chip] } as CSSProperties;
  return (
    <g className="cv-node" data-active={count > 0} data-running={count > 0 && !TERMINAL_NODES.has(id)} data-tone={meta.tone} transform={"translate(" + box.x + "," + box.y + ")"}>
      <rect className="cv-node-hit" width={NODE_W} height={NODE_H} rx="16" />
      <g className="cv-node-body">
        <rect className="cv-node-shade" x="8" y="7" width={NODE_W - 16} height={NODE_H} rx="16" />
        <rect className="cv-node-box" width={NODE_W} height={NODE_H} rx="16" />
        <rect className="cv-node-sheen" width={NODE_W} height={NODE_H} rx="16" fill="url(#cv-sheen)" />
        <rect className="cv-node-tab" x="22" y="-1.5" width={NODE_W - 44} height="3" rx="1.5" />
        <g className="cv-chip" style={chipStyle}>
          <rect x="10" y="13" width="34" height="34" rx="10" fill={CHIP_FILL[meta.chip]} />
          <rect x="10" y="13" width="34" height="34" rx="10" fill="url(#cv-chip-sheen)" />
          <rect className="cv-chip-rim" x="10.5" y="13.5" width="33" height="33" rx="9.5" />
        </g>
        <g transform="translate(10 13) scale(1.42)" fill={GLYPH_FILL[meta.chip]} style={{ color: GLYPH_FILL[meta.chip] }}>
          <NodeGlyph id={id} />
        </g>
        <text className="cv-title" x="52" y="28">
          {meta.title}
        </text>
        <text className="cv-sub" x="52" y="45">
          {meta.sub}
        </text>
        <g className="cv-empty" data-visible={count === 0} aria-hidden="true">
          <line className="cv-empty-line" x1="12" y1="60" x2={NODE_W - 12} y2="60" />
          <circle className="cv-empty-dot" cx={NODE_W / 2 - 33} cy="82" r="2.5" />
          <text className="cv-empty-text" x={NODE_W / 2 + 6} y="82" textAnchor="middle" dominantBaseline="central">
            No tasks
          </text>
        </g>
        {count > 0 ? (
          <g key={count} transform={"translate(" + (NODE_W - 4) + ",4)"} data-tone={meta.tone}>
            <circle className="cv-badge" r="12" />
            <text className="cv-badge-text" textAnchor="middle" dominantBaseline="central">
              {count}
            </text>
          </g>
        ) : null}
      </g>
    </g>
  );
}

function Legend() {
  const { x, y, w, h } = LEGEND_BOX;
  const col = 200;
  return (
    <g className="cv-legend" transform={"translate(" + x + " " + y + ")"}>
      <rect className="cv-legend-shade" x="8" y="7" width={w - 16} height={h} rx="16" />
      <rect className="cv-legend-box" width={w} height={h} rx="16" />
      <rect className="cv-node-sheen" width={w} height={h} rx="16" fill="url(#cv-sheen)" />
      <text className="cv-title" x="20" y="28">
        Legend
      </text>
      {TONES.map((tone, index) => (
        <rect key={tone} className="cv-legend-swatch" data-tone={tone} x={88 + index * 18} y="22" width="14" height="4" rx="2" />
      ))}
      {LEGEND.map((item, index) => (
        <g key={item.tone} transform={"translate(20 " + (56 + index * 26) + ")"} data-tone={item.tone}>
          <line x1="0" y1="0" x2="34" y2="0" stroke="var(--tone)" strokeWidth="3" strokeLinecap="round" />
          <path d="M34,-5 L42,0 L34,5 z" fill="var(--tone)" />
          <text className="cv-sub" x="56" y="4" style={{ fontSize: 12 }}>
            {item.label}
          </text>
        </g>
      ))}
      <g transform={"translate(" + col + " 56)"}>
        <rect width={MARKER_W} height={MARKER_H} rx="9" y="-9" fill="var(--factory-blue)" />
        <text className="cv-marker-text" x={MARKER_W / 2} y="0" textAnchor="middle" dominantBaseline="central">
          #3.1
        </text>
        <text className="cv-sub" x="52" y="4" style={{ fontSize: 12 }}>
          Ticket 3, task 1
        </text>
      </g>
      <g transform={"translate(" + col + " 82)"}>
        <line x1="0" y1="0" x2="40" y2="0" stroke="var(--factory-edge)" strokeWidth="2" strokeDasharray="5 6" />
        <text className="cv-sub" x="52" y="4" style={{ fontSize: 12 }}>
          PR number returned to Claude Code
        </text>
      </g>
      <g transform={"translate(" + col + " 108)"}>
        <circle cx="12" cy="0" r="10" fill="var(--factory-blue)" />
        <text className="cv-badge-text" x="12" y="0" textAnchor="middle" dominantBaseline="central" style={{ fontSize: 11 }}>
          2
        </text>
        <text className="cv-sub" x="52" y="4" style={{ fontSize: 12 }}>
          Tasks at this node
        </text>
      </g>
      <text className="cv-sub" x={col} y="140" style={{ fontSize: 11 }}>
        Arrows light up when a task has just passed through.
      </text>
    </g>
  );
}

export function Canvas({ tickets, tasks, lit, selectedTicketId, onSelectTicket }: CanvasProps) {
  const counts = nodeCounts(tickets, tasks);
  const { markers, overflow } = placeMarkers(tasks);
  const summary = NODE_IDS.filter((id) => counts[id] > 0)
    .map((id) => NODE_META[id].title + ": " + counts[id])
    .join(", ");
  const litIds = EDGE_IDS.filter((id) => lit[id]);
  const hubPath = diamondPath();

  return (
    <div className="factory-scroll overflow-x-auto">
      <svg
        viewBox={"0 0 " + VIEW.w + " " + VIEW.h}
        role="img"
        aria-label={"Agent Factory flow diagram. " + (summary || "No tasks are running.")}
        className="cv-canvas block h-auto w-full min-w-[820px]"
      >
        <defs>
          <linearGradient id="cv-chip-brand" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#e8341a" />
            <stop offset="1" stopColor="#f5a623" />
          </linearGradient>
          <linearGradient id="cv-sheen" x1="0" y1="0" x2="0" y2="1">
            <stop className="cv-sheen-top" offset="0" />
            <stop className="cv-sheen-bottom" offset="0.6" />
          </linearGradient>
          <linearGradient id="cv-chip-sheen" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.42" />
            <stop offset="0.55" stopColor="#ffffff" stopOpacity="0" />
            <stop offset="1" stopColor="#000000" stopOpacity="0.12" />
          </linearGradient>
          <linearGradient id="cv-hub-ring" x1="0" y1="0.5" x2="1" y2="0.5">
            <stop offset="0" stopColor="var(--factory-green)" />
            <stop offset="0.55" stopColor="var(--factory-brand-orange)" />
            <stop offset="1" stopColor="var(--factory-brand-red)" />
          </linearGradient>
          <pattern id="cv-grid" width="24" height="24" patternUnits="userSpaceOnUse">
            <circle className="cv-grid-dot" cx="12" cy="12" r="1.1" />
          </pattern>
          <Arrowheads />
        </defs>

        <rect width={VIEW.w} height={VIEW.h} fill="url(#cv-grid)" />
        <rect className="cv-zone-panel" data-tone="flow" x={ZONES.pipeline.x} y={ZONES.pipeline.y} width={ZONES.pipeline.w} height={ZONES.pipeline.h} rx="20" />
        <rect className="cv-zone-panel" data-tone="merged" x={ZONES.outcome.x} y={ZONES.outcome.y} width={ZONES.outcome.w} height={ZONES.outcome.h} rx="20" />
        <g data-tone="flow">
          <circle className="cv-zone-dot" cx={ZONES.pipeline.labelX - 10} cy={ZONES.pipeline.labelY - 4} r="3" />
          <text className="cv-zone-label" x={ZONES.pipeline.labelX} y={ZONES.pipeline.labelY}>
            Pipeline
          </text>
        </g>
        <g data-tone="merged">
          <circle className="cv-zone-dot" cx={ZONES.outcome.labelX - 10} cy={ZONES.outcome.labelY - 4} r="3" />
          <text className="cv-zone-label" x={ZONES.outcome.labelX} y={ZONES.outcome.labelY}>
            Outcome
          </text>
        </g>

        {EDGE_IDS.map((id) => {
          const edge = EDGE_GEOMETRY[id];
          const target = EDGE_TARGET[id];
          const active = target !== null && counts[target] > 0;
          return (
            <path
              key={id}
              className="cv-edge"
              data-edge={id}
              data-tone={edge.tone}
              data-dashed={edge.dashed ? "" : undefined}
              data-active={active ? "" : undefined}
              d={edge.d}
              markerEnd={"url(#cv-arrow-" + edge.tone + (active ? "" : "-idle") + ")"}
            />
          );
        })}

        {EDGE_LABELS.map((label) => (
          <text key={label.text} className="cv-label" x={label.x} y={label.y} textAnchor={label.anchor ?? "middle"}>
            {label.text}
          </text>
        ))}
        {STEP_BADGES.map((badge) => (
          <g key={badge.text} transform={"translate(" + badge.x + " " + badge.y + ")"}>
            <circle className="cv-step" r="10" />
            <text className="cv-step-text" textAnchor="middle" dominantBaseline="central">
              {badge.text}
            </text>
          </g>
        ))}

        <g className="cv-node" data-active="false" data-tone="flow">
          <path className="cv-node-hit" d={hubPath} />
          <g className="cv-node-body">
            <path className="cv-hub-halo" d={hubPath} />
            <path className="cv-hub-box" d={hubPath} />
            <path className="cv-node-sheen" d={hubPath} fill="url(#cv-sheen)" />
            <text className="cv-step-text" x={DIAMOND.cx} y={DIAMOND.cy - 4} textAnchor="middle" dominantBaseline="central" style={{ fontSize: 16 }}>
              7
            </text>
            <text className="cv-sub" x={DIAMOND.cx} y={DIAMOND.cy + 16} textAnchor="middle" style={{ fontSize: 10 }}>
              outcome
            </text>
          </g>
        </g>

        {NODE_IDS.map((id) => (
          <Node key={id} id={id} count={counts[id]} />
        ))}

        {litIds.map((id) => {
          const hit = lit[id];
          if (!hit) return null;
          const d = EDGE_GEOMETRY[id as EdgeId].d;
          return (
            <g key={id + "-" + hit.seq} data-tone={hit.tone}>
              <path className="cv-edge-pulse" d={d} markerEnd={"url(#cv-arrow-" + hit.tone + ")"} />
              <circle className="cv-edge-dot" r="4.5" style={{ offsetPath: 'path("' + d + '")' }} />
            </g>
          );
        })}

        <Legend />

        {markers.map((marker) => {
          const position = markerPosition(marker.node, marker.slot);
          const selected = marker.ticketId === selectedTicketId;
          const label = "#" + marker.ticketId + "." + marker.seq;
          return (
            <g
              key={marker.id}
              className="cv-marker"
              role="button"
              tabIndex={0}
              aria-label={"Ticket " + marker.ticketId + ", task " + marker.seq + ": " + TASK_STATUS_LABEL[marker.status]}
              data-tone={TONE_FOR_TASK_STATUS[marker.status]}
              style={{ transform: "translate(" + position.x + "px," + position.y + "px)", cursor: "pointer" }}
              onClick={() => onSelectTicket(marker.ticketId)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelectTicket(marker.ticketId);
                }
              }}
            >
              <title>{"Ticket #" + marker.ticketId + ", task " + marker.seq + " · " + TASK_STATUS_LABEL[marker.status]}</title>
              <rect
                className="cv-marker-pill"
                width={MARKER_W}
                height={MARKER_H}
                rx="9"
                stroke={selected ? "var(--factory-text)" : "none"}
                strokeWidth="1.5"
              />
              <text className="cv-marker-text" x={MARKER_W / 2} y={MARKER_H / 2 + 0.5} textAnchor="middle" dominantBaseline="central">
                {label}
              </text>
            </g>
          );
        })}

        {NODE_IDS.filter((id) => overflow[id] > 0).map((id) => {
          const position = markerPosition(id, 5);
          return (
            <text key={"more-" + id} className="cv-sub" x={position.x + 6} y={position.y + 13}>
              {"+" + overflow[id]}
            </text>
          );
        })}
      </svg>
    </div>
  );
}
