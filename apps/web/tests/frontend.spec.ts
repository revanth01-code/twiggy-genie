import { z } from "zod";
import { expect, test, type Page } from "@playwright/test";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const shot = async (p: Page, name: string) => {
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({
    path: join(
      process.env.SHOTS_DIR ?? "../../docs/screenshots",
      name + ".png",
    ),
    fullPage: true,
    animations: "disabled",
  });
};
const placementText = process.env.SIMPLE_AGENT_E2E === "true"
  ? "Your order has been placed."
  : "Your order was placed successfully.";
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const fits = async (p: Page) =>
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);

test("public responsive layout and authentication handoff", async ({
  page: p,
}) => {
  await p.goto("/");
  for (const width of [375, 768, 1024, 1440]) {
    await p.setViewportSize({ width, height: width === 375 ? 812 : 960 });
    await shot(p, "landing-" + width);
    await fits(p);
  }
  await button(p, "How it works").first().click();
  await button(p, "Close").click();
  await p.getByText("Something Jain-friendly for dinner").click();
  await expect(p.getByLabel("Email")).toBeVisible();
});

async function account(p: Page, budget = 600) {
  const email = randomUUID() + "@example.invalid",
    password = randomUUID();
  await p.goto("/");
  await p.getByText("Spicy vegetarian food under ₹300").click();
  await p.getByLabel("Email").fill(email);
  await p.getByLabel("Password").fill(password);
  await button(p, "Continue").click();
  await p.getByLabel("Your name").fill("Asha");
  await p.getByLabel("Budget").fill(String(budget));
  await p.getByLabel("Delivery address").fill("Test Kitchen, Bengaluru");
  await p.getByLabel("peanut").check();
  await button(p, "Create account").click();
  await expect(p.getByLabel("Message Genie")).toHaveValue(
    "Spicy vegetarian food under ₹300",
  );
  await expect(p.getByText("Your cart is empty")).toBeVisible();
  return { email, password };
}
async function send(p: Page, msg: string) {
  await p.getByLabel("Message Genie").fill(msg);
  await button(p, "Send message").click();
}
test("profile, login, catalogue, cart editing, approval and history", async ({
  page: p,
}) => {
  const credentials = await account(p, 3000);
  await p.getByRole("link", { name: "Asha" }).click();
  await p.getByLabel("Your name").fill("Asha Rao");
  await button(p, "Save changes").click();
  await expect(p.getByRole("link", { name: "Asha Rao" })).toBeVisible();
  await button(p, "Log out").click();
  await p.getByLabel("Email").fill(credentials.email);
  await p.getByLabel("Password").fill(credentials.password);
  const login = p.waitForResponse(
    (r) =>
      r.url().endsWith("/api/auth/login") && r.request().method() === "POST",
    { timeout: 30000 },
  );
  await button(p, "Log in").click();
  expect((await login).status()).toBe(200);
  await p.getByRole("link", { name: "Explore dishes", exact: true }).click();
  await p.getByLabel("Find a dish").fill("Mysore Masala Dosa");
  await button(p, "Search").click();
  await p
    .locator(".menuitems article")
    .filter({ hasText: "Mysore Masala Dosa" })
    .first()
    .getByRole("button")
    .click();
  const more = p.getByRole("button", { name: /^Increase/ });
  await more.click();
  await expect(p.locator(".stepper")).toHaveText("2");
  await button(p, "Preview order").click();
  await expect(button(p, "Confirm order")).toBeEnabled();
  await more.click();
  await expect(button(p, "Confirm order")).toHaveCount(0);
  await expect(p.locator(".stepper")).toHaveText("3");
  await button(p, "Preview order").click();
  await expect(button(p, "Confirm order")).toBeEnabled();
  for (let i = 4; i <= 8; i++) await more.click();
  await button(p, "Preview order").click();
  await button(p, "Approve first step").click();
  await expect(button(p, "Confirm again & place order")).toBeEnabled();
  await expect(
    p.getByRole("log").getByText(placementText),
  ).toHaveCount(0);
  const receipt = p.getByRole("log").getByRole("link", { name: /^Track order/ });
  await expect(receipt).toHaveCount(0);
  await button(p, "Confirm again & place order").click();
  await expect(receipt).toHaveCount(1);
  await expect(
    p.getByRole("log").getByText(placementText),
  ).toBeVisible();
  await button(p, "New chat").click();
  await expect(p.locator(".welcome")).toBeVisible();
  await p.locator(".history button").first().click();
  await expect(
    p.getByRole("log").getByText(placementText),
  ).toBeVisible();
  await p.setViewportSize({ width: 375, height: 812 });
  await button(p, "Open cart").click();
  await expect(p.getByRole("dialog")).toContainText("Your cart is empty");
  await button(p, "Close drawer").click();
  await button(p, "Open navigation").click();
  await p.getByRole("dialog").getByRole("link", { name: "Orders" }).click();
  await expect(
    p.getByRole("link", { name: "View order", exact: true }),
  ).toBeVisible();
  await fits(p);
  await button(p, "Open navigation").click();
  await button(p, "Log out").click();
  await expect(p.getByLabel("Email")).toBeVisible();
  await expect(p.locator(".history")).toHaveCount(0);
  await expect(p.getByText("Asha Rao")).toHaveCount(0);
});

