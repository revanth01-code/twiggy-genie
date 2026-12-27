import { follow } from "./api";
import { useState, useEffect, type FormEvent } from "react";
import {
  Circle,
  CircleCheck,
  CircleX,
  Clock3,
  RefreshCw,
  Search,
  Plus,
  Star,
  Flame,
  ArrowLeft,
  MapPin,
  ReceiptText,
  ShoppingBag,
  Minus,
  Trash2,
} from "lucide-react";
import {
  dish,
  order,
  page,
  me,
  money,
  failure,
  type Order,
  type Api,
  type Cart,
  type User,
  type Preview,
} from "./api";
import { Preferences, preferences, diets } from "./common";
import { z } from "zod";

export function Settings({
  api,
  user,
  save,
}: {
  api: Api;
  user: User;
  save: (u: User) => void;
}) {
  const [err, error] = useState(""),
    [busy, set] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    set(true);
    error("");
    try {
      save(
        (
          await api.get(
            "users/profile",
            me,
            "PATCH",
            preferences(new FormData(e.currentTarget)),
          )
        ).user,
      );
    } catch (e) {
      error(failure(e));
    } finally {
      set(false);
    }
  }
  return (
    <div className="section">
      <form className="form panel" onSubmit={submit}>
        <h2>Your preferences</h2>
        <p>{user.email}</p>
        <Preferences user={user} />
        <small>
          Changes require a fresh checkout preview. Eligible items stay in your cart.
          Saved allergies cannot be removed and diets can only become stricter.
        </small>
        {err && <p role="alert">{err}</p>}
        <button className="btn primary" disabled={busy}>
          {busy ? "Saving…" : "Save changes"}
        </button>
      </form>
    </div>
  );
}

