import { loadConfig } from "./config";
import type { FactoryConfig } from "./config";

const holder = globalThis as unknown as { __factoryConfig?: FactoryConfig };

export function getConfig(): FactoryConfig {
  holder.__factoryConfig ??= loadConfig();
  return holder.__factoryConfig;
}
