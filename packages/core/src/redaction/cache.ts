import type { TracebackStore } from "../database/store.js";
import { Redactor } from "./redactor.js";
import type { RedactionConfig } from "./redactor.js";

/**
 * Keeps a Redactor in sync with the rules stored in the database (added from
 * the dashboard), re-reading them at most every `refreshMs` milliseconds.
 */
export class RedactorCache {
  private redactor: Redactor;
  private loadedAt = Number.NEGATIVE_INFINITY;
  private rulesKey = "";

  constructor(
    private readonly store: TracebackStore,
    private readonly config: RedactionConfig,
    private readonly refreshMs: number,
    private readonly onError: (error: unknown) => void,
  ) {
    this.redactor = new Redactor(config);
  }

  get(): Redactor {
    const now = Date.now();
    if (now - this.loadedAt < this.refreshMs) return this.redactor;
    this.loadedAt = now;
    try {
      const rules = this.store.listRedactionRules();
      const key = JSON.stringify(rules.map((r) => [r.kind, r.pattern]));
      if (key !== this.rulesKey) {
        this.redactor = new Redactor(this.config, rules);
        this.rulesKey = key;
      }
    } catch (error) {
      // Keep using the previous redactor; it always includes the defaults.
      this.onError(error);
    }
    return this.redactor;
  }
}
