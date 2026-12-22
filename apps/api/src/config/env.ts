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
    simulatorDeliveredSeconds
  };
}
