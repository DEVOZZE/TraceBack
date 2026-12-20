/** Header names that are always redacted (compared case-insensitively). */
export const DEFAULT_SENSITIVE_HEADERS = [
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "x-auth-token",
  "x-access-token",
  "x-refresh-token",
  "x-csrf-token",
  "x-xsrf-token",
  "x-amz-security-token",
];

/**
 * Field-name fragments. A JSON key, form field or query parameter is redacted
 * when its normalized name (lowercase, without "-", "_", "." or spaces)
 * contains one of these. Redacting a harmless field is preferred over leaking
 * a secret.
 */
export const DEFAULT_SENSITIVE_FIELD_FRAGMENTS = [
  "password",
  "passwd",
  "passphrase",
  "secret",
  "token",
  "apikey",
  "accesskey",
  "privatekey",
  "authorization",
  "cookie",
  "sessionid",
  "creditcard",
  "cardnumber",
];

/** Field names redacted only on an exact (normalized) match, to avoid hits like "author". */
export const DEFAULT_SENSITIVE_FIELD_NAMES = ["pwd", "auth", "cvv", "cvc", "ssn", "otp", "pin"];

/** Patterns redacted inside any text value: credentials embedded in strings. */
export const DEFAULT_VALUE_PATTERNS: Array<{ name: string; regex: RegExp; replacement: string }> = [
  {
    name: "Bearer tokens",
    regex: /\b(Bearer)\s+[A-Za-z0-9\-._~+/]+=*/gi,
    replacement: "$1 [REDACTED]",
  },
  {
    name: "Basic credentials",
    regex: /\b(Basic)\s+[A-Za-z0-9+/]{8,}=*/g,
    replacement: "$1 [REDACTED]",
  },
  {
    name: "JSON Web Tokens",
    regex: /\beyJ[\w-]{4,}\.[\w-]{4,}\.[\w-]+/g,
    replacement: "[REDACTED]",
  },
  {
    name: "Credentials in URLs",
    regex: /(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s/@]+@/gi,
    replacement: "$1[REDACTED]@",
  },
];
