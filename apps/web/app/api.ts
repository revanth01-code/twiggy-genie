import { z } from "zod";
import {
  ALLOWED_DIETS,
  SUPPORTED_CITIES,
  CANONICAL_ALLERGENS,
  genieEventSchema,
} from "@twiggy/shared";

const url =
  (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000").replace(
    /\/$/,
    "",
  ) + "/api/";
const str = z.string(),
  num = z.number(),
  id = str.uuid();
export const profile = z.object({
  id,
  name: str.nullable(),
  email: str.nullable(),
  address: str.nullable(),
  city: z.enum(SUPPORTED_CITIES),
  diet: z.enum(ALLOWED_DIETS),
  allergens: z.array(z.enum(CANONICAL_ALLERGENS)),
  budget: num,
  profileVersion: num,
});
export type User = z.infer<typeof profile>;
export const auth = z.object({ token: str.min(1), user: profile });
export const me = auth.pick({ user: true });
const item = z.object({
  dishId: str.regex(/^D\d{4}$/),
  name: str,
  quantity: num,
  unitPricePaise: num,
  subtotalPaise: num,
});
export const cartSchema = z.object({
  version: num,
  restaurant: z.object({ id: str, name: str }).nullable(),
  items: z.array(item),
  totalPaise: num,
  estimatedEtaMinutes: num.nullable(),
  effectiveBudgetPaise: num,
  eligibilityIssues: z.array(str),
  constraints: z.object({
    excludedAllergens: z.array(str).optional(),
    requestedDiet: z.enum(ALLOWED_DIETS).nullish(),
    maxEtaMinutes: num.nullish(),
    minSpiceLevel: num.nullish(),
    maxSpiceLevel: num.nullish(),
  }),
});
export type Cart = z.infer<typeof cartSchema>;
export const previewSchema = z.object({
  previewVersion: id,
  restaurant: z.object({ id: str, name: str }),
  items: z.array(item).min(1),
  totalPaise: num,
  estimatedEtaMinutes: num,
  deliveryAddress: str,
  estimatedLocationUsed: z.boolean().optional(),
  expires_at: str.datetime(),
  requires_additional_confirmation: z.boolean(),
});
export type Preview = z.infer<typeof previewSchema>;
export const approval = z.object({
  success: z.literal(true),
  message: z.literal("yes"),
  clientMessageId: str,
});
export const dish = z.object({
  id: str.regex(/^D\d{4}$/),
  restaurantId: str,
  restaurantName: str,
  name: str,
  pricePaise: num,
  allergens: z.array(str),
  spiceLevel: num,
  rating: num,
  vegType: str,
  jainFriendly: z.boolean(),
  estimatedEtaMinutes: num,
  eligibility: z.literal("eligible"),
});
export const order = z.object({
  id,
  status: z.enum([
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "CANCELLED",
  ]),
  placedAt: str,
  totalPaise: num,
  restaurantNameSnapshot: str,
  estimatedEtaMinutes: num,
  deliveryAddressSnapshot: str,
  items: z.array(
    z.object({ dishNameSnapshot: str, quantity: num, subtotalPaise: num }),
  ),
  statusHistory: z.array(z.object({ status: str, transitionAt: str })),
});
export type Order = z.infer<typeof order>;
export type Event = z.infer<typeof genieEventSchema>;
const message = z.object({
  id,
  content: str,
  role: z.enum(["USER", "ASSISTANT", "TOOL"]),
  createdAt: str,
  clientMessageId: str.nullish(),
  structuredEvents: z
    .array(z.object({ event: str, data: z.unknown() }))
    .nullish(),
});
export const thread = z.object({
  id,
  updatedAt: str,
  messages: z.array(message),
  pendingApprovalStage: z.enum(["NORMAL", "NONE", "HIGH_VALUE_FINAL"]),
  pendingCartVersion: num.nullable(),
  pendingProfileVersion: num.nullable(),
  turnInProgress: z.boolean(),
});
export type Thread = z.infer<typeof thread>;
export const page = <T extends z.ZodTypeAny>(schema: T) =>
  z.object({ items: z.array(schema), total: num });
