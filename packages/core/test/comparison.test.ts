import { describe, expect, it } from "vitest";
import type { CapturedBody } from "@traceback/shared";
import { compareResponses } from "../src/comparison/compare.js";
import { compareHeaders } from "../src/comparison/headers.js";
import { canonicalize, diffJson } from "../src/comparison/json-diff.js";
import { diffLines } from "../src/comparison/text-diff.js";

const body = (content: string | null, extra: Partial<CapturedBody> = {}): CapturedBody => ({
  content,
  encoding: content === null ? "none" : "utf8",
  size: content?.length ?? 0,
  truncated: false,
  contentType: "application/json",
  ...extra,
});

const response = (statusCode: number, content: string | null, durationMs = 10, headers = {}) => ({
  statusCode,
  headers,
  body: body(content),
  durationMs,
});

describe("diffJson", () => {
  it("ignores object key order", () => {
    const result = diffJson({ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1 });
    expect(result.changes).toEqual([]);
    expect(canonicalize({ b: 1, a: { d: 1, c: 2 } })).toStrictEqual({ a: { c: 2, d: 1 }, b: 1 });
    expect(JSON.stringify(canonicalize({ b: 1, a: 2 }))).toBe('{"a":2,"b":1}');
  });

  it("reports added, removed and changed fields with their paths", () => {
    const result = diffJson(
      { id: 1, name: "Alex", tags: ["a"], meta: { v: 1 } },
      { id: 1, name: "Sam", tags: ["a", "b"], extra: true },
    );
    expect(result.changes).toEqual([
      { path: ["extra"], kind: "added", after: true },
      { path: ["meta"], kind: "removed", before: { v: 1 } },
      { path: ["name"], kind: "changed", before: "Alex", after: "Sam" },
      { path: ["tags", 1], kind: "added", after: "b" },
    ]);
    expect(result).toMatchObject({ added: 2, removed: 1, changed: 1, truncated: false });
  });

  it("treats type changes and null as real differences", () => {
    const result = diffJson({ n: 1, s: null, arr: [1, 2] }, { n: "1", s: 0, arr: [1] });
    expect(result.changes).toEqual([
      { path: ["arr", 1], kind: "removed", before: 2 },
      { path: ["n"], kind: "changed", before: 1, after: "1" },
      { path: ["s"], kind: "changed", before: null, after: 0 },
    ]);
  });

  it("caps the change list but keeps exact counts", () => {
    const a = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`k${i}`, i]));
    const result = diffJson(a, {}, 10);
    expect(result.changes).toHaveLength(10);
    expect(result).toMatchObject({ removed: 30, truncated: true });
  });
});

describe("diffLines", () => {
  it("marks added and removed lines and collapses unchanged runs", () => {
    const before = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"].join("\n");
    const after = ["a", "b", "c", "d", "e", "f", "X", "h", "i", "j"].join("\n");
    const lines = diffLines(before, after, { context: 1 })!;
    expect(lines).toEqual([
      { kind: "skip", count: 5 },
      { kind: "same", text: "f" },
      { kind: "added", text: "X" },
      { kind: "removed", text: "g" },
      { kind: "same", text: "h" },
      { kind: "skip", count: 2 },
    ]);
  });

  it("gives up on huge differences instead of using unbounded memory", () => {
    const a = Array.from({ length: 3000 }, (_, i) => `a${i}`).join("\n");
    const b = Array.from({ length: 3000 }, (_, i) => `b${i}`).join("\n");
    expect(diffLines(a, b)).toBeNull();
  });
});

describe("compareHeaders", () => {
  it("flags volatile headers but still reports them", () => {
    const changes = compareHeaders(
      { "content-type": "application/json", date: "Mon", "x-old": "1" },
      { "content-type": "text/plain", date: "Tue", "x-new": "2" },
    );
    expect(changes).toEqual([
      {
        name: "content-type",
        kind: "changed",
        before: "application/json",
        after: "text/plain",
        volatile: false,
      },
      { name: "date", kind: "changed", before: "Mon", after: "Tue", volatile: true },
      { name: "x-new", kind: "added", after: "2", volatile: false },
      { name: "x-old", kind: "removed", before: "1", volatile: false },
    ]);
  });
});

describe("compareResponses", () => {
  it("is identical when only volatile headers and timing differ", () => {
    const result = compareResponses(
      response(200, '{"a":1,"b":2}', 10, { date: "x" }),
      response(200, '{"b":2,"a":1}', 25, { date: "y" }),
    );
    expect(result.identical).toBe(true);
    expect(result.body.kind).toBe("json");
    expect(result.timing).toEqual({ originalMs: 10, replayMs: 25, deltaMs: 15, ratio: 2.5 });
  });

  it("detects status and body changes", () => {
    const result = compareResponses(response(200, '{"ok":true}'), response(500, '{"ok":false}'));
    expect(result.identical).toBe(false);
    expect(result.status).toEqual({ original: 200, replay: 500, changed: true });
    expect(result.body.changed).toBe(1);
  });

  it("diffs non-JSON bodies as text", () => {
    const result = compareResponses(response(200, "line1\nline2"), response(200, "line1\nline3"));
    expect(result.body.kind).toBe("text");
    expect(result.body).toMatchObject({ added: 1, removed: 1 });
    expect(result.identical).toBe(false);
  });

  it("refuses to call truncated or binary bodies identical", () => {
    const truncated = compareResponses(
      { ...response(200, "{}"), body: body("{", { truncated: true }) },
      response(200, "{}"),
    );
    expect(truncated.body.kind).toBe("not_comparable");
    expect(truncated.identical).toBe(false);
    const binary = compareResponses(
      { ...response(200, null), body: body(null, { encoding: "omitted", size: 10 }) },
      { ...response(200, null), body: body(null, { encoding: "omitted", size: 10 }) },
    );
    expect(binary.body.kind).toBe("not_comparable");
  });

  it("treats two empty bodies as equal", () => {
    const result = compareResponses(response(204, null), response(204, null));
    expect(result.body.kind).toBe("empty");
    expect(result.identical).toBe(true);
  });
});
