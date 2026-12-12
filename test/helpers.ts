import type { DataSource } from "typeorm";
import { getDataSource } from "../src/db/data-source";

export async function freshDatabase(): Promise<DataSource> {
  const dataSource = await getDataSource();
  await dataSource.query("SET FOREIGN_KEY_CHECKS = 0");
  for (const table of ["events", "tasks", "tickets"]) await dataSource.query("TRUNCATE TABLE " + table);
  await dataSource.query("SET FOREIGN_KEY_CHECKS = 1");
  return dataSource;
}
