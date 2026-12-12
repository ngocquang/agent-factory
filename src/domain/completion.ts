import type { Task, TaskCompletion, TicketCompletion } from "./model";

function completeTask(task: Task): TaskCompletion {
  if (task.prNumber === null || !task.result?.mergeSha) {
    throw new Error("Task " + task.id + " is done but has no PR number or merge SHA");
  }
  return {
    taskId: task.id,
    prNumber: task.prNumber,
    mergeSha: task.result.mergeSha,
    checks: task.result.checks ?? [],
    reworkCount: task.reworkCount,
    ...(task.result.summary ? { summary: task.result.summary } : {}),
  };
}

export function buildCompletion(tasks: readonly Task[]): TicketCompletion {
  const ordered = [...tasks].sort((a, b) => a.seq - b.seq);
  const titles = ordered.map((task) => task.title).join("; ");
  const noun = ordered.length === 1 ? "task" : "tasks";
  const details = ordered
    .filter((task) => task.result?.summary)
    .map((task) => "\n\n" + task.title + ":\n" + task.result?.summary)
    .join("");
  return {
    summary: ordered.length + " " + noun + " done: " + titles + details,
    tasks: ordered.map(completeTask),
  };
}
