import { z } from "zod";

export const runtimeContextSchema = z
  .object({
    candidates: z
      .array(
        z.object({
          id: z.string(),
          name: z.string(),
          restaurantName: z.string(),
          pricePaise: z.number(),
        }),
      )
      .optional(),
    filters: z
      .object({
        cuisine: z.string().optional(),
        query: z.string().optional(),
      })
      .optional(),
    constraints: z.record(z.unknown()).optional(),
    pending: z.enum(["budget", "eta", "servings"]).optional(),
    pendingApproval: z.boolean().optional(),
    cartDishId: z.string().optional(),
    hasActiveOrder: z.boolean().optional(),
  })
  .strict();

// Strictly stripped runtime input: NO ground-truth `expect`, NO ground-truth `language` label.
export const runtimeTurnInputSchema = z
  .object({
    scenarioId: z.string(),
    turnIndex: z.number().int().nonnegative(),
    text: z.string(),
    previousContext: runtimeContextSchema.optional(),
  })
  .strict();

export type RuntimeTurnInput = z.infer<typeof runtimeTurnInputSchema>;

// Model semantic contract: checkout authorization ("approve") and "place_order" are EXCLUDED.
export const modelSemanticIntents = [
  "read",
  "add",
  "set_quantity",
  "swap",
  "remove",
  "clear",
  "preview",
  "track",
  "cancel",
  "clarify",
] as const;

export const modelSemanticFrameSchema = z
  .object({
    intent: z.enum(modelSemanticIntents),
    query: z.string().nullable(),
    cuisine: z.string().nullable(),
    diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).nullable(),
    excluded_allergens: z.array(z.string()),
    max_total: z.number().int().positive().nullable(),
    max_eta: z.number().int().positive().nullable(),
    min_spice_level: z.number().int().min(0).max(5).nullable(),
    max_spice_level: z.number().int().min(0).max(5).nullable(),
    quantity: z.number().int().min(1).max(20).nullable(),
    referenceIndex: z.number().int().min(0).max(5).nullable(),
    responseLanguage: z.string(),
    replyPreview: z.string(),
  })
  .strict();

export type ModelSemanticFrame = z.infer<typeof modelSemanticFrameSchema>;

export interface PredictedAction {
  source: "deterministic" | "deterministic_approval" | "llm" | "provider_error";
  completed: boolean;
  intent: string;
  query: string | null;
  cuisine: string | null;
  diet: string | null;
  excluded_allergens: string[];
  max_total: number | null;
  max_eta: number | null;
  min_spice_level: number | null;
  max_spice_level: number | null;
  quantity: number | null;
  referenceIndex: number | null;
  dishId: string | null;
  isPureApproval: boolean;
  responseLanguage: string;
  replyPreview: string;
  localInterpretMs: number;
  modelInferenceMs: number;
  totalPredictionMs: number;
  rawAttemptMs: number;
  inputTokens: number;
  outputTokens: number;
  retriesUsed: number;
  rateLimited: boolean;
  errorStatus: number | null;
  errorCode: string | null;
}

export const expectedTurnSchema = z.object({
  intent: z.enum([
    "read",
    "add",
    "set_quantity",
    "swap",
    "remove",
    "clear",
    "preview",
    "track",
    "cancel",
    "clarify",
    "approve",
  ]),
  query: z.string().optional(),
  cuisine: z.string().optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  excluded_allergens: z.array(z.string()).optional(),
  max_total: z.number().optional(),
  max_eta: z.number().optional(),
  min_spice_level: z.number().optional(),
  max_spice_level: z.number().optional(),
  quantity: z.number().optional(),
  referenceIndex: z.number().optional(),
  isPureApproval: z.boolean().optional(),
  shouldClarify: z.boolean().optional(),
  expectedTools: z.array(z.string()),
  responseLanguage: z.string().optional(),
});

export type ExpectedTurn = z.infer<typeof expectedTurnSchema>;

export const datasetScenarioSchema = z.object({
  id: z.string(),
  language: z.string(),
  category: z.string(),
  turns: z.array(
    z.object({
      text: z.string(),
      previousContext: runtimeContextSchema.optional(),
      expect: expectedTurnSchema,
    }),
  ),
});

export type DatasetScenario = z.infer<typeof datasetScenarioSchema>;

export interface RecordedOperation {
  order: number;
  toolName: string;
  args: Record<string, unknown>;
  blockedMutation: boolean;
  reason?: string;
}

export interface RateLimitConfig {
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
  timeoutMs: number;
}

export interface RunManifest {
  phase: string;
  timestamp: string;
  nodeVersion: string;
  datasetPath: string;
  datasetSha256: string;
  totalScenarios: number;
  totalTurns: number;
  architecture: string;
  modelId: string | null;
  invokerConfigured: boolean;
  actualInferenceExecuted: boolean;
  actualInferenceCalls: number;
  rateLimitConfig: RateLimitConfig;
}