export const removed = z.object({ success: z.literal(true) });
export const money = (paise: number) =>
  "₹" + (paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
export const friendly: Record<string, string> = {
  GENIE_DISABLED:
    "Genie is switched off. You can still browse dishes and check orders.",
  GENIE_NOT_CONFIGURED: "Genie is unavailable. Browse the menu or try later.",
  GENIE_PROVIDER_ERROR:
    "Genie couldn’t respond. Your cart and orders are still available.",
  GENIE_RATE_LIMITED:
    "The AI provider is busy (rate limit). Try again shortly.",
  GENIE_TIMEOUT: "Genie timed out. Check the latest cart before continuing.",
  BUDGET_EXCEEDED: "This would exceed your budget. Try a smaller quantity.",
  ALLERGEN_VIOLATION:
    "This dish lists an allergen you exclude. Choose another dish.",
  DIET_VIOLATION: "This dish doesn’t match your diet.",
  RESTAURANT_CLOSED: "This restaurant is closed. Try another one.",
  CART_RESTAURANT_MISMATCH:
    "Your cart has items from another restaurant. Keep them or clear your cart before adding this dish.",
  CART_CONSTRAINT_CONFLICT: "This item conflicts with your cart preferences.",
  CART_PROFILE_CHANGED:
    "Your preferences changed. Clear the cart to start again with these preferences.",
  CONCURRENT_TURN:
    "A message is already being processed. Refresh to check progress.",
  EMAIL_EXISTS: "An account already uses that email. Try logging in.",
  CONFIRMATION_EXPIRED: "Your preview expired. Request a fresh preview.",
  CONFIRMATION_REQUIRED: "Request an order preview before confirming.",
  ORDER_NOT_CANCELLABLE: "It’s too late to cancel this order.",
};
export function explain(code: string, fallback: string) {
  return (
    friendly[code] ??
    (/CONFIRMATION|STALE|CART_CHANGED|PROFILE_CHANGED/.test(code)
      ? "This preview is no longer current. Request a fresh preview."
      : fallback)
  );
}
export const failure = (e: unknown) =>
  e instanceof Error && !(e instanceof z.ZodError) && e.name === "Error"
    ? e.message
    : "Couldn’t reach Twiggy. The service may be starting up. Check your connection and refresh.";
export function client(token = "", expire = () => {}) {
  async function request(
    path: string,
    method: string,
    body?: unknown,
    signal?: AbortSignal,
  ) {
    const response = await fetch(url + path, {
      method,
      headers: {
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...(body !== undefined ? { "Content-Type": body instanceof Blob ? body.type : "application/json" } : {}),
      },
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
      signal: signal ?? AbortSignal.timeout(60000),
      cache: "no-store",
    });
    if (response.ok) return response;
    if (response.status === 401 && token) {
      expire();
      throw new Error("Session expired. Please log in again.");
    }
    const detail = z
      .object({ error: z.object({ code: str, message: str }) })
      .safeParse(await response.json().catch(() => null));
    if (response.status === 429)
      throw new Error("Genie is busy with other requests. Try again shortly.");
    if (response.status >= 500)
      throw new Error(
        "The service isn’t ready yet. Wait a moment and refresh.",
      );
    if (response.status === 401)
      throw new Error("Check your email and password.");
    throw new Error(
      detail.success
        ? explain(detail.data.error.code, detail.data.error.message)
        : "Request failed. Please refresh.",
    );
  }
  // Coalesce only outstanding reads on this authenticated client. A write
  // establishes a new generation even if the old read has not settled.
  const reads = new Map<string, Promise<unknown>>();
  function read(path: string, signal?: AbortSignal) {
    if (signal)
      return request(
        path,
        "GET",
        undefined,
        AbortSignal.any([signal, AbortSignal.timeout(60000)]),
      ).then((r) => r.json() as Promise<unknown>);
    const existing = reads.get(path);
    if (existing) return existing;
    const pending = request(path, "GET")
      .then((r) => r.json() as Promise<unknown>)
      .finally(() => {
        if (reads.get(path) === pending) reads.delete(path);
      });
    reads.set(path, pending);
    return pending;
  }
  return {
    async get<T extends z.ZodTypeAny>(
      path: string,
      schema: T,
      method = "GET",
      body?: unknown,
      signal?: AbortSignal,
    ): Promise<z.output<T>> {
      if (method !== "GET") reads.clear();
      const result = schema.safeParse(
        method === "GET"
          ? await read(path, signal)
          : await (await request(path, method, body, signal)).json(),
      );
      if (!result.success)
        throw new Error(
          "Unexpected server response. Refresh to check the latest state.",
        );
      return result.data;
    },
    async watch(
      id: string,
      signal: AbortSignal,
      update: (snapshot: Status) => void,
    ) {
      const response = await request(
        "orders/" + id + "/events",
        "GET",
        undefined,
        signal,
      );
      if (
        !response.body ||
        !response.headers.get("content-type")?.startsWith("text/event-stream")
      )
        throw new Error("Missing order stream");
      await readStream(
        response.body,
        () => {},
        (snapshot) => {
          if (snapshot.id !== id) throw new Error("Order changed");
          update(snapshot);
        },
      );
    },
    async chat(
      body: unknown,
      signal: AbortSignal,
      append: (event: Event) => void,
    ) {
      reads.clear();
      const response = await request(
        "genie/chat",
        "POST",
        body,
        AbortSignal.any([signal, AbortSignal.timeout(120000)]),
      );
      if (
        !response.body ||
        !response.headers.get("content-type")?.startsWith("text/event-stream")
      )
        throw new Error("Missing chat stream.");
      await readStream(response.body, append);
    },
  };
}
export type Api = ReturnType<typeof client>;

const statusFrame = z.object({
  event: z.literal("order_status"),
  data: order.pick({
    id: true,
    status: true,
    totalPaise: true,
    estimatedEtaMinutes: true,
    statusHistory: true,
  }),
});
export type Status = z.infer<typeof statusFrame>["data"];
type Listener = {
  update: (s: Status) => void;
  failed: () => void;
  reconnecting?: () => void;
};
type Channel = {
  listeners: Set<Listener>;
  latest?: Status;
  retrying: boolean;
  stop: () => void;
};
// One stream per order on this authenticated client. Never share across sessions.
const channels = new WeakMap<Api, Map<string, Channel>>();
export function follow(
  api: Api,
  id: string,
  update: Listener["update"],
  failed: Listener["failed"],
  reconnecting?: Listener["reconnecting"],
) {
  const orders = channels.get(api) ?? new Map<string, Channel>();
  channels.set(api, orders);
  const listener = { update, failed, reconnecting };
  let channel = orders.get(id);
  if (channel) {
    channel.listeners.add(listener);
    if (channel.latest) update(channel.latest);
    if (channel.retrying) reconnecting?.();
  } else {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const live: Channel = {
      listeners: new Set([listener]),
      retrying: false,
      stop() {
        clearTimeout(timer);
        controller.abort();
        if (orders.get(id) === live) orders.delete(id);
      },
    };
    channel = live;
    orders.set(id, live);
    async function connect(attempt: number) {
      try {
        await api.watch(id, controller.signal, (s) => {
          if (
            controller.signal.aborted ||
            (live.latest &&
              s.statusHistory.length < live.latest.statusHistory.length)
          )
            return;
          if (
            !live.latest ||
            s.statusHistory.length > live.latest.statusHistory.length
          )
            attempt = 0;
          live.latest = s;
          live.retrying = false;
          for (const l of live.listeners) l.update(s);
        });
        // readStream only resolves on a terminal snapshot.
      } catch {
        if (controller.signal.aborted) return;
        if (attempt >= 3) {
          live.stop();
          for (const l of live.listeners) l.failed();
          return;
        }
        live.retrying = true;
        for (const l of live.listeners) l.reconnecting?.();
        timer = setTimeout(
          () => void connect(attempt + 1),
          1000 * 2 ** attempt,
        );
      }
    }
    void connect(0);
  }
  const current = channel;
  return () => {
    current.listeners.delete(listener);
    if (!current.listeners.size) current.stop();
  };
}

export async function readStream(
  stream: ReadableStream<Uint8Array>,
  append: (event: Event) => void,
  status?: (s: Status) => void,
) {
  const reader = stream.getReader(),
    decoder = new TextDecoder("utf-8", { fatal: true });
  let buffer = "",
    end = false,
    issue = "";
  function consume(block: string) {
    let event = "",
      id = "";
    const data: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("id:")) id = line.slice(3).trim();
      if (line.startsWith("event:")) event = line.slice(6).trim();
      if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
    }
    if (!data.length) return;
    if (status) {
      const { data: s } = statusFrame.parse({
        event,
        data: JSON.parse(data.join("\n")),
      });
      status(s);
      end = s.status === "DELIVERED" || s.status === "CANCELLED";
      return;
    }
    const parsed = genieEventSchema.parse({
      id,
      event,
      data: JSON.parse(data.join("\n")),
    });
    append(parsed);
    if (parsed.event === "error")
      issue = explain(parsed.data.code, parsed.data.message);
    if (parsed.event === "message_end") end = true;
  }
  try {
    while (!end) {
      const chunk = await reader.read();
      buffer += decoder.decode(chunk.value, { stream: !chunk.done });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? "";
      for (const block of blocks) consume(block);
      if (chunk.done) {
        if (buffer.trim()) consume(buffer);
        break;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  if (issue) throw new Error(issue);
  if (!end)
    throw new Error(
      "Connection interrupted. Check your cart and orders before continuing.",
    );
}
