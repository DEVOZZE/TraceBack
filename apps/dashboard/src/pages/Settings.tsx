import { useState } from "react";
import type { FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { RedactionRuleKind, Settings as SettingsData } from "@traceback/shared";
import {
  Badge,
  Button,
  Card,
  cx,
  ErrorState,
  inputClass,
  KeyValue,
  Loading,
  PageHeader,
} from "../components/ui";
import { api, useApi } from "../lib/api";
import { formatBytes, formatDuration, formatTimestamp } from "../lib/format";

const KIND_HELP: Record<RedactionRuleKind, { label: string; placeholder: string; help: string }> = {
  header: {
    label: "Header",
    placeholder: "x-tenant-secret",
    help: "Exact header name, case-insensitive.",
  },
  field: {
    label: "Field",
    placeholder: "ssn_number",
    help: "JSON, form or query field name. Matches ssnNumber, ssn-number and SSN_NUMBER too.",
  },
  pattern: {
    label: "Pattern",
    placeholder: "/acct-\\d{6}/i",
    help: "Regular expression applied to text bodies, header values and URLs.",
  },
};

function Chips({ items }: { items: string[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((item) => (
        <Badge key={item}>{item}</Badge>
      ))}
    </div>
  );
}

export function Settings() {
  const { data, error, loading, reload } = useApi<SettingsData>("/settings");
  const [kind, setKind] = useState<RedactionRuleKind>("field");
  const [pattern, setPattern] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  async function addRule(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    try {
      await api("/settings/redaction-rules", {
        method: "POST",
        body: { kind, pattern: pattern.trim() },
      });
      setPattern("");
      reload();
    } catch (e) {
      setFormError((e as Error).message);
    }
  }

  async function removeRule(id: string) {
    await api(`/settings/redaction-rules/${id}`, { method: "DELETE" });
    reload();
  }

  return (
    <>
      <PageHeader title="Settings" description="Redaction rules and the replay safety policy." />
      {error && <ErrorState error={error} onRetry={reload} />}
      {!data && loading && <Loading />}
      {data && (
        <div className="space-y-6">
          <Card title="Custom redaction rules">
            <div className="space-y-4 p-4">
              <p className="text-sm text-zinc-400">
                Rules apply to requests recorded from now on (recording apps pick them up within a
                few seconds). Data that was already stored is not changed.
              </p>
              <form onSubmit={addRule} className="flex flex-wrap items-start gap-2">
                <select
                  aria-label="Rule type"
                  value={kind}
                  onChange={(e) => setKind(e.target.value as RedactionRuleKind)}
                  className={inputClass}
                >
                  {(Object.keys(KIND_HELP) as RedactionRuleKind[]).map((k) => (
                    <option key={k} value={k}>
                      {KIND_HELP[k].label}
                    </option>
                  ))}
                </select>
                <div className="min-w-56 flex-1">
                  <input
                    aria-label="Rule pattern"
                    value={pattern}
                    onChange={(e) => setPattern(e.target.value)}
                    placeholder={KIND_HELP[kind].placeholder}
                    className={cx(inputClass, "w-full font-mono")}
                  />
                  <p className="mt-1 text-xs text-zinc-500">{KIND_HELP[kind].help}</p>
                </div>
                <Button type="submit" variant="primary" disabled={!pattern.trim()}>
                  <Plus className="size-4" aria-hidden /> Add rule
                </Button>
              </form>
              {formError && (
                <p role="alert" className="text-sm text-rose-300">
                  {formError}
                </p>
              )}
              {data.redaction.customRules.length > 0 && (
                <table className="w-full text-left text-sm">
                  <tbody>
                    {data.redaction.customRules.map((rule) => (
                      <tr key={rule.id} className="border-t border-zinc-800">
                        <td className="w-24 py-2">
                          <Badge tone="info">{rule.kind}</Badge>
                        </td>
                        <td className="py-2 font-mono text-zinc-200">{rule.pattern}</td>
                        <td className="py-2 text-zinc-500">{formatTimestamp(rule.createdAt)}</td>
                        <td className="py-2 text-right">
                          <Button
                            variant="ghost"
                            aria-label={`Delete rule ${rule.pattern}`}
                            onClick={() => void removeRule(rule.id)}
                          >
                            <Trash2 className="size-4" aria-hidden />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </Card>

          <Card title="Built-in redaction">
            <div className="space-y-4 p-4 text-sm">
              <div>
                <p className="mb-2 text-zinc-400">Headers</p>
                <Chips items={data.redaction.defaultHeaders} />
              </div>
              <div>
                <p className="mb-2 text-zinc-400">Field names (containing)</p>
                <Chips items={data.redaction.defaultFields} />
              </div>
              <div>
                <p className="mb-2 text-zinc-400">Value patterns</p>
                <Chips items={data.redaction.defaultPatterns} />
              </div>
            </div>
          </Card>

          <Card title="Replay policy">
            <dl className="grid grid-cols-2 gap-4 p-4 md:grid-cols-3">
              <KeyValue label="Allowed hosts">
                <span className="font-mono">{data.replay.allowedHosts.join(", ")}</span>
              </KeyValue>
              <KeyValue label="Default target">
                <span className="font-mono">
                  {data.replay.defaultTargetUrl ?? "recorded origin"}
                </span>
              </KeyValue>
              <KeyValue label="Timeout">
                {formatDuration(data.replay.defaultTimeoutMs)} (max{" "}
                {formatDuration(data.replay.maxTimeoutMs)})
              </KeyValue>
              <KeyValue label="Max stored response">
                {formatBytes(data.replay.maxResponseBytes)}
              </KeyValue>
              <KeyValue label="Database">
                <span className="font-mono text-xs" title={data.database.path}>
                  {data.database.path}
                </span>
              </KeyValue>
            </dl>
            <p className="border-t border-zinc-800 px-4 py-2.5 text-xs text-zinc-500">
              The replay policy is set with <code className="font-mono">TRACEBACK_REPLAY_*</code>{" "}
              environment variables when the server starts, so it cannot be loosened from the
              browser.
            </p>
          </Card>
        </div>
      )}
    </>
  );
}
