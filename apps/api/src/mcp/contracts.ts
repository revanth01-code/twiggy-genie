import { z } from "zod";

const str = z.string();
const int = z.number().int();
const flag = z.boolean();
const strings = str.array();
const success = z.literal(true);
const page = {
  success,
  page: int,
  limit: int,
  total: int,
  estimatedLocationUsed: flag,
};
const basic = z.object({ id: str, name: str, city: str });
const restaurant = basic.extend({ isOpen: flag });
const dish = z.object({
  id: str,
  name: str,
  vegType: str,
  pricePaise: int,
  prepMinutes: int,
  estimatedEtaMinutes: int,
  rating: z.number(),
});
const line = z.object({
  dishId: str,
  name: str,
  quantity: int,
  unitPricePaise: int,
  subtotalPaise: int,
});
export const searchOutput = {
  ...page,
  emptyReason: z
    .enum(["NO_OPEN_BRANCH_IN_SCOPE", "NO_LITERAL_MATCH", "NO_ELIGIBLE_DISH"])
    .optional(),
  refinementNames: strings.max(20).optional(),
  items: restaurant
    .extend({
      cuisine: str,
      rating: z.number(),
      priceBand: int,
      distanceKm: z.number(),
      minimumEligibleDishPricePaise: int,
      estimatedFastestEligibleEtaMinutes: int,
      eligibleDishCount: int,
      matchedBy: z.enum(["restaurant", "dish", "cuisine", "filters"]),
      eligibleDishSummaries: dish
        .extend({ spiceLevel: int, allergens: strings, jainFriendly: flag })
        .array(),
    })
    .array(),
};
export const menuOutput = {
  ...page,
  restaurant: restaurant.extend({ cuisine: str, openHours: str }),
  items: dish
    .extend({
      restaurantId: str,
      jainFriendly: flag,
      spiceLevel: int,
      allergens: strings,
      eligibility: z.enum(["eligible", "ineligible"]),
      ineligibleReasons: strings.optional(),
    })
    .array(),
};
export const cartOutput = {
  success,
  cart: z.object({
    id: str.nullable(),
    version: int,
    restaurant: restaurant.nullable(),
    items: line.array(),
    totalPaise: int,
    estimatedEtaMinutes: int.nullable(),
    effectiveBudgetPaise: int,
    estimatedLocationUsed: flag,
    eligibilityIssues: strings,
    constraints: z
      .object({
        excludedAllergens: strings,
        requestedDiet: str.nullable(),
        maxBudgetPaise: int.nullable(),
        maxEtaMinutes: int.nullable(),
        minSpiceLevel: int.nullable(),
        maxSpiceLevel: int.nullable(),
      })
      .partial(),
  }),
};
export const previewOutput = {
  success,
  preview: z.object({
    confirmation_id: str,
    expires_at: str,
    currency: str,
    restaurant: basic,
    items: line
      .extend({
        vegType: str,
        jainFriendly: flag,
        allergens: strings,
        prepMinutes: int,
      })
      .array(),
    totalPaise: int,
    estimatedEtaMinutes: int,
    requires_additional_confirmation: flag,
    deliveryAddress: str,
    deliveryCity: str,
    estimatedLocationUsed: flag,
    applicableRestrictions: z.object({
      diet: str,
      savedAllergens: strings,
      excludedAllergens: strings,
      effectiveBudgetPaise: int,
      maxEtaMinutes: int.nullable(),
    }),
  }),
};

// Explicit public projection. Never serialize a Prisma order or internal confirmation hash to a client.
export const publicOrder = z.object({
  id: str.uuid(),
  restaurantId: str,
  restaurantNameSnapshot: str,
  status: str,
  totalPaise: int,
  currency: str,
  estimatedEtaMinutes: int,
  placedAt: str,
  deliveredAt: str.nullable(),
  cancelledAt: str.nullable(),
  items: z
    .object({
      originalDishId: str,
      dishNameSnapshot: str,
      vegTypeSnapshot: str,
      jainFriendlySnapshot: flag,
      allergensSnapshot: strings,
      unitPricePaise: int,
      quantity: int,
      subtotalPaise: int,
    })
    .array()
    .optional(),
  statusHistory: z
    .object({ status: str, transitionAt: str })
    .array()
    .optional(),
});
export const orderOutput = { success, order: publicOrder };
export const placementOutput = {
  success,
  order: publicOrder.optional(),
  replayed: flag.optional(),
  highValue: z
    .object({
      high_value_confirmation_required: z.literal(true),
      high_value_challenge_id: str,
      totalPaise: int,
      currency: str,
      orderCreated: z.literal(false),
    })
    .optional(),
};
export function projectOrder(order: unknown) {
  return publicOrder.parse(JSON.parse(JSON.stringify(order)));
}

export const read = {
  readOnlyHint: true,
  openWorldHint: false,
  destructiveHint: false,
  idempotentHint: true,
};
export const write = {
  readOnlyHint: false,
  openWorldHint: false,
  destructiveHint: true,
  idempotentHint: false,
};
export const filters = {
  query: str
    .trim()
    .max(100)
    .describe(
      "Literal dish name substring, not a sentence. Correct obvious dish typos first.",
    )
    .optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  max_price: int
    .positive()
    .max(100000)
    .describe(
      "Whole rupees per dish. For ₹450 send 450. Never multiply the input by 100.",
    )
    .optional(),
  min_rating: z.number().min(0).max(5).optional(),
  max_eta: int
    .positive()
    .describe("Maximum delivery time in minutes")
    .optional(),
  min_spice_level: int.min(0).max(5).optional(),
  max_spice_level: int.min(0).max(5).optional(),
  excluded_allergens: z
    .array(str.trim().min(1))
    .describe(
      "peanut, tree_nut, dairy, soy, gluten, egg, shellfish. Clarify uncertain exclusions.",
    )
    .optional(),
  page: int.positive().optional(),
};

// Clients can validate structured errors too. MCP discovery needs a top-level
// object, so advertise optional variant fields and validate each success before sending.
const problem = z.object({
  code: str,
  message: str,
  details: z.record(z.unknown()).optional(),
  fields: strings.optional(),
});
export function envelope<T extends z.ZodRawShape>(shape: T) {
  return {
    ...z.object(shape).partial().shape,
    success: flag,
    error: problem.optional(),
  };
}
