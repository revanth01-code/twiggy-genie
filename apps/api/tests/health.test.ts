import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { disconnectDatabase } from "../src/config/prisma.js";

describe("health endpoint", () => {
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
