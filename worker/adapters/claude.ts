import { z } from "zod";
import type { Task, Ticket } from "../../src/domain/model";
import type { PlannedTask } from "../ports";

export const SUMMARY_MAX = 4000;
const READ_TOOLS = "Read,Grep,Glob";

export function claudeCommand(mode: "read" | "write", schema?: object): string[] {
  const command = ["claude", "-p", "--output-format", "json", "--no-session-persistence"];
  if (mode === "read") {
    command.push("--tools", READ_TOOLS, "--allowedTools", READ_TOOLS, "--permission-mode", "dontAsk");
  } else {
    command.push("--dangerously-skip-permissions");
  }
  if (schema) command.push("--json-schema", JSON.stringify(schema));
  return command;
}

const envelopeSchema = z.object({
  subtype: z.string().optional(),
  is_error: z.boolean().optional(),
  result: z.string().optional(),
  structured_output: z.unknown().optional(),
});

export interface ClaudeOutput {
  text: string;
  structured: unknown;
}

function parseLastJson(stdout: string): unknown {
  const trimmed = stdout.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const last = trimmed.split("\n").reverse().find((line) => line.trim().startsWith("{"));
    if (!last) throw new Error("Claude printed no JSON result");
    return JSON.parse(last);
  }
}

export function parseClaudeOutput(stdout: string): ClaudeOutput {
  const envelope = envelopeSchema.safeParse(parseLastJson(stdout));
  if (!envelope.success) throw new Error("Claude printed an unknown result shape");
  const { is_error, subtype, result, structured_output } = envelope.data;
  if (is_error || (subtype && subtype !== "success")) {
    throw new Error("Claude failed (" + (subtype ?? "error") + "): " + (result ?? "no message"));
  }
  return { text: result ?? "", structured: structured_output };
}

export function extractJson(output: ClaudeOutput): unknown {
  if (output.structured !== undefined && output.structured !== null) return output.structured;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(output.text);
  const candidate = fenced?.[1] ?? output.text;
  const start = candidate.search(/[[{]/);
  const end = Math.max(candidate.lastIndexOf("}"), candidate.lastIndexOf("]"));
  if (start === -1 || end < start) throw new Error("Claude returned no JSON: " + output.text.slice(0, 300));
  return JSON.parse(candidate.slice(start, end + 1));
}

const modelTask = z.object({
  title: z.string().trim().min(1).transform((title) => title.slice(0, 255)),
  spec: z.string().trim().min(1),
  dependsOn: z.array(z.number().int().nonnegative()).default([]),
});
const modelPlan = z.union([
  z.array(modelTask).min(1),
  z.object({ tasks: z.array(modelTask).min(1) }).transform((plan) => plan.tasks),
]);

export const PLAN_JSON_SCHEMA = {
  type: "object",
  properties: {
    tasks: {
      type: "array",
      minItems: 1,
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          spec: { type: "string" },
          dependsOn: { type: "array", items: { type: "integer", minimum: 0 } },
        },
        required: ["title", "spec", "dependsOn"],
      },
    },
  },
  required: ["tasks"],
};

export function parsePlan(raw: unknown): PlannedTask[] {
  const parsed = modelPlan.safeParse(raw);
  if (!parsed.success) throw new Error("The planner returned a bad plan: " + z.prettifyError(parsed.error));
  return parsed.data.map((task, index) => {
    const bad = task.dependsOn.find((dep) => dep >= index);
    if (bad !== undefined) {
      throw new Error("The planner returned a bad plan: task " + index + " depends on " + bad + ", which is not an earlier task");
    }
    return { title: task.title, spec: task.spec, dependsOn: task.dependsOn.map((dep) => dep + 1) };
  });
}

const reviewSchema = z.object({
  verdict: z.enum(["pass", "fail"]),
  findings: z.array(z.string()).default([]),
});
export type ReviewResult = z.infer<typeof reviewSchema>;

export const REVIEW_JSON_SCHEMA = {
  type: "object",
  properties: {
    verdict: { type: "string", enum: ["pass", "fail"] },
    findings: { type: "array", items: { type: "string" } },
  },
  required: ["verdict", "findings"],
};

export function parseReview(raw: unknown): ReviewResult {
  const parsed = reviewSchema.safeParse(raw);
  if (!parsed.success) throw new Error("The reviewer returned a bad verdict: " + z.prettifyError(parsed.error));
  return parsed.data;
}

export function planPrompt(ticket: Pick<Ticket, "title" | "body">): string {
  return [
    "You plan work for a coding agent. The current directory is the target repository. Read it, but do not change it.",
    "Split the ticket below into the smallest set of independent tasks that a coding agent can finish one by one.",
    "Each task becomes one pull request. Give each task a short title and a spec that says what to change and how to check it.",
    "dependsOn lists the 0-based indexes of earlier tasks that must merge first. Use [] when there are none.",
    'Answer only with JSON of the shape {"tasks":[{"title":"...","spec":"...","dependsOn":[]}]}.',
    "",
    "Ticket title: " + ticket.title,
    "Ticket body:",
    ticket.body || "(empty)",
  ].join("\n");
}

export function agentPrompt(input: {
  ticket: Ticket;
  task: Task;
  baseRef: string;
  failure: string | null;
  conflictFiles: string[];
}): string {
  const lines = [
    "You are a coding agent. The current directory is the target repository, on the branch for this task.",
    "Make the change that the task asks for. Run the checks that apply. Do not commit, push, or open a pull request: the factory does that.",
    "Then look in .claude/skills for verification skills: a skill whose name starts with verify-, or a skill that checks the code with formal verification, such as TLA+ or a model checker.",
    "If such a skill covers the code you changed, read its SKILL.md and follow it. Fix what it finds.",
    "If a skill needs a tool that this container does not have, skip that skill and say so in your summary.",
    "",
    "Ticket: " + input.ticket.title,
    input.ticket.body,
    "",
    "Task: " + input.task.title,
    input.task.spec,
  ];
  if (input.failure) {
    lines.push("", "The previous attempt failed. Fix this:", input.failure);
  }
  if (input.conflictFiles.length > 0) {
    lines.push(
      "",
      "The factory moved this change onto the latest " + input.baseRef + ". These files have conflict markers. Resolve every marker and keep both intents:",
      ...input.conflictFiles.map((file) => "- " + file),
    );
  }
  lines.push("", "End with a short summary of what you changed and why.");
  return lines.join("\n");
}

export function reviewPrompt(input: { ticket: Ticket; task: Task; diff: string }): string {
  return [
    "You review a pull request. The current directory is the repository at the head of the pull request. Read it, but do not change it.",
    "Fail the change only for a real problem: it does not do what the task asks, it breaks behavior, or it has a bug.",
    'Answer only with JSON of the shape {"verdict":"pass"|"fail","findings":["..."]}. Each finding names the file and the problem.',
    "",
    "Ticket: " + input.ticket.title,
    "Task: " + input.task.title,
    input.task.spec,
    "",
    "Diff against the base branch:",
    input.diff,
  ].join("\n");
}
