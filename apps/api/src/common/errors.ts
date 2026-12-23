export type CommerceErrorCode =
  | "RESTAURANT_NOT_FOUND"
  | "DISH_NOT_FOUND"
  | "RESTAURANT_CLOSED"
  | "CITY_MISMATCH"
  | "DIET_VIOLATION"
  | "ALLERGEN_VIOLATION"
  | "ALLERGEN_DATA_UNKNOWN"
  | "BUDGET_EXCEEDED"
  | "ETA_EXCEEDED"
  | "CART_RESTAURANT_MISMATCH"
  | "INVALID_QUANTITY"
  | "CART_ITEM_NOT_FOUND"
  | "CART_CONSTRAINT_CONFLICT"
  | "CART_PROFILE_CHANGED"
  | "CART_EMPTY"
  | "CONFIRMATION_REQUIRED"
  | "CONFIRMATION_INVALID"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_ALREADY_USED"
  | "CONFIRMATION_OWNER_MISMATCH"
  | "CART_CHANGED"
  | "PROFILE_CHANGED"
  | "PREVIEW_STALE"
  | "HIGH_VALUE_CONFIRMATION_REQUIRED"
  | "INVALID_CONFIRMATION_STAGE"
  | "ORDER_NOT_FOUND"
  | "ORDER_NOT_CANCELLABLE"
  | "INVALID_ORDER_TRANSITION"
  | "NOT_FOUND"
  | "CONCURRENT_TURN"
  | "GENIE_RATE_LIMITED"
  | "UNAUTHORIZED"
  | "VALIDATION_ERROR";

export class CommerceError extends Error {
  constructor(
    public readonly code: CommerceErrorCode,
    message: string,
    public readonly statusCode = 400,
    public readonly details?: Record<string, unknown>
  ) {
    super(message);
  }

  toResponse() {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.details ? { details: this.details } : {})
      }
    };
  }
}
