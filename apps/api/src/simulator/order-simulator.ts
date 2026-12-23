import { published } from "../orders/order-events.js";
import { prisma } from "../config/prisma.js";
import { readEnvironment } from "../config/env.js";
import { nextStatus, nextTransitionTime } from "./transition-policy.js";

let activeSimulator: OrderSimulator | null = null;

export interface SimulatorDiagnostic {
  event: string;
  elapsedMs: number;
  attempt?: number;
  retryDelayMs?: number;
  errorName?: string;
}

export type SimulatorDiagnostics = (diagnostic: SimulatorDiagnostic) => void;

export function setActiveOrderSimulator(simulator: OrderSimulator | null): void {
  activeSimulator = simulator;
}

export async function notifyOrderSimulator(): Promise<void> {
  if (activeSimulator) await activeSimulator.wake();
}

export class OrderSimulator {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private stopped = false;
  private startupRecoveryAttempts = 0;

  constructor(
    private readonly nowProvider: () => Date = () => new Date(),
    private readonly diagnostics?: SimulatorDiagnostics
  ) {}

  async start(): Promise<void> {
    if (!readEnvironment().enableOrderSimulator) return;
    this.stopped = false;
    await this.recoverWithBoundedRetry();
  }

  private async recoverWithBoundedRetry(): Promise<void> {
    const startedAt = performance.now();
    const attempt = this.startupRecoveryAttempts + 1;
    this.report({ event: "recovery_started", elapsedMs: 0, attempt });
    try {
      await this.recover();
      this.startupRecoveryAttempts = 0;
      this.report({
        event: "recovery_completed",
        elapsedMs: Math.round(performance.now() - startedAt),
        attempt
      });
    } catch (error) {
      this.startupRecoveryAttempts += 1;
      this.report({
        event: "recovery_failed",
        elapsedMs: Math.round(performance.now() - startedAt),
        attempt: this.startupRecoveryAttempts,
        errorName: error instanceof Error ? error.name : "UnknownError"
      });
      if (this.startupRecoveryAttempts <= 3 && !this.stopped) {
        this.report({
          event: "recovery_retry_scheduled",
          elapsedMs: 0,
          attempt: this.startupRecoveryAttempts,
          retryDelayMs: 5000
        });
        this.timer = setTimeout(() => {
          void this.recoverWithBoundedRetry();
        }, 5000);
      } else {
        this.report({
          event: "recovery_retries_exhausted",
          elapsedMs: 0,
          attempt: this.startupRecoveryAttempts,
          errorName: error instanceof Error ? error.name : "UnknownError"
        });
      }
    }
  }

  async wake(): Promise<void> {
    if (this.stopped) return;
    const startedAt = performance.now();
    this.report({ event: "wake_started", elapsedMs: 0 });
    try {
      await this.recover();
      this.report({ event: "wake_completed", elapsedMs: Math.round(performance.now() - startedAt) });
    } catch (error) {
      this.report({
        event: "wake_failed",
        elapsedMs: Math.round(performance.now() - startedAt),
        errorName: error instanceof Error ? error.name : "UnknownError"
      });
      throw error;
    }
  }

  async stop(): Promise<void> {
    const startedAt = performance.now();
    this.report({ event: "shutdown_started", elapsedMs: 0 });
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.report({ event: "shutdown_completed", elapsedMs: Math.round(performance.now() - startedAt) });
  }

  private report(diagnostic: SimulatorDiagnostic): void {
    this.diagnostics?.(diagnostic);
  }

  private async recover(): Promise<void> {
    await this.tick();
  }

  private async tick(): Promise<void> {
    if (this.running || this.stopped) return;
    this.running = true;
    try {
      const now = this.nowProvider();
      const active = await prisma.order.findMany({
        where: {
          status: { in: ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"] }
        },
        orderBy: [{ placedAt: "asc" }, { id: "asc" }]
      });
      for (const order of active) {
        if (this.stopped) break;
        let status = order.status;
        let nextAt = nextTransitionTime(status, order.placedAt);
        while (nextAt && nextAt <= now) {
          const target = nextStatus(status);
          if (!target) break;
          const previous = status;
          const snapshot = await prisma.$transaction(async (tx) => {
            const result = await tx.order.updateMany({
              where: { id: order.id, status: previous },
              data: {
                status: target,
                nextTransitionAt: nextTransitionTime(target, order.placedAt),
                ...(target === "DELIVERED" ? { deliveredAt: now } : {})
              }
            });
            if (!result.count) return null;
            await tx.orderStatusHistory.create({
              data: {
                orderId: order.id,
                status: target,
                transitionAt: nextTransitionTime(previous, order.placedAt) ?? now
              }
            });
            return tx.order.findUniqueOrThrow({
              where: { id: order.id },
              select: {
                id: true,
                status: true,
                totalPaise: true,
                estimatedEtaMinutes: true,
                statusHistory: {
                  orderBy: { transitionAt: "asc" },
                  select: { status: true, transitionAt: true }
                }
              }
            });
          });
          if (!snapshot) break;
          published(snapshot);
          status = target;
          if (target === "DELIVERED") break;
          if (target === "CANCELLED") break;
          nextAt = nextTransitionTime(status, order.placedAt);
        }
      }
      await this.scheduleNext();
    } finally {
      this.running = false;
    }
  }

  private async scheduleNext(): Promise<void> {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    const active = await prisma.order.findMany({
      where: {
        status: { in: ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"] },
        nextTransitionAt: { not: null }
      },
      select: { nextTransitionAt: true },
      orderBy: [{ nextTransitionAt: "asc" }],
      take: 1
    });
    const first = active[0]?.nextTransitionAt;
    if (!first) {
      this.timer = null;
      return;
    }
    const delay = Math.max(25, first.getTime() - this.nowProvider().getTime());
    this.timer = setTimeout(() => {
      void this.recoverWithBoundedRetry();
    }, delay);
  }
}
