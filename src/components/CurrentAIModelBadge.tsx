import { useEffect, useState } from "react";
import { Cpu } from "lucide-react";
import { getApiEndpoint } from "@/config/api";

export type AIModelStatus = "active" | "switching" | "error";

interface CurrentAIModelBadgeProps {
  /** Optional model override returned dynamically by an AI generation endpoint. */
  model?: string | null;
  /** Optional status override ('active' | 'switching' | 'error'). */
  status?: AIModelStatus | null;
  /** When true, polls /api/ai-model briefly so mid-request fallback switching is reflected live. */
  isGenerating?: boolean;
}

const normalizeStatus = (raw?: string | null): AIModelStatus => {
  const lower = (raw || "").toLowerCase();
  if (lower === "switching") return "switching";
  if (lower === "error" || lower === "unavailable") return "error";
  return "active";
};

export default function CurrentAIModelBadge({
  model,
  status,
  isGenerating = false,
}: CurrentAIModelBadgeProps) {
  const [resolvedModel, setResolvedModel] = useState<string | null>(model?.trim() || null);
  const [resolvedStatus, setResolvedStatus] = useState<AIModelStatus>(status || "active");

  useEffect(() => {
    if (model && model.trim()) {
      setResolvedModel(model.trim());
    }
  }, [model]);

  useEffect(() => {
    if (status) {
      setResolvedStatus(status);
    }
  }, [status]);

  useEffect(() => {
    let isMounted = true;

    const fetchActiveModel = async () => {
      try {
        const response = await fetch(getApiEndpoint("ai-model"), {
          method: "GET",
          cache: "no-store",
        });

        const data = await response.json().catch(() => null);
        if (!isMounted || !data) {
          return;
        }

        const nextStatus =
          typeof data.status === "string" && data.status.trim()
            ? normalizeStatus(data.status)
            : !response.ok
            ? "error"
            : "active";

        setResolvedStatus(nextStatus);

        // Update displayed model name only after the active model is confirmed
        if (nextStatus === "active" && typeof data.model === "string" && data.model.trim()) {
          setResolvedModel(data.model.trim());
        }
      } catch (error) {
        console.debug("Could not fetch active AI model:", error);
      }
    };

    void fetchActiveModel();

    if (!isGenerating) {
      return () => {
        isMounted = false;
      };
    }

    const intervalId = window.setInterval(() => {
      void fetchActiveModel();
    }, 2000);

    return () => {
      isMounted = false;
      window.clearInterval(intervalId);
    };
  }, [isGenerating]);

  // Allow live polled 'switching'/'error' state to surface while generating,
  // while respecting explicit non-generating error overrides from parent.
  const effectiveStatus: AIModelStatus = isGenerating
    ? resolvedStatus
    : status === "error"
    ? "error"
    : resolvedStatus;

  const effectiveModel =
    effectiveStatus === "switching"
      ? "Switching AI model..."
      : effectiveStatus === "error"
      ? "AI model unavailable"
      : resolvedModel || model?.trim() || "Loading...";

  return (
    <div className="rounded-[12px] border border-[#DBEAFE] bg-[#F8FAFF] px-[14px] py-[10px]">
      <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#64748B] leading-none">
        <Cpu className="h-3.5 w-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
        <span>Interview Vault AI</span>
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-3">
        <span
          className="text-[13px] font-semibold text-[#172554] leading-tight truncate"
          title={effectiveModel}
        >
          {effectiveModel}
        </span>

        {effectiveStatus === "switching" ? (
          <span className="inline-flex items-center gap-1.5 rounded-[20px] bg-[#DBEAFE] px-[10px] py-[4px] text-[11px] font-semibold text-[#2563EB] leading-none shrink-0">
            <span className="h-1.5 w-1.5 rounded-full bg-[#2563EB]" aria-hidden="true" />
            Switching
          </span>
        ) : effectiveStatus === "error" ? (
          <span className="inline-flex items-center gap-1.5 rounded-[20px] bg-red-100 px-[10px] py-[4px] text-[11px] font-semibold text-red-700 leading-none shrink-0">
            <span className="h-1.5 w-1.5 rounded-full bg-red-600" aria-hidden="true" />
            Error
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-[20px] bg-[#DCFCE7] px-[10px] py-[4px] text-[11px] font-semibold text-[#15803D] leading-none shrink-0">
            <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" aria-hidden="true" />
            Active
          </span>
        )}
      </div>
    </div>
  );
}
