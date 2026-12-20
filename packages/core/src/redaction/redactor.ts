import { REDACTED } from "@traceback/shared";
import type {
  CapturedBody,
  HeaderMap,
  QueryMap,
  RedactionRule,
  RedactionRuleKind,
} from "@traceback/shared";
import { isJsonContentType } from "../util/body.js";
import { TracebackError } from "../util/errors.js";
import {
  DEFAULT_SENSITIVE_FIELD_FRAGMENTS,
  DEFAULT_SENSITIVE_FIELD_NAMES,
  DEFAULT_SENSITIVE_HEADERS,
  DEFAULT_VALUE_PATTERNS,
} from "./defaults.js";

/** Extra redaction rules supplied in code (in addition to the built-in defaults). */
export interface RedactionConfig {
  /** Header names to redact (case-insensitive, exact). */
  headers?: string[];
  /** Field-name fragments to redact in JSON, forms and query strings. */
  fields?: string[];
  /** Value patterns to redact anywhere in text. Strings use the `/source/flags` or plain-source form. */
  patterns?: Array<string | RegExp>;
}

export type RuleInput = Pick<RedactionRule, "kind" | "pattern">;

interface ValuePattern {
  regex: RegExp;
  replacement: string;
}

const MAX_PATTERN_LENGTH = 500;
const MAX_DEPTH = 64;

/** `user_API-key` -> `userapikey`, so fragments match every naming style. */
export function normalizeFieldName(name: string): string {
  return name.toLowerCase().replace(/[-_.\s]/g, "");
}

/**
 * Compiles a user-supplied pattern. Accepts `/source/flags` or a plain regex
 * source (matched case-insensitively). Throws TracebackError when invalid.
 */
export function compilePattern(pattern: string): RegExp {
  if (pattern.length === 0 || pattern.length > MAX_PATTERN_LENGTH) {
    throw new TracebackError(
      "invalid_pattern",
      `Patterns must be 1-${MAX_PATTERN_LENGTH} characters long.`,
    );
  }
  const literal = /^\/(.+)\/([a-z]*)$/s.exec(pattern);
  const source = literal ? literal[1]! : pattern;
  const flags = new Set((literal ? literal[2]! : "i").split(""));
  flags.add("g");
  try {
    return new RegExp(source, [...flags].join(""));
  } catch (error) {
    throw new TracebackError(
      "invalid_pattern",
      `Invalid regular expression: ${(error as Error).message}`,
    );
  }
}

/** Validates a rule before it is stored. */
export function validateRule(kind: RedactionRuleKind, pattern: string): string {
  const trimmed = pattern.trim();
  if (kind === "pattern") {
    compilePattern(trimmed);
    return trimmed;
  }
  if (!/^[\w.-]{1,100}$/.test(trimmed)) {
    throw new TracebackError(
      "invalid_pattern",
      `${kind === "header" ? "Header" : "Field"} names may only contain letters, digits, "-", "_" and "." (max 100).`,
    );
  }
  return trimmed;
}

/**
 * Replaces sensitive data with "[REDACTED]". Applied to everything before it
 * is stored, so secrets never reach the database.
 */
export class Redactor {
  private readonly headerNames: Set<string>;
  private readonly fieldFragments: string[];
  private readonly fieldNames: Set<string>;
  private readonly valuePatterns: ValuePattern[];

  constructor(config: RedactionConfig = {}, rules: RuleInput[] = []) {
    this.headerNames = new Set(
      [
        ...DEFAULT_SENSITIVE_HEADERS,
        ...(config.headers ?? []),
        ...rules.filter((r) => r.kind === "header").map((r) => r.pattern),
      ].map((h) => h.toLowerCase()),
    );
    this.fieldFragments = [
      ...DEFAULT_SENSITIVE_FIELD_FRAGMENTS,
      ...[
        ...(config.fields ?? []),
        ...rules.filter((r) => r.kind === "field").map((r) => r.pattern),
      ]
        .map(normalizeFieldName)
        .filter((f) => f.length > 0),
    ];
    this.fieldNames = new Set(DEFAULT_SENSITIVE_FIELD_NAMES);
    this.valuePatterns = [
      ...DEFAULT_VALUE_PATTERNS.map(({ regex, replacement }) => ({ regex, replacement })),
      ...[
        ...(config.patterns ?? []),
        ...rules.filter((r) => r.kind === "pattern").map((r) => r.pattern),
      ]
        .map((p) => (typeof p === "string" ? compilePattern(p) : ensureGlobal(p)))
        .map((regex) => ({ regex, replacement: REDACTED })),
    ];
  }

  isSensitiveHeader(name: string): boolean {
    const lower = name.toLowerCase();
    return this.headerNames.has(lower) || this.isSensitiveField(lower);
  }

