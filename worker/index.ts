import { loadValidatedConfig, isFakeMode } from "../src/config/config";
import { createDataSource } from "../src/db/data-source";
import { requireEnv } from "../src/lib/env";
import { createFakeAdapters } from "./adapters/fake";
import { createRealAdaptersFromEnv } from "./adapters/real";
import { Orchestrator } from "./orchestrator";
import { createWorkerServer } from "./server";
import { createHttpEmit } from "./transport";

const POLL_INTERVAL_MS = 2000;

const config = await loadValidatedConfig();
const dataSource = await createDataSource().initialize();
const secret = requireEnv("WEBHOOK_SECRET");
const adapters = isFakeMode() ? createFakeAdapters() : await createRealAdaptersFromEnv(config);

const orchestrator = new Orchestrator({
  dataSource,
  config,
  adapters,
  emit: createHttpEmit({ appUrl: requireEnv("APP_URL"), secret }),
  logger: console,
});

const server = createWorkerServer({ secret, onTicketCreated: () => orchestrator.wake() });
server.listen(Number(new URL(requireEnv("WORKER_URL")).port), "127.0.0.1");

const shutdown = () => {
  orchestrator.stop();
  server.close();
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

console.info("Worker started" + (isFakeMode() ? " with fake adapters" : ""));
try {
  await orchestrator.run(POLL_INTERVAL_MS);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  server.close();
  await dataSource.destroy();
}
