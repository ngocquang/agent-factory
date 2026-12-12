import { beforeEach, describe, expect, it } from "vitest";
import { DELETE, GET as getOne, PATCH } from "../app/api/tickets/[id]/route";
import { POST as reopen } from "../app/api/tickets/[id]/reopen/route";
import { GET as list, POST as create } from "../app/api/tickets/route";
import { EventEntity, TicketEntity } from "../src/db/entities";
import { freshDatabase } from "./helpers";

const json = (method: string, body?: unknown) =>
  new Request("http://test.local/api/tickets", {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const ctx = (id: number | string) => ({ params: Promise.resolve({ id: String(id) }) });

async function makeTicket(title = "Add login"): Promise<number> {
  const response = await create(json("POST", { title, body: "details" }));
  expect(response.status).toBe(201);
  return (await response.json()).id;
}

beforeEach(async () => {
  await freshDatabase();
});

describe("ticket CRUD over the route handlers", () => {
  it("creates, lists, reads, edits and deletes a todo ticket", async () => {
    const id = await makeTicket();

    const listed = await (await list()).json();
    expect(listed.map((ticket: { id: number }) => ticket.id)).toEqual([id]);

    const read = await (await getOne(json("GET"), ctx(id))).json();
    expect(read).toMatchObject({ title: "Add login", status: "todo", completion: null });

    const edited = await PATCH(json("PATCH", { title: "Add signup" }), ctx(id));
    expect(edited.status).toBe(200);
    expect((await edited.json()).title).toBe("Add signup");

    expect((await DELETE(json("DELETE"), ctx(id))).status).toBe(204);
    expect((await getOne(json("GET"), ctx(id))).status).toBe(404);
  });

  it("rejects an empty title with 400", async () => {
    const response = await create(json("POST", { title: "   " }));
    expect(response.status).toBe(400);
  });

  it("refuses edit and delete with 409 when the ticket is not todo", async () => {
    const id = await makeTicket();
    const dataSource = await freshDatabaseHandle();
    await dataSource.getRepository(TicketEntity).update({ id }, { status: "running" });

    const edit = await PATCH(json("PATCH", { title: "Changed" }), ctx(id));
    expect(edit.status).toBe(409);
    const remove = await DELETE(json("DELETE"), ctx(id));
    expect(remove.status).toBe(409);

    const read = await (await getOne(json("GET"), ctx(id))).json();
    expect(read.title).toBe("Add login");
  });

  it("refuses a body over the 65535 bytes MySQL TEXT holds, even when it has fewer characters", async () => {
    const vietnamese = "ệếộ".repeat(10000);
    expect(vietnamese).toHaveLength(30000);

    expect((await create(json("POST", { title: "Dài", body: vietnamese }))).status).toBe(400);
    const id = await makeTicket();
    expect((await PATCH(json("PATCH", { body: vietnamese }), ctx(id))).status).toBe(400);
  });

  it("stores a body of exactly 65535 bytes intact", async () => {
    const full = "ệ".repeat(21845);
    expect(Buffer.byteLength(full, "utf8")).toBe(65535);

    const response = await create(json("POST", { title: "Đầy", body: full }));
    expect(response.status).toBe(201);
    const id = (await response.json()).id;
    expect((await (await getOne(json("GET"), ctx(id))).json()).body).toBe(full);
  });

  it("answers 404 for a missing ticket", async () => {
    expect((await PATCH(json("PATCH", { title: "x" }), ctx(999))).status).toBe(404);
    expect((await DELETE(json("DELETE"), ctx(999))).status).toBe(404);
  });

  it("reopens a failed ticket to todo and refuses other statuses", async () => {
    const id = await makeTicket();
    const dataSource = await freshDatabaseHandle();

    expect((await reopen(json("POST"), ctx(id))).status).toBe(409);

    await dataSource.getRepository(TicketEntity).update({ id }, { status: "failed" });
    const response = await reopen(json("POST"), ctx(id));
    expect(response.status).toBe(200);
    expect((await response.json()).status).toBe("todo");
    expect((await PATCH(json("PATCH", { title: "Retry" }), ctx(id))).status).toBe(200);
  });

  it("records no event when it refuses to reopen a running ticket", async () => {
    const id = await makeTicket();
    const dataSource = await freshDatabaseHandle();
    await dataSource.getRepository(TicketEntity).update({ id }, { status: "running" });

    expect((await reopen(json("POST"), ctx(id))).status).toBe(409);

    expect(await dataSource.getRepository(EventEntity).countBy({ ticketId: id })).toBe(0);
    expect((await (await getOne(json("GET"), ctx(id))).json()).status).toBe("running");
  });
});

async function freshDatabaseHandle() {
  const { getDataSource } = await import("../src/db/data-source");
  return getDataSource();
}
