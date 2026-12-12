import { createConnection } from "mysql2/promise";
import { createDataSource } from "../src/db/data-source";
import { runPendingMigrations } from "../src/db/migrate";

export default async function setup(): Promise<void> {
  const url = new URL(process.env.DATABASE_URL ?? "");
  const database = url.pathname.slice(1);
  if (!database.endsWith("_test")) throw new Error("Refusing to reset a database that is not a test database");
  const admin = await createConnection({
    host: url.hostname,
    port: Number(url.port),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    allowPublicKeyRetrieval: true,
  });
  await admin.query("DROP DATABASE IF EXISTS `" + database + "`");
  await admin.query("CREATE DATABASE `" + database + "`");
  await admin.end();
  const dataSource = await createDataSource().initialize();
  await runPendingMigrations(dataSource);
  await dataSource.destroy();
}
