import "reflect-metadata";
import { DataSource } from "typeorm";
import { requireEnv } from "../lib/env";
import { entities } from "./entities";
import { migrations } from "./migrations";

export function createDataSource(url: string = requireEnv("DATABASE_URL")): DataSource {
  return new DataSource({
    type: "mysql",
    url,
    entities,
    migrations,
    synchronize: false,
    timezone: "Z",
    extra: { allowPublicKeyRetrieval: true },
    logging: false,
  });
}

const holder = globalThis as unknown as { __factoryDataSource?: Promise<DataSource> };

export function getDataSource(): Promise<DataSource> {
  holder.__factoryDataSource ??= createDataSource().initialize();
  return holder.__factoryDataSource;
}
