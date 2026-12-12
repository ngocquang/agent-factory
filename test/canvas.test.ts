import { describe, expect, it } from "vitest";
import {
  EDGE_IDS,
  NODE_FOR_TASK_STATUS,
  litTone,
  nodeCounts,
  placeMarkers,
  taskEdges,
  ticketEventEdges,
} from "../src/domain/canvas";
import { TASK_STATUSES } from "../src/domain/model";
import type { TaskStatus } from "../src/domain/model";

describe("task status to canvas node", () => {
  it("puts each status on the node the operator asked for", () => {
    expect(NODE_FOR_TASK_STATUS).toEqual({
      queued: "claude_code",
      coding: "claude_code",
      in_review: "reviewer",
      in_ci: "ci",
      merging: "github_pr",
      rework: "rework",
      done: "complete",
      reverted: "revert",
      failed: "revert",
    });
  });

  it("covers every task status", () => {
    expect(Object.keys(NODE_FOR_TASK_STATUS).sort()).toEqual([...TASK_STATUSES].sort());
  });
});

describe("arrows lit by a task step", () => {
  it("lights the arrows along the happy path in order", () => {
    const path: [TaskStatus | null, TaskStatus][] = [
      [null, "queued"],
      ["queued", "coding"],
      ["coding", "in_review"],
      ["in_review", "in_ci"],
      ["in_ci", "merging"],
      ["merging", "done"],
    ];
    expect(path.map(([from, to]) => taskEdges(from, to))).toEqual([
      ["orch_cc"],
      [],
      ["cc_pr", "pr_cc", "pr_rev"],
      ["rev_ci"],
      ["ci_orch", "orch_pr"],
      ["orch_branch", "branch_complete"],
    ]);
  });

  it("sends a failed CI and a failed review through the Rework outcome", () => {
    expect(taskEdges("in_ci", "rework")).toEqual(["ci_orch", "orch_branch", "branch_rework"]);
    expect(taskEdges("in_review", "rework")).toEqual(["orch_branch", "branch_rework"]);
    expect(taskEdges("rework", "coding")).toEqual(["rework_cc"]);
  });

  it("sends every end in failure to Revert", () => {
    for (const from of ["queued", "coding", "in_review", "in_ci", "merging", "rework"] as const) {
      expect(taskEdges(from, "failed")).toEqual(["branch_revert"]);
    }
    expect(taskEdges("rework", "reverted")).toEqual(["branch_revert"]);
  });

  it("lights nothing when the status does not change", () => {
    expect(taskEdges("coding", "coding")).toEqual([]);
  });

  it("only returns arrows that the canvas draws", () => {
    const statuses = [null, ...TASK_STATUSES] as const;
    for (const from of statuses) {
      for (const to of TASK_STATUSES) {
        for (const edge of taskEdges(from, to)) expect(EDGE_IDS).toContain(edge);
      }
    }
  });

  it("lights the intake arrow when the Orchestrator picks a ticket", () => {
    expect(ticketEventEdges("ticket.picked")).toEqual(["tickets_orch"]);
    expect(ticketEventEdges("plan.ready")).toEqual([]);
  });
});

describe("colour of a lit arrow", () => {
  it("colours the Rework arrow back to Claude Code orange although the task is coding again", () => {
    expect(litTone("rework_cc", "coding")).toBe("rework");
  });

  it("colours other arrows by where the task went", () => {
    expect(litTone("orch_pr", "merging")).toBe("flow");
    expect(litTone("branch_complete", "done")).toBe("merged");
    expect(litTone("branch_rework", "rework")).toBe("rework");
    expect(litTone("branch_revert", "failed")).toBe("revert");
  });
});

describe("node badge counts", () => {
  it("counts todo tickets at Tickets, planning at the Orchestrator and tasks at their node", () => {
    const counts = nodeCounts(
      [{ status: "todo" }, { status: "todo" }, { status: "planning" }, { status: "running" }, { status: "done" }],
      [
        { status: "queued" },
        { status: "coding" },
        { status: "in_review" },
        { status: "done" },
        { status: "done" },
        { status: "reverted" },
        { status: "failed" },
      ],
    );
    expect(counts).toMatchObject({
      tickets: 2,
      orchestrator: 1,
      claude_code: 2,
      reviewer: 1,
      ci: 0,
      github_pr: 0,
      rework: 0,
      complete: 2,
      revert: 2,
    });
  });
});

describe("task markers", () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();
  const task = (id: number, status: TaskStatus, updatedAt = at(0), ticketId = 1) => ({ id, ticketId, seq: id, status, updatedAt });

  it("puts the most recently updated task in the top slot of a node", () => {
    const { markers } = placeMarkers([task(1, "done", at(1)), task(2, "done", at(3)), task(3, "done", at(2))]);
    expect(markers.map((marker) => [marker.id, marker.slot])).toEqual([
      [2, 0],
      [3, 1],
      [1, 2],
    ]);
  });

  it("keeps ticket and seq order between tasks updated at the same time", () => {
    const { markers } = placeMarkers([task(3, "coding"), task(1, "coding"), task(2, "in_ci")]);
    expect(markers.map((marker) => [marker.id, marker.node, marker.slot])).toEqual([
      [1, "claude_code", 0],
      [2, "ci", 0],
      [3, "claude_code", 1],
    ]);
  });

  it("shows the newest markers and counts the oldest past the limit as overflow", () => {
    const tasks = Array.from({ length: 9 }, (_, index) => task(index + 1, "done", at(index)));
    const { markers, overflow } = placeMarkers(tasks, 6);
    expect(markers.map((marker) => marker.id)).toEqual([9, 8, 7, 6, 5, 4]);
    expect(overflow.complete).toBe(3);
  });
});