test("simple agent cards, change approval and separate checkout", async ({
  page: p,
}) => {
  test.skip(
    process.env.SIMPLE_AGENT_E2E !== "true",
    "Requires the simple agent with a controlled Gemini fixture",
  );
  await account(p);
  await send(p, "Show the Mysore Masala Dosa at R085 under ₹300");
  const card = p.locator(".choice").filter({ hasText: "D2114" });
  await expect(card).toContainText("₹272");
  await card.getByRole("button").click();
  const approve = button(p, "Approve change");
  await expect(approve).toBeVisible();
  await expect(p.getByText("Your cart is empty")).toBeVisible();
  await expect(button(p, "Confirm order")).toHaveCount(0);
  await approve.click();
  await expect(p.locator(".stepper")).toHaveText("1");
  await expect(approve).toHaveCount(0);
  await expect(p.getByRole("log")).toContainText("Cart total ₹272");
  await button(p, "Preview order").click();
  await expect(button(p, "Confirm order")).toBeEnabled();
  await expect(p.getByRole("log").getByRole("link", { name: /^Track order/ })).toHaveCount(0);
  await expect(p.getByText(placementText)).toHaveCount(
    0,
  );
  await fits(p);
});

test("real AI browser order (Gemini primary)", async ({ page: p }) => {
  test.skip(
    process.env.LIVE_GENIE !== "true" && process.env.LIVE_GROQ !== "true",
    "Opt-in live inference only",
  );
  await account(p);
  await p.getByLabel("Message Genie").fill("");
  await p.evaluate(() => {
    const original = window.fetch;
    const listeners = { active: 0, peak: 0 };
    Object.assign(window, { listeners });
    window.fetch = async (input, init) => {
      if (String(input).endsWith("/events") && init?.signal) {
        listeners.peak = Math.max(listeners.peak, ++listeners.active);
        init.signal.addEventListener("abort", () => listeners.active--, {
          once: true,
        });
      }
      return original(input, init);
    };
  });
  await shot(p, "chat");
  const calls: string[] = [];
  p.on("request", (r) => {
    if (r.url().endsWith("/genie/confirm")) calls.push("preflight");
  });
  await send(
    p,
    "Order one spicy vegetarian Mysore Masala Dosa from R085, no peanuts, under Rs 600, within 30 minutes. Pick the cheapest eligible one.",
  );
  await expect(button(p, "Confirm order")).toBeEnabled({ timeout: 110000 });
  await expect(p.locator(".total")).toContainText("₹272");
  await p.locator(".activity summary").first().click();
  await expect(p.locator(".activity")).toContainText("Preparing your preview");
  await send(p, "Make it two.");
  await expect(p.locator(".total")).toContainText("₹544", { timeout: 110000 });
  await expect(button(p, "Confirm order")).toBeEnabled();
  await p.locator(".activity summary").last().click();
  await p.locator(".messages .summary").last().scrollIntoViewIfNeeded();
  await shot(p, "preview");
  await p.locator(".activity summary").last().click();
  for (const width of [375, 768, 1024, 1440]) {
    await p.setViewportSize({ width, height: width === 375 ? 812 : 960 });
    await fits(p);
    if (width === 375) {
      await p.locator(".log").evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      await shot(p, "chat-mobile");
      await button(p, "Open cart").click();
      await shot(p, "cart-mobile");
      await button(p, "Close drawer").click();
    }
  }
  await button(p, "Confirm order").evaluate((b) => {
    if (b instanceof HTMLButtonElement) {
      b.click();
      b.click();
    }
  });
  await expect(
    p.getByRole("log").getByText(placementText),
  ).toBeVisible();
  expect(calls).toHaveLength(1);
  await expect(
    p.getByRole("status").filter({
      hasText: /Delivery · (accepted|preparing|out for delivery|delivered)/,
    }),
  ).toBeVisible();
  await p.getByText("Track order · ₹544").click();
  await expect(p.locator(".order")).toContainText("Test Kitchen, Bengaluru");
  await expect(p.locator(".timeline .done").nth(1)).toBeVisible();
  await shot(p, "tracking");
  await p.getByText("All orders").click();
  await expect(p.locator(".order")).toHaveCount(1);
  await p.getByRole("link", { name: "Explore dishes" }).first().click();
  await expect
    .poll(() => p.evaluate(() => Reflect.get(window, "listeners")))
    .toEqual({ peak: 1, active: 0 });
});

