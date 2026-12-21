export interface Environment {
  nodeEnv: "development" | "test" | "production";
  port: number;
  jwtSecret: string | undefined;
  frontendUrl: string;
  databaseUrl: string | undefined;
  directDatabaseUrl: string | undefined;
}

export function readEnvironment(overrides: Partial<NodeJS.ProcessEnv> = process.env): Environment {
  const rawNodeEnv = overrides.NODE_ENV ?? "development";
  const nodeEnv = rawNodeEnv === "production" || rawNodeEnv === "test" ? rawNodeEnv : "development";
  const port = Number(overrides.PORT ?? 4000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be a valid TCP port");
  }
  return {
    nodeEnv,
    port,
    jwtSecret: overrides.JWT_SECRET,
    frontendUrl: overrides.FRONTEND_URL ?? "http://localhost:3000",
    databaseUrl: overrides.DATABASE_URL,
    directDatabaseUrl: overrides.DIRECT_DATABASE_URL
  };
}
