import { describe, expect, it } from "vitest";
import { REDACTED } from "@traceback/shared";
import { Redactor, compilePattern, validateRule } from "../src/redaction/redactor.js";
import { TracebackError } from "../src/util/errors.js";
import { captureBody } from "../src/util/body.js";

const json = (value: unknown) => {
  const bytes = Buffer.from(JSON.stringify(value));
  return captureBody(bytes, bytes.length, "application/json", 1 << 20);
};

describe("Redactor", () => {
  const redactor = new Redactor();

  it("redacts sensitive headers regardless of case", () => {
    const out = redactor.headers({
      authorization: "Bearer abc.def",
      cookie: "sid=1",
      "x-api-key": "k",
      "x-custom-token": "t",
      accept: "application/json",
    });
    expect(out).toEqual({
      authorization: REDACTED,
      cookie: REDACTED,
      "x-api-key": REDACTED,
      "x-custom-token": REDACTED,
      accept: "application/json",
    });
  });

  it("redacts sensitive JSON fields at any depth and in every naming style", () => {
    const body = json({
      user: { email: "a@b.c", password: "hunter2", profile: { api_key: "k1" } },
      accessToken: "t",
      refresh_token: "r",
      "client-secret": "s",
      items: [{ secret: 1 }, { name: "ok" }],
      author: "Ada",
    });
    const parsed = JSON.parse(redactor.body(body).content!);
    expect(parsed).toEqual({
      user: { email: "a@b.c", password: REDACTED, profile: { api_key: REDACTED } },
      accessToken: REDACTED,
      refresh_token: REDACTED,
      "client-secret": REDACTED,
      items: [{ secret: REDACTED }, { name: "ok" }],
      author: "Ada",
    });
  });

  it("leaves bodies byte-for-byte identical when nothing is sensitive", () => {
    const original = '{ "b": 1,\n  "a": [1, 2] }';
    const body = captureBody(Buffer.from(original), original.length, "application/json", 1024);
    expect(redactor.body(body).content).toBe(original);
  });

  it("redacts form bodies and query strings", () => {
    const form = captureBody(
      Buffer.from("user=ada&password=x&remember=1"),
      30,
      "application/x-www-form-urlencoded",
      1024,
    );
    expect(redactor.body(form).content).toBe("user=ada&password=%5BREDACTED%5D&remember=1");
    expect(redactor.url("/login?token=abc&page=2")).toBe("/login?token=%5BREDACTED%5D&page=2");
    expect(redactor.query({ apiKey: "k", q: ["a", "b"] })).toEqual({
      apiKey: REDACTED,
      q: ["a", "b"],
    });
  });

  it("redacts credentials embedded in text and truncated JSON", () => {
    const text = redactor.text(
      'auth header Bearer eyJhbGciOi.payload.sig and {"password": "x", "name": "n"} https://u:p@host/x',
    );
    expect(text).not.toContain("eyJhbGciOi");
    expect(text).toContain('"password": "[REDACTED]"');
    expect(text).toContain('"name": "n"');
    expect(text).toContain("https://[REDACTED]@host/x");

    const truncated = captureBody(
      Buffer.from('{"token":"abc","data":"'),
      500,
      "application/json",
      1024,
    );
    expect(truncated.truncated).toBe(true);
    expect(redactor.body(truncated).content).toBe('{"token":"[REDACTED]","data":"');
  });

  it("applies custom header, field and pattern rules", () => {
    const custom = new Redactor({ headers: ["x-tenant"] }, [
      { kind: "field", pattern: "ssn_number" },
      { kind: "pattern", pattern: "/acct-\\d{4}/g" },
    ]);
    expect(custom.headers({ "x-tenant": "t1" })).toEqual({ "x-tenant": REDACTED });
    const out = JSON.parse(custom.body(json({ ssnNumber: "1", note: "acct-1234 ok" })).content!);
    expect(out).toEqual({ ssnNumber: REDACTED, note: `${REDACTED} ok` });
  });
});

describe("rule validation", () => {
  it("rejects invalid regular expressions and names", () => {
    expect(() => compilePattern("(unclosed")).toThrow(TracebackError);
    expect(() => validateRule("header", "bad header!")).toThrow(TracebackError);
    expect(validateRule("field", " card_pin ")).toBe("card_pin");
  });
});

describe("captureBody", () => {
  it("marks empty, truncated and binary bodies", () => {
    expect(captureBody(new Uint8Array(0), 0, null, 10).encoding).toBe("none");
    const truncated = captureBody(Buffer.from("0123456789abc"), 13, "text/plain", 10);
    expect(truncated).toMatchObject({ content: "0123456789", truncated: true, size: 13 });
    const binary = captureBody(Buffer.from([0xff, 0xfe, 0x00, 0x81]), 4, "image/png", 10);
    expect(binary).toMatchObject({ encoding: "omitted", content: null, size: 4 });
  });

  it("does not split a multi-byte character when truncating text", () => {
    const body = captureBody(Buffer.from("héllo"), 6, "text/plain", 2);
    expect(body.content).toBe("h");
    expect(body.truncated).toBe(true);
  });
});
