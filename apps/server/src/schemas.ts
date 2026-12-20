import { z } from "zod";
import { HTTP_METHODS, STATUS_FILTER_PATTERN } from "@traceback/shared";
import { MAX_PAGE_SIZE } from "@traceback/core";

const pageFields = {
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(50),
};

export const recordingListQuery = z.object({
  search: z.string().trim().max(500).optional(),
  method: z
    .string()
    .transform((m) => m.toUpperCase())
    .pipe(z.enum(HTTP_METHODS))
    .optional(),
  status: z.string().regex(STATUS_FILTER_PATTERN, "Use 2xx, 404, failed or incomplete").optional(),
  sort: z.enum(["timestamp", "duration"]).default("timestamp"),
  order: z.enum(["asc", "desc"]).default("desc"),
  ...pageFields,
});

export const pageQuery = z.object(pageFields);

export const statsQuery = z.object({
  hours: z.coerce
    .number()
    .int()
    .min(1)
    .max(24 * 30)
    .default(24),
});

export const idParam = z.object({ id: z.string().min(1).max(100) });

/** RFC 7230 token characters. */
const headerName = z.string().regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,100}$/, "Invalid header name");
/** No CR/LF (header injection) and a sane length. */
const headerValue = z
  .string()
  .max(8192)
  .regex(/^[^\r\n]*$/, "Header values cannot contain line breaks");

export const replayBody = z
  .object({
    targetUrl: z.string().trim().min(1).max(2048).optional(),
    headers: z
      .record(headerName, headerValue)
      .refine((h) => Object.keys(h).length <= 50, "At most 50 header overrides")
      .optional(),
    body: z
      .string()
      .max(1024 * 1024)
      .optional(),
    timeoutMs: z.number().int().positive().optional(),
    confirm: z.boolean().optional(),
  })
  .strict();

export const clearBody = z.object({ confirm: z.literal(true) }).strict();

export const ruleBody = z
  .object({
    kind: z.enum(["header", "field", "pattern"]),
    pattern: z.string().min(1).max(500),
  })
  .strict();
