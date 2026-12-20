/**
 * An expected, user-facing failure. `status` is the HTTP status an API should
 * answer with; `code` is a stable machine-readable identifier.
 */
export class TracebackError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: unknown;

  constructor(code: string, message: string, status = 400, details?: unknown) {
    super(message);
    this.name = "TracebackError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}
