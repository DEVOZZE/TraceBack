import type { BodyComparison, CapturedBody, Comparison, HeaderMap } from "@traceback/shared";
import { tryParseJson } from "../redaction/redactor.js";
import { compareHeaders } from "./headers.js";
import { diffJson } from "./json-diff.js";
import { diffLines } from "./text-diff.js";

export interface ComparableResponse {
  statusCode: number | null;
  headers: HeaderMap;
  body: CapturedBody | null;
  durationMs: number | null;
}

const round = (n: number) => Math.round(n * 1000) / 1000;

function notComparable(reason: string): BodyComparison {
  return {
    kind: "not_comparable",
    reason,
    changes: [],
    changesTruncated: false,
    textDiff: null,
    added: 0,
    removed: 0,
    changed: 0,
  };
}

export function compareBodies(a: CapturedBody | null, b: CapturedBody | null): BodyComparison {
  if (!a || !b) return notComparable("One of the responses has no body to compare.");
  if (a.encoding === "omitted" || b.encoding === "omitted") {
    return notComparable("Binary or non-UTF-8 bodies are not stored, so they cannot be compared.");
  }
  if (a.truncated || b.truncated) {
    return notComparable("A body was larger than the capture limit and was truncated.");
  }
  const textA = a.content ?? "";
  const textB = b.content ?? "";
  const empty: BodyComparison = {
    kind: "empty",
    reason: null,
    changes: [],
    changesTruncated: false,
    textDiff: null,
    added: 0,
    removed: 0,
    changed: 0,
  };
  if (textA === "" && textB === "") return empty;

  const jsonA = textA === "" ? null : tryParseJson(textA);
  const jsonB = textB === "" ? null : tryParseJson(textB);
  if (jsonA?.ok && jsonB?.ok) {
    const diff = diffJson(jsonA.value, jsonB.value);
    return {
      kind: "json",
      reason: null,
      changes: diff.changes,
      changesTruncated: diff.truncated,
      textDiff: null,
      added: diff.added,
      removed: diff.removed,
      changed: diff.changed,
    };
  }

  if (textA === textB) return { ...empty, kind: "text" };
  const lines = diffLines(textA, textB);
  if (!lines) {
    return {
      ...empty,
      kind: "text",
      reason: "The texts differ but are too large to diff line by line.",
      changed: 1,
    };
  }
  return {
    ...empty,
    kind: "text",
    textDiff: lines,
    added: lines.filter((l) => l.kind === "added").length,
    removed: lines.filter((l) => l.kind === "removed").length,
  };
}

/** Compares an original response with a replayed one. */
export function compareResponses(
  original: ComparableResponse,
  replay: ComparableResponse,
): Comparison {
  const body = compareBodies(original.body, replay.body);
  const headers = compareHeaders(original.headers, replay.headers);
  const statusChanged = original.statusCode !== replay.statusCode;
  const bodyChanges = body.added + body.removed + body.changed;
  const deltaMs =
    original.durationMs !== null && replay.durationMs !== null
      ? round(replay.durationMs - original.durationMs)
      : null;
  return {
    identical:
      !statusChanged &&
      body.kind !== "not_comparable" &&
      bodyChanges === 0 &&
      headers.every((h) => h.volatile),
    status: { original: original.statusCode, replay: replay.statusCode, changed: statusChanged },
    body,
    headers,
    timing: {
      originalMs: original.durationMs,
      replayMs: replay.durationMs,
      deltaMs,
      ratio:
        original.durationMs && replay.durationMs !== null
          ? round(replay.durationMs / original.durationMs)
          : null,
    },
  };
}
