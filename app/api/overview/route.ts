import { getDataSource } from "../../../src/db/data-source";
import { withErrors } from "../../../src/http/respond";
import { loadOverview } from "../../../src/services/views";

export const dynamic = "force-dynamic";

export const GET = withErrors(async () => {
  return Response.json(await loadOverview(await getDataSource()));
});
