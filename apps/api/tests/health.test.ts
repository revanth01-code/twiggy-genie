import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app.js";
import { disconnectDatabase } from "../src/config/prisma.js";

describe("health endpoint", () => {
  it.each([["true", 400], ["false", 404]] as const)(
    "respects ENABLE_EVAL_TOKEN=%s for the public sandbox route",
    async (enabled, status) => {
      vi.stubEnv("JWT_SECRET", "test-secret-long-enough");
      vi.stubEnv("ENABLE_EVAL_TOKEN", enabled);
      try {
        const app = await buildApp();
        try {
          const response = await app.inject({ method: "POST", url: "/api/eval/token", payload: {} });
          expect(response.statusCode).toBe(status);
        } finally {
          await app.close();
        }
      } finally {
        vi.unstubAllEnvs();
      }
    }
  );
  it("returns healthy without a database or Groq configuration", async () => {
    process.env.JWT_SECRET = "test-secret-long-enough";
    const app = await buildApp();
    const response = await app.inject({ method: "GET", url: "/api/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok", service: "twiggy-commerce-api" });
    await app.close();
    await disconnectDatabase();
  });
});
