"use client";

import { useEffect, useState } from "react";

type HealthState =
  | { status: "loading" }
  | { status: "success" }
  | { status: "error"; message: string };

export default function Home() {
  const [health, setHealth] = useState<HealthState>({ status: "loading" });
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${apiUrl}/api/health`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const body = (await response.json()) as { status?: string };
        if (body.status !== "ok") throw new Error("The API reported an unhealthy state");
        setHealth({ status: "success" });
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === "AbortError") return;
        setHealth({
          status: "error",
          message: error instanceof Error ? error.message : "Unable to reach the API"
        });
      });
    return () => controller.abort();
  }, [apiUrl]);

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl items-center px-6 py-16">
      <section className="w-full rounded-3xl border border-emerald-100 bg-white p-8 shadow-sm md:p-12">
        <p className="mb-3 text-sm font-semibold uppercase tracking-[0.2em] text-emerald-700">
          AI food ordering
        </p>
        <h1 className="text-4xl font-bold tracking-tight md:text-6xl">Twiggy Genie</h1>
        <p className="mt-5 max-w-xl text-lg leading-8 text-slate-600">
          Discover food, understand dietary constraints and plan an order with an AI assistant.
        </p>
        <div className="mt-8 rounded-2xl bg-slate-50 p-5">
          <p className="text-sm font-medium text-slate-500">Backend status</p>
          {health.status === "loading" && (
            <p className="mt-2 font-semibold text-amber-700">Checking {apiUrl}...</p>
          )}
          {health.status === "success" && (
            <p className="mt-2 font-semibold text-emerald-700">Connected and healthy</p>
          )}
          {health.status === "error" && (
            <p className="mt-2 font-semibold text-red-700">Unavailable: {health.message}</p>
          )}
        </div>
      </section>
    </main>
  );
}
