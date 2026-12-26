export interface Environment {
  nodeEnv: "development" | "test" | "production";
  port: number;
  jwtSecret: string | undefined;
  frontendUrl: string;
  databaseUrl: string | undefined;
  directDatabaseUrl: string | undefined;
  deliverySpeedKmh: number;
  confirmationTtlSeconds: number;
  highValueThresholdPaise: number;
  enableOrderSimulator: boolean;
  simulatorAcceptedSeconds: number;
  simulatorPreparingSeconds: number;
  simulatorOutSeconds: number;
  simulatorDeliveredSeconds: number;
  groqApiKey: string | undefined;
  llmModel: string;
  geminiApiKey: string | undefined;
  geminiModel: string;
  sarvamApiKey: string | undefined;
  sarvamModel: string;
  semanticProviderOrder: Array<"gemini" | "sarvam" | "groq">;
  conversationToolProviderOrder: Array<"gemini" | "sarvam" | "groq">;
  sarvamToolCallingEnabled: boolean;
  genieSimpleAgent: boolean;
  enableGenie: boolean;
  enableEvalToken: boolean;
  genieMaxToolCalls: number;
  genieMaxSteps: number;
  genieRequestTimeoutMs: number;
  genieMaxOutputTokens: number;
}

export function readEnvironment(overrides: Partial<NodeJS.ProcessEnv> = process.env): Environment {
  const rawNodeEnv = overrides.NODE_ENV ?? "development";
  const nodeEnv = rawNodeEnv === "production" || rawNodeEnv === "test" ? rawNodeEnv : "development";
  const port = Number(overrides.PORT ?? 4000);
  const deliverySpeedKmh = Number(overrides.DELIVERY_SPEED_KMH ?? 20);
  const confirmationTtlSeconds = Number(overrides.CONFIRMATION_TTL_SECONDS ?? 300);
  const highValueThresholdPaise = Number(overrides.HIGH_VALUE_THRESHOLD_PAISE ?? 200000);
  const enableOrderSimulator = (overrides.ENABLE_ORDER_SIMULATOR ?? "true").toLowerCase() === "true";
  const simulatorAcceptedSeconds = Number(overrides.SIMULATOR_ACCEPTED_AFTER_SECONDS ?? 5);
  const simulatorPreparingSeconds = Number(overrides.SIMULATOR_PREPARING_AFTER_SECONDS ?? 10);
  const simulatorOutSeconds = Number(overrides.SIMULATOR_OUT_FOR_DELIVERY_AFTER_SECONDS ?? 25);
  const simulatorDeliveredSeconds = Number(overrides.SIMULATOR_DELIVERED_AFTER_SECONDS ?? 45);
  const genieMaxToolCalls = Number(overrides.GENIE_MAX_TOOL_CALLS ?? 8);
  const genieMaxSteps = Number(overrides.GENIE_MAX_STEPS ?? 8);
  const genieRequestTimeoutMs = Number(overrides.GENIE_REQUEST_TIMEOUT_MS ?? 90000);
  const genieMaxOutputTokens = Number(overrides.GENIE_MAX_OUTPUT_TOKENS ?? 1024);
  for (const value of [genieMaxToolCalls, genieMaxSteps, genieMaxOutputTokens]) {
    if (!Number.isInteger(value) || value < 1) {
      throw new Error("Genie limits must be positive integers");
    }
  }
  if (!Number.isInteger(genieRequestTimeoutMs) || genieRequestTimeoutMs < 1000) {
    throw new Error("GENIE_REQUEST_TIMEOUT_MS must be at least 1000");
  }
  if (!Number.isFinite(deliverySpeedKmh) || deliverySpeedKmh <= 0) {
    throw new Error("DELIVERY_SPEED_KMH must be a positive number");
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be a valid TCP port");
  }
  if (!Number.isInteger(confirmationTtlSeconds) || confirmationTtlSeconds < 1) {
    throw new Error("CONFIRMATION_TTL_SECONDS must be a positive integer");
  }
  if (!Number.isInteger(highValueThresholdPaise) || highValueThresholdPaise < 1) {
    throw new Error("HIGH_VALUE_THRESHOLD_PAISE must be a positive integer");
  }
  for (const timing of [simulatorAcceptedSeconds, simulatorPreparingSeconds, simulatorOutSeconds, simulatorDeliveredSeconds]) {
    if (!Number.isInteger(timing) || timing < 0) {
      throw new Error("Simulator timings must be non-negative integers");
    }
  }
  const parseProviderOrder = (raw: string): Array<"gemini" | "sarvam" | "groq"> =>
    raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter((s): s is "gemini" | "sarvam" | "groq" =>
        ["gemini", "sarvam", "groq"].includes(s),
      );

  return {
    nodeEnv,
    port,
    jwtSecret: overrides.JWT_SECRET,
    frontendUrl: overrides.FRONTEND_URL ?? "http://localhost:3000",
    databaseUrl: overrides.DATABASE_URL,
    directDatabaseUrl: overrides.DIRECT_DATABASE_URL,
    deliverySpeedKmh,
    confirmationTtlSeconds,
    highValueThresholdPaise,
    enableOrderSimulator,
    simulatorAcceptedSeconds,
    simulatorPreparingSeconds,
    simulatorOutSeconds,
    simulatorDeliveredSeconds,
    groqApiKey: overrides.GROQ_API_KEY,
    llmModel: overrides.LLM_MODEL ?? "openai/gpt-oss-20b",
    geminiApiKey: overrides.GEMINI_API_KEY ?? overrides.GOOGLE_GENERATIVE_AI_API_KEY,
    geminiModel: overrides.GEMINI_MODEL ?? ((overrides.GENIE_SIMPLE_AGENT ?? "false").toLowerCase() === "true" ? "gemini-3.5-flash-lite" : "gemini-2.5-flash"),
    sarvamApiKey: overrides.SARVAM_API_KEY,
    sarvamModel: overrides.SARVAM_MODEL ?? "sarvam-105b",
    semanticProviderOrder: parseProviderOrder(
      overrides.SEMANTIC_PROVIDER_ORDER ?? "gemini,sarvam,groq",
    ),
    conversationToolProviderOrder: parseProviderOrder(
      overrides.CONVERSATION_TOOL_PROVIDER_ORDER ?? "gemini,groq",
    ),
    sarvamToolCallingEnabled:
      (overrides.SARVAM_TOOL_CALLING_ENABLED ?? "false").toLowerCase() === "true",
    genieSimpleAgent:
      (overrides.GENIE_SIMPLE_AGENT ?? "false").toLowerCase() === "true",
    enableGenie: (overrides.ENABLE_GENIE ?? "false").toLowerCase() === "true",
    enableEvalToken: (overrides.ENABLE_EVAL_TOKEN ?? "true").toLowerCase() === "true",
    genieMaxToolCalls,
    genieMaxSteps,
    genieRequestTimeoutMs,
    genieMaxOutputTokens
  };
}
