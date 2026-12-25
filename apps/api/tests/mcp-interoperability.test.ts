import { describe, it, expect } from "vitest";
import { z } from "zod";
import { buildApp } from "../src/app.js";
import { cartOutput, envelope, projectOrder } from "../src/mcp/contracts.js";
import { mapMcpError } from "../src/mcp/error-mapper.js";
import { CommerceError } from "../src/common/errors.js";
import { catalogueLimits, tighten } from "../src/safety/limits.js";
import { effectiveDiet } from "../src/safety/safety.service.js";

describe("MCP client boundaries", () => {
  it("rejects an untrusted origin before authentication, including preflight", async () => {
    const app = await buildApp();
    try {
      for (const method of ["POST", "GET", "DELETE", "OPTIONS"] as const) {
        expect(
          (
            await app.inject({
              method,
              url: "/mcp?probe=1",
              headers: { origin: "https://untrusted.invalid" },
            })
          ).statusCode,
        ).toBe(403);
      }
      const get = await app.inject({ url: "/mcp" });
      expect(get.statusCode).toBe(405);
      expect(get.headers.allow).toContain("POST");
      if (process.env.JWT_SECRET) {
        const post = await app.inject({
          method: "POST",
          url: "/mcp",
          payload: {},
        });
        expect(post.statusCode).toBe(401);
        expect(post.headers["www-authenticate"]).toBe("Bearer");
      }
    } finally {
      await app.close();
    }
  });
  it("keeps text and structured errors consistent with discovery", () => {
    const failure = mapMcpError(
      new CommerceError("CART_CONSTRAINT_CONFLICT", "Conflict", 409, {
        reason: "spice",
      }),
    );
    expect(failure.isError).toBe(true);
    expect(JSON.parse(failure.content[0]!.text)).toEqual(
      failure.structuredContent,
    );
    expect(
      z.object(envelope(cartOutput)).parse(failure.structuredContent),
    ).toEqual(failure.structuredContent);
  });
  it("omits internal state and private snapshots from both transports", () => {
    const order = {
      id: "00000000-0000-4000-8000-000000000000",
      restaurantId: "R123",
      restaurantNameSnapshot: "Name",
      totalPaise: 100,
      status: "PLACED",
      currency: "INR",
      estimatedEtaMinutes: 20,
      placedAt: new Date().toISOString(),
      cancelledAt: null,
      deliveredAt: null,
    };
    expect(
      projectOrder({
        ...order,
        userId: "private",
        confirmationId: "internal",
        deliveryLatitudeSnapshot: 0,
        deliveryAddressSnapshot: "private",
      }),
    ).toEqual(order);
  });
  it("intersects repeated filters and keeps zero spice", () => {
    expect(
      tighten(
        {
          maxBudgetPaise: 30000,
          excludedAllergens: ["egg"],
          maxEtaMinutes: 21,
          maxSpiceLevel: 0,
          diet: "jain",
        },
        {
          max_total: 500,
          diet: "veg",
          excluded_allergens: ["milk"],
          max_spice_level: 4,
        },
      ),
    ).toMatchObject({
      maxBudgetPaise: 30000,
      excludedAllergens: ["egg", "dairy"],
      maxEtaMinutes: 21,
      maxSpiceLevel: 0,
      diet: "jain",
    });
    expect(() => tighten({ maxSpiceLevel: 1 }, { min_spice_level: 2 })).toThrow(
      CommerceError,
    );
  });
  it.each(["unknown", "constructor", "__proto__"])(
    "rejects unsupported allergen %s",
    (term) => {
      expect(() => tighten({}, { excluded_allergens: [term] })).toThrow(
        CommerceError,
      );
    },
  );
  it("accepts the saved eggetarian diet as an explicit filter", () => {
    expect(
      effectiveDiet(
        {
          id: "fixture",
          city: "Delhi",
          latitude: null,
          longitude: null,
          diet: "eggetarian",
          allergens: [],
          defaultBudgetPaise: 10000,
          profileVersion: 1,
        },
        { diet: "eggetarian" },
      ),
    ).toBe("eggetarian");
  });
});

it("distinguishes an empty MCP exclusion list from an unsupported allergen", async () => {
  const user = {
    id: "fixture",
    city: "Delhi",
    latitude: null,
    longitude: null,
    diet: "veg" as const,
    allergens: [],
    defaultBudgetPaise: 20000,
    profileVersion: 1,
  };
  await expect(
    catalogueLimits(
      user,
      { excluded_allergens: "" },
      { excludedAllergens: ["egg"] },
    ),
  ).resolves.toMatchObject({
    excludedAllergens: ["egg"],
    maxBudgetPaise: 20000,
  });
});
