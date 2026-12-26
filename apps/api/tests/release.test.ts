import { afterEach, expect, it, vi } from "vitest";
import { buildApp } from "../src/app.js";
import { beginTurn, replyKey } from "../src/genie/conversation.service.js";
const db = vi.hoisted(() => ({
  user: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  genieConversation: { findFirst: vi.fn() },
  genieMessage: { findUnique: vi.fn() },
}));
vi.mock("../src/config/prisma.js", () => ({ prisma: db }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

it("allows evaluator bursts, bounds oversized profiles and recovers without sharing tokens", async () => {
  vi.stubEnv("JWT_SECRET", "controlled-test-only-secret-long-enough");
  vi.stubEnv("ENABLE_EVAL_TOKEN", "true");
  const app = await buildApp();
  try {
    const now = vi.spyOn(Date, "now").mockReturnValue(1900000000000);
    let count = 0;
    db.user.create.mockImplementation(async () => ({ id: String(++count) }));
    const send = (city = "Mumbai") =>
      app.inject({
        method: "POST",
        url: "/api/eval/token",
        payload: { city, diet: "veg", budget: 500, allergens: [] },
      });
    expect((await send("a".repeat(9000))).statusCode).toBe(413);
    const seen = new Set<string>();
    for (let i = 0; i < 120; i++) {
      const r = await send();
      expect(r.statusCode).toBe(200);
      expect(r.headers["cache-control"]).toBe("no-store");
      seen.add(r.json().token);
    }
    expect(seen.size).toBe(120);
    const limited = await send();
    expect(limited.statusCode).toBe(429);
    expect(limited.headers["retry-after"]).toBe("60");
    expect(count).toBe(120);
    now.mockReturnValue(1900000060001);
    expect((await send()).statusCode).toBe(200);
  } finally {
    await app.close();
  }
});

it("only resolves the exact reply and never attributes a later turn to an interrupted request", async () => {
  db.genieConversation.findFirst.mockResolvedValue({ id: "thread" });
  const lookup = db.genieMessage.findUnique;
  lookup.mockResolvedValueOnce({ role: "USER" }).mockResolvedValueOnce(null);
  const missing = await beginTurn("owner", "thread", "first", "hello");
  expect(missing).toMatchObject({ duplicate: true, assistant: null });
  expect(replyKey("first").length).toBeGreaterThan(128);
  expect(lookup).toHaveBeenLastCalledWith({
    where: {
      conversationId_clientMessageId: {
        conversationId: "thread",
        clientMessageId: replyKey("first"),
      },
    },
  });
  lookup
    .mockResolvedValueOnce({ role: "USER" })
    .mockResolvedValueOnce({ role: "ASSISTANT", content: "receipt" });
  expect(await beginTurn("owner", "thread", "second", "yes")).toMatchObject({
    duplicate: true,
    assistant: { content: "receipt" },
  });
  expect(replyKey("first")).not.toBe(replyKey("second"));
});

it("does not restore stale allergen or city values on a budget-only profile edit", async () => {
  vi.stubEnv("JWT_SECRET", "controlled-test-only-secret-long-enough");
  const app = await buildApp();
  try {
    const user = {
      id: "owner",
      city: "Mumbai",
      allergens: [],
      defaultBudgetPaise: 50000,
    };
    db.user.findUnique.mockResolvedValue(user);
    db.user.update.mockResolvedValue({ ...user, allergens: ["dairy"] });
    const r = await app.inject({
      method: "PATCH",
      url: "/api/users/profile",
      headers: { authorization: "Bearer " + app.jwt.sign({ sub: user.id }) },
      payload: { budget: 600 },
    });
    expect(r.statusCode).toBe(200);
    expect(db.user.update.mock.calls[0]?.[0]).toMatchObject({
      where: { id: user.id },
      data: {
        city: undefined,
        allergens: undefined,
        defaultBudgetPaise: 60000,
      },
    });
  } finally {
    await app.close();
  }
});
