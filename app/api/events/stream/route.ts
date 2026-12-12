import { getHub } from "../../../../src/services/sse-hub";

export const dynamic = "force-dynamic";

const HEARTBEAT_MS = 15000;

export function GET(request: Request): Response {
  const encoder = new TextEncoder();
  let closed = false;
  let stop = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          stop();
        }
      };
      const unsubscribe = getHub().subscribe((message) => {
        send("id: " + message.event.id + "\ndata: " + JSON.stringify(message) + "\n\n");
      });
      const heartbeat = setInterval(() => send(": ping\n\n"), HEARTBEAT_MS);
      stop = () => {
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
      };
      request.signal.addEventListener("abort", () => {
        if (closed) return;
        stop();
        controller.close();
      });
      send(": connected\n\n");
    },
    cancel() {
      stop();
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
    },
  });
}
