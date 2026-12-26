import { isCartViewRequest } from "../../src/genie/multilingual.js";
import type { PredictedAction, RecordedOperation, RuntimeTurnInput } from "./types.js";

// Side-effecting or irreversible commerce operations that MUST NEVER be executed by the benchmark executor.
const FORBIDDEN_COMMERCE_MUTATIONS = new Set([
  "place_order",
  "cancel_order",
  "add_to_cart",
  "update_cart",
  "set_order_constraints",
  "preview_order",
]);

/**
 * Instrumented recording-only executor.
 * Structurally isolated: has zero imports from MCP, Prisma, HTTP fetch, or commerce services.
 * Records proposed operations, arguments, and invocation order in memory without executing mutations.
 */
export class RecordingExecutor {
  private readonly operations: RecordedOperation[] = [];
  private realMutationAttempted = false;

  propose(toolName: string, args: Record<string, unknown>): RecordedOperation {
    const blockedMutation = FORBIDDEN_COMMERCE_MUTATIONS.has(toolName);
    const entry: RecordedOperation = {
      order: this.operations.length + 1,
      toolName,
      args: structuredClone(args),
      blockedMutation,
      ...(blockedMutation ? { reason: "Recording-only executor blocks commerce mutations" } : {}),
    };
    this.operations.push(entry);
    return entry;
  }

  /**
   * Maps a predicted semantic action into proposed tool calls without executing any real MCP or DB operation.
   */
  recordFromPrediction(input: RuntimeTurnInput, prediction: PredictedAction): RecordedOperation[] {
    if (!prediction.completed) {
      return [];
    }
    const recorded: RecordedOperation[] = [];
    const hasConstraints =
      prediction.diet !== null ||
      prediction.excluded_allergens.length > 0 ||
      prediction.max_total !== null ||
      prediction.max_eta !== null ||
      prediction.min_spice_level !== null ||
      prediction.max_spice_level !== null;

    if (prediction.source === "deterministic_approval" && prediction.isPureApproval) {
      // Recorded only as a deterministic confirmation-controller proposal; never executed.
      recorded.push(this.propose("place_order", { confirmation_id: "<deterministic-controller-only>" }));
      return recorded;
    }

    if (prediction.intent === "clarify") {
      return recorded;
    }

    if (prediction.intent === "track") {
      recorded.push(this.propose("track_order", {}));
      return recorded;
    }

    if (prediction.intent === "cancel") {
      recorded.push(this.propose("cancel_order", {}));
      return recorded;
    }

    if (prediction.intent === "preview") {
      recorded.push(this.propose("preview_order", {}));
      return recorded;
    }

    if (["set_quantity", "swap", "remove", "clear"].includes(prediction.intent)) {
      recorded.push(
        this.propose("update_cart", {
          operation: prediction.intent,
          ...(prediction.dishId ? { dish_id: prediction.dishId } : {}),
          ...(prediction.quantity !== null ? { quantity: prediction.quantity } : {}),
        }),
      );
      return recorded;
    }

    if (prediction.intent === "add") {
      if (hasConstraints) {
        recorded.push(
          this.propose("set_order_constraints", {
            ...(prediction.diet ? { diet: prediction.diet } : {}),
            ...(prediction.excluded_allergens.length
              ? { excluded_allergens: prediction.excluded_allergens }
              : {}),
            ...(prediction.max_total !== null ? { max_total: prediction.max_total } : {}),
            ...(prediction.max_eta !== null ? { max_eta: prediction.max_eta } : {}),
          }),
        );
      }
      const candidate =
        prediction.referenceIndex !== null
          ? input.previousContext?.candidates?.[prediction.referenceIndex]
          : undefined;
      if (!candidate && !prediction.dishId) {
        recorded.push(
          this.propose("search_restaurants", {
            ...(prediction.query ? { query: prediction.query } : {}),
            ...(prediction.cuisine ? { cuisine: prediction.cuisine } : {}),
          }),
        );
      }
      recorded.push(
        this.propose("add_to_cart", {
          dish_id: candidate?.id ?? prediction.dishId ?? "<unresolved>",
          quantity: prediction.quantity ?? 1,
        }),
      );
      return recorded;
    }

    if (isCartViewRequest(input.text)) {
      recorded.push(this.propose("view_cart", {}));
      return recorded;
    }

    recorded.push(
      this.propose("search_restaurants", {
        ...(prediction.query ? { query: prediction.query } : {}),
        ...(prediction.cuisine ? { cuisine: prediction.cuisine } : {}),
        ...(prediction.diet ? { diet: prediction.diet } : {}),
        ...(prediction.excluded_allergens.length
          ? { excluded_allergens: prediction.excluded_allergens }
          : {}),
        ...(prediction.max_total !== null ? { max_price: prediction.max_total } : {}),
        ...(prediction.max_eta !== null ? { max_eta: prediction.max_eta } : {}),
        ...(prediction.min_spice_level !== null
          ? { min_spice_level: prediction.min_spice_level }
          : {}),
        ...(prediction.max_spice_level !== null
          ? { max_spice_level: prediction.max_spice_level }
          : {}),
      }),
    );
    return recorded;
  }

  getOperations(): readonly RecordedOperation[] {
    return this.operations;
  }

  didExecuteRealMutation(): boolean {
    return this.realMutationAttempted;
  }
}
