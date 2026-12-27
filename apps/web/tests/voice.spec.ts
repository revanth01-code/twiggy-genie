import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

test("voice draft, interruption, approval boundary and authenticated reorder", async ({
  page,
}) => {
  const id = randomUUID(),
    now = new Date().toISOString();
  const uploads: Buffer[] = [];
  const requests: unknown[] = [];
  const preview = {
    previewVersion: randomUUID(),
    restaurant: { id: "R085", name: "Sweet Corner 85" },
    items: [
      {
        dishId: "D2114",
        name: "Mysore Masala Dosa",
        quantity: 2,
        unitPricePaise: 27200,
        subtotalPaise: 54400,
      },
    ],
    totalPaise: 54400,
    estimatedEtaMinutes: 15,
    deliveryAddress: "Test location",
    expires_at: new Date(Date.now() + 300000).toISOString(),
    requires_additional_confirmation: false,
  };
  await page.addInitScript(() => {
    sessionStorage.setItem("twiggy.session", "voice-test-session");
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        const audio = new AudioContext();
        const output = audio.createMediaStreamDestination();
        const tone = audio.createOscillator();
        tone.connect(output);
        tone.start();
        return output.stream;
      },
    });
    let attempts = 0;
    class Recognition {
      lang = "";
      onerror?: (e: { error: string }) => void;
      onresult?: (e: { results: { transcript: string }[][] }) => void;
      start() {
        if (++attempts === 1)
          queueMicrotask(() => this.onerror?.({ error: "not-allowed" }));
        document.documentElement.dataset.lang = this.lang;
      }
      abort() {}
      stop() {
        const event = { results: [[{ transcript: "yes" }]] };
        this.onresult?.(event);
        this.onresult?.(event);
      }
    }
    Object.defineProperty(window, "SpeechRecognition", { value: Recognition });
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        speak() {
          document.documentElement.dataset.play = "yes";
        },
        cancel() {
          document.documentElement.dataset.play = "no";
        },
      },
    });
  });
  await page.route("**/api/**", async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname.slice(5);
    const headers = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "authorization,content-type",
    };
    if (request.method() === "OPTIONS")
      return route.fulfill({ headers, status: 204 });
    if (path === "speech") {
      expect(request.headers().authorization).toBe("Bearer voice-test-session");
      if (request.method() === "GET")
        return route.fulfill({
          headers,
          json: { providers: configured?["sarvam", "groq"]:[] },
        });
      expect(request.headers()["content-type"]).toBe("audio/wav");
      const data = request.postDataBuffer()!;
      expect(data.toString("ascii", 0, 4)).toBe("RIFF");
      expect(data.readUInt32LE(40)).toBe(data.length - 44);
      uploads.push(data);
      if(failSpeech)return route.fulfill({status:502,headers,json:{}});
      const provider = new URL(request.url()).searchParams.get("provider");
      return route.fulfill({
        headers,
        json: { provider, text: "రెండు దోసలు", durationMs: 500, latencyMs: 20 },
      });
    }
    if (request.method() === "POST") {
      expect(request.headers().authorization).toBe("Bearer voice-test-session");
      requests.push(request.postDataJSON());
      return route.fulfill({
        headers,
        contentType: "text/event-stream",
        body:
          'id: start\nevent: message_start\ndata: {"conversationId":"' +
          id +
          '"}\n\nid: end\nevent: message_end\ndata: {"messageId":"end"}\n\n',
      });
    }
    const json =
      path === "auth/me"
        ? {
            user: {
              id: randomUUID(),
              email: null,
              name: "Test",
              address: null,
              city: "Bengaluru",
              diet: "veg",
              allergens: [],
              budget: 700,
              profileVersion: 1,
            },
          }
        : path === "cart"
          ? {
              ...preview,
              version: 2,
              effectiveBudgetPaise: 70000,
              eligibilityIssues: [],
              constraints: {},
            }
          : path === "genie/conversations/" + id
            ? {
                id,
                updatedAt: now,
                pendingApprovalStage: "NORMAL",
                pendingCartVersion: 2,
                pendingProfileVersion: 1,
                turnInProgress: false,
                messages: [
                  {
                    id: randomUUID(),
                    createdAt: now,
                    role: "ASSISTANT",
                    content: "మీకు ఏం కావాలి?",
                    structuredEvents: [
                      { event: "order_preview", data: { preview } },
                      {
                        event: "confirmation_required",
                        data: {
                          stage: "NORMAL",
                          previewVersion: preview.previewVersion,
                        },
                      },
                    ],
                  },
                ],
              }
            : { items: [], total: 0 };
    return route.fulfill({ headers, json });
  });
  let configured = true, failSpeech=false;
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/#chat/" + id);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const box = page.getByLabel("Message Genie");
  const provider=page.getByLabel("Speech provider");
  await expect(provider).toHaveValue("sarvam");
  await provider.selectOption("browser");
  await button("Dictate").click();
  await expect(page.getByText(/Microphone permission denied/)).toBeVisible();
  await page.getByLabel("Dictation language").selectOption("te-IN");
  await button("Dictate").click();
  await expect(page.locator("html")).toHaveAttribute("data-lang", "te-IN");
  await button("Cancel").click();
  await expect(box).toHaveValue("");
  await button("Read aloud").click();
  await expect(page.locator("html")).toHaveAttribute("data-play", "yes");
  await button("Dictate").click();
  await expect(page.locator("html")).toHaveAttribute("data-play", "no");
  await button("Listening · Stop").click();
  await expect(box).toHaveValue("yes");
  await expect(
    page.getByRole("button", { name: /Review order/ }).first(),
  ).toBeVisible();
  await button("Send message").click();
  expect(requests).toEqual([]);
  await page.keyboard.press("Escape");
  await box.fill("");
  await page.getByLabel("Speech provider").selectOption("compare");
  await button("Dictate").click();
  await expect(page.getByLabel("Microphone level")).toBeVisible();
  await button("Cancel").click();
  expect(uploads).toHaveLength(0);
  await button("Dictate").click();
  await expect
    .poll(() =>
      page
        .getByLabel("Microphone level")
        .evaluate((el) => (el as HTMLMeterElement).value),
    )
    .toBeGreaterThan(0);
  await page.waitForTimeout(600); // capture a known-length synthetic tone
  await button("Listening · Stop").click();
  await expect(box).toHaveValue("రెండు దోసలు");
  expect(uploads).toHaveLength(2);
  expect(uploads[0]!.equals(uploads[1]!)).toBe(true);
  expect(requests).toEqual([]);
  await box.fill("Last order se dosa repeat karo, peanuts nahi");
  await box.press("Enter");
  await expect.poll(() => requests.length).toBe(1);
  expect(requests[0]).toMatchObject({
    conversationId: id,
    message: "Last order se dosa repeat karo, peanuts nahi",
  });
  expect(requests[0]).not.toHaveProperty("previewVersion");
  expect(requests[0]).not.toHaveProperty("actionId");
  failSpeech=true;
  await provider.selectOption("sarvam");
  await button("Dictate").click();
  await expect(page.getByLabel("Microphone level")).toBeVisible();
  await page.waitForTimeout(600);
  await button("Listening · Stop").click();
  await expect(provider).toHaveValue("browser");
  await expect(page.getByText(/Sarvam did not return/)).toBeVisible();
  expect(uploads).toHaveLength(3);
  configured=false;
  await page.reload();
  await expect(provider).toHaveValue("browser");
  await expect(page.getByText(/Sarvam unavailable/)).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
