import { createDataSource } from "../src/db/data-source";
import { runPendingMigrations } from "../src/db/migrate";

const dataSource = await createDataSource().initialize();
try {
  const names = await runPendingMigrations(dataSource);
  console.log(names.length ? "Ran migrations: " + names.join(", ") : "No pending migrations");
} finally {
  await dataSource.destroy();
}
