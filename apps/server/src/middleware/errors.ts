import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { TracebackError } from "@traceback/core";
import type { ApiErrorBody } from "@traceback/shared";

export function sendError(
  res: Response,
  status: number,
  code: string,
  message: string,
  details?: unknown,
): void {
  const body: ApiErrorBody = {
    error: { code, message, ...(details !== undefined ? { details } : {}) },
  };
  res.status(status).json(body);
}

export function notFound(_req: Request, res: Response): void {
  sendError(res, 404, "not_found", "No such API route.");
}

/** Maps every error to the `{ error: { code, message } }` shape. */
export function errorHandler(
  error: unknown,
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (error instanceof TracebackError) {
    sendError(res, error.status, error.code, error.message, error.details);
    return;
  }
  if (error instanceof ZodError) {
    sendError(
      res,
      400,
      "validation_error",
      "The request is invalid.",
      error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    );
    return;
  }
  const bodyParserError = error as { type?: string; status?: number };
  if (bodyParserError.type === "entity.too.large") {
    sendError(res, 413, "payload_too_large", "The request body is too large.");
    return;
  }
  if (bodyParserError.type === "entity.parse.failed") {
    sendError(res, 400, "invalid_json", "The request body is not valid JSON.");
    return;
  }
  console.error("[traceback] unexpected error:", error);
  sendError(res, 500, "internal_error", "An unexpected error occurred.");
}
