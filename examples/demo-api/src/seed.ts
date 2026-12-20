/**
 * Sends a realistic mix of requests to the running demo API so the dashboard
 * has something to show. Start the demo first: `npm run dev:demo`.
 */
const base = (process.env.DEMO_URL ?? "http://127.0.0.1:3000").replace(/\/$/, "");

async function call(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const response = await fetch(base + path, {
    method,
    headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  console.log(`${String(response.status).padEnd(4)} ${method.padEnd(6)} ${path}`);
  return { status: response.status, json: () => JSON.parse(text) as Record<string, unknown> };
}

async function main() {
  try {
    await fetch(`${base}/health`);
  } catch {
    console.error(`Cannot reach the demo API at ${base}. Start it with "npm run dev:demo" first.`);
    process.exit(1);
  }

  await call("GET", "/api/users");
  await call("GET", "/api/users?role=admin");
  await call("GET", "/api/users/2");
  await call("GET", "/api/users/99");
  await call("POST", "/api/users", { name: "Katherine Johnson", email: "katherine@example.com" });
  await call("POST", "/api/users", { name: "No Email" });
  await call("PATCH", "/api/users/3", { name: "Rear Admiral Grace Hopper" });

  const login = await call("POST", "/api/login", {
    email: "ada@example.com",
    password: "demo-password",
  });
  await call("POST", "/api/login", { email: "ada@example.com", password: "wrong-password" });
  const token = String(login.json().accessToken);
  await call("GET", "/api/me", undefined, {
    authorization: `Bearer ${token}`,
    "x-api-key": "demo-key-123",
  });

  await call("GET", "/api/time");
  await call("GET", "/api/random");
  await call("GET", "/api/report.txt");
  await call("GET", "/api/products");
  await call("GET", "/api/slow?ms=750");
  for (let i = 0; i < 4; i++) await call("GET", "/api/flaky");
  await call("DELETE", "/api/users/2");
  await call("GET", "/api/missing-route");

  console.log(
    `\nDone. Try toggling the feature flag and replaying GET /api/products:\n` +
      `  curl -X POST ${base}/admin/flags/products-v2 -H 'content-type: application/json' -d '{"enabled":true}'`,
  );
}

await main();
