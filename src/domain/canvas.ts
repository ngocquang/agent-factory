import type { TaskStatus, TicketStatus } from "./model";

export const NODE_IDS = [
  "tickets",
  "orchestrator",
  "claude_code",
  "github_pr",
  "reviewer",
  "ci",
  "rework",
  "complete",
  "revert",
] as const;
export type NodeId = (typeof NODE_IDS)[number];

export const EDGE_IDS = [
  "tickets_orch",
  "orch_cc",
  "cc_pr",
  "pr_cc",
  "pr_rev",
  "rev_ci",
  "ci_orch",
  "orch_pr",
  "orch_branch",
  "branch_complete",
  "branch_rework",
  "branch_revert",
  "rework_cc",
] as const;
export type EdgeId = (typeof EDGE_IDS)[number];

export type Tone = "flow" | "merged" | "rework" | "revert";

export const NODE_FOR_TASK_STATUS: Record<TaskStatus, NodeId> = {
  queued: "claude_code",
  coding: "claude_code",
  in_review: "reviewer",
  in_ci: "ci",
  merging: "github_pr",
  rework: "rework",
  done: "complete",
  reverted: "revert",
  failed: "revert",
};

export const TONE_FOR_TASK_STATUS: Record<TaskStatus, Tone> = {
  queued: "flow",
  coding: "flow",
  in_review: "flow",
  in_ci: "flow",
  merging: "flow",
  rework: "rework",
  done: "merged",
  reverted: "revert",
  failed: "revert",
};

export const MAX_MARKERS_PER_NODE = 5;

export function litTone(edge: EdgeId, to: TaskStatus): Tone {
  return edge === "rework_cc" ? "rework" : TONE_FOR_TASK_STATUS[to];
}

export function taskEdges(from: TaskStatus | null, to: TaskStatus): EdgeId[] {
  if (from === null) return to === "queued" ? ["orch_cc"] : [];
  if (from === to) return [];
  if (to === "failed" || to === "reverted") return ["branch_revert"];
  if (from === "queued" && to === "coding") return [];
  if (from === "coding" && to === "in_review") return ["cc_pr", "pr_cc", "pr_rev"];
  if (from === "in_review" && to === "in_ci") return ["rev_ci"];
  if (from === "in_review" && to === "rework") return ["orch_branch", "branch_rework"];
  if (from === "in_ci" && to === "merging") return ["ci_orch", "orch_pr"];
  if (from === "in_ci" && to === "rework") return ["ci_orch", "orch_branch", "branch_rework"];
  if (from === "merging" && to === "done") return ["orch_branch", "branch_complete"];
  if (from === "rework" && to === "coding") return ["rework_cc"];
  return [];
}

export function ticketEventEdges(type: string): EdgeId[] {
  return type === "ticket.picked" ? ["tickets_orch"] : [];
}

export function nodeCounts(
  tickets: readonly { status: TicketStatus }[],
  tasks: readonly { status: TaskStatus }[],
): Record<NodeId, number> {
  const counts = Object.fromEntries(NODE_IDS.map((id) => [id, 0])) as Record<NodeId, number>;
  for (const ticket of tickets) {
    if (ticket.status === "todo") counts.tickets += 1;
    if (ticket.status === "planning") counts.orchestrator += 1;
  }
  for (const task of tasks) counts[NODE_FOR_TASK_STATUS[task.status]] += 1;
  return counts;
}

export interface MarkerInput {
  id: number;
  ticketId: number;
  seq: number;
  status: TaskStatus;
  updatedAt: string;
}

export interface Marker extends MarkerInput {
  node: NodeId;
  slot: number;
}

export function placeMarkers(
  tasks: readonly MarkerInput[],
  perNode: number = MAX_MARKERS_PER_NODE,
): { markers: Marker[]; overflow: Record<NodeId, number> } {
  const used = Object.fromEntries(NODE_IDS.map((id) => [id, 0])) as Record<NodeId, number>;
  const overflow = { ...used };
  const markers: Marker[] = [];
  const ordered = [...tasks].sort(
    (a, b) =>
      Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.ticketId - b.ticketId || a.seq - b.seq,
  );
  for (const task of ordered) {
    const node = NODE_FOR_TASK_STATUS[task.status];
    const slot = used[node];
    used[node] += 1;
    if (slot < perNode) markers.push({ ...task, node, slot });
    else overflow[node] += 1;
  }
  return { markers, overflow };
}
