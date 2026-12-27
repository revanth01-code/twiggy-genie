import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

test("public integration instructions copy only safe examples on mobile and desktop", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const sentinel = randomUUID();
  await page.addInitScript(
    (value) => sessionStorage.setItem("twiggy.session", value),
    sentinel,
  );
  const hits: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/")) hits.push(r.url());
  });
  await page.goto("/integrations/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("dt")).toHaveCount(8);
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 860 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await expect(page.locator("body")).not.toContainText(sentinel);
  const buttons = page.getByRole("button", { name: /^Copy / });
  await expect(buttons).toHaveCount(4);
  for (const button of await buttons.all()) {
    await button.click();
    await expect(button).toContainText("Copied");
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).not.toContain(sentinel);
    expect(copied.replaceAll("\r\n", "\n")).toBe(
      await button.locator("../..").locator("code").innerText(),
    );
  }
  expect(hits).toEqual([]);
  await page.evaluate(() => sessionStorage.clear());
  await page.getByRole("link", { name: "Back home" }).click();
  await expect(
    page.getByRole("link", { name: "MCP integrations" }),
  ).toBeVisible();
});

test("chat restores a single owner stream after reload and ends on cancellation", async ({
  page,
}) => {
  const id = randomUUID(),
    orderId = randomUUID(),
    createdAt = new Date().toISOString();
  const receipt = () => ({
    id: randomUUID(),
    createdAt,
    role: "ASSISTANT",
    content: "Order received",
    structuredEvents: [
      {
        event: "order_placed",
        data: { order: { id: orderId, totalPaise: 10000, status: "PLACED" } },
      },
    ],
  });
  const thread = {
    id,
    updatedAt: createdAt,
    pendingApprovalStage: "NONE",
    pendingCartVersion: null,
    pendingProfileVersion: null,
    turnInProgress: false,
    messages: [receipt(), receipt()],
  };
  const user = {
    id: randomUUID(),
    email: null,
    name: "Test",
    address: null,
    city: "Bengaluru",
    diet: "veg",
    allergens: [],
    budget: 500,
    profileVersion: 1,
  };
  await page.addInitScript(() =>
    sessionStorage.setItem("twiggy.session", "controlled-session"),
  );
  let streams = 0;
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname.slice(5);
    const headers = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "authorization,content-type",
    };
    if (route.request().method() === "OPTIONS")
      return route.fulfill({ headers, status: 204 });
    if (path.endsWith("/events")) {
      streams++;
      const statuses =
        streams === 1
          ? ["PLACED", "ACCEPTED", "PREPARING"]
          : ["PLACED", "ACCEPTED", "PREPARING", "CANCELLED"];
      const snapshot = {
        id: orderId,
        status: statuses.at(-1),
        totalPaise: 10000,
        estimatedEtaMinutes: 20,
        statusHistory: statuses.map((status) => ({
          status,
          transitionAt: createdAt,
        })),
      };
      return route.fulfill({
        headers,
        contentType: "text/event-stream",
        body: "event: order_status\ndata: " + JSON.stringify(snapshot) + "\n\n",
      });
    }
    const json =
      path === "auth/me"
        ? { user }
        : path === "cart"
          ? {
              restaurant: null,
              version: 0,
              items: [],
              totalPaise: 0,
              estimatedEtaMinutes: null,
              effectiveBudgetPaise: 50000,
              eligibilityIssues: [],
              constraints: {},
            }
          : path === "genie/conversations/" + id
            ? thread
            : { items: [], total: 0 };
    return route.fulfill({ headers, json });
  });
  await page.goto("/#chat/" + id);
  const progress = page.getByRole("list", { name: "Delivery progress" });
  await expect(progress.getByRole("listitem")).toHaveCount(5);
  await expect(progress.locator("[aria-current=step]")).toContainText(
    "preparing",
  );
  expect(streams).toBe(1);
  await page.reload();
  await expect(progress.locator("[aria-current=step]")).toContainText(
    "cancelled",
  );
  await expect(progress.getByRole("listitem")).toHaveCount(4);
  expect(streams).toBe(2);
});

test("device theme follows live changes on home and integrations", async ({ page }) => {
  for (const path of ["/", "/integrations/"]) {
    await page.goto(path);
    for (const colorScheme of ["dark", "light"] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(page.locator("html")).toHaveCSS(
        "background-color",
        colorScheme === "dark" ? "rgb(24, 21, 18)" : "rgb(255, 250, 241)",
      );
      await expect(page.locator("h1").first()).toBeVisible();
    }
  }
});
