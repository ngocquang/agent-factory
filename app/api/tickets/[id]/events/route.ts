import { getDataSource } from "../../../../../src/db/data-source";
import { parseId, withErrors } from "../../../../../src/http/respond";
import { loadEvents } from "../../../../../src/services/views";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = withErrors(async (_request: Request, { params }: Context) => {
  const id = parseId((await params).id);
  return Response.json(await loadEvents(await getDataSource(), id));
});
