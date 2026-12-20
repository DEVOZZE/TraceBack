import type { JsonChange, JsonPath } from "@traceback/shared";

export type JsonObject = Record<string, unknown>;

export function isPlainObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Returns a copy with object keys sorted recursively, so key order never matters. */
export function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (isPlainObject(value)) {
    const out: JsonObject = {};
    for (const key of Object.keys(value).sort()) out[key] = canonicalize(value[key]);
    return out;
  }
  return value;
}

/** Structural equality for JSON values; object key order is ignored. */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, i) => deepEqual(item, b[i]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keys = Object.keys(a);
    if (keys.length !== Object.keys(b).length) return false;
    return keys.every((key) => Object.hasOwn(b, key) && deepEqual(a[key], b[key]));
  }
  return false;
}

export interface JsonDiffResult {
  changes: JsonChange[];
  truncated: boolean;
  added: number;
  removed: number;
  changed: number;
}

/**
 * Structural diff of two JSON values.
 *
 * - Objects are compared key by key (in sorted order), reporting added,
 *   removed and changed fields.
 * - Arrays are compared index by index: an inserted element shows up as
 *   changes at the following indexes plus one addition at the end. This is
 *   predictable and never hides a difference.
 * - A value whose type changes (e.g. number -> string) is one "changed" entry.
 *
 * At most `maxChanges` entries are returned, but the counts are always exact.
 */
export function diffJson(before: unknown, after: unknown, maxChanges = 500): JsonDiffResult {
  const result: JsonDiffResult = {
    changes: [],
    truncated: false,
    added: 0,
    removed: 0,
    changed: 0,
  };

  const record = (change: JsonChange) => {
    result[change.kind] += 1;
    if (result.changes.length < maxChanges) result.changes.push(change);
    else result.truncated = true;
  };

  const walk = (a: unknown, b: unknown, path: JsonPath) => {
    if (isPlainObject(a) && isPlainObject(b)) {
      const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
      for (const key of keys) {
        const inA = Object.hasOwn(a, key);
        const inB = Object.hasOwn(b, key);
        if (inA && !inB) record({ path: [...path, key], kind: "removed", before: a[key] });
        else if (!inA && inB) record({ path: [...path, key], kind: "added", after: b[key] });
        else walk(a[key], b[key], [...path, key]);
      }
      return;
    }
    if (Array.isArray(a) && Array.isArray(b)) {
      const length = Math.max(a.length, b.length);
      for (let i = 0; i < length; i++) {
        if (i >= b.length) record({ path: [...path, i], kind: "removed", before: a[i] });
        else if (i >= a.length) record({ path: [...path, i], kind: "added", after: b[i] });
        else walk(a[i], b[i], [...path, i]);
      }
      return;
    }
    if (!deepEqual(a, b)) record({ path, kind: "changed", before: a, after: b });
  };

  walk(before, after, []);
  return result;
}
