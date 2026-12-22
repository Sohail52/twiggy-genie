/** Every rule the commerce layer can refuse on, with its HTTP status. */
const STATUS = {
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  INVALID_INPUT: 400,
  UNKNOWN_ALLERGEN: 400,
  UNKNOWN_CITY: 400,
  EMAIL_TAKEN: 409,
  RATE_LIMITED: 429,
  NOT_FOUND: 404,
  RESTAURANT_CLOSED: 409,
  RESTAURANT_MISMATCH: 409,
  OUT_OF_DELIVERY_AREA: 409,
  ALLERGEN_BLOCKED: 422,
  DIET_BLOCKED: 422,
  QUANTITY_LIMIT: 422,
  CART_EMPTY: 409,
  STATED_LIMIT_EXCEEDED: 422,
  CONFIRMATION_INVALID: 403,
  CONFIRMATION_EXPIRED: 409,
  CONFIRMATION_USED: 409,
  CART_CHANGED: 409,
  NOT_CANCELLABLE: 409,
} as const;

export type ErrorCode = keyof typeof STATUS;

/**
 * An expected refusal. The message is written for the end user and is safe to
 * show. Anything else that is thrown is a bug and is reported as a plain 500.
 */
export class CommerceError extends Error {
  readonly status: number;

  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "CommerceError";
    this.status = STATUS[code];
  }
}