export function Menu({
  api,
  user,
  add,
  busy,
}: {
  api: Api;
  user: User;
  add: (id: string) => void;
  busy: boolean;
}) {
  const [query, search] = useState(""),
    [number, setPage] = useState(1),
    [version, reload] = useState(0);
  const [results, set] = useState<z.infer<typeof dish>[]>(),
    [total, count] = useState(0),
    [err, error] = useState("");
  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    set(undefined);
    error("");
    api
      .get(
        "dishes?limit=8&page=" +
          number +
          "&max_price=" +
          user.budget / 100 +
          "&query=" +
          encodeURIComponent(query),
        page(dish),
        "GET",
        undefined,
        controller.signal,
      )
      .then((data) => {
        if (current) {
          set(data.items);
          count(data.total);
        }
      })
      .catch((e) => {
        if (current) error(failure(e));
      });
    return () => {
      current = false;
      controller.abort();
    };
  }, [api, number, query, version, user]);
  return (
    <div className="section">
      <h2>Explore {user.city}</h2>
      <p>
        From the local catalogue · {diets[user.diet]} · Up to{" "}
        {money(user.budget)} per dish
      </p>
      <form
        className="search"
        onSubmit={(e) => {
          e.preventDefault();
          search(String(new FormData(e.currentTarget).get("q")));
          setPage(1);
          reload((v) => v + 1);
        }}
      >
        <input
          name="q"
          aria-label="Find a dish"
          maxLength={100}
          placeholder="Search dosa, biryani, paneer…"
        />
        <button className="btn dark">
          <Search size={18} /> Search
        </button>
      </form>
      {err ? (
        <p role="alert">{err}</p>
      ) : !results ? (
        <p role="status">Loading dishes…</p>
      ) : !results.length ? (
        <p>No matching dishes. Try another search.</p>
      ) : (
        <>
          <div className="menuitems">
            {results.map((d) => (
              <article className="panel" key={d.id}>
                <small>
                  {d.restaurantName} · {d.restaurantId}
                </small>
                <h3>{d.name}</h3>
                <div className="facts">
                  <span>
                    <Star size={14} />
                    {d.rating}
                  </span>
                  <span>
                    <Clock3 size={14} />
                    {d.estimatedEtaMinutes} min
                  </span>
                  <span>
                    <Flame size={14} />
                    {d.spiceLevel}/5
                  </span>
                </div>
                <p>
                  {d.vegType === "veg"
                    ? "Vegetarian"
                    : d.vegType === "nonveg"
                      ? "Non-vegetarian"
                      : "Contains egg"}
                  {d.jainFriendly ? " · Jain-friendly" : ""}
                </p>
                <small>
                  Listed allergens ·{" "}
                  {d.allergens.join(", ").replaceAll("_", " ") || "None listed"}
                </small>
                <div className="row">
                  <b>{money(d.pricePaise)}</b>
                  <button
                    className="btn soft"
                    disabled={busy}
                    onClick={() => add(d.id)}
                  >
                    <Plus size={16} /> Add
                  </button>
                </div>
              </article>
            ))}
          </div>
          <Pager n={number} size={8} total={total} go={setPage} />
        </>
      )}
      <small>Allergen listings don’t rule out cross-contact.</small>
    </div>
  );
}
function Pager({
  n,
  size,
  total,
  go,
}: {
  n: number;
  size: number;
  total: number;
  go: (n: number) => void;
}) {
  return total > size ? (
    <div className="row pages">
      <button disabled={n === 1} onClick={() => go(n - 1)}>
        Previous
      </button>
      {n} / {Math.ceil(total / size)}
      <button disabled={n * size >= total} onClick={() => go(n + 1)}>
        Next
      </button>
    </div>
  ) : null;
}
const stages = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];
const label = (value: string) => value.replaceAll("_", " ").toLowerCase();
const active = (o: Order) => !["CANCELLED", "DELIVERED"].includes(o.status);
export function DeliveryTimeline({
  order: o,
}: {
  order: Pick<Order, "status" | "statusHistory">;
}) {
  const sequence =
    o.status === "CANCELLED" ? o.statusHistory.map((h) => h.status) : stages;
  return (
    <ol className="timeline" aria-label="Delivery progress">
      {sequence.map((s) => {
        const stamp = o.statusHistory.find((h) => h.status === s);
        const Icon = s === "CANCELLED" ? CircleX : stamp ? CircleCheck : Circle;
        return (
          <li
            key={s}
            aria-current={s === o.status ? "step" : undefined}
            className={stamp ? "done" : ""}
          >
            <Icon size={18} aria-hidden="true" />
            {label(s)}
            {stamp && (
              <small>
                <time dateTime={stamp.transitionAt}>
                  {new Date(stamp.transitionAt).toLocaleTimeString()}
                </time>
              </small>
            )}
          </li>
        );
      })}
    </ol>
  );
}
export function Orders({ api, id }: { api: Api; id?: string }) {
  const [items, set] = useState<Order[]>(),
    [err, error] = useState(""),
    [v, refresh] = useState(0),
    [busy, wait] = useState(false);
  const [number, setPage] = useState(1),
    [total, count] = useState(0);
  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    const stops: (() => void)[] = [];
    set(undefined);
    error("");
    async function load() {
      try {
        const res = id
          ? {
              items: [
                await api.get(
                  "orders/" + id,
                  order,
                  "GET",
                  undefined,
                  controller.signal,
                ),
              ],
              total: 1,
            }
          : await api.get(
              "orders?limit=10&page=" + number,
              page(order),
              "GET",
              undefined,
              controller.signal,
            );
        if (!current) return;
        set(res.items);
        count(res.total);
        for (const o of res.items.filter(active).slice(0, 3)) {
          stops.push(
            follow(
              api,
              o.id,
              (s) => {
                if (current)
                  set((rows) =>
                    rows?.map((row) =>
                      row.id === s.id ? { ...row, ...s } : row,
                    ),
                  );
              },
              () => {
                if (current)
                  error("Live tracking paused. Refresh orders to reconnect.");
              },
            ),
          );
        }
      } catch (e) {
        if (current) error(failure(e));
      }
    }
    void load();
    return () => {
      current = false;
      controller.abort();
      stops.forEach((stop) => stop());
    };
  }, [api, id, v, number]);
  async function cancel(o: Order) {
    if (!confirm("Cancel this simulated order?")) return;
    wait(true);
    try {
      await api.get("orders/" + o.id + "/cancel", order, "POST", {});
      refresh((x) => x + 1);
    } catch (e) {
      error(failure(e));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="section">
      {id && (
        <a href="#orders">
          <ArrowLeft size={16} /> All orders
        </a>
      )}
      <div className="row">
        <h2>{id ? "Track order" : "Your orders"}</h2>
        <button
          className="icon"
          aria-label="Refresh orders"
          onClick={() => refresh((x) => x + 1)}
        >
          <RefreshCw size={18} />
        </button>
      </div>
      {err && <p role="alert">{err}</p>}
      {!items && !err && <p>Checking orders…</p>}
      {items?.length === 0 && (
        <p>No orders yet. Confirm a preview in chat to place one.</p>
      )}
      {items?.map((o) => (
        <article className="panel order" key={o.id}>
          <div className="row">
            <h3>{o.restaurantNameSnapshot}</h3>
            <b>{money(o.totalPaise)}</b>
          </div>
          <small>
            {new Date(o.placedAt).toLocaleString("en-IN")} ·{" "}
            {o.estimatedEtaMinutes} min estimate
          </small>
          {o.items.map((item, i) => (
            <div key={i} className="row">
              <span>
                {item.quantity} × {item.dishNameSnapshot}
              </span>
              {money(item.subtotalPaise)}
            </div>
          ))}
          {id && (
            <>
              <p>
                <MapPin size={16} /> {o.deliveryAddressSnapshot}
              </p>
              <DeliveryTimeline order={o} />
            </>
          )}
          <div className="row">
            <strong aria-live="polite" className="status">
              {label(o.status)}
            </strong>
            {!id ? (
              <a className="btn soft" href={"#orders/" + o.id}>
                View order
              </a>
            ) : (
              stages.slice(0, 3).includes(o.status) && (
                <button disabled={busy} onClick={() => cancel(o)}>
                  Cancel order
                </button>
              )
            )}
          </div>
        </article>
      ))}
      {!id && <Pager n={number} size={10} total={total} go={setPage} />}
      {items?.some(active) && (
        <small>
          Simulated delivery · Live updates for the three newest active orders.
          Open any order to track it.
        </small>
      )}
    </div>
  );
}
export function CartPanel({
  cart,
  user,
  busy,
  edit,
  preview,
  second,
  approve,
  review,
  clear,
}: {
  cart?: Cart;
  user: User;
  busy: boolean;
  edit: (id: string, qty: number) => void;
  preview?: Preview;
  second: boolean;
  approve: () => void;
  review: () => void;
  clear: () => void;
}) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    if (!preview) return;
    tick(Date.now());
    const id = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [preview]);
  const left = preview
    ? Math.max(0, Math.ceil((Date.parse(preview.expires_at) - now) / 1000))
    : 0;
  if (!cart) return <p>Checking cart…</p>;
  const c = cart.constraints;
  const excluded = [
    ...new Set([...user.allergens, ...(c.excludedAllergens ?? [])]),
  ];
  return (
    <>
      {cart.items.length === 0 ? (
        <div className="empty">
          <ShoppingBag size={32} />
          <h3>Your cart is empty</h3>
          <p>Ask Genie to order a dish or browse the menu.</p>
          <a href="#menu">Explore dishes →</a>
        </div>
      ) : (
        <>
          <div className="row">
            <h3>{cart.restaurant?.name}</h3>
            <button className="sub" onClick={clear} disabled={busy}>
              Clear cart
            </button>
          </div>
          {cart.items.map((i) => (
            <div className="cartitem" key={i.dishId}>
              <div className="row">
                <b>{i.name}</b>
                <b>{money(i.subtotalPaise)}</b>
              </div>
              <small>{money(i.unitPricePaise)} each</small>
              <div className="row">
                <div className="stepper">
                  <button
                    disabled={busy || i.quantity === 1}
                    aria-label={"Decrease " + i.name}
                    onClick={() => edit(i.dishId, i.quantity - 1)}
                  >
                    <Minus size={15} />
                  </button>
                  {i.quantity}
                  <button
                    disabled={busy || i.quantity >= 20}
                    aria-label={"Increase " + i.name}
                    onClick={() => edit(i.dishId, i.quantity + 1)}
                  >
                    <Plus size={15} />
                  </button>
                </div>
                <button
                  className="icon"
                  disabled={busy}
                  aria-label={"Remove " + i.name}
                  onClick={() => edit(i.dishId, 0)}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          ))}
          <div className="row total">
            <strong>Total</strong>
            <strong>{money(cart.totalPaise)}</strong>
          </div>
          <p>
            <Clock3 size={16} /> Estimated {cart.estimatedEtaMinutes} min
          </p>
          {cart.eligibilityIssues.length > 0 && (
            <p role="alert">
              Cart needs review.{" "}
              {cart.eligibilityIssues
                .join(", ")
                .replaceAll("_", " ")
                .toLowerCase()}
            </p>
          )}
          {preview && left > 0 ? (
            <section className="preview" key={preview.previewVersion}>
              <h3>
                <ReceiptText size={17} />{" "}
                {second ? "Second approval required" : "Review order"}
              </h3>
              {preview.items.map((i) => (
                <p key={i.dishId}>
                  {i.quantity} × {i.name} · {money(i.subtotalPaise)}
                </p>
              ))}
              <p>
                {money(preview.totalPaise)} · {preview.estimatedEtaMinutes} min
              </p>
              <small>
                {preview.deliveryAddress}
                {preview.estimatedLocationUsed ? " · ETA from city centre" : ""}
              </small>
              {preview.requires_additional_confirmation && (
                <p>Over ₹2,000. A separate second approval will be required.</p>
              )}
              <small>
                Expires in {Math.floor(left / 60)}m {left % 60}s
              </small>
              <button className="btn primary" disabled={busy} onClick={approve}>
                {second
                  ? "Confirm again & place order"
                  : preview.requires_additional_confirmation
                    ? "Approve first step"
                    : "Confirm order"}
              </button>
            </section>
          ) : (
            <>
              {preview && <p role="alert">Preview expired</p>}
              <button
                className="btn primary full"
                disabled={busy}
                onClick={review}
              >
                Preview order
              </button>
            </>
          )}
        </>
      )}
      <div className="restrictions">
        <h4>Ordering preferences</h4>
        <p>
          {diets[user.diet]}
          {c.requestedDiet && c.requestedDiet !== user.diet
            ? " · " + diets[c.requestedDiet]
            : ""}{" "}
          · {money(cart.effectiveBudgetPaise)} budget
        </p>
        <p>
          {excluded.length
            ? "Exclude " + excluded.join(", ").replaceAll("_", " ")
            : "No allergen exclusions"}
        </p>
        {c.maxEtaMinutes != null && <p>Within {c.maxEtaMinutes} minutes</p>}
        {(c.minSpiceLevel != null || c.maxSpiceLevel != null) && (
          <p>
            Spice level {c.minSpiceLevel ?? 0}–{c.maxSpiceLevel ?? 5}
          </p>
        )}
        <a href="#profile">Edit preferences</a>
      </div>
    </>
  );
}
