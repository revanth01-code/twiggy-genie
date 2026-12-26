import { candidateSchema, type Recommendations } from "@twiggy/shared";
import { z } from "zod";
import { searchOutput, menuOutput } from "../mcp/contracts.js";
import { constraintsSchema, intersect } from "../safety/limits.js";
import type { ToolCall } from "./tool-registry.js";
import { byRestaurant } from "./vocabulary.js";
import { recommendation } from "./recommendations.js";
import type { ToolSpec } from "./tool-loop.js";

type Item = Recommendations["items"][number];
type Dish = z.infer<
  typeof searchOutput.items
>[number]["eligibleDishSummaries"][number];

function row(branch: { id: string; name: string }, dish: Dish) {
  return candidateSchema.parse({
    ...dish,
    restaurantId: branch.id,
    restaurantName: branch.name,
  });
}

// Reuse only validated limits from the immediately preceding successful read.
// An empty page can still supply preferences, never candidates or authority.
export function lastSearchLimits(events: unknown) {
  const parsed = z
    .array(z.object({ event: z.string(), data: z.record(z.unknown()) }))
    .safeParse(events);
  if (
    !parsed.success ||
    parsed.data.some((e) =>
      ["error", "cart_updated", "order_preview", "order_placed"].includes(
        e.event,
      ),
    )
  )
    return {};
  const result = parsed.data
    .reverse()
    .find((e) => e.event === "tool_result")?.data;
  if (
    !result?.success ||
    typeof result.toolCallId !== "string" ||
    !["search_restaurants", "get_menu"].includes(String(result.toolName))
  )
    return {};
  const call = parsed.data.find(
    (e) => e.event === "tool_call" && e.data.toolCallId === result.toolCallId,
  );
  const args = z.record(z.unknown()).safeParse(call?.data.arguments);
  if (!args.success) return {};
  const limits = constraintsSchema
    .strip()
    .safeParse({ ...args.data, max_total: args.data.max_price });
  return limits.success ? limits.data : {};
}

// Only a completed selection can publish cards. Each new read replaces the
// allowed set, including empty pages. History is reference data, never authority.
export class Discovery {
  private rows = new Map<string, Item>();
  private filters: Record<string, unknown> = {};
  result?: Recommendations;

  private lastKey?: string;
  private seen = new Set<string>();
  private limits: z.infer<typeof constraintsSchema> = {};
  private stopped = false;
  private refinements: string[] = [];
  private correcting = false;
  reply?: string;

  constructor(
    private city: string,
    private defaults: z.infer<typeof constraintsSchema> = {},
  ) {}

  get activeLimits() {
    return this.seen.size ? this.limits : this.defaults;
  }

  configure(specs: ToolSpec[]) {
    const cuisines = [
      ...new Set(
        [...byRestaurant.values()]
          .filter((r) => r.city === this.city)
          .map((r) => r.cuisine),
      ),
    ];
    for (const t of specs) {
      t.enabled = () => {
        if (!this.seen.size) return true;
        if (this.correcting || this.stopped || !this.rows.size) return false;
        return ["get_menu", "view_cart", "add_to_cart", "update_cart"].includes(
          t.name,
        );
      };
      if (t.name === "search_restaurants")
        t.description =
          "Discover in " +
          this.city +
          ". Catalogue cuisine labels: " +
          cuisines.join(", ") +
          ". Use cuisine for categories, query ONLY for a dish name or named branch (match=restaurant). Keep attributes in filters. Spice 0–5, max_price INR, max_eta minutes.";
      if (t.name === "get_menu")
        t.description =
          "Inspect a verified branch by ID, optionally filter by dish or page. Prices INR, ETA minutes.";
      if (
        ["search_restaurants", "get_menu"].includes(t.name) &&
        Object.keys(this.defaults).length
      ) {
        if (!(t.inputSchema instanceof z.ZodObject))
          throw new Error("Expected discovery input");
        t.inputSchema = t.inputSchema.extend({
          scope: z.enum(["new", "continue", "correct"]).optional(),
        });
        t.description +=
          " Set scope=new for an unrelated task, continue to keep limits, correct to replace only explicitly changed limits.";
      }
      if (t.name === "set_order_constraints")
        t.description =
          "Propose tighter cart limits. max_total INR, max_eta minutes. Requires customer approval.";
      if (t.name === "update_cart")
        t.description =
          "Propose set_quantity or remove by dish_id, swap by old_dish_id and new_dish_id, or clear all items and limits. Requires approval.";
    }
  }