  isSensitiveField(name: string): boolean {
    const normalized = normalizeFieldName(name);
    if (normalized.length === 0) return false;
    return (
      this.fieldNames.has(normalized) || this.fieldFragments.some((f) => normalized.includes(f))
    );
  }

  /** Redacts credentials found inside free text (tokens, URL credentials, `key=value` pairs). */
  text(input: string): string {
    let out = input;
    for (const { regex, replacement } of this.valuePatterns) {
      regex.lastIndex = 0;
      out = out.replace(regex, replacement);
    }
    // `"password": "x"`, `token=x`, `secret: x` in text or truncated JSON.
    return out.replace(
      /("?)([A-Za-z_][\w.-]*)\1(\s*[:=]\s*)("(?:[^"\\]|\\.)*"|[^\s&,;}"']+)/g,
      (match, quote: string, key: string, sep: string, value: string) => {
        if (!this.isSensitiveField(key) || value === `"${REDACTED}"` || value === REDACTED) {
          return match;
        }
        const replaced = value.startsWith('"') ? `"${REDACTED}"` : REDACTED;
        return `${quote}${key}${quote}${sep}${replaced}`;
      },
    );
  }

  headers(headers: HeaderMap): HeaderMap {
    const out: HeaderMap = {};
    for (const [name, value] of Object.entries(headers)) {
      out[name] = this.isSensitiveHeader(name) ? REDACTED : this.text(value);
    }
    return out;
  }

  /** Deeply redacts a parsed JSON value. */
  value(input: unknown, depth = 0): unknown {
    if (depth > MAX_DEPTH) return input;
    if (typeof input === "string") return this.text(input);
    if (Array.isArray(input)) return input.map((item) => this.value(item, depth + 1));
    if (input !== null && typeof input === "object") {
      const out: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(input)) {
        out[key] = this.isSensitiveField(key) ? REDACTED : this.value(val, depth + 1);
      }
      return out;
    }
    return input;
  }

  query(query: QueryMap): QueryMap {
    const out: QueryMap = {};
    for (const [key, value] of Object.entries(query)) {
      if (this.isSensitiveField(key)) {
        out[key] = Array.isArray(value) ? value.map(() => REDACTED) : REDACTED;
      } else {
        out[key] = Array.isArray(value) ? value.map((v) => this.text(v)) : this.text(value);
      }
    }
    return out;
  }

  /** Redacts sensitive query parameters (and credentials in the path) of a path+query string. */
  url(pathAndQuery: string): string {
    const q = pathAndQuery.indexOf("?");
    const path = this.text(q === -1 ? pathAndQuery : pathAndQuery.slice(0, q));
    if (q === -1) return path;
    const params = new URLSearchParams(pathAndQuery.slice(q + 1));
    const redacted = new URLSearchParams();
    for (const [key, value] of params) {
      redacted.append(key, this.isSensitiveField(key) ? REDACTED : this.text(value));
    }
    const query = redacted.toString();
    return query.length > 0 ? `${path}?${query}` : path;
  }

  /**
   * Redacts a captured body. JSON and form bodies are parsed and re-serialized
   * only when something was actually redacted, so untouched bodies stay
   * byte-for-byte identical (important for faithful replays).
   */
  body(body: CapturedBody): CapturedBody {
    if (body.encoding !== "utf8" || body.content === null) return body;
    const content = body.content;
    const contentType = body.contentType ?? "";

    if (!body.truncated && (isJsonContentType(contentType) || looksLikeJson(content))) {
      const parsed = tryParseJson(content);
      if (parsed.ok) {
        const redacted = this.value(parsed.value);
        const changed = JSON.stringify(redacted) !== JSON.stringify(parsed.value);
        return changed ? { ...body, content: JSON.stringify(redacted) } : body;
      }
    }

    if (!body.truncated && /^application\/x-www-form-urlencoded/i.test(contentType)) {
      const params = new URLSearchParams(content);
      let changed = false;
      const redacted = new URLSearchParams();
      for (const [key, value] of params) {
        const next = this.isSensitiveField(key) ? REDACTED : this.text(value);
        if (next !== value) changed = true;
        redacted.append(key, next);
      }
      return changed ? { ...body, content: redacted.toString() } : body;
    }

    const text = this.text(content);
    return text === content ? body : { ...body, content: text };
  }
}

function ensureGlobal(regex: RegExp): RegExp {
  return regex.global ? regex : new RegExp(regex.source, `${regex.flags}g`);
}

function looksLikeJson(text: string): boolean {
  const first = text.trimStart()[0];
  return first === "{" || first === "[";
}

export function tryParseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}
