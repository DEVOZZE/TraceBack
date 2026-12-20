import { useState } from "react";
import type { FormEvent } from "react";
import { KeyRound } from "lucide-react";
import { api, ApiError, setToken } from "../lib/api";
import { Button, inputClass } from "./ui";

/** Asks for the access token printed by `traceback serve` and verifies it. */
export function TokenGate({
  onAuthenticated,
  expired,
}: {
  onAuthenticated: () => void;
  expired: boolean;
}) {
  const [value, setValue] = useState("");
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const token = value.trim();
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      await api("/settings", { token });
      setToken(token, remember);
      onAuthenticated();
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 401
          ? "That token was not accepted."
          : (e as Error).message,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <form
        onSubmit={submit}
        className="w-full max-w-sm rounded-xl border border-zinc-800 bg-zinc-900/70 p-6"
      >
        <div className="mb-4 flex size-10 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-300">
          <KeyRound className="size-5" aria-hidden />
        </div>
        <h1 className="text-lg font-semibold text-zinc-50">Sign in to TraceBack</h1>
        <p className="mt-1 text-sm text-zinc-400">
          {expired
            ? "Your access token is no longer valid. "
            : "Recorded traffic can contain sensitive data, so the dashboard needs an access token. "}
          Open the link printed by <code className="font-mono text-zinc-300">traceback serve</code>{" "}
          or paste the token.
        </p>
        <label className="mt-5 block text-sm text-zinc-300" htmlFor="token">
          Access token
        </label>
        <input
          id="token"
          type="password"
          autoComplete="off"
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className={`${inputClass} mt-1.5 w-full font-mono`}
        />
        <label className="mt-3 flex items-center gap-2 text-sm text-zinc-400">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="accent-emerald-500"
          />
          Remember on this device
        </label>
        {error && (
          <p role="alert" className="mt-3 text-sm text-rose-300">
            {error}
          </p>
        )}
        <Button
          type="submit"
          variant="primary"
          className="mt-5 w-full"
          disabled={busy || !value.trim()}
        >
          {busy ? "Checking…" : "Continue"}
        </Button>
      </form>
    </div>
  );
}