  refinement(call: ToolCall): ToolSpec {
    const labels = () => this.refinements;
    return {
      name: "refine_search",
      description:
        "Retry once using the key of an equivalent eligible name in alternatives. Preserve the request and exclusions. All filters stay fixed.",
      enabled: () => !this.correcting && !this.stopped && labels().length > 0,
      get inputSchema() {
        const [first, ...rest] = Object.keys(labels());
        return z.strictObject({
          key: first ? z.enum([first, ...rest]) : z.never(),
        });
      },
      execute: async ({ key }) => {
        const query = labels()[Number(key)];
        if (!query) return { refinementUnavailable: true };
        return this.read(
          call,
          "search_restaurants",
          { ...this.filters, query, page: 1 },
          true,
        );
      },
    };
  }

  async search(call: ToolCall, name: string, raw: Record<string, unknown>) {
    return this.read(call, name, raw, false);
  }

  private async read(
    call: ToolCall,
    name: string,
    raw: Record<string, unknown>,
    refining: boolean,
  ) {
    const menu = name === "get_menu";
    const { scope, ...fields } = raw;
    raw = fields;
    if (
      menu &&
      this.seen.size &&
      this.rows.size &&
      !this.filters.restaurant_id &&
      ![...this.rows.values()].some(
        (item) => item.restaurantId === raw.restaurant_id,
      )
    )
      return {
        error: "BRANCH_NOT_IN_RESULTS",
        allowed: [
          ...new Set([...this.rows.values()].map((i) => i.restaurantId)),
        ],
      };
    // Multiple calls can arrive in a single Gemini response. Do not let
    // a parallel fallback widen a completed restaurant search.
    if (!refining && this.seen.size && !this.filters.restaurant_id && !menu)
      return { alreadySearched: true };
    if (menu && this.filters.restaurant_id) {
      if (raw.restaurant_id !== this.filters.restaurant_id)
        return { branchChangeBlocked: true };
      raw = { ...this.filters, ...raw };
    }
    if (!this.seen.size) {
      // Scope belongs to the local model tool, never the MCP wire contract.
      // Saved profile and active cart restrictions are applied independently by commerce.
      if (scope === "correct") {
        const { max_total, ...defaults } = this.defaults;
        if (raw.min_spice_level != null || raw.max_spice_level != null) {
          delete defaults.min_spice_level;
          delete defaults.max_spice_level;
        }
        raw = {
          ...defaults,
          ...(max_total != null && { max_price: max_total }),
          ...raw,
        };
      } else if (scope !== "new") this.limits = this.defaults;
    }
    const requested = constraintsSchema
      .strip()
      .parse({ ...raw, max_total: raw.max_price });
    this.limits = intersect(
      this.limits,
      Object.fromEntries(
        Object.entries(requested).filter(([, v]) => v !== undefined),
      ),
    );
    const { max_total, ...other } = this.limits;
    const args: Record<string, unknown> = {
      ...raw,
      ...other,
      page: raw.page ?? 1,
      limit: Math.min(Number(raw.limit ?? (menu ? 6 : 3)), menu ? 8 : 5),
    };
    if (max_total != null) args.max_price = max_total;
    if (typeof this.filters.min_rating === "number")
      args.min_rating = Math.max(
        this.filters.min_rating,
        Number(raw.min_rating ?? 0),
      );
    if (menu) args.include_ineligible = false;
    else
      Object.assign(args, {
        city: raw.city ?? this.city,
        open_only: true,
        sort: raw.sort ?? "rating",
        match: raw.match ?? "dish",
      });
    for (const k of ["query", "cuisine"]) {
      const v = args[k];
      if (typeof v === "string") args[k] = v.trim().toLowerCase();
      if (!args[k]) delete args[k];
    }
    if (Array.isArray(args.excluded_allergens))
      args.excluded_allergens = [...args.excluded_allergens].sort();
    const key = name + JSON.stringify(args, Object.keys(args).sort());
    if (this.seen.has(key) || this.stopped) {
      this.stopped = true;
      if (key !== this.lastKey) this.rows.clear();
      return { repeat: true, usePreviousResult: key === this.lastKey };
    }
    this.seen.add(key);
    this.lastKey = key;
    this.stopped = this.seen.size >= 2;
    const data = await call(
      name,
      !menu && args.match === "dish" && !refining
        ? { ...args, suggest_names: true }
        : args,
    );
    this.refinements = [];
    this.rows.clear();
    this.filters = args;
    const branches = data.restaurant
      ? [
          {
            ...menuOutput.restaurant.parse(data.restaurant),
            matchedBy: "menu",
            eligibleDishSummaries: menuOutput.items
              .parse(data.items)
              .filter((d) => d.eligibility === "eligible"),
          },
        ]
      : searchOutput.items.parse(data.items);
    const results = branches
      .filter((b) => b.isOpen)
      .map((b) => {
        const count = menu ? 8 : branches.length === 1 ? 5 : 2;
        const dishes = b.eligibleDishSummaries.slice(0, count).map((d) => {
          this.rows.set(d.id, row(b, d));
          return [
            d.id,
            d.name,
            d.pricePaise / 100,
            d.estimatedEtaMinutes,
            d.spiceLevel,
            d.vegType,
            d.jainFriendly,
            d.allergens,
            d.rating,
          ];
        });
        return {
          branch: b.id,
          name: b.name,
          cuisine: b.cuisine,
          matchedBy: b.matchedBy,
          dishes,
        };
      });
    if (
      !this.rows.size &&
      !menu &&
      args.query &&
      !this.stopped &&
      args.match === "dish" &&
      data.emptyReason === "NO_LITERAL_MATCH"
    ) {
      this.refinements =
        searchOutput.refinementNames.parse(data.refinementNames) ?? [];
    }
    return this.rows.size
      ? {
          total: data.total,
          page: data.page,
          fields: "id,name,INR,minutes,spice,diet,Jain,allergens,rating",
          results,
        }
      : {
          total: data.total,
          results: [],
          ...(this.refinements.length > 0 && {
            alternatives: Object.fromEntries(this.refinements.entries()),
          }),
          ...(data.emptyReason ? { reason: data.emptyReason } : {}),
        };
  }

