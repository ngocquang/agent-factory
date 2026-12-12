import type { StoredEvent, Task, Ticket } from "../domain/model";

export interface SseMessage {
  kind: "event";
  event: StoredEvent;
  ticket: Pick<Ticket, "id" | "status" | "completion">;
  tasks: Pick<Task, "id" | "ticketId" | "seq" | "status" | "reworkCount" | "prNumber">[];
}

type Listener = (message: SseMessage) => void;

export class SseHub {
  private readonly listeners = new Set<Listener>();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  publish(message: SseMessage): void {
    for (const listener of this.listeners) {
      try {
        listener(message);
      } catch {
        this.listeners.delete(listener);
      }
    }
  }

  get size(): number {
    return this.listeners.size;
  }
}

const holder = globalThis as unknown as { __factoryHub?: SseHub };

export function getHub(): SseHub {
  holder.__factoryHub ??= new SseHub();
  return holder.__factoryHub;
}
