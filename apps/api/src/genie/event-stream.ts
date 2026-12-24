import type { ServerResponse } from "node:http";
interface StreamEvent {
  event: string;
  id: string;
  data: Record<string, unknown>;
}

export function startSse(response: ServerResponse): void {
  response.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache, no-transform",
    connection: "keep-alive",
    "x-content-type-options": "nosniff"
  });
}

export function writeSse(response: ServerResponse, event: StreamEvent): void {
  if (response.destroyed) return;
  response.write(`id: ${event.id}\n`);
  response.write(`event: ${event.event}\n`);
  response.write(`data: ${JSON.stringify(event.data)}\n\n`);
}

export function endSse(response: ServerResponse): void {
  if (!response.destroyed) response.end();
}