  selection(source: string): ToolSpec {
    const rows = this.rows;
    const message = z.string().trim().min(1).max(500);
    const schema = () => {
      const [first, ...rest] = rows.keys();
      // Never advertise a free-form ID when no eligible records exist.
      return first
        ? z.strictObject({
            message,
            dish_ids: z.array(z.enum([first, ...rest])).max(6),
          })
        : z.strictObject({ message });
    };
    return {
      name: "recommend_dishes",
      get description() {
        return rows.size
          ? "Finish with a natural, helpful introduction about how the choices fit. Select up to six distinct matching dish_ids in order, or [] with a clarification. Leave names, IDs, prices and facts to the cards."
          : "Only if no alternative fits, explain the result naturally and ask how to proceed. Do not name or recommend any dishes.";
      },
      get inputSchema() {
        return schema();
      },
      terminal: true,
      enabled: () => this.seen.size > 0,
      validateSelection: (args) => {
        const ids = z.array(z.string()).parse(args.dish_ids ?? []);
        return (
          new Set(ids).size === ids.length &&
          ids.every((id) => rows.has(id)) &&
          !/(?:[DR]\d{3,}|₹)/iu.test(String(args.message))
        );
      },
      invalidSelection: (retry) => {
        this.correcting = true;
        if (!retry)
          this.reply = this.city + " · " + rows.size + " eligible · 0 selected";
        return {
          error: "INVALID_SELECTION",
          allowed_ids: [...rows.keys()],
          instruction:
            "Return a natural message without catalogue facts. Use only distinct allowed IDs when offered.",
        };
      },
      execute: async (args) => {
        const value = schema().parse(args);
        this.reply = value.message;
        const ids = z
          .array(candidateSchema.shape.id)
          .parse(args.dish_ids ?? []);
        if (ids.length) {
          const items = ids.map((id) => rows.get(id)!);
          this.result = recommendation(
            source,
            items,
            this.filters,
            this.limits,
          );
        }
        return {};
      },
    };
  }
}
