import { useEffect, useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import {
  KpiExplainPayload,
  KpiExplanation,
  buildKpiCacheKey,
  fetchKpiExplanation,
  getCachedKpiExplanation,
} from "@/utils/kpiExplainer";

interface AiKpiInsightBoxProps {
  payload: KpiExplainPayload;
}

const HOVER_DEBOUNCE_MS = 180;

export default function AiKpiInsightBox({ payload }: AiKpiInsightBoxProps) {
  const cacheKey = useMemo(() => buildKpiCacheKey(payload), [payload]);
  const [insight, setInsight] = useState<KpiExplanation | null>(() =>
    getCachedKpiExplanation(cacheKey)
  );
  const [loading, setLoading] = useState<boolean>(() => !getCachedKpiExplanation(cacheKey));
  const [unavailable, setUnavailable] = useState<boolean>(false);

  useEffect(() => {
    const cached = getCachedKpiExplanation(cacheKey);
    if (cached) {
      setInsight(cached);
      setLoading(false);
      setUnavailable(false);
      return;
    }

    setInsight(null);
    setLoading(true);
    setUnavailable(false);

    let cancelled = false;
    const controller = new AbortController();

    const timer = window.setTimeout(async () => {
      const result = await fetchKpiExplanation(payload, controller.signal);
      if (cancelled) return;

      if (result) {
        setInsight(result);
        setUnavailable(false);
      } else {
        setUnavailable(true);
      }
      setLoading(false);
    }, HOVER_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [cacheKey]);

  const formulaText = insight?.formula || payload.formulaHint;
  const breakdownItems = insight?.breakdown || [];

  return (
    <div className="mt-2 pt-2 border-t border-gray-200 max-w-[340px]">
      <div className="rounded-lg border border-[#DBEAFE] bg-[#F8FAFF] p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#2563EB] leading-none">
            <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>Interview Vault AI</span>
          </div>
          {insight?.model && (
            <span className="text-[10px] font-medium text-[#64748B] truncate max-w-[110px]">
              {insight.model}
            </span>
          )}
        </div>

        {loading ? (
          <div className="space-y-1.5 py-0.5">
            <div className="h-2.5 w-full rounded bg-[#DBEAFE]/80 animate-pulse" />
            <div className="h-2.5 w-4/5 rounded bg-[#DBEAFE]/60 animate-pulse" />
            <p className="text-[10px] text-[#64748B]">Analyzing KPI...</p>
          </div>
        ) : insight ? (
          <p className="text-[11px] text-slate-700 leading-relaxed whitespace-normal">
            {insight.explanation}
          </p>
        ) : unavailable ? (
          <p className="text-[11px] text-[#64748B] leading-snug whitespace-normal">
            AI explanation temporarily unavailable.
          </p>
        ) : null}

        {formulaText && (
          <div>
            <p className="text-[10px] font-semibold text-[#64748B] mb-1">Formula</p>
            <div className="font-mono text-[10.5px] leading-snug text-[#172554] bg-white/90 border border-[#DBEAFE] rounded px-2 py-1.5 break-words whitespace-normal">
              {formulaText}
            </div>
          </div>
        )}

        {breakdownItems.length > 0 && (
          <div>
            <p className="text-[10px] font-semibold text-[#64748B] mb-1">What these numbers mean</p>
            <ul className="space-y-1">
              {breakdownItems.map((item, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-1.5 text-[10.5px] text-slate-600 leading-snug whitespace-normal"
                >
                  <span
                    className="mt-1.5 h-1 w-1 rounded-full bg-[#2563EB] shrink-0"
                    aria-hidden="true"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
