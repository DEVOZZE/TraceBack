import { createHash, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import type { ServerConfig } from "../config.js";
import { sendError } from "./errors.js";

/** Conservative headers for both the API and the dashboard. */
export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  );
  next();
}

function hostname(hostHeader: string): string {
  if (hostHeader.startsWith("[")) return hostHeader.slice(1, hostHeader.indexOf("]"));
  return hostHeader.replace(/:\d+$/, "");
}

/**
 * Rejects requests whose Host header is not an expected local name. This
 * stops DNS-rebinding pages from talking to the local server.
 */
export function hostCheck(config: ServerConfig) {
  const allowed = new Set(config.allowedHostHeaders);
  return (req: Request, res: Response, next: NextFunction): void => {
    const host = hostname((req.headers.host ?? "").toLowerCase());
    if (!allowed.has(host)) {
      sendError(
        res,
        403,
        "host_not_allowed",
        `Host "${host}" is not allowed. Add it to TRACEBACK_ALLOWED_HOSTS if this is intended.`,
      );
      return;
    }
    next();
  };
}

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Requires `Authorization: Bearer <token>`, compared in constant time. */
export function requireToken(token: string) {
  const expected = digest(token);
  return (req: Request, res: Response, next: NextFunction): void => {
    const header = req.headers.authorization ?? "";
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match || !timingSafeEqual(digest(match[1]!.trim()), expected)) {
      res.setHeader("WWW-Authenticate", 'Bearer realm="traceback"');
      sendError(res, 401, "unauthorized", "A valid TraceBack access token is required.");
      return;
    }
    next();
  };
}
