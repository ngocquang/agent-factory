import { describe, expect, it } from "vitest";
import { TICKET_STATUSES } from "../src/domain/model";
import { canEditTicket, nextTicketStatus } from "../src/domain/transitions";

describe("ticket edit rules", () => {
  it("lets the operator change a ticket only while it is todo", () => {
    const editable = TICKET_STATUSES.filter(canEditTicket);
    expect(editable).toEqual(["todo"]);
  });
});

describe("ticket status transitions", () => {
  it("moves todo to planning when picked, and planning to running when the plan is ready", () => {
    expect(nextTicketStatus("todo", "ticket.picked")).toBe("planning");
    expect(nextTicketStatus("planning", "plan.ready")).toBe("running");
  });

  it("finishes a running ticket as done or failed", () => {
    expect(nextTicketStatus("running", "tasks.all_done")).toBe("done");
    expect(nextTicketStatus("running", "tasks.stopped")).toBe("failed");
  });

  it("reopens only a failed ticket", () => {
    const reopenable = TICKET_STATUSES.filter((status) => nextTicketStatus(status, "ticket.reopen") === "todo");
    expect(reopenable).toEqual(["failed"]);
  });

  it("refuses to pick a ticket that is not todo", () => {
    const pickable = TICKET_STATUSES.filter((status) => nextTicketStatus(status, "ticket.picked") !== null);
    expect(pickable).toEqual(["todo"]);
  });
});
