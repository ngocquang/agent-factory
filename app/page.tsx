import { cookies } from "next/headers";
import { getConfig } from "../src/config/runtime";
import { getDataSource } from "../src/db/data-source";
import { loadEvents, loadOverview } from "../src/services/views";
import { FactoryApp } from "./factory-app";
import { SIDEBAR_COOKIE, parseSidebarState } from "./sidebar-state";

export const dynamic = "force-dynamic";

export default async function Page() {
  const dataSource = await getDataSource();
  const overview = await loadOverview(dataSource);
  const first = overview.tickets[0];
  const initialEvents = first ? { [first.id]: await loadEvents(dataSource, first.id) } : {};
  const sidebar = parseSidebarState((await cookies()).get(SIDEBAR_COOKIE)?.value);
  return <FactoryApp initialSidebar={sidebar} initial={overview} initialEvents={initialEvents} reworkLimit={getConfig().reworkLimit} githubRepo={getConfig().githubRepo} baseBranch={getConfig().baseBranch} />;
}
