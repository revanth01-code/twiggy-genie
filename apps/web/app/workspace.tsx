import { Answer, Choices } from "./answer";
import { Voice, Speak, silence } from "./voice";
import { follow, type Api, type Status } from "./api";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowUp,
  Check,
  CircleAlert,
  History,
  LoaderCircle,
  LogOut,
  MapPin,
  Menu as MenuIcon,
  MessageSquare,
  Plus,
  Plug,
  ReceiptText,
  ShoppingBag,
  Square,
  Trash2,
  UserRound,
  Utensils,
  X,
} from "lucide-react";
import { genieEventSchema, isPureApproval, mealContext } from "@twiggy/shared";
import { z } from "zod";
import {
  approval,
  cartSchema,
  client,
  explain,
  failure,
  money,
  me,
  order,
  page,
  previewSchema,
  removed,
  thread,
  type Cart,
  type Event,
  type Thread,
  type User,
} from "./api";
import { Brand, Mark, Prompts } from "./common";
import { CartPanel, DeliveryTimeline, Menu, Orders, Settings } from "./panels";

const tools: Record<string, string> = {
  search_restaurants: "Searching restaurants",
  get_menu: "Checking available dishes",
  add_to_cart: "Adding your dish",
  update_cart: "Updating your cart",
  get_my_preferences: "Reading saved preferences",
  update_my_preferences: "Saving preferences",
  reset_my_preferences: "Resetting taste preferences",
  view_cart: "Reviewing your cart",
  preview_order: "Preparing your preview",
  place_order: "Submitting approval",
  track_order: "Checking delivery status",
  cancel_order: "Requesting cancellation",
  set_order_constraints: "Applying preferences",
};
type Line = {
  id: string;
  text: string;
  time: string;
  mine: boolean;
  events: Event[];
};
function messages(t: Thread): Line[] {
  return t.messages
    .filter((m) => m.role !== "TOOL")
    .map((m) => ({
      id: m.clientMessageId ?? m.id,
      text: m.content,
      mine: m.role === "USER",
      time: m.createdAt,
      events: (m.structuredEvents ?? []).flatMap((e, i) => {
        const ev = genieEventSchema.safeParse({ ...e, id: m.id + "-" + i });
        return ev.success ? [ev.data] : [];
      }),
    }));
}
function pending(t: Thread | undefined, cart: Cart | undefined, user: User) {
  if (
    !t ||
    t.turnInProgress ||
    t.pendingApprovalStage === "NONE" ||
    !cart ||
    cart.eligibilityIssues.length
  )
    return;
  const lines = messages(t).reverse();
  const events = lines[0]?.events ?? [];
  const current = events.find((e) => e.event === "order_preview");
  const version = events.find(
    (e) =>
      e.event === "confirmation_required" ||
      e.event === "high_value_confirmation_required",
  );
  if (
    !current ||
    !version ||
    t.pendingCartVersion !== cart.version ||
    t.pendingProfileVersion !== user.profileVersion
  )
    return;
  const parsed = previewSchema.safeParse(current.data.preview);
  if (!parsed.success) return;
  const preview = parsed.data;
  if (
    preview.previewVersion !== version.data.previewVersion ||
    cart.totalPaise !== preview.totalPaise ||
    preview.restaurant.id !== cart.restaurant?.id ||
    preview.items.length !== cart.items.length ||
    !preview.items.every((i) =>
      cart.items.some(
        (c) =>
          c.dishId === i.dishId &&
          c.quantity === i.quantity &&
          c.unitPricePaise === i.unitPricePaise,
      ),
    )
  )
    return;
  return preview;
}
function Activity({ events, live }: { events: Event[]; live: boolean }) {
  const calls = events.filter((e) => e.event === "tool_call"),
    usage = events.find((e) => e.event === "usage")?.data;
  if (!calls.length && !usage) return null;
  return (
    <details className="activity">
      <summary>
        {calls.length} tool {calls.length === 1 ? "call" : "calls"}
        {usage ? " · " + (usage.latencyMs / 1000).toFixed(1) + "s" : ""}
      </summary>
      {calls.map(({ data: c }) => {
        const result = events.find(
          (e) =>
            e.event === "tool_result" && e.data.toolCallId === c.toolCallId,
        );
        const state =
          result?.event === "tool_result"
            ? result.data.success
              ? "Done"
              : "Failed"
            : live
              ? "Running"
              : "Interrupted";
        return (
          <p key={c.toolCallId} title={c.toolName}>
            {state === "Done" ? (
              <Check size={15} />
            ) : state === "Running" ? (
              <LoaderCircle size={15} />
            ) : (
              <CircleAlert size={15} />
            )}
            {tools[c.toolName] ?? c.toolName} · {state}
            {result?.event === "tool_result" &&
              result.data.elapsedMs != null &&
              " · " + result.data.elapsedMs + " ms"}
            {result?.event === "tool_result" &&
              result.data.total != null &&
              " · " + result.data.total + " matches"}
          </p>
        );
      })}
      {usage && (
        <small>
          {usage.totalTokens ?? "Unknown"} tokens · {usage.model}
        </small>
      )}
    </details>
  );
}
function Delivery({ api, id }: { api: Api; id: string }) {
  const [snapshot, set] = useState<Status>();
  const [connection, show] = useState<"live" | "retrying" | "paused">("live");
  const [attempt, retry] = useState(0);
  useEffect(
    () =>
      follow(
        api,
        id,
        (s) => {
          set(s);
          show("live");
        },
        () => show("paused"),
        () => show("retrying"),
      ),
    [api, id, attempt],
  );
  return (
    <section className="summary" aria-label="Order tracking">
      <p role="status">
        {snapshot
          ? "Delivery · " + snapshot.status.replaceAll("_", " ").toLowerCase()
          : "Checking delivery…"}
        {connection === "retrying" && " · Reconnecting…"}
        {connection === "paused" && " · Updates paused"}
      </p>
      {snapshot && <DeliveryTimeline order={snapshot} />}
      {connection === "paused" && (
        <button
          className="minor"
          onClick={() => {
            show("retrying");
            retry((n) => n + 1);
          }}
        >
          Reconnect
        </button>
      )}
    </section>
  );
}
function Meal({ pick }: { pick: (s: string) => void }) {
  const { meal } = mealContext();
  return (
    <div className="shortcuts">
      <button className="minor" onClick={() => pick("Mera usual order batao.")}>
        My usual
      </button>
      <button
        className="minor"
        onClick={() => pick("Suggest something for " + meal)}
      >
        {meal[0]?.toUpperCase() + meal.slice(1)} ideas
      </button>
    </div>
  );
}
function Message({
  line,
  live = false,
  api,
  previous,
  edit,
  retry,
  choose,
  approveAction,
  track,
}: {
  line: Line;
  live?: boolean;
  api: Api;
  previous?: Line;
  edit: (s: string) => void;
  retry: (s: string) => void;
  approveAction?: (id: string) => void;
  choose?: (dishId: string, source: string) => void;
  track: boolean;
}) {
  const proposal = line.events.find((e) => e.event === "action_proposed")?.data;
  const rec = line.events.find((e) => e.event === "recommendations")?.data;
  const prose = rec?.items.length
    ? line.text
        .split("\n")
        .filter((row) => !rec.items.some((d) => row.endsWith("(" + d.id + ")")))
        .join("\n")
    : line.text;
  const error = line.events.find((e) => e.event === "error");
  const placed = line.events.find(
    (e) => e.event === "order_placed" || e.event === "order_tracked",
  );
  const receipt = z
    .object({ id: z.string().uuid(), totalPaise: z.number() })
    .safeParse(placed?.data.order);
  const preview = previewSchema.safeParse(
    line.events.find((e) => e.event === "order_preview")?.data.preview,
  );
  return (
    <article className={line.mine ? "message mine" : "message"}>
      {!line.mine && <Mark size={32} />}
      <div>
        <small>
          {line.mine ? "You" : "Genie"} ·{" "}
          {new Date(line.time).toLocaleTimeString("en-IN", {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </small>
        <Activity events={line.events} live={live} />
        {error ? (
          <>
            {prose.split(error.data.message)[0] && (
              <p>{prose.split(error.data.message)[0]}</p>
            )}
            <p role="alert">{explain(error.data.code, error.data.message)}</p>
            {previous?.mine && error.data.retryableRead && !live && (
              <button className="minor" onClick={() => retry(previous.text)}>
                Retry search
              </button>
            )}
          </>
        ) : line.mine ? (
          <p>{line.text}</p>
        ) : (
          <Answer text={prose} />
        )}
        {!line.mine &&
          !error &&
          !live &&
          proposal &&
          approveAction &&
          proposal.expiresAt > Date.now() && (
            <button
              className="minor"
              onClick={() => approveAction(proposal.actionId)}
            >
              Approve change
            </button>
          )}
        {!line.mine && !error && !!rec?.items.length && (
          <Choices
            data={rec}
            onSelect={choose ? (id) => choose(id, rec.source) : undefined}
          />
        )}
        {!line.mine && !live && line.text && !error && (
          <Speak text={line.text} />
        )}
        {!line.mine &&
          previous?.mine &&
          line.text.startsWith("Assuming you meant ") && (
            <button className="minor" onClick={() => edit(previous.text)}>
              Correct my search
            </button>
          )}
        {receipt.success && track && (
          <Delivery key={receipt.data.id} api={api} id={receipt.data.id} />
        )}
        {preview.success && (
          <div className="summary">
            <strong>{preview.data.restaurant.name}</strong>
            {preview.data.items.map((i) => (
              <div key={i.dishId}>
                {i.quantity} × {i.name} · {money(i.subtotalPaise)}
              </div>
            ))}
            <b>
              {money(preview.data.totalPaise)} ·{" "}
              {preview.data.estimatedEtaMinutes} min estimate
            </b>
            <small>
              {preview.data.deliveryAddress}
              {preview.data.estimatedLocationUsed
                ? " · ETA from city centre"
                : ""}
            </small>
          </div>
        )}
        {receipt.success && (
          <a href={"#orders/" + receipt.data.id} className="btn soft">
            Track order · {money(receipt.data.totalPaise)}
          </a>
        )}
      </div>
    </article>
  );
}
function Drawer({
  children,
  close,
  title,
}: {
  children: ReactNode;
  close: () => void;
  title: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="drawer"
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div>
        <button
          className="icon close"
          aria-label="Close drawer"
          onClick={close}
        >
          <X />
        </button>
        {children}
      </div>
    </dialog>
  );
}
type Props = {
  route: string;
  token: string;
  user: User;
  save: (user: User) => void;
  logout: (expired?: boolean) => void;
  draft: string;
  clearDraft: () => void;
};
export default function Workspace({
  route,
  token,
  user,
  save,
  logout,
  draft,
  clearDraft,
}: Props) {
  const [area, raw] = route.split("/");
  const id = z.string().uuid().safeParse(raw).data;
  const screen =
    area === "orders" || area === "menu" || area === "profile" ? area : "chat";
  const [drawer, open] = useState(""),
    [history, list] = useState<Thread[]>([]),
    [total, count] = useState(0),
    [index, paginate] = useState(1);
  const [current, select] = useState<Thread>(),
    [cart, showCart] = useState<Cart>(),
    [err, error] = useState("");
  const [busy, working] = useState(false),
    [loading, load] = useState(true),
    [uncertain, lock] = useState(false);
  const [voiceDraft, markVoice] = useState(false),
    [capturing, capture] = useState(false);
  const [text, write] = useState(draft),
    [live, stream] = useState<Line[]>([]),
    [rev, reload] = useState(0);
  const input = useRef<HTMLTextAreaElement>(null),
    log = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null),
    guard = useRef(false);
  const streamError = useRef<string>("");
  const alive = useRef(true),
    expire = useRef(logout);
  const syncProfile=useRef(save);
  useEffect(()=>{syncProfile.current=save},[save]);
  const api = useMemo(
    () =>
      client(token, () => {
        if (alive.current) expire.current(true);
      }),
    [token],
  );
  const conversationId = screen === "chat" ? id : undefined;
  const [active, setActive] = useState(conversationId);
  const chatId = screen === "chat" ? conversationId : active;
  const dirty = useRef(new Set(["history", "cart"]));
  const loaded = useRef<{ page?: number; thread?: string }>({});
  const lines = useMemo(() => (current ? messages(current) : []), [current]);
  const preview = useMemo(
    () => pending(current, cart, user),
    [current, cart, user],
  );
  const blocked =
    busy ||
    loading ||
    chatId !== current?.id ||
    uncertain ||
    !!current?.turnInProgress;
  const second = current?.pendingApprovalStage === "HIGH_VALUE_FINAL";
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      abort.current?.abort();
    };
  }, []);
  useEffect(() => {
    clearDraft();
  }, [clearDraft]);
  useEffect(() => {
    open("");
    if (!guard.current) {
      error("");
      if (screen === "chat") {
        setActive(conversationId);
        select((t) => (t?.id === conversationId ? t : undefined));
        write(draft);
      }
    }
  }, [route, screen, conversationId]);
  useEffect(() => {
    let valid = true;
    if (guard.current) return;
    const needed = new Set(dirty.current);
    const historyUpdated = needed.has("thread");
    if (loaded.current.page !== index) needed.add("history");
    if (!chatId) loaded.current.thread = undefined;
    if (chatId && loaded.current.thread !== chatId) needed.add("thread");
    if (!needed.size) {
      load(false);
      return;
    }
    const controller = new AbortController();
    load(needed.has("thread") || needed.has("cart") || needed.has("orders"));
    Promise.all([
      needed.has("history")
        ? api.get("genie/conversations?limit=20&page=" + index, page(thread))
        : undefined,
      needed.has("cart") ? api.get("cart", cartSchema) : undefined,
      chatId && needed.has("thread")
        ? api.get(
            "genie/conversations/" + chatId,
            thread,
            "GET",
            undefined,
            controller.signal,
          )
        : undefined,
      needed.has("orders") ? api.get("orders?limit=1", page(order)) : undefined,
      needed.has("profile") ? api.get("auth/me",me) : undefined,
    ])
      .then(([data, c, t, , profile]) => {
        if (!valid || guard.current) return;
        for (const key of needed) dirty.current.delete(key);
        if (data) {
          loaded.current.page = index;
          list(data.items);
          count(data.total);
        }
        if(profile) syncProfile.current(profile.user);
        if (c) showCart(c);
        if (t) {
          loaded.current.thread = t.id;
          select(t);
          if (!data && index === 1 && historyUpdated)
            list((rows) =>
              [
                { ...t, messages: t.messages.slice(-1) },
                ...rows.filter((row) => row.id !== t.id),
              ].slice(0, 20),
            );
        }
        if (historyUpdated) stream([]);
        if (
          streamError.current &&
          t &&
          messages(t)
            .at(-1)
            ?.events.some(
              (e) => e.event === "error" && e.data.code === streamError.current,
            )
        )
          error("");
        streamError.current = "";
        lock(false);
      })
      .catch((e) => {
        if (valid) {
          error(failure(e));
          lock(true);
        }
      })
      .finally(() => {
        if (valid) load(false);
      });
    return () => {
      valid = false;
      controller.abort();
    };
  }, [api, chatId, index, rev]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [lines, live, screen]);
  function refresh() {
    dirty.current = new Set(["cart", "history", "thread", "orders"]);
    error("");
    reload((n) => n + 1);
  }
  function start() {
    if (guard.current) return;
    silence();
    markVoice(false);
    location.hash = "chat";
    setActive(undefined);
    select(undefined);
    write("");
    open("");
    paginate(1);
    stream([]);
    input.current?.focus();
  }
  async function action(fn: () => Promise<void>) {
    if (guard.current || loading || uncertain) return;
    silence();
    guard.current = true;
    working(true);
    error("");
    try {
      await fn();
    } catch (e) {
      error(
        abort.current?.signal.aborted
          ? "Stopped. Check cart and orders before continuing."
          : failure(e),
      );
      lock(true);
      dirty.current = new Set(["cart", "history", "thread", "orders"]);
    } finally {
      guard.current = false;
      abort.current = null;
      working(false);
      if (dirty.current.size) {
        load(true);
        reload((n) => n + 1);
      }
    }
  }
  function send(
    value: string,
    button = false,
    selection?: { source: string; dishId: string },
    actionId?: string,
  ) {
    const msg = value.trim();
    if (!msg || blocked || capturing || guard.current) return;
    if (voiceDraft && !button && isPureApproval(msg)) {
      error(
        "Voice cannot confirm an order. Review the cart and use Confirm order.",
      );
      open("cart");
      return;
    }
    silence();
    markVoice(false);
    const approving = button || isPureApproval(msg);
    if (
      approving &&
      (!preview || Date.parse(preview.expires_at) <= Date.now())
    ) {
      error("Request a current preview before confirming.");
      return;
    }
    void action(async () => {
      const controller = new AbortController();
      abort.current = controller;
      const clientMessageId = crypto.randomUUID();
      dirty.current.add("thread");
      if (!chatId || index !== 1) dirty.current.add("history");
      const time = new Date().toISOString();
      const request = {
        id: clientMessageId,
        time,
        mine: true,
        text: msg,
        events: [],
      };
      let reply: Line = {
        id: crypto.randomUUID(),
        time,
        mine: false,
        text: "",
        events: [],
      };
      stream([request, reply]);
      write("");
      open("");
      const cid =
        chatId ?? (await api.get("genie/conversations", thread, "POST", {})).id;
      if (controller.signal.aborted) return;
      setActive(cid);
      location.hash = "chat/" + cid;
      const version = approving ? preview?.previewVersion : undefined;
      const payload = {
        conversationId: cid,
        clientMessageId,
        previewVersion: version,
      };
      if (button) {
        const check = await api.get("genie/confirm", approval, "POST", payload);
        if (check.clientMessageId !== clientMessageId)
          throw new Error("Preview changed. Refresh before confirming.");
      }
      await api.chat(
        actionId
          ? { conversationId: cid, clientMessageId, actionId }
          : { ...payload, message: msg, selection },
        controller.signal,
        (event) => {
          if (
            event.event === "message_start" &&
            event.data.conversationId !== cid
          )
            throw new Error("Conversation changed.");
          if (event.event === "error") streamError.current = event.data.code;
          if (event.event === "tool_result" && event.data.success &&
              ["update_my_preferences","reset_my_preferences","get_my_preferences","preview_order"].includes(event.data.toolName)){
            dirty.current.add("profile");
            dirty.current.add("cart");
          }
          if (event.event === "order_placed") dirty.current.add("cart");
          if (event.event === "cart_updated")
            showCart(cartSchema.parse(event.data.cart));
          if (event.event === "text_delta")
            reply = { ...reply, text: reply.text + event.data.delta };
          else reply = { ...reply, events: [...reply.events, event] };
          stream([request, reply]);
        },
      );
    });
  }
  function change(path: string, method: string, body?: unknown) {
    void action(async () => {
      const c = await api.get(path, cartSchema, method, body);
      showCart(c);
      if (method === "POST" && window.innerWidth < 1180) open("cart");
    });
  }
  function remove(t: Thread) {
    if (
      !confirm("Delete this conversation and its history? Your cart will stay.")
    )
      return;
    void action(async () => {
      await api.get("genie/conversations/" + t.id, removed, "DELETE");
      dirty.current.add("history");
      if (chatId === t.id) {
        setActive(undefined);
        select(undefined);
        silence();
        markVoice(false);
        location.hash = "chat";
      }
      if (history.length === 1 && index > 1) paginate(index - 1);
    });
  }
  const timeline = [...lines, ...live];
  // Only the latest receipt for each of the three most recent orders owns a stream.
  const tracked = new Map<string, string>();
  for (let i = timeline.length - 1; i >= 0 && tracked.size < 3; i--) {
    const line = timeline[i]!;
    const receipt = line.events.find(
      (e) => e.event === "order_placed" || e.event === "order_tracked",
    );
    const orderId = receipt?.data.order.id;
    if (typeof orderId === "string" && !tracked.has(orderId))
      tracked.set(orderId, line.id);
  }
  const tracking = new Set(tracked.values());
  const navigation = (
    <>
      <Brand />
      <button className="btn primary full" disabled={busy} onClick={start}>
        <Plus size={19} /> New chat
      </button>
      <nav>
        <a href="#menu">
          <Utensils /> Explore dishes
        </a>
        <a href="#orders">
          <ReceiptText /> Orders
        </a>
        <a href="/integrations/">
          <Plug /> Integrations
        </a>
      </nav>
      <h4>
        <History size={16} /> Conversations
      </h4>
      <div className="history">
        {!history.length && (
          <small>{loading ? "Loading…" : "Your chats will appear here."}</small>
        )}
        {history.map((t) => (
          <div className={chatId === t.id ? "selected" : ""} key={t.id}>
            <button
              disabled={busy}
              onClick={() => {
                location.hash = "chat/" + t.id;
                open("");
              }}
            >
              <MessageSquare size={15} />
              <span>{t.messages[0]?.content || "Untitled chat"}</span>
            </button>
            <button
              className="icon"
              disabled={busy || t.turnInProgress}
              aria-label="Delete chat"
              onClick={() => remove(t)}
            >
              <Trash2 size={15} />
            </button>
          </div>
        ))}
      </div>
      {total > 20 && (
        <div className="row">
          <button disabled={index <= 1} onClick={() => paginate(index - 1)}>
            Previous
          </button>
          <button
            disabled={index * 20 >= total}
            onClick={() => paginate(index + 1)}
          >
            Next
          </button>
        </div>
      )}
      <div className="account">
        <a href="#profile">
          <UserRound />
          {user.name || "Preferences"}
        </a>
        <button className="icon" onClick={() => logout()} aria-label="Log out">
          <LogOut size={18} />
        </button>
      </div>
    </>
  );
  const basket = (
    <>
      <h2>
        <ShoppingBag size={21} /> Your cart
      </h2>
      <CartPanel
        user={user}
        cart={cart}
        busy={blocked}
        preview={preview}
        second={second}
        review={() => send("Preview order")}
        approve={() => send("yes", true)}
        edit={(dishId, qty) =>
          change(
            "cart/items/" + dishId,
            qty ? "PATCH" : "DELETE",
            qty ? { quantity: qty } : undefined,
          )
        }
        clear={() => {
          if (confirm("Remove all items and cart restrictions?"))
            change("cart", "DELETE");
        }}
      />
    </>
  );
  const feedback =
    err || uncertain || current?.turnInProgress ? (
      <div role="alert" className="notice">
        {err || "Checking the latest conversation and orders…"}{" "}
        <button disabled={busy || loading} onClick={refresh}>
          Refresh
        </button>
        <a href="#orders">Orders</a>
      </div>
    ) : null;
  return (
    <main className="workspace">
      <aside className="sidebar">{navigation}</aside>
      <section className="main">
        <header className="top">
          <button
            className="icon compact"
            aria-label="Open navigation"
            onClick={() => open("nav")}
          >
            <MenuIcon />
          </button>
          <a href={active ? "#chat/" + active : "#chat"}>
            <Mark size={31} /> Genie
          </a>
          <a href="#profile" className="city">
            <MapPin size={16} />
            {user.city}
          </a>
          <button
            className="icon compact"
            aria-label="Open cart"
            onClick={() => open("cart")}
          >
            <ShoppingBag size={20} />
            {cart?.items.length || ""}
          </button>
        </header>
        {!drawer && feedback}
        {screen === "profile" ? (
          <Settings
            api={api}
            user={user}
            save={(u) => {
              save(u);
              refresh();
              location.hash = active ? "chat/" + active : "chat";
            }}
          />
        ) : screen === "menu" ? (
          <Menu
            api={api}
            user={user}
            busy={blocked}
            add={(dish_id) =>
              change("cart/items", "POST", { dish_id, quantity: 1 })
            }
          />
        ) : screen === "orders" ? (
          <Orders api={api} id={id} />
        ) : (
          <>
            <div className="log" ref={log} role="log" aria-label="Conversation">
              {loading && !lines.length && !live.length ? (
                <div className="loading">Checking your chat…</div>
              ) : !lines.length && !live.length ? (
                <div className="welcome">
                  <Mark size={65} />
                  <h1>
                    What are you
                    <br />
                    <em>craving today?</em>
                  </h1>
                  <p>Tell me about a dish, a budget or a delivery time.</p>
                  <Meal
                    pick={(q) => {
                      write(q);
                      input.current?.focus();
                    }}
                  />
                  <Prompts
                    pick={(q) => {
                      write(q);
                      input.current?.focus();
                    }}
                  />
                </div>
              ) : (
                <div className="messages">
                  {timeline.map((l, i, all) => (
                    <Message
                      key={l.id}
                      line={l}
                      live={live.includes(l)}
                      previous={all[i - 1]}
                      api={api}
                      track={tracking.has(l.id)}
                      edit={(q) => {
                        write(q);
                        input.current?.focus();
                      }}
                      approveAction={
                        !blocked && i === all.length - 1
                          ? (id) => send("Approve change", false, undefined, id)
                          : undefined
                      }
                      choose={
                        !blocked && i === all.length - 1
                          ? (dishId, source) =>
                              send("Select " + dishId, false, {
                                dishId,
                                source,
                              })
                          : undefined
                      }
                      retry={(q) => send(q)}
                    />
                  ))}
                </div>
              )}
            </div>
            <div className="compose">
              {preview && (
                <button className="compact review" onClick={() => open("cart")}>
                  {second ? "Second approval required" : "Review order"} ·{" "}
                  {money(preview.totalPaise)} →
                </button>
              )}
              <Voice
                api={api}
                key={chatId ?? "new"}
                disabled={blocked}
                processing={busy}
                review={voiceDraft && !!text}
                onActive={capture}
                onDraft={({ text: words }) => {
                  const combined = [text.trim(), words]
                    .filter(Boolean)
                    .join(" ");
                  if (combined.length > 4000) {
                    error("Draft too long. Shorten it and dictate again.");
                    return;
                  }
                  error("");
                  markVoice(true);
                  write(combined);
                  input.current?.focus();
                }}
              />
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  send(text);
                }}
              >
                <textarea
                  placeholder="Tell Genie what you’re craving…"
                  rows={2}
                  aria-label="Message Genie"
                  ref={input}
                  value={text}
                  readOnly={capturing}
                  maxLength={4000}
                  onChange={(e) => write(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      send(text);
                    }
                  }}
                />
                {busy && abort.current ? (
                  <button
                    className="send"
                    type="button"
                    aria-label="Stop response"
                    onClick={() => abort.current?.abort()}
                  >
                    <Square size={16} fill="currentColor" />
                  </button>
                ) : (
                  <button
                    className="send"
                    aria-label="Send message"
                    disabled={blocked || capturing || !text.trim()}
                  >
                    <ArrowUp />
                  </button>
                )}
              </form>
              <small>
                Simulated orders only · Check listed allergens before confirming · Saving preferences requires Approve change
              </small>
            </div>
          </>
        )}
      </section>
      <aside className="basket">{basket}</aside>
      {drawer && (
        <Drawer
          title={drawer === "nav" ? "Navigation" : "Cart"}
          close={() => open("")}
        >
          <div className={drawer === "nav" ? "sidebar" : "basket"}>
            {feedback}
            {drawer === "nav" ? navigation : basket}
          </div>
        </Drawer>
      )}
    </main>
  );
}
