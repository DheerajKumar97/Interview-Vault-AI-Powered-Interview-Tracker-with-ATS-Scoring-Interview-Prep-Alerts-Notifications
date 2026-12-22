import { getApiEndpoint } from "@/config/api";

export interface KpiExplainPayload {
  metricKey: string;
  title: string;
  value: string | number;
  formulaHint: string;
  context?: Record<string, string | number | null | undefined>;
}

export interface KpiExplanation {
  explanation: string;
  formula: string;
  breakdown?: string[];
  model?: string;
}

const MAX_CACHE_ENTRIES = 256;
const kpiExplanationCache = new Map<string, KpiExplanation>();
const inFlightRequests = new Map<string, Promise<KpiExplanation | null>>();

export function buildKpiCacheKey(payload: KpiExplainPayload): string {
  const sortedContext = Object.entries(payload.context || {})
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${String(v)}`)
    .join("&");

  return `${payload.metricKey}|${payload.title}|${String(payload.value)}|${payload.formulaHint}|${sortedContext}`;
}

export function getCachedKpiExplanation(cacheKey: string): KpiExplanation | null {
  return kpiExplanationCache.get(cacheKey) || null;
}

function setCachedKpiExplanation(cacheKey: string, value: KpiExplanation): void {
  if (kpiExplanationCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = kpiExplanationCache.keys().next().value;
    if (oldestKey) {
      kpiExplanationCache.delete(oldestKey);
    }
  }
  kpiExplanationCache.set(cacheKey, value);
}

/**
 * Request a concise real-time AI explanation and formula for a dashboard KPI or visual datapoint.
 * Deduplicates in-flight requests, caches results client-side, and never throws or exposes
 * intermediate model fallback errors.
 */
export function fetchKpiExplanation(
  payload: KpiExplainPayload,
  signal?: AbortSignal
): Promise<KpiExplanation | null> {
  const cacheKey = buildKpiCacheKey(payload);
  const cached = kpiExplanationCache.get(cacheKey);
  if (cached) {
    return Promise.resolve(cached);
  }

  const existing = inFlightRequests.get(cacheKey);
  if (existing) {
    return existing;
  }

  const requestPromise = (async (): Promise<KpiExplanation | null> => {
    try {
      const response = await fetch(getApiEndpoint("explain-kpi"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal,
      });

      if (!response.ok) {
        return null;
      }

      const data = await response.json().catch(() => null);
      if (!data?.success || typeof data.explanation !== "string") {
        return null;
      }

      const result: KpiExplanation = {
        explanation: data.explanation.trim(),
        formula:
          typeof data.formula === "string" && data.formula.trim()
            ? data.formula.trim()
            : payload.formulaHint,
        breakdown: Array.isArray(data.breakdown)
          ? data.breakdown
              .filter((item: unknown): item is string => typeof item === "string" && item.trim().length > 0)
              .map((item: string) => item.trim())
              .slice(0, 4)
          : [],
        model: typeof data.model === "string" ? data.model : undefined,
      };

      setCachedKpiExplanation(cacheKey, result);
      return result;
    } catch (error: any) {
      if (error?.name === "AbortError") {
        return null;
      }
      console.debug("Could not fetch KPI AI explanation:", error);
      return null;
    } finally {
      inFlightRequests.delete(cacheKey);
    }
  })();

  inFlightRequests.set(cacheKey, requestPromise);
  return requestPromise;
}