test("stream error, typed approval, interrupted placement and isolated account", async ({
  page: p,
}) => {
  await account(p);
  await p.route(
    "**/api/genie/chat",
    (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        headers: { "access-control-allow-origin": "http://localhost:3000" },
        body: 'id: a\nevent: error\ndata: {"code":"GENIE_RATE_LIMITED","message":"quota"}\n\nid: b\nevent: message_end\ndata: {"messageId":"b"}\n\n',
      }),
    { times: 1 },
  );
  await send(p, "Show vegetarian dishes");
  await expect(p.locator(".notice")).toContainText("busy");
  await p.getByRole("link", { name: "Explore dishes", exact: true }).click();
  await p.locator(".menuitems article").first().getByRole("button").click();
  await button(p, "Preview order").click();
  await expect(button(p, "Confirm order")).toBeEnabled();
  await p.reload();
  await expect(button(p, "Confirm order")).toBeEnabled();
  let placements = 0;
  await p.route("**/api/genie/chat", async (route) => {
    placements++;
    const server = await route.fetch();
    const body = await server.text();
    if (!body.includes("event: order_placed"))
      throw new Error("Expected a real placement before disconnect");
    await route.fulfill({
      response: server,
      body: body
        .slice(0, body.indexOf("event: order_placed"))
        .split("id: ")
        .slice(0, -1)
        .join("id: "),
    });
  });
  await send(p, "Yes, place the order.");
  await expect(p.locator(".notice")).toContainText("interrupted");
  await expect(
    p.getByRole("log").getByText(placementText),
  ).toBeVisible();
  expect(placements).toBe(1);
  await expect(p.getByText("Your cart is empty")).toBeVisible();
  await p.unroute("**/api/genie/chat");
  await button(p, "Log out").click();
  await expect(p.getByLabel("Email")).toBeVisible();
  await account(p);
  await expect(p.locator(".history")).toContainText(
    "Your chats will appear here.",
  );
  await p.getByRole("link", { name: "Orders", exact: true }).click();
  await expect(p.getByText(/No orders yet/)).toBeVisible();
});

test("stale tab, cancellation, conversation deletion and expired session", async ({
  page: p,
}) => {
  await account(p, 3000);
  await p.getByRole("link", { name: "Explore dishes", exact: true }).click();
  await p.locator(".menuitems article").first().getByRole("button").click();
  await button(p, "Preview order").click();
  await expect(button(p, "Confirm order")).toBeEnabled();

  const popup = p.waitForEvent("popup");
  await p.evaluate(() => {
    window.open(location.href, "_blank");
  });
  const second = await popup;
  await second.getByRole("button", { name: /^Increase/ }).click();
  await button(second, "Preview order").click();
  await expect(button(second, "Confirm order")).toBeEnabled();
  await second.close();

  let chats = 0;
  p.on("request", (r) => {
    if (r.url().endsWith("/genie/chat")) chats++;
  });
  await button(p, "Confirm order").click();
  await expect(p.locator(".notice")).toContainText("no longer current");
  expect(chats).toBe(0);
  await expect(p.locator(".stepper")).toHaveText("2");
  await button(p, "Confirm order").click();
  await p.getByRole("link", { name: /^Track order/ }).click();
  p.once("dialog", (d) => d.accept());
  await button(p, "Cancel order").click();
  await expect(p.locator(".status")).toHaveText("cancelled");
  p.once("dialog", (d) => d.accept());
  await button(p, "Delete chat").click();
  await expect(p.locator(".history")).toContainText(
    "Your chats will appear here.",
  );
  await p.route("**/api/auth/me", (r) =>
    r.fulfill({
      status: 401,
      headers: { "access-control-allow-origin": "http://localhost:3000" },
      json: { error: { code: "UNAUTHORIZED", message: "Expired" } },
    }),
  );
  await p.reload();
  await expect(p.getByLabel("Email")).toBeVisible();
  await expect(p.locator(".notice")).toContainText("expired");
  expect(
    await p.evaluate(() => sessionStorage.getItem("twiggy.session") === null),
  ).toBe(true);
});

