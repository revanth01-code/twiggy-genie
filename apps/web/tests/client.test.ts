import { expect, it, vi } from "vitest";
import { z } from "zod";
import { client } from "../app/api";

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
