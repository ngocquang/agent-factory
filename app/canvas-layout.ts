import type { EdgeId, NodeId, Tone } from "../src/domain/canvas";

export const NODE_W = 148;
export const NODE_H = 104;
export const VIEW = { w: 1236, h: 590 };
export const DIAMOND = { cx: 306, cy: 352, r: 54 };

export const NODE_BOX: Record<NodeId, { x: number; y: number }> = {
  tickets: { x: 24, y: 100 },
  orchestrator: { x: 232, y: 100 },
  claude_code: { x: 440, y: 100 },
  github_pr: { x: 648, y: 100 },
  reviewer: { x: 856, y: 100 },
  ci: { x: 1064, y: 100 },
  rework: { x: 440, y: 300 },
  complete: { x: 24, y: 300 },
  revert: { x: 232, y: 462 },
};

export type ChipColor = "brand" | "purple" | "blue" | "green" | "orange" | "red";

export const NODE_META: Record<NodeId, { title: string; sub: string; tone: Tone; chip: ChipColor }> = {
  tickets: { title: "Tickets", sub: "Receives tickets", tone: "flow", chip: "purple" },
  orchestrator: { title: "Orchestrator", sub: "Claude Bot", tone: "flow", chip: "brand" },
  claude_code: { title: "Claude Code", sub: "Coding agent", tone: "flow", chip: "brand" },
  github_pr: { title: "GitHub PR", sub: "Pull request", tone: "flow", chip: "purple" },
  reviewer: { title: "Reviewer Bot", sub: "Reviews PR", tone: "flow", chip: "blue" },
  ci: { title: "CI/CD", sub: "Runs checks", tone: "flow", chip: "blue" },
  rework: { title: "Rework", sub: "Fixes issues", tone: "rework", chip: "orange" },
  complete: { title: "Complete", sub: "Merged", tone: "merged", chip: "green" },
  revert: { title: "Revert", sub: "Closes PR", tone: "revert", chip: "red" },
};

export const EDGE_GEOMETRY: Record<EdgeId, { d: string; tone: Tone; dashed?: boolean }> = {
  tickets_orch: { d: "M172,152 H230", tone: "flow" },
  orch_cc: { d: "M380,152 H438", tone: "flow" },
  cc_pr: { d: "M588,152 H646", tone: "flow" },
  pr_cc: { d: "M690,98 C690,56 546,56 546,96", tone: "flow", dashed: true },
  pr_rev: { d: "M796,152 H854", tone: "flow" },
  rev_ci: { d: "M1004,152 H1062", tone: "flow" },
  ci_orch: { d: "M1138,206 V252 H346 V208", tone: "flow" },
  orch_pr: { d: "M270,98 V30 H756 V96", tone: "flow" },
  orch_branch: { d: "M306,206 V296", tone: "flow" },
  branch_complete: { d: "M250,352 H174", tone: "merged" },
  branch_rework: { d: "M362,352 H438", tone: "rework" },
  branch_revert: { d: "M306,408 V460", tone: "revert" },
  rework_cc: { d: "M514,298 V208", tone: "rework" },
};

export const STEP_BADGES: { x: number; y: number; text: string }[] = [
  { x: 201, y: 152, text: "1" },
  { x: 409, y: 152, text: "2" },
  { x: 617, y: 152, text: "3" },
  { x: 825, y: 152, text: "4" },
  { x: 1033, y: 152, text: "5" },
  { x: 742, y: 252, text: "6" },
];

export const EDGE_LABELS: { x: number; y: number; text: string; anchor?: "middle" | "start" }[] = [
  { x: 409, y: 136, text: "CLI" },
  { x: 618, y: 54, text: "PR #" },
  { x: 513, y: 22, text: "merge" },
  { x: 760, y: 242, text: "status", anchor: "start" },
];

export const EDGE_TARGET: Record<EdgeId, NodeId | null> = {
  tickets_orch: "orchestrator",
  orch_cc: "claude_code",
  cc_pr: "github_pr",
  pr_cc: "claude_code",
  pr_rev: "reviewer",
  rev_ci: "ci",
  ci_orch: "orchestrator",
  orch_pr: "github_pr",
  orch_branch: null,
  branch_complete: "complete",
  branch_rework: "rework",
  branch_revert: "revert",
  rework_cc: "claude_code",
};

export const ZONES = {
  pipeline: { x: 8, y: 68, w: 1220, h: 160, labelX: 34, labelY: 88 },
  outcome: { x: 8, y: 268, w: 600, h: 314, labelX: 34, labelY: 288 },
};

export const LEGEND_BOX = { x: 672, y: 356, w: 540, h: 156 };

const DIAMOND_ROUND = 14;

type Point = readonly [number, number];

function cornerArc(corner: Point, from: Point, to: Point, k: number, first: boolean): string {
  const fmt = (n: number) => n.toFixed(2);
  const ax = corner[0] + (from[0] - corner[0]) * k;
  const ay = corner[1] + (from[1] - corner[1]) * k;
  const bx = corner[0] + (to[0] - corner[0]) * k;
  const by = corner[1] + (to[1] - corner[1]) * k;
  return (first ? "M" : "L") + fmt(ax) + "," + fmt(ay) + " Q" + fmt(corner[0]) + "," + fmt(corner[1]) + " " + fmt(bx) + "," + fmt(by);
}

export function diamondPath(): string {
  const { cx, cy } = DIAMOND;
  const r = DIAMOND.r + DIAMOND_ROUND * 0.354;
  const k = DIAMOND_ROUND / (r * Math.SQRT2);
  const top: Point = [cx, cy - r];
  const right: Point = [cx + r, cy];
  const bottom: Point = [cx, cy + r];
  const left: Point = [cx - r, cy];
  return [
    cornerArc(top, left, right, k, true),
    cornerArc(right, top, bottom, k, false),
    cornerArc(bottom, right, left, k, false),
    cornerArc(left, bottom, top, k, false),
    "Z",
  ].join(" ");
}

export const MARKER_W = 40;
export const MARKER_H = 18;

export function markerPosition(node: NodeId, slot: number): { x: number; y: number } {
  const box = NODE_BOX[node];
  const column = slot % 3;
  const row = Math.floor(slot / 3);
  return { x: box.x + 9 + column * 45, y: box.y + 56 + row * 22 };
}