test("voice controls handle permission denial and editable transcripts, then correct a real search", async ({
  page: p,
}) => {
  await p.addInitScript(() => {
    let attempts = 0;
    class Recognition {
      onerror?: (e: { error: string }) => void;
      onresult?: (e: { results: { transcript: string }[][] }) => void;
      onend?: () => void;
      start() {
        if (++attempts === 1)
          queueMicrotask(() => this.onerror?.({ error: "not-allowed" }));
      }
      abort() {}
      stop() {
        this.onresult?.({
          results: [[{ transcript: "order confirm kar do" }]],
        });
        this.onend?.();
      }
    }
    Object.defineProperty(window, "SpeechRecognition", { value: Recognition });
  });
  await account(p);
  await p.setViewportSize({ width: 375, height: 812 });
  const box = p.getByLabel("Message Genie");
  await box.fill("");
  await button(p, "Dictate").click();
  await expect(p.getByText(/Microphone permission denied/)).toBeVisible();
  await p.getByLabel("Dictation language").selectOption("hi-IN");
  await button(p, "Dictate").click();
  await button(p, "Listening · Stop").click();
  await expect(box).toHaveValue("order confirm kar do");
  await expect(p.locator(".message")).toHaveCount(0);
  await send(p, "noeth indian");
  await expect(p.getByText(/Assuming you meant North Indian/)).toBeVisible();
  await button(p, "Correct my search").click();
  await expect(box).toHaveValue("noeth indian");
  await fits(p);
});

test("mobile recommendations, safe formatting and selection without consent", async ({
  page: p,
}) => {
  await account(p);
  await p.setViewportSize({ width: 375, height: 812 });
  await p.route("**/api/genie/conversations/*", async (route) => {
    const response = await route.fetch();
    const body = z
      .object({
        messages: z.array(
          z.object({ role: z.string(), content: z.string() }).passthrough(),
        ),
      })
      .passthrough()
      .parse(await response.json());
    const assistant = body.messages?.find(
      (m: { role: string }) => m.role === "ASSISTANT",
    );
    if (assistant)
      assistant.content =
        "**Here are your choices**<br>\\n- One\\n- Two\\n| Dish | Cost |\\n|---|---|\\n| Dosa | ₹272 |\\n<img src=x onerror=alert(1)>";
    await route.fulfill({ response, json: body });
  });
  await send(p, "noeth indian under 300");
  await expect(p.locator(".answer strong")).toHaveText("Here are your choices");
  await expect(p.locator(".answer li")).toHaveCount(2);
  await expect(p.locator(".answer td").last()).toHaveText("₹272");
  await expect(p.locator(".answer img")).toHaveCount(0);
  await fits(p);
  const card = p.locator(".choice").first();
  const name = await card.locator("strong").innerText();
  const selection = p.waitForRequest(
    (req) => req.url().endsWith("/genie/chat") && req.method() === "POST",
  );
  await card.getByRole("button").click();
  expect((await selection).postDataJSON().selection.dishId).toMatch(/^D\d{4}$/);
  await expect(p.locator(".messages .summary").last()).toContainText(name);
  await expect(p.getByText(placementText)).toHaveCount(
    0,
  );
  await fits(p);
  await p.unrouteAll({ behavior: "ignoreErrors" });
});

test("network profile for discovery, continuation and new chat", async ({
  page: p,
}) => {
  const reads: string[] = [];
  p.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (r.method() === "GET" && path.includes("/api/"))
      reads.push(
        path.endsWith("/conversations")
          ? "history"
          : path.includes("/conversations/")
            ? "thread"
            : path.split("/").at(-1)!,
      );
  });
  await account(p, 1200);
  const sample = async (q: string) => {
    const done = p.waitForResponse(
      (r) =>
        r.request().method() === "GET" &&
        r.url().includes("/genie/conversations/"),
    );
    await send(p, q);
    await (await done).finished();
    await expect(p.getByRole("log")).toContainText(q);
    await expect(p.locator(".choice button").first()).toBeEnabled();
  };
  expect(reads.splice(0).sort()).toEqual(["cart", "history"]);
  let resume!: () => void;
  const gate = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await p.route("**/api/genie/conversations", async (route) => {
    await gate;
    await route.continue();
  });
  const first = sample("North Indian under 500");
  await expect(p.getByRole("log")).toContainText("North Indian under 500");
  resume();
  await first;
  expect(reads.splice(0).sort()).toEqual(["history", "thread"]);
  await p.route("**/api/genie/conversations/*", async (route) => {
    await expect(p.getByRole("log")).toContainText("North Indian under 500");
    await expect(p.getByRole("log")).toContainText("South Indian under 500");
    await expect(p.getByText("Your cart is empty")).toBeVisible();
    await expect(p.locator(".loading")).toHaveCount(0);
    await route.continue();
  });
  await sample("South Indian under 500");
  expect(reads.splice(0)).toEqual(["thread"]);
  await button(p, "New chat").click();
  await expect(p.locator(".welcome")).toBeVisible();
  await expect(p.getByLabel("Message Genie")).toBeEnabled();
  expect(reads).toEqual([]);
  await p.unrouteAll({ behavior: "ignoreErrors" });
});
