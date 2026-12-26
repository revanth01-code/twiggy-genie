import { expect, it, vi } from "vitest";
import { z } from "zod";
import { client, follow } from "../app/api";

it("coalesces pending reads only within one client and never across writes", async () => {
  const http = vi.fn(async () => Response.json({ value: 1 }));
  vi.stubGlobal("fetch", http);
  try {
    const a = client(),
      b = client(),
      schema = z.object({ value: z.number() });
    const read = () => a.get("cart", schema);
    await Promise.all([
      read(),
      read(),
      b.get("cart", schema),
      a.get("cart", schema, "POST", {}),
      read(),
    ]);
    expect(http).toHaveBeenCalledTimes(4);
    await read();
    expect(http).toHaveBeenCalledTimes(5);
  } finally {
    vi.unstubAllGlobals();
  }
});

const orderId = "12345678-1234-4234-9234-123456789abc";
function stream(stages: string[]) {
  return new Response(
    stages
      .map(
        (status, i) =>
          "event: order_status\ndata: " +
          JSON.stringify({
            id: orderId,
            status,
            totalPaise: 5000,
            estimatedEtaMinutes: 21,
            statusHistory: stages
              .slice(0, i + 1)
              .map((status) => ({
                status,
                transitionAt: "2026-12-25T10:00:00Z",
              })),
          }) +
          "\n\n",
      )
      .join(""),
    { headers: { "content-type": "text/event-stream" } },
  );
}
it("shares delivery updates per session, reconnects and stops at delivery", async () => {
  vi.useFakeTimers();
  const steps = [
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
  ];
  const http = vi
    .fn()
    .mockResolvedValueOnce(stream(steps.slice(0, 2)))
    .mockResolvedValueOnce(stream(steps));
  vi.stubGlobal("fetch", http);
  try {
    const a = client(),
      paused = vi.fn(),
      retry = vi.fn(),
      statuses: string[] = [],
      second = vi.fn();
    const off = follow(
      a,
      orderId,
      (s) => statuses.push(s.status),
      paused,
      retry,
    );
    const leave = follow(a, orderId, second, paused);
    await vi.advanceTimersByTimeAsync(1);
    expect(second).toHaveBeenCalledTimes(2);
    expect(retry).toHaveBeenCalledOnce();
    leave();
    await vi.advanceTimersByTimeAsync(10000);
    expect(http).toHaveBeenCalledTimes(2);
    expect(statuses.at(-1)).toBe("DELIVERED");
    expect([...new Set(statuses)]).toEqual(steps);
    expect(paused).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(2);
    off();
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
it("keeps authenticated sessions separate and ends on cancellation", async () => {
  const http = vi.fn(async () => stream(["PLACED", "CANCELLED"]));
  vi.stubGlobal("fetch", http);
  try {
    const seen = vi.fn(),
      fail = vi.fn();
    const stops = [client(), client()].map((a) =>
      follow(a, orderId, seen, fail),
    );
    await vi.waitFor(() => expect(seen).toHaveBeenCalledTimes(4));
    expect(seen.mock.calls.at(-1)?.[0].status).toBe("CANCELLED");
    expect(http).toHaveBeenCalledTimes(2);
    stops.forEach((stop) => stop());
    expect(fail).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
it("pauses after bounded failures and cancels retries on unmount", async () => {
  vi.useFakeTimers();
  const a = client(),
    watch = vi.spyOn(a, "watch").mockRejectedValue(new Error("closed")),
    failed = vi.fn();
  try {
    const stop = follow(a, orderId, vi.fn(), failed);
    await vi.advanceTimersByTimeAsync(8000);
    expect(failed).toHaveBeenCalledOnce();
    expect(watch).toHaveBeenCalledTimes(4);
    stop();
    const leave = follow(a, orderId, vi.fn(), failed);
    leave();
    await vi.advanceTimersByTimeAsync(8000);
    expect(watch).toHaveBeenCalledTimes(5);
  } finally {
    vi.useRealTimers();
  }
});
