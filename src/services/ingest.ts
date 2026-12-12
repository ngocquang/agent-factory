import { getConfig } from "../config/runtime";
import { getDataSource } from "../db/data-source";
import type { FactoryEvent } from "../domain/events";
import type { ApplyOutcome } from "./apply-event";
import { applyEvent } from "./apply-event";
import { getHub } from "./sse-hub";

export async function ingestEvent(event: FactoryEvent): Promise<ApplyOutcome> {
  const dataSource = await getDataSource();
  const outcome = await applyEvent({ dataSource, reworkLimit: getConfig().reworkLimit }, event);
  if (outcome.applied) {
    getHub().publish({
      kind: "event",
      event: outcome.event,
      ticket: {
        id: outcome.ticket.id,
        status: outcome.ticket.status,
        completion: outcome.ticket.completion,
      },
      tasks: outcome.changedTasks.map((task) => ({
        id: task.id,
        ticketId: task.ticketId,
        seq: task.seq,
        status: task.status,
        reworkCount: task.reworkCount,
        prNumber: task.prNumber,
      })),
    });
  }
  return outcome;
}
