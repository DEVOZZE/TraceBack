import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { ArrowDownNarrowWide, ArrowUpNarrowWide, Search, SearchX, Trash2 } from "lucide-react";
import { HTTP_METHODS } from "@traceback/shared";
import type { Page, RecordingSummary } from "@traceback/shared";
import { RecordingTable } from "../components/RecordingTable";
import {
  Button,
  Card,
  cx,
  EmptyState,
  ErrorState,
  inputClass,
  Loading,
  PageHeader,
  Pagination,
} from "../components/ui";
import { api, useApi } from "../lib/api";

const STATUS_OPTIONS = [
  { value: "", label: "Any status" },
  { value: "2xx", label: "2xx success" },
  { value: "3xx", label: "3xx redirect" },
  { value: "4xx", label: "4xx client error" },
  { value: "5xx", label: "5xx server error" },
  { value: "failed", label: "All failures" },
  { value: "incomplete", label: "No response" },
];

const PAGE_SIZE = 50;

export function History() {
  const [params, setParams] = useSearchParams();
  const search = params.get("search") ?? "";
  const method = params.get("method") ?? "";
  const status = params.get("status") ?? "";
  const sort = params.get("sort") === "duration" ? "duration" : "timestamp";
  const order = params.get("order") === "asc" ? "asc" : "desc";
  const page = Math.max(1, Number(params.get("page")) || 1);

  const [searchInput, setSearchInput] = useState(search);
  const [confirmClear, setConfirmClear] = useState(false);

  const update = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (!("page" in changes)) next.delete("page");
    setParams(next, { replace: true });
  };

  // Debounce typing in the search box.
  useEffect(() => {
    if (searchInput === search) return;
    const timer = setTimeout(() => {
      const next = new URLSearchParams(params);
      if (searchInput) next.set("search", searchInput);
      else next.delete("search");
      next.delete("page");
      setParams(next, { replace: true });
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput, search, params, setParams]);

  const query = new URLSearchParams({
    sort,
    order,
    page: String(page),
    pageSize: String(PAGE_SIZE),
  });
  if (search) query.set("search", search);
  if (method) query.set("method", method);
  if (status) query.set("status", status);
  const { data, error, loading, reload } = useApi<Page<RecordingSummary>>(`/recordings?${query}`);
  const filtered = Boolean(search || method || status);

  async function clearAll() {
    await api("/recordings", { method: "DELETE", body: { confirm: true } });
    setConfirmClear(false);
    reload();
  }

  return (
    <>
      <PageHeader
        title="Request History"
        description="Every recorded request, newest first. Secrets were redacted before they were stored."
        actions={
          data && data.total > 0 && !filtered ? (
            confirmClear ? (
              <>
                <span className="text-sm text-zinc-400">
                  Delete all {data.total} recordings and their replays?
                </span>
                <Button variant="ghost" onClick={() => setConfirmClear(false)}>
                  Cancel
                </Button>
                <Button variant="danger" onClick={() => void clearAll()}>
                  Delete all
                </Button>
              </>
            ) : (
              <Button variant="ghost" onClick={() => setConfirmClear(true)}>
                <Trash2 className="size-4" aria-hidden /> Clear history
              </Button>
            )
          ) : null
        }
      />

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-zinc-800 p-3">
          <div className="relative min-w-48 flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-zinc-500"
              aria-hidden
            />
            <input
              type="search"
              aria-label="Search URL"
              placeholder="Search URL or path…"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className={cx(inputClass, "w-full pl-8")}
            />
          </div>
          <select
            aria-label="Method"
            value={method}
            onChange={(e) => update({ method: e.target.value })}
            className={inputClass}
          >
            <option value="">Any method</option>
            {HTTP_METHODS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <select
            aria-label="Status"
            value={status}
            onChange={(e) => update({ status: e.target.value })}
            className={inputClass}
          >
            {STATUS_OPTIONS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Sort by"
            value={sort}
            onChange={(e) => update({ sort: e.target.value })}
            className={inputClass}
          >
            <option value="timestamp">Sort by time</option>
            <option value="duration">Sort by duration</option>
          </select>
          <Button
            variant="secondary"
            aria-label={
              order === "desc"
                ? "Descending; switch to ascending"
                : "Ascending; switch to descending"
            }
            onClick={() => update({ order: order === "desc" ? "asc" : "desc" })}
          >
            {order === "desc" ? (
              <ArrowDownNarrowWide className="size-4" aria-hidden />
            ) : (
              <ArrowUpNarrowWide className="size-4" aria-hidden />
            )}
            {order === "desc" ? "Desc" : "Asc"}
          </Button>
        </div>

        {error && (
          <div className="p-3">
            <ErrorState error={error} onRetry={reload} />
          </div>
        )}
        {!data && loading && <Loading />}
        {data &&
          (data.items.length === 0 ? (
            <EmptyState
              icon={<SearchX className="size-5" aria-hidden />}
              title={filtered ? "No matching requests" : "No recordings yet"}
            >
              {filtered
                ? "Try a different search or clear the filters."
                : "Requests appear here as soon as an app using the traceback() middleware handles them."}
            </EmptyState>
          ) : (
            <div className={cx(loading && "opacity-60 transition-opacity")}>
              <RecordingTable recordings={data.items} />
              <Pagination
                page={data.page}
                pageSize={data.pageSize}
                total={data.total}
                onPage={(p) => update({ page: String(p) })}
              />
            </div>
          ))}
      </Card>
    </>
  );
}
