import type { DataSource } from "typeorm";
import { createDataSource } from "./data-source";

const LOCK_NAME = "factory_migrate";
const LOCK_TIMEOUT_SECONDS = 60;

export async function runPendingMigrations(dataSource: DataSource): Promise<string[]> {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  try {
    const rows: { acquired: number | null }[] = await runner.query(
      "SELECT GET_LOCK(?, ?) AS acquired",
      [LOCK_NAME, LOCK_TIMEOUT_SECONDS],
    );
    if (Number(rows[0]?.acquired) !== 1) throw new Error("Could not take the migration lock");
    try {
      const done = await dataSource.runMigrations({ transaction: "each" });
      return done.map((migration) => migration.name);
    } finally {
      await runner.query("SELECT RELEASE_LOCK(?)", [LOCK_NAME]);
    }
  } finally {
    await runner.release();
  }
}
