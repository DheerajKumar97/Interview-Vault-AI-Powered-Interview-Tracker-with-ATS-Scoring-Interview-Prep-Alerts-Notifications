import { Card } from "@/components/ui/card";
import { LucideIcon, Building2 } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import AiKpiInsightBox from "@/components/AiKpiInsightBox";
import { KpiExplainPayload } from "@/utils/kpiExplainer";
import { cn } from "@/lib/utils";

interface KpiCardProps {
  title: string;
  value: number | string;
  icon: LucideIcon;
  description?: string;
  companies?: Array<{
    name: string;
    industry?: string;
    company_size?: string;
    hr_name?: string;
    hr_phone?: string;
  }>;
  aiContext?: KpiExplainPayload;
  onClick?: () => void;
  cardClassName?: string;
  iconContainerClassName?: string;
  iconClassName?: string;
  valueClassName?: string;
}

export const KpiCard = ({
  title,
  value,
  icon: Icon,
  description,
  companies,
  aiContext,
  onClick,
  cardClassName,
  iconContainerClassName,
  iconClassName,
  valueClassName,
}: KpiCardProps) => {
  const hasCompanies = Boolean(companies && companies.length > 0);
  const showTooltip = hasCompanies || Boolean(aiContext);

  return (
    <TooltipProvider>
      <Tooltip delayDuration={150}>
        <TooltipTrigger asChild>
          <Card
            className={cn(
              "rounded-xl border border-gray-200/80 bg-white/95 shadow-sm hover:shadow-md transition-all duration-200 cursor-pointer overflow-hidden",
              cardClassName
            )}
            onClick={onClick}
          >
            <div className="px-3 py-2.5 flex items-center gap-2.5 min-h-[68px]">
              <div
                className={cn(
                  "h-9 w-9 rounded-lg flex items-center justify-center flex-shrink-0 bg-blue-50",
                  iconContainerClassName
                )}
              >
                <Icon className={cn("h-[18px] w-[18px] text-blue-600", iconClassName)} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold text-slate-700 leading-tight line-clamp-2">
                  {title}
                </p>
                <div
                  className={cn(
                    "text-2xl font-bold leading-tight mt-0.5 text-blue-700",
                    valueClassName
                  )}
                >
                  {value}
                </div>
                {description && (
                  <p className="text-[10px] text-muted-foreground mt-0.5 truncate">{description}</p>
                )}
              </div>
            </div>
          </Card>
        </TooltipTrigger>
        {showTooltip && (
          <TooltipContent
            side="bottom"
            className="glass-card border-gray-200 bg-white/98 shadow-2xl p-3 max-w-sm z-50"
          >
            <div className="space-y-2">
              <div className="flex items-center gap-2 pb-2 border-b border-gray-200">
                <Building2 className="h-4 w-4 text-purple-600" />
                <p className="font-bold text-sm">{title}</p>
              </div>
              {hasCompanies && (
                <div className="space-y-1">
                  {companies!.slice(0, 5).map((company, idx) => (
                    <div key={idx} className="flex items-center gap-1.5">
                      <div className="w-1.5 h-1.5 rounded-full bg-purple-500"></div>
                      <p className="text-sm font-medium text-gray-900">{company.name}</p>
                    </div>
                  ))}
                  {companies!.length > 5 && (
                    <p className="text-xs text-gray-500 pl-3 pt-1">
                      +{companies!.length - 5} more companies
                    </p>
                  )}
                </div>
              )}
              {aiContext && <AiKpiInsightBox payload={aiContext} />}
            </div>
          </TooltipContent>
        )}
      </Tooltip>
    </TooltipProvider>
  );
};
