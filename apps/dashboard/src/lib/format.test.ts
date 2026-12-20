import { describe, expect, it } from "vitest";
import {
  formatBytes,
  formatDelta,
  formatDuration,
  formatPath,
  formatRelative,
  previewValue,
  statusTone,
} from "./format.js";

describe("format helpers", () => {
  it("formats durations at every scale", () => {
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(0.456)).toBe("0.46 ms");
    expect(formatDuration(4.25)).toBe("4.3 ms");
    expect(formatDuration(245.4)).toBe("245 ms");
    expect(formatDuration(1234)).toBe("1.23 s");
    expect(formatDelta(12)).toBe("+12 ms");
    expect(formatDelta(0)).toBe("±0.00 ms");
    expect(formatDelta(-1500)).toBe("−1.50 s");
  });

  it("formats JSON paths readably", () => {
    expect(formatPath([])).toBe("$");
    expect(formatPath(["user", "tags", 0])).toBe("$.user.tags[0]");
    expect(formatPath(["content-type", "a b"])).toBe('$["content-type"]["a b"]');
  });

  it("formats sizes, times, values and status tones", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    const now = Date.parse("2026-01-01T12:00:00Z");
    expect(formatRelative("2026-01-01T11:59:50Z", now)).toBe("just now");
    expect(formatRelative("2026-01-01T10:00:00Z", now)).toBe("2 hours ago");
    expect(previewValue({ a: "x".repeat(200) }, 20)).toHaveLength(20);
    expect(statusTone(204)).toBe("success");
    expect(statusTone(302)).toBe("info");
    expect(statusTone(404)).toBe("warning");
    expect(statusTone(503)).toBe("danger");
    expect(statusTone(null)).toBe("muted");
  });
});
