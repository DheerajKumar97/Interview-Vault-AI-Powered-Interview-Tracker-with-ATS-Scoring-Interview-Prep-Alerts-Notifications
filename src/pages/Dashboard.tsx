import { useEffect, useMemo, useState } from "react";
import { MultiSelect } from "@/components/ui/multi-select";
import { useNavigate } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { KpiCard } from "@/components/KpiCard";
import AiKpiInsightBox from "@/components/AiKpiInsightBox";
import ViewportChartTooltip from "@/components/ViewportChartTooltip";
import {
  Tooltip as UiTooltip,
  TooltipContent as UiTooltipContent,
  TooltipProvider as UiTooltipProvider,
  TooltipTrigger as UiTooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { API_BASE_URL } from "../config/api";
import {
  APPLICATIONS_UPDATED_EVENT,
  DASHBOARD_UPDATED_EVENT,
  DashboardCustomizationConfig,
  EMPTY_DASHBOARD_CONFIG,
  loadDashboardConfig,
  saveDashboardConfig,
} from "@/utils/dashboardConfig";
import {
  getAllTimezoneOptions,
  getDefaultUserTimezone,
  normalizeTimezoneValue,
} from "@/utils/timezones";
import { useAuth } from "@/contexts/AuthContext";
import { useProfileMenu } from "@/contexts/ProfileMenuContext";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import Header from "@/components/Header";
import {
  BarChart3,
  Briefcase,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronsUpDown,
  Clock,
  Eye,
  FileText,
  Filter,
  Gift,
  Globe,
  Layers,
  Mail,
  MapPin,
  Plus,
  RotateCcw,
  Target,
  TrendingUp,
  Trophy,
  UserCheck,
  Users,
  X,
  XCircle,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Area,
  AreaChart,
  BarChart,
  Bar,
  Line,
  LineChart,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
  LabelList,
} from "recharts";
import { toast } from "sonner";

type DatePreset = "all" | "30d" | "3m" | "6m" | "12m" | "ytd" | "custom";

interface ApplicationRecord {
  id: string;
  current_status: string;
  applied_date: string | null;
  job_title: string | null;
  company_id: string | null;
  name: string | null;
  industry: string | null;
  company_size: string | null;
  location: string | null;
  ats_score: number | string | null;
  company_website?: string | null;
  hr_name: string | null;
  hr_phone: string | null;
  hr_linkedin?: string | null;
  companies?: {
    name?: string | null;
    industry?: string | null;
    company_size?: string | null;
    location?: string | null;
    hr_name?: string | null;
    hr_phone?: string | null;
    hr_linkedin?: string | null;
  } | null;
}

const COLORS: Record<string, string> = {
  "HR Screening Done": "#2563EB",
  Shortlisted: "#8B5CF6",
  "Interview Scheduled": "#9333EA",
  "Interview Rescheduled": "#7C3AED",
  Selected: "#16A34A",
  "Offer Released": "#10B981",
  Rejected: "#EF4444",
  Ghosted: "#6B7280",
  APPLIED: "#64748B",
};

const SHORT_STATUS_LABELS: Record<string, string> = {
  "HR Screening Done": "HR Screening",
  Shortlisted: "Shortlisted",
  "Interview Scheduled": "Interview",
  "Interview Rescheduled": "Rescheduled",
  Selected: "Selected",
  "Offer Released": "Offers",
  Rejected: "Rejected",
  Ghosted: "Ghosted",
  APPLIED: "Applied",
};

const SIZE_SORT_ORDER: Record<string, number> = {
  "Startup (1-50)": 1,
  "Small (51-200)": 2,
  "Small Scale": 2,
  "Medium (201-1000)": 3,
  "Mid Scale": 3,
  "Large (1001-5000)": 4,
  "Large Scale": 4,
  Large: 5,
  "Enterprise (5000+)": 6,
  Unknown: 99,
};

const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const SHORT_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const PROGRESSED_STATUSES = [
  "HR Screening Done",
  "Shortlisted",
  "Interview Scheduled",
  "Interview Rescheduled",
  "Selected",
  "Offer Released",
];
const SHORTLISTED_STATUSES = [
  "Shortlisted",
  "Interview Scheduled",
  "Interview Rescheduled",
  "Selected",
  "Offer Released",
];
const INTERVIEWED_STATUSES = [
  "Interview Scheduled",
  "Interview Rescheduled",
  "Selected",
  "Offer Released",
];
const SELECTED_STATUSES = ["Selected", "Offer Released"];

const getCompanyKey = (app: ApplicationRecord): string =>
  app.company_id || app.companies?.name || app.name || "Unknown";

const getCompanyName = (app: ApplicationRecord): string =>
  (app.companies?.name || app.name || "Unknown").trim();

const getIndustry = (app: ApplicationRecord): string =>
  (app.companies?.industry || app.industry || "").trim();

const getRole = (app: ApplicationRecord): string => (app.job_title || "").trim();

const getLocation = (app: ApplicationRecord): string =>
  (app.location || app.companies?.location || "").trim();

const getCompanySize = (app: ApplicationRecord): string =>
  (app.companies?.company_size || app.company_size || "Unknown").trim();

const normalizeDateKey = (raw: string | null | undefined): string | null => {
  if (!raw) return null;
  const isoMatch = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
};

const toUtcMidnightMs = (dateKey: string): number => {
  const [y, m, d] = dateKey.split("-").map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
};

const formatMonthYear = (dateKey: string): string => {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return dt.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
};

const formatShortDate = (dateKey: string): string => {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return dt.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
};

const Dashboard = () => {
  const navigate = useNavigate();
  const { user: authUser } = useAuth();
  const { notificationPrefs, requestAccountSettingsForEmailAlerts } = useProfileMenu();
  const isEmailAlertsEnabled =
    notificationPrefs.emailAlerts &&
    authUser?.user_metadata?.email_alerts_enabled !== false;
  const [allApplications, setAllApplications] = useState<ApplicationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [dashboardConfig, setDashboardConfig] = useState<DashboardCustomizationConfig>(EMPTY_DASHBOARD_CONFIG);

  // Filter states
  const [selectedCompanies, setSelectedCompanies] = useState<string[]>([]);
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [customStartDate, setCustomStartDate] = useState<string>("");
  const [customEndDate, setCustomEndDate] = useState<string>("");
  const [datePopoverOpen, setDatePopoverOpen] = useState(false);
  const [selectedIndustries, setSelectedIndustries] = useState<string[]>([]);
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);
  const [selectedLocations, setSelectedLocations] = useState<string[]>([]);

  // Email digest modal states (Power BI Service-style multi-time + all time zones)
  type DigestTimeSlot = { id: string; hour: string; minute: string; period: "AM" | "PM" };
  const MAX_DIGEST_TIMES = 8;
  const timezoneOptions = useMemo(() => getAllTimezoneOptions(), []);
  const [digestDialogOpen, setDigestDialogOpen] = useState(false);
  const [selectedFrequency, setSelectedFrequency] = useState<string>("");
  const [scheduledTimes, setScheduledTimes] = useState<DigestTimeSlot[]>([
    { id: "slot-1", hour: "6", minute: "00", period: "AM" },
  ]);
  const [selectedTimezone, setSelectedTimezone] = useState<string>(() =>
    getDefaultUserTimezone()
  );
  const [timezoneOpen, setTimezoneOpen] = useState(false);
  const [timezoneSearch, setTimezoneSearch] = useState("");
  const [ccEmailsInput, setCcEmailsInput] = useState<string>("");
  const [bccEmailsInput, setBccEmailsInput] = useState<string>("");

  const filteredTimezoneOptions = useMemo(() => {
    const q = timezoneSearch.trim().toLowerCase();
    if (!q) return timezoneOptions;
    return timezoneOptions.filter(
      (tz) =>
        tz.label.toLowerCase().includes(q) ||
        tz.value.toLowerCase().includes(q) ||
        tz.offsetLabel.toLowerCase().includes(q)
    );
  }, [timezoneOptions, timezoneSearch]);

  const slotTo24h = (slot: DigestTimeSlot): string => {
    let hour24 = parseInt(slot.hour, 10);
    if (Number.isNaN(hour24)) hour24 = 6;
    if (slot.period === "PM" && hour24 !== 12) {
      hour24 += 12;
    } else if (slot.period === "AM" && hour24 === 12) {
      hour24 = 0;
    }
    return `${hour24.toString().padStart(2, "0")}:${slot.minute.padStart(2, "0")}:00`;
  };

  const parse24hToSlot = (raw: string, idx: number): DigestTimeSlot | null => {
    if (typeof raw !== "string" || !raw.includes(":")) return null;
    const [hRaw, mRaw] = raw.split(":");
    const h24 = parseInt(hRaw, 10);
    if (Number.isNaN(h24) || h24 < 0 || h24 > 23) return null;
    const period: "AM" | "PM" = h24 >= 12 ? "PM" : "AM";
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    const min = Math.max(0, Math.min(59, parseInt(mRaw || "0", 10) || 0));
    return {
      id: `slot-${Date.now()}-${idx}`,
      hour: String(h12),
      minute: String(min).padStart(2, "0"),
      period,
    };
  };

  const formatSlotDisplay = (slot: DigestTimeSlot) =>
    `${slot.hour}:${slot.minute.padStart(2, "0")} ${slot.period}`;

  const handleAddTimeSlot = () => {
    setScheduledTimes((prev) => {
      if (prev.length >= MAX_DIGEST_TIMES) return prev;
      const existing24h = new Set(prev.map(slotTo24h));
      const lastSlot = prev[prev.length - 1];
      let baseHour24 = lastSlot ? parseInt(slotTo24h(lastSlot).split(":")[0], 10) : 6;
      const baseMin = lastSlot ? lastSlot.minute : "00";
      let nextHour24 = (baseHour24 + 3) % 24;
      for (let i = 0; i < 24; i++) {
        const candidate = `${String(nextHour24).padStart(2, "0")}:${baseMin}:00`;
        if (!existing24h.has(candidate)) break;
        nextHour24 = (nextHour24 + 1) % 24;
      }
      const nextPeriod: "AM" | "PM" = nextHour24 >= 12 ? "PM" : "AM";
      const nextHour12 = nextHour24 % 12 === 0 ? 12 : nextHour24 % 12;
      return [
        ...prev,
        {
          id: `slot-${Date.now()}-${prev.length + 1}`,
          hour: String(nextHour12),
          minute: baseMin,
          period: nextPeriod,
        },
      ];
    });
  };

  const handleUpdateTimeSlot = (
    slotId: string,
    field: "hour" | "minute" | "period",
    value: string
  ) => {
    setScheduledTimes((prev) =>
      prev.map((slot) =>
        slot.id === slotId
          ? {
              ...slot,
              [field]: field === "period" ? (value as "AM" | "PM") : value,
            }
          : slot
      )
    );
  };

  const handleRemoveTimeSlot = (slotId: string) => {
    setScheduledTimes((prev) => (prev.length <= 1 ? prev : prev.filter((s) => s.id !== slotId)));
  };

  const parseRecipientEmails = (raw: string): { valid: string[]; invalid: string[] } => {
    const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const valid: string[] = [];
    const invalid: string[] = [];
    const seen = new Set<string>();
    raw
      .split(/[,;\s]+/)
      .map((item) => item.trim())
      .filter(Boolean)
      .forEach((addr) => {
        if (!emailRe.test(addr)) {
          invalid.push(addr);
          return;
        }
        const key = addr.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          valid.push(addr);
        }
      });
    return { valid, invalid };
  };

  const removeRecipientEmail = (currentRaw: string, addrToRemove: string): string => {
    const { valid, invalid } = parseRecipientEmails(currentRaw);
    const remaining = [
      ...valid.filter((e) => e.toLowerCase() !== addrToRemove.toLowerCase()),
      ...invalid,
    ];
    return remaining.join(", ");
  };

  useEffect(() => {
    if (!digestDialogOpen) return;
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) return;
      const { data, error } = await supabase
        .from("email_digest_preferences" as any)
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle();
      if (error || !data) return;
      const pref = data as any;
      if (pref.frequency) setSelectedFrequency(pref.frequency);
      if (Array.isArray(pref.scheduled_times) && pref.scheduled_times.length > 0) {
        const parsedSlots = pref.scheduled_times
          .map((raw: string, i: number) => parse24hToSlot(raw, i))
          .filter(Boolean) as DigestTimeSlot[];
        if (parsedSlots.length > 0) {
          setScheduledTimes(parsedSlots.slice(0, MAX_DIGEST_TIMES));
        }
      } else if (typeof pref.scheduled_time === "string") {
        const single = parse24hToSlot(pref.scheduled_time, 0);
        if (single) setScheduledTimes([single]);
      }
      if (pref.timezone) {
        setSelectedTimezone(normalizeTimezoneValue(pref.timezone));
      }
      if (Array.isArray(pref.cc_emails)) {
        setCcEmailsInput(pref.cc_emails.join(", "));
      }
      if (Array.isArray(pref.bcc_emails)) {
        setBccEmailsInput(pref.bcc_emails.join(", "));
      }
    });
  }, [digestDialogOpen]);

  useEffect(() => {
    fetchAllApplications();
    supabase.auth.getUser().then(({ data: { user } }) => {
      const uid = user?.id || null;
      setCurrentUserId(uid);
      if (uid) {
        setDashboardConfig(loadDashboardConfig(uid));
      }
    });
  }, []);

  useEffect(() => {
    const handleAppsUpdated = () => {
      fetchAllApplications();
    };
    const handleDashboardUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent).detail;
      const uid = detail?.userId || currentUserId;
      if (uid) {
        setDashboardConfig(loadDashboardConfig(uid));
      }
    };
    window.addEventListener(APPLICATIONS_UPDATED_EVENT, handleAppsUpdated);
    window.addEventListener(DASHBOARD_UPDATED_EVENT, handleDashboardUpdated);
    return () => {
      window.removeEventListener(APPLICATIONS_UPDATED_EVENT, handleAppsUpdated);
      window.removeEventListener(DASHBOARD_UPDATED_EVENT, handleDashboardUpdated);
    };
  }, [currentUserId]);

  const fetchAllApplications = async () => {
    setLoading(true);
    try {
      const { data: applications, error } = await supabase
        .from("applications")
        .select(`
          id,
          current_status,
          applied_date,
          job_title,
          company_id,
          name,
          industry,
          company_size,
          location,
          ats_score,
          company_website,
          hr_name,
          hr_phone,
          hr_linkedin,
          companies (
            name,
            industry,
            company_size,
            location,
            hr_name,
            hr_phone,
            hr_linkedin
          )
        `);

      if (error) throw error;
      setAllApplications((applications || []) as ApplicationRecord[]);
    } catch (error: any) {
      toast.error("Failed to fetch dashboard data");
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  // Dynamic filter options built from loaded applications
  const filterOptions = useMemo(() => {
    const companyMap = new Map<string, string>();
    const industries = new Set<string>();
    const roles = new Set<string>();
    const locations = new Set<string>();
    let minDateKey: string | null = null;
    let maxDateKey: string | null = null;

    allApplications.forEach((app) => {
      companyMap.set(getCompanyKey(app), getCompanyName(app));
      const ind = getIndustry(app);
      if (ind) industries.add(ind);
      const role = getRole(app);
      if (role) roles.add(role);
      const loc = getLocation(app);
      if (loc) locations.add(loc);
      const dateKey = normalizeDateKey(app.applied_date);
      if (dateKey) {
        if (!minDateKey || dateKey < minDateKey) minDateKey = dateKey;
        if (!maxDateKey || dateKey > maxDateKey) maxDateKey = dateKey;
      }
    });

    const companyOptions = Array.from(companyMap.entries())
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label));

    const allDateSpanLabel =
      minDateKey && maxDateKey
        ? minDateKey.slice(0, 7) === maxDateKey.slice(0, 7)
          ? formatMonthYear(minDateKey)
          : `${formatMonthYear(minDateKey)} – ${formatMonthYear(maxDateKey)}`
        : "All Dates";

    return {
      companyOptions,
      industryOptions: Array.from(industries)
        .sort((a, b) => a.localeCompare(b))
        .map((ind) => ({ value: ind, label: ind })),
      roleOptions: Array.from(roles)
        .sort((a, b) => a.localeCompare(b))
        .map((role) => ({ value: role, label: role })),
      locationOptions: Array.from(locations)
        .sort((a, b) => a.localeCompare(b))
        .map((loc) => ({ value: loc, label: loc })),
      allDateSpanLabel,
    };
  }, [allApplications]);

  const activeDateRange = useMemo((): { startMs: number | null; endMs: number | null; label: string } => {
    if (datePreset === "all") {
      return { startMs: null, endMs: null, label: filterOptions.allDateSpanLabel };
    }
    if (datePreset === "custom") {
      const startMs = customStartDate ? toUtcMidnightMs(customStartDate) : null;
      const endMs = customEndDate ? toUtcMidnightMs(customEndDate) : null;
      if (customStartDate && customEndDate) {
        return {
          startMs,
          endMs,
          label: `${formatShortDate(customStartDate)} – ${formatShortDate(customEndDate)}`,
        };
      }
      if (customStartDate) {
        return { startMs, endMs, label: `From ${formatShortDate(customStartDate)}` };
      }
      if (customEndDate) {
        return { startMs, endMs, label: `Until ${formatShortDate(customEndDate)}` };
      }
      return { startMs: null, endMs: null, label: filterOptions.allDateSpanLabel };
    }

    const now = new Date();
    const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const start = new Date(todayUtc);
    let label = "All Dates";

    if (datePreset === "30d") {
      start.setUTCDate(start.getUTCDate() - 30);
      label = "Last 30 Days";
    } else if (datePreset === "3m") {
      start.setUTCMonth(start.getUTCMonth() - 3);
      label = "Last 3 Months";
    } else if (datePreset === "6m") {
      start.setUTCMonth(start.getUTCMonth() - 6);
      label = "Last 6 Months";
    } else if (datePreset === "12m") {
      start.setUTCFullYear(start.getUTCFullYear() - 1);
      label = "Last 12 Months";
    } else if (datePreset === "ytd") {
      start.setUTCMonth(0, 1);
      label = "This Year";
    }

    return { startMs: start.getTime(), endMs: todayUtc, label };
  }, [datePreset, customStartDate, customEndDate, filterOptions.allDateSpanLabel]);

  const hasActiveFilters =
    selectedCompanies.length > 0 ||
    datePreset !== "all" ||
    customStartDate !== "" ||
    customEndDate !== "" ||
    selectedIndustries.length > 0 ||
    selectedRoles.length > 0 ||
    selectedLocations.length > 0;

  const handleResetFilters = () => {
    setSelectedCompanies([]);
    setDatePreset("all");
    setCustomStartDate("");
    setCustomEndDate("");
    setSelectedIndustries([]);
    setSelectedRoles([]);
    setSelectedLocations([]);
  };

  // Apply filter updates dispatched by the CRUD Agent
  useEffect(() => {
    const pending = dashboardConfig.pendingFilters;
    if (!pending) return;
    if (loading) return;

    if (pending.reset) {
      handleResetFilters();
    } else {
      if (Array.isArray(pending.companies)) {
        const matchedValues = filterOptions.companyOptions
          .filter((opt) =>
            pending.companies!.some(
              (needle) =>
                opt.label.toLowerCase().includes(needle.toLowerCase()) ||
                opt.value.toLowerCase() === needle.toLowerCase()
            )
          )
          .map((opt) => opt.value);
        setSelectedCompanies(matchedValues);
      }
      if (Array.isArray(pending.industries)) {
        const matched = filterOptions.industryOptions
          .filter((opt) =>
            pending.industries!.some((needle) =>
              opt.label.toLowerCase().includes(needle.toLowerCase())
            )
          )
          .map((opt) => opt.value);
        setSelectedIndustries(matched);
      }
      if (Array.isArray(pending.roles)) {
        const matched = filterOptions.roleOptions
          .filter((opt) =>
            pending.roles!.some((needle) =>
              opt.label.toLowerCase().includes(needle.toLowerCase())
            )
          )
          .map((opt) => opt.value);
        setSelectedRoles(matched);
      }
      if (Array.isArray(pending.locations)) {
        const matched = filterOptions.locationOptions
          .filter((opt) =>
            pending.locations!.some((needle) =>
              opt.label.toLowerCase().includes(needle.toLowerCase())
            )
          )
          .map((opt) => opt.value);
        setSelectedLocations(matched);
      }
      if (pending.datePreset) {
        setDatePreset(pending.datePreset);
      }
      if (typeof pending.customStartDate === "string") {
        setCustomStartDate(pending.customStartDate);
      }
      if (typeof pending.customEndDate === "string") {
        setCustomEndDate(pending.customEndDate);
      }
    }

    if (currentUserId) {
      const cleared: DashboardCustomizationConfig = {
        ...dashboardConfig,
        pendingFilters: null,
      };
      setDashboardConfig(cleared);
      saveDashboardConfig(currentUserId, cleared);
    }
  }, [dashboardConfig, loading, filterOptions, currentUserId]);

  const isVisible = (elementId: string) => !dashboardConfig.hiddenElements.includes(elementId);
  const getTitle = (elementId: string, fallback: string) =>
    dashboardConfig.titleOverrides[elementId]?.title || fallback;
  const getSubtitle = (elementId: string, fallback: string) =>
    dashboardConfig.titleOverrides[elementId]?.subtitle || fallback;
  const getChartColor = (elementId: string, fallback: string) =>
    dashboardConfig.chartColors[elementId] || fallback;
  const getChartType = (elementId: string, fallback: "bar" | "area" | "line") =>
    dashboardConfig.chartTypes[elementId] || fallback;

  // Filtered applications (instant client-side recomputation)
  const filteredApplications = useMemo(() => {
    return allApplications.filter((app) => {
      if (selectedCompanies.length > 0 && !selectedCompanies.includes(getCompanyKey(app))) {
        return false;
      }
      if (selectedIndustries.length > 0 && !selectedIndustries.includes(getIndustry(app))) {
        return false;
      }
      if (selectedRoles.length > 0 && !selectedRoles.includes(getRole(app))) {
        return false;
      }
      if (selectedLocations.length > 0 && !selectedLocations.includes(getLocation(app))) {
        return false;
      }
      if (activeDateRange.startMs !== null || activeDateRange.endMs !== null) {
        const dateKey = normalizeDateKey(app.applied_date);
        if (!dateKey) return false;
        const appMs = toUtcMidnightMs(dateKey);
        if (activeDateRange.startMs !== null && appMs < activeDateRange.startMs) return false;
        if (activeDateRange.endMs !== null && appMs > activeDateRange.endMs) return false;
      }
      return true;
    });
  }, [
    allApplications,
    selectedCompanies,
    selectedIndustries,
    selectedRoles,
    selectedLocations,
    activeDateRange,
  ]);

  // Derive all KPI metrics and chart datasets from filteredApplications
  const computed = useMemo(() => {
    const totalApplications = filteredApplications.length;
    const statusCounts: Record<string, number> = {};
    const statusCompanies: Record<string, string[]> = {};
    const statusApplications: Record<string, ApplicationRecord[]> = {};
    const companyCounts: Record<string, number> = {};
    const companyDetails: Record<string, any> = {};

    const timelineMap = new Map<string, { month: string; sortKey: string; count: number }>();
    const industryStats = new Map<string, { total_apps: number; responses: number; interviews: number; offers: number }>();
    const sizeStats = new Map<string, { total_apps: number; interviews: number; offers: number }>();
    const dayStats = DAY_NAMES.map((day, idx) => ({
      day_of_week: day,
      shortDay: SHORT_DAYS[idx],
      day_num: idx + 1,
      applications: 0,
      responses: 0,
      interviews: 0,
      offers: 0,
    }));

    const atsBuckets: Record<
      string,
      { sort: number; shortLabel: string; total: number; interviews: number; offers: number }
    > = {
      "80-100 (Excellent)": { sort: 1, shortLabel: "80-100", total: 0, interviews: 0, offers: 0 },
      "60-79 (Good)": { sort: 2, shortLabel: "60-79", total: 0, interviews: 0, offers: 0 },
      "40-59 (Average)": { sort: 3, shortLabel: "40-59", total: 0, interviews: 0, offers: 0 },
      "20-39 (Below Average)": { sort: 4, shortLabel: "20-39", total: 0, interviews: 0, offers: 0 },
      "0-19 (Poor)": { sort: 5, shortLabel: "0-19", total: 0, interviews: 0, offers: 0 },
    };

    let progressed = 0;
    let shortlisted = 0;
    let interviewed = 0;
    let selected = 0;
    let offers = 0;

    filteredApplications.forEach((app) => {
      const status = app.current_status || "Unknown";
      const companyName = getCompanyName(app);
      const industry = getIndustry(app) || "Not Specified";
      const companySize = getCompanySize(app);

      // Status counts & lookups
      statusCounts[status] = (statusCounts[status] || 0) + 1;
      if (!statusCompanies[status]) statusCompanies[status] = [];
      if (!statusApplications[status]) statusApplications[status] = [];
      if (!statusCompanies[status].includes(companyName)) {
        statusCompanies[status].push(companyName);
      }
      statusApplications[status].push(app);

      // Company counts & details
      companyCounts[companyName] = (companyCounts[companyName] || 0) + 1;
      if (!companyDetails[companyName]) {
        companyDetails[companyName] = {
          name: companyName,
          industry: app.companies?.industry || app.industry || "N/A",
          company_size: app.companies?.company_size || app.company_size || "N/A",
          hr_name: app.companies?.hr_name || app.hr_name || "N/A",
          hr_phone: app.companies?.hr_phone || app.hr_phone || "N/A",
          applications: [],
        };
      }
      companyDetails[companyName].applications.push(app);

      // Conversion stages (matches backend/services/analytics_service.py)
      const isProgressed = PROGRESSED_STATUSES.includes(status);
      const isShortlisted = SHORTLISTED_STATUSES.includes(status);
      const isInterviewed = INTERVIEWED_STATUSES.includes(status);
      const isSelected = SELECTED_STATUSES.includes(status);
      const isOffer = status === "Offer Released";

      if (isProgressed) progressed += 1;
      if (isShortlisted) shortlisted += 1;
      if (isInterviewed) interviewed += 1;
      if (isSelected) selected += 1;
      if (isOffer) offers += 1;

      // Timeline & day of week
      const dateKey = normalizeDateKey(app.applied_date);
      if (dateKey) {
        const sortKey = dateKey.slice(0, 7);
        const existing = timelineMap.get(sortKey);
        if (existing) {
          existing.count += 1;
        } else {
          timelineMap.set(sortKey, { month: formatMonthYear(dateKey), sortKey, count: 1 });
        }

        const [y, m, d] = dateKey.split("-").map(Number);
        const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
        const jsDay = dt.getUTCDay(); // 0=Sun..6=Sat
        const monIndex = jsDay === 0 ? 6 : jsDay - 1;
        dayStats[monIndex].applications += 1;
        if (isProgressed) dayStats[monIndex].responses += 1;
        if (isInterviewed) dayStats[monIndex].interviews += 1;
        if (isOffer) dayStats[monIndex].offers += 1;
      }

      // Industry stats
      const indEntry = industryStats.get(industry) || {
        total_apps: 0,
        responses: 0,
        interviews: 0,
        offers: 0,
      };
      indEntry.total_apps += 1;
      if (isProgressed) indEntry.responses += 1;
      if (isInterviewed) indEntry.interviews += 1;
      if (isOffer) indEntry.offers += 1;
      industryStats.set(industry, indEntry);

      // Company size stats
      const sizeEntry = sizeStats.get(companySize) || {
        total_apps: 0,
        interviews: 0,
        offers: 0,
      };
      sizeEntry.total_apps += 1;
      if (isInterviewed) sizeEntry.interviews += 1;
      if (isOffer) sizeEntry.offers += 1;
      sizeStats.set(companySize, sizeEntry);

      // ATS score correlation
      if (app.ats_score !== null && app.ats_score !== undefined && app.ats_score !== "") {
        const numericScore =
          typeof app.ats_score === "string"
            ? parseFloat(app.ats_score.replace("%", "").trim())
            : Number(app.ats_score);
        if (!Number.isNaN(numericScore)) {
          let bucket = "0-19 (Poor)";
          if (numericScore >= 80) bucket = "80-100 (Excellent)";
          else if (numericScore >= 60) bucket = "60-79 (Good)";
          else if (numericScore >= 40) bucket = "40-59 (Average)";
          else if (numericScore >= 20) bucket = "20-39 (Below Average)";
          atsBuckets[bucket].total += 1;
          if (isInterviewed) atsBuckets[bucket].interviews += 1;
          if (isOffer) atsBuckets[bucket].offers += 1;
        }
      }
    });

    const round1 = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 1000) / 10 : 0);

    const funnelStatuses = [
      "HR Screening Done",
      "Shortlisted",
      "Interview Scheduled",
      "Interview Rescheduled",
      "Selected",
      "Offer Released",
      "Rejected",
    ];
    if ((statusCounts["Ghosted"] || 0) > 0) {
      funnelStatuses.push("Ghosted");
    }

    const funnelData = funnelStatuses.map((status) => {
      const count = statusCounts[status] || 0;
      const pct = round1(count, totalApplications);
      return {
        name: status,
        count,
        pct,
        displayLabel: `${count} (${pct}%)`,
      };
    });

    const timelineData = Array.from(timelineMap.values()).sort((a, b) =>
      a.sortKey.localeCompare(b.sortKey)
    );

    const pieData = Object.entries(statusCounts)
      .filter(([, value]) => value > 0)
      .map(([name, value]) => ({
        name,
        shortName: SHORT_STATUS_LABELS[name] || name,
        value,
        pct: round1(value, totalApplications),
        companies: statusCompanies[name] || [],
        applications: statusApplications[name] || [],
      }));

    const conversionRates = {
      applied: totalApplications,
      progressed,
      shortlisted,
      interviewed,
      selected,
      offers,
      response_rate: round1(progressed, totalApplications),
      shortlist_rate: round1(shortlisted, totalApplications),
      interview_rate: round1(interviewed, totalApplications),
      selection_rate: round1(selected, interviewed),
      offer_rate: round1(offers, interviewed),
      overall_success_rate: round1(offers, totalApplications),
    };

    const byIndustry = Array.from(industryStats.entries())
      .map(([industry, stats]) => ({
        industry,
        total_apps: stats.total_apps,
        responses: stats.responses,
        interviews: stats.interviews,
        offers: stats.offers,
        response_rate: round1(stats.responses, stats.total_apps),
        interview_rate: round1(stats.interviews, stats.total_apps),
        offer_rate: round1(stats.offers, stats.total_apps),
      }))
      .sort((a, b) => b.offer_rate - a.offer_rate || b.total_apps - a.total_apps)
      .slice(0, 6);

    const byDayOfWeek = dayStats.map((d) => ({
      ...d,
      response_rate: round1(d.responses, d.applications),
      interview_rate: round1(d.interviews, d.applications),
      offer_rate: round1(d.offers, d.applications),
    }));

    const byCompanySize = Array.from(sizeStats.entries())
      .map(([company_size, stats]) => ({
        company_size,
        shortLabel: company_size.replace(/\s*\([^)]*\)/g, ""),
        total_apps: stats.total_apps,
        interviews: stats.interviews,
        offers: stats.offers,
        interview_rate: round1(stats.interviews, stats.total_apps),
        offer_rate: round1(stats.offers, stats.total_apps),
      }))
      .sort(
        (a, b) =>
          (SIZE_SORT_ORDER[a.company_size] ?? 50) - (SIZE_SORT_ORDER[b.company_size] ?? 50)
      );

    const atsCorrelation = Object.entries(atsBuckets)
      .filter(([, stats]) => stats.total > 0)
      .sort(([, a], [, b]) => a.sort - b.sort)
      .map(([score_range, stats]) => ({
        score_range,
        shortLabel: stats.shortLabel,
        total_apps: stats.total,
        interviews: stats.interviews,
        offers: stats.offers,
        interview_rate: round1(stats.interviews, stats.total),
        offer_rate: round1(stats.offers, stats.total),
      }));

    return {
      totalApplications,
      statusCounts,
      statusCompanies,
      statusApplications,
      companyCounts,
      companyDetails,
      funnelData,
      timelineData,
      pieData,
      conversionRates,
      byIndustry,
      byDayOfWeek,
      byCompanySize,
      atsCorrelation,
    };
  }, [filteredApplications]);

  const promptEnableEmailAlerts = () => {
    setDigestDialogOpen(false);
    toast.info(
      "Email alerts are turned off in Account Settings. Please turn them on to configure Scheduled Email Digest."
    );
    window.setTimeout(() => {
      requestAccountSettingsForEmailAlerts();
    }, 0);
  };

  const handleSaveDigestPreference = async () => {
    if (!isEmailAlertsEnabled) {
      promptEnableEmailAlerts();
      return;
    }
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        toast.error("You must be logged in");
        return;
      }

      const ccParsed = parseRecipientEmails(ccEmailsInput);
      const bccParsed = parseRecipientEmails(bccEmailsInput);
      if (ccParsed.invalid.length > 0) {
        toast.error(`Invalid CC email(s): ${ccParsed.invalid.join(", ")}`);
        return;
      }
      if (bccParsed.invalid.length > 0) {
        toast.error(`Invalid BCC email(s): ${bccParsed.invalid.join(", ")}`);
        return;
      }

      const uniqueTimes24h = Array.from(new Set(scheduledTimes.map(slotTo24h))).sort();
      const primaryTime24h = uniqueTimes24h[0] || "06:00:00";

      const basePayload = {
        user_id: user.id,
        frequency: selectedFrequency,
        scheduled_time: primaryTime24h,
        timezone: selectedTimezone,
        is_active: true,
      };

      const { error } = await supabase.from("email_digest_preferences" as any).upsert(
        {
          ...basePayload,
          scheduled_times: uniqueTimes24h,
          cc_emails: ccParsed.valid,
          bcc_emails: bccParsed.valid,
        },
        {
          onConflict: "user_id",
        }
      );

      if (error) {
        const msg = String(error.message || "").toLowerCase();
        if (
          msg.includes("cc_emails") ||
          msg.includes("bcc_emails") ||
          msg.includes("scheduled_times")
        ) {
          const { error: fallbackError } = await supabase
            .from("email_digest_preferences" as any)
            .upsert(basePayload, { onConflict: "user_id" });
          if (fallbackError) throw fallbackError;
          toast.warning(
            "Schedule saved, but run supabase/migrations/20261224_add_cc_bcc_to_email_digest.sql to persist multiple times & CC/BCC."
          );
          setDigestDialogOpen(false);
          return;
        }
        throw error;
      }

      const displayTimes = scheduledTimes.map(formatSlotDisplay).join(", ");
      const tzObj = timezoneOptions.find((t) => t.value === selectedTimezone);
      toast.success(
        `Email digest scheduled for ${displayTimes} (${tzObj?.offsetLabel || selectedTimezone})!`
      );
      setDigestDialogOpen(false);
    } catch (error: any) {
      toast.error("Failed to save preference");
      console.error(error);
    }
  };

  const handleSendTestEmail = async () => {
    if (!isEmailAlertsEnabled) {
      promptEnableEmailAlerts();
      return;
    }
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        toast.error("You must be logged in");
        return;
      }

      const ccParsed = parseRecipientEmails(ccEmailsInput);
      const bccParsed = parseRecipientEmails(bccEmailsInput);
      if (ccParsed.invalid.length > 0) {
        toast.error(`Invalid CC email(s): ${ccParsed.invalid.join(", ")}`);
        return;
      }
      if (bccParsed.invalid.length > 0) {
        toast.error(`Invalid BCC email(s): ${bccParsed.invalid.join(", ")}`);
        return;
      }

      toast.success("Sending test email with dashboard data...");
      setDigestDialogOpen(false);
      await sendDigestEmail(ccParsed.valid, bccParsed.valid);
    } catch (error: any) {
      toast.error("Failed to send email");
      console.error(error);
      setDigestDialogOpen(true);
    }
  };

  const sendDigestEmail = async (ccEmails: string[] = [], bccEmails: string[] = []) => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const dashboardStats = {
        totalApplications: computed.totalApplications,
        statusCounts: computed.statusCounts,
        companyCounts: computed.companyCounts,
        companyDetails: computed.companyDetails,
        funnelData: computed.funnelData,
        timelineData: computed.timelineData.slice(-6),
      };

      const { data: recentApps } = await supabase
        .from("applications")
        .select(`
          id,
          job_title,
          current_status,
          applied_date,
          name,
          companies (name)
        `)
        .order("applied_date", { ascending: false })
        .limit(10);

      const response = await fetch(`${API_BASE_URL}/send-digest-email`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          userId: user.id,
          email: user.email,
          frequency: selectedFrequency,
          dashboardStats,
          recentApplications: recentApps || [],
          ccEmails,
          bccEmails,
        }),
      });

      if (!response.ok) {
        throw new Error("Failed to send email");
      }

      const result = await response.json();
      if (result?.skipped) {
        toast.info("Email alerts are turned off in Account Settings. Turn them on to receive emails.");
      } else {
        toast.success("Test email sent! Check your inbox.");
      }
    } catch (error: any) {
      console.error("Error sending digest email:", error);
      toast.error("Failed to send email. Please try again.");
      setDigestDialogOpen(true);
    }
  };

  const mapAppsToCompanies = (apps: ApplicationRecord[] = []) =>
    apps.map((app) => ({
      name: getCompanyName(app),
      industry: app.companies?.industry || app.industry || undefined,
      company_size: app.companies?.company_size || app.company_size || undefined,
      hr_name: app.companies?.hr_name || app.hr_name || undefined,
      hr_phone: app.companies?.hr_phone || app.hr_phone || undefined,
    }));

  const hrCount = computed.statusCounts["HR Screening Done"] || 0;
  const shortlistedCount = computed.statusCounts["Shortlisted"] || 0;
  const scheduledCount = computed.statusCounts["Interview Scheduled"] || 0;
  const rescheduledCount = computed.statusCounts["Interview Rescheduled"] || 0;
  const selectedCount = computed.statusCounts["Selected"] || 0;
  const offerCount = computed.statusCounts["Offer Released"] || 0;
  const rejectedCount = computed.statusCounts["Rejected"] || 0;
  const cr = computed.conversionRates;

  const progressedDetail = `HR Screening Done (${hrCount}) + Shortlisted (${shortlistedCount}) + Interview Scheduled (${scheduledCount}) + Interview Rescheduled (${rescheduledCount}) + Selected (${selectedCount}) + Offer Released (${offerCount}) = ${cr.progressed}`;
  const shortlistedDetail = `Shortlisted (${shortlistedCount}) + Interview Scheduled (${scheduledCount}) + Interview Rescheduled (${rescheduledCount}) + Selected (${selectedCount}) + Offer Released (${offerCount}) = ${cr.shortlisted}`;
  const interviewedDetail = `Interview Scheduled (${scheduledCount}) + Interview Rescheduled (${rescheduledCount}) + Selected (${selectedCount}) + Offer Released (${offerCount}) = ${cr.interviewed}`;
  const selectedDetail = `Selected (${selectedCount}) + Offer Released (${offerCount}) = ${cr.selected}`;

  const conversionItems = [
    {
      metricKey: "conv_response_rate",
      title: "Response Rate",
      rate: cr.response_rate,
      num: cr.progressed,
      den: cr.applied,
      icon: Mail,
      bgClass: "bg-gradient-to-br from-blue-50/90 to-sky-50/60",
      iconWrapClass: "bg-blue-100/80 text-blue-600",
      labelClass: "text-blue-700",
      valueClass: "text-blue-700",
      formulaHint: `(Progressed / Applied) × 100 = (${cr.progressed} / ${cr.applied}) × 100 = ${cr.response_rate}%`,
      numeratorLabel: "Progressed (HR Screen+)",
      denominatorLabel: "Total Applied",
      numeratorBreakdown: progressedDetail,
      denominatorBreakdown: `All filtered applications = ${cr.applied}`,
    },
    {
      metricKey: "conv_shortlist_rate",
      title: "Shortlist Rate",
      rate: cr.shortlist_rate,
      num: cr.shortlisted,
      den: cr.applied,
      icon: Users,
      bgClass: "bg-gradient-to-br from-purple-50/90 to-fuchsia-50/60",
      iconWrapClass: "bg-purple-100/80 text-purple-600",
      labelClass: "text-purple-700",
      valueClass: "text-purple-700",
      formulaHint: `(Shortlisted / Applied) × 100 = (${cr.shortlisted} / ${cr.applied}) × 100 = ${cr.shortlist_rate}%`,
      numeratorLabel: "Shortlisted+",
      denominatorLabel: "Total Applied",
      numeratorBreakdown: shortlistedDetail,
      denominatorBreakdown: `All filtered applications = ${cr.applied}`,
    },
    {
      metricKey: "conv_interview_rate",
      title: "Interview Rate",
      rate: cr.interview_rate,
      num: cr.interviewed,
      den: cr.applied,
      icon: Calendar,
      bgClass: "bg-gradient-to-br from-indigo-50/90 to-blue-50/60",
      iconWrapClass: "bg-indigo-100/80 text-indigo-600",
      labelClass: "text-indigo-700",
      valueClass: "text-indigo-700",
      formulaHint: `(Interviewed / Applied) × 100 = (${cr.interviewed} / ${cr.applied}) × 100 = ${cr.interview_rate}%`,
      numeratorLabel: "Interviewed+",
      denominatorLabel: "Total Applied",
      numeratorBreakdown: interviewedDetail,
      denominatorBreakdown: `All filtered applications = ${cr.applied}`,
    },
    {
      metricKey: "conv_selection_rate",
      title: "Selection Rate",
      rate: cr.selection_rate,
      num: cr.selected,
      den: cr.interviewed,
      icon: CheckCircle2,
      bgClass: "bg-gradient-to-br from-green-50/90 to-emerald-50/60",
      iconWrapClass: "bg-green-100/80 text-green-600",
      labelClass: "text-green-700",
      valueClass: "text-green-700",
      formulaHint: `(Selected / Interviewed) × 100 = (${cr.selected} / ${cr.interviewed}) × 100 = ${cr.selection_rate}%`,
      numeratorLabel: "Selected+",
      denominatorLabel: "Interviewed+",
      numeratorBreakdown: selectedDetail,
      denominatorBreakdown: interviewedDetail,
    },
    {
      metricKey: "conv_offer_rate",
      title: "Offer Rate",
      rate: cr.offer_rate,
      num: cr.offers,
      den: cr.interviewed,
      icon: Gift,
      bgClass: "bg-gradient-to-br from-emerald-50/90 to-teal-50/60",
      iconWrapClass: "bg-emerald-100/80 text-emerald-600",
      labelClass: "text-emerald-700",
      valueClass: "text-emerald-700",
      formulaHint: `(Offers / Interviewed) × 100 = (${cr.offers} / ${cr.interviewed}) × 100 = ${cr.offer_rate}%`,
      numeratorLabel: "Offers Released",
      denominatorLabel: "Interviewed+",
      numeratorBreakdown: `Offer Released = ${cr.offers}`,
      denominatorBreakdown: interviewedDetail,
    },
    {
      metricKey: "conv_overall_success",
      title: "Overall Success",
      rate: cr.overall_success_rate,
      num: cr.offers,
      den: cr.applied,
      icon: Trophy,
      bgClass: "bg-gradient-to-br from-amber-50/95 to-yellow-50/70",
      iconWrapClass: "bg-amber-100/80 text-amber-600",
      labelClass: "text-amber-700",
      valueClass: "text-amber-700",
      formulaHint: `(Offers / Applied) × 100 = (${cr.offers} / ${cr.applied}) × 100 = ${cr.overall_success_rate}%`,
      numeratorLabel: "Offers Released",
      denominatorLabel: "Total Applied",
      numeratorBreakdown: `Offer Released = ${cr.offers}`,
      denominatorBreakdown: `All filtered applications = ${cr.applied}`,
    },
  ];

  const getStagePct = (count: number) =>
    computed.totalApplications ? Math.round((count / computed.totalApplications) * 1000) / 10 : 0;

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-br from-slate-50 via-white to-blue-50/70 relative overflow-x-hidden">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_20%_15%,rgba(59,130,246,0.07),transparent_45%),radial-gradient(circle_at_85%_85%,rgba(147,51,234,0.07),transparent_45%)]" />
      <div className="relative flex-1 flex flex-col min-h-0" id="dashboard-content">
        <Header />
        <div className="container mx-auto px-3 sm:px-4 py-2.5 max-w-[1680px] flex-1 flex flex-col min-h-0 gap-2">
          {/* Primary Actions Row */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              onClick={() => navigate("/applications")}
              className="h-9 px-4 text-xs font-semibold bg-gradient-to-r from-blue-600 to-purple-600 text-white rounded-lg shadow-sm hover:from-blue-700 hover:to-purple-700"
            >
              <Eye className="h-3.5 w-3.5 mr-1.5" />
              View Data
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!isEmailAlertsEnabled) {
                  promptEnableEmailAlerts();
                  return;
                }
                setDigestDialogOpen(true);
              }}
              className="h-9 px-4 text-xs font-semibold bg-white/95 border-purple-200 text-purple-700 hover:bg-purple-50 rounded-lg shadow-sm"
            >
              <Mail className="h-3.5 w-3.5 mr-1.5" />
              Scheduled Email Digest
            </Button>

            <Dialog
              open={digestDialogOpen}
              onOpenChange={(open) => {
                if (open && !isEmailAlertsEnabled) {
                  promptEnableEmailAlerts();
                  return;
                }
                setDigestDialogOpen(open);
              }}
            >
              <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto" aria-describedby="digest-description">
                <DialogHeader>
                  <DialogTitle className="text-xl font-bold text-purple-700">Schedule Email Digest</DialogTitle>
                </DialogHeader>
                <div className="space-y-4 py-4" id="digest-description">
                  <div>
                    <Label className="text-sm font-semibold text-gray-700 mb-2 block">Select Frequency</Label>
                    <RadioGroup value={selectedFrequency} onValueChange={setSelectedFrequency}>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value="daily" id="daily" />
                          <Label htmlFor="daily" className="cursor-pointer">Daily</Label>
                        </div>
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value="weekly" id="weekly" />
                          <Label htmlFor="weekly" className="cursor-pointer">Weekly</Label>
                        </div>
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value="bi-weekly" id="bi-weekly" />
                          <Label htmlFor="bi-weekly" className="cursor-pointer">Bi-Weekly</Label>
                        </div>
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value="monthly" id="monthly" />
                          <Label htmlFor="monthly" className="cursor-pointer">Monthly</Label>
                        </div>
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value="quarterly" id="quarterly" />
                          <Label htmlFor="quarterly" className="cursor-pointer">Quarterly</Label>
                        </div>
                      </div>
                    </RadioGroup>
                  </div>

                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <Label className="text-sm font-semibold text-gray-700 flex items-center gap-1.5">
                        <Globe className="h-3.5 w-3.5 text-purple-600" />
                        Time zone
                      </Label>
                      <Button
                        type="button"
                        variant="outline"
                        role="combobox"
                        aria-expanded={timezoneOpen}
                        onClick={() => {
                          setTimezoneOpen((prev) => !prev);
                          setTimezoneSearch("");
                        }}
                        className="w-full justify-between text-xs font-normal h-9 px-3"
                      >
                        <span className="truncate">
                          {timezoneOptions.find((t) => t.value === selectedTimezone)?.label ||
                            selectedTimezone}
                        </span>
                        <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-60" />
                      </Button>
                      {timezoneOpen && (
                        <div className="mt-1.5 rounded-lg border border-border bg-popover text-popover-foreground shadow-lg overflow-hidden">
                          <div className="p-2 border-b border-border">
                            <Input
                              autoFocus
                              value={timezoneSearch}
                              onChange={(e) => setTimezoneSearch(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Escape") {
                                  e.stopPropagation();
                                  setTimezoneOpen(false);
                                }
                              }}
                              placeholder="Search time zone (e.g., IST, UTC, New York)..."
                              className="h-8 text-xs"
                            />
                          </div>
                          <div
                            className="max-h-56 overflow-y-auto overscroll-contain p-1"
                            onWheel={(e) => e.stopPropagation()}
                          >
                            {filteredTimezoneOptions.length === 0 ? (
                              <p className="py-4 text-center text-xs text-muted-foreground">
                                No time zone found.
                              </p>
                            ) : (
                              filteredTimezoneOptions.map((tz) => (
                                <button
                                  key={tz.value}
                                  type="button"
                                  onClick={() => {
                                    setSelectedTimezone(tz.value);
                                    setTimezoneOpen(false);
                                    setTimezoneSearch("");
                                  }}
                                  className={`w-full flex items-center rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent hover:text-accent-foreground ${
                                    selectedTimezone === tz.value
                                      ? "bg-accent/70 font-medium"
                                      : ""
                                  }`}
                                >
                                  <Check
                                    className={`mr-2 h-3.5 w-3.5 shrink-0 ${
                                      selectedTimezone === tz.value
                                        ? "opacity-100 text-purple-600"
                                        : "opacity-0"
                                    }`}
                                  />
                                  <span className="truncate">{tz.label}</span>
                                </button>
                              ))
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <Label className="text-sm font-semibold text-gray-700 flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-purple-600" />
                        Time
                        <span className="text-xs font-normal text-muted-foreground">
                          ({scheduledTimes.length}/{MAX_DIGEST_TIMES})
                        </span>
                      </Label>
                      <div className="space-y-2">
                        {scheduledTimes.map((slot) => (
                          <div key={slot.id} className="flex items-center gap-2">
                            <Select
                              value={slot.hour}
                              onValueChange={(val) => handleUpdateTimeSlot(slot.id, "hour", val)}
                            >
                              <SelectTrigger className="w-20 h-9">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {Array.from({ length: 12 }, (_, i) => i + 1).map((hour) => (
                                  <SelectItem key={hour} value={hour.toString()}>
                                    {hour}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <span className="text-lg font-bold">:</span>
                            <Select
                              value={slot.minute}
                              onValueChange={(val) => handleUpdateTimeSlot(slot.id, "minute", val)}
                            >
                              <SelectTrigger className="w-20 h-9">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {Array.from({ length: 60 }, (_, i) => i).map((minute) => (
                                  <SelectItem key={minute} value={minute.toString().padStart(2, "0")}>
                                    {minute.toString().padStart(2, "0")}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <Select
                              value={slot.period}
                              onValueChange={(val) => handleUpdateTimeSlot(slot.id, "period", val)}
                            >
                              <SelectTrigger className="w-20 h-9">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="AM">AM</SelectItem>
                                <SelectItem value="PM">PM</SelectItem>
                              </SelectContent>
                            </Select>
                            {scheduledTimes.length > 1 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => handleRemoveTimeSlot(slot.id)}
                                className="h-9 w-9 text-muted-foreground hover:text-destructive shrink-0"
                                aria-label={`Remove ${formatSlotDisplay(slot)}`}
                              >
                                <X className="h-4 w-4" />
                              </Button>
                            )}
                          </div>
                        ))}
                      </div>

                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={handleAddTimeSlot}
                        disabled={scheduledTimes.length >= MAX_DIGEST_TIMES}
                        className="h-8 px-2 text-xs font-medium text-blue-600 hover:text-blue-700 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/40"
                      >
                        <Plus className="h-3.5 w-3.5 mr-1" />
                        Add another time
                      </Button>

                      <p className="text-xs text-muted-foreground">
                        Emails will be sent at{" "}
                        <strong className="font-medium text-foreground">
                          {scheduledTimes.map(formatSlotDisplay).join(", ")}
                        </strong>{" "}
                        ({timezoneOptions.find((t) => t.value === selectedTimezone)?.offsetLabel || ""}{" "}
                        {selectedTimezone})
                      </p>
                    </div>
                  </div>

                  <div className="space-y-3 pt-2 border-t border-border/60">
                    <p className="text-xs text-muted-foreground">
                      Your account email receives the digest by default. Add optional CC or BCC recipients below (separate multiple emails with commas).
                    </p>
                    <div className="space-y-1.5">
                      <Label htmlFor="digest-cc" className="text-xs font-semibold text-gray-700">
                        CC <span className="font-normal text-muted-foreground">(optional · multiple allowed)</span>
                      </Label>
                      <Input
                        id="digest-cc"
                        value={ccEmailsInput}
                        onChange={(e) => setCcEmailsInput(e.target.value)}
                        placeholder="mentor@example.com, friend@example.com"
                        className="h-9 text-xs"
                      />
                      {(() => {
                        const parsed = parseRecipientEmails(ccEmailsInput);
                        return parsed.valid.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {parsed.valid.map((addr) => (
                              <span
                                key={addr}
                                className="inline-flex items-center gap-1 rounded-full bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 px-2 py-0.5 text-[11px] font-medium text-blue-700 dark:text-blue-200"
                              >
                                {addr}
                                <button
                                  type="button"
                                  onClick={() => setCcEmailsInput(removeRecipientEmail(ccEmailsInput, addr))}
                                  className="hover:text-red-500 leading-none"
                                  aria-label={`Remove ${addr} from CC`}
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        ) : null;
                      })()}
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="digest-bcc" className="text-xs font-semibold text-gray-700">
                        BCC <span className="font-normal text-muted-foreground">(optional · multiple allowed)</span>
                      </Label>
                      <Input
                        id="digest-bcc"
                        value={bccEmailsInput}
                        onChange={(e) => setBccEmailsInput(e.target.value)}
                        placeholder="archive1@example.com, archive2@example.com"
                        className="h-9 text-xs"
                      />
                      {(() => {
                        const parsed = parseRecipientEmails(bccEmailsInput);
                        return parsed.valid.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {parsed.valid.map((addr) => (
                              <span
                                key={addr}
                                className="inline-flex items-center gap-1 rounded-full bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 px-2 py-0.5 text-[11px] font-medium text-purple-700 dark:text-purple-200"
                              >
                                {addr}
                                <button
                                  type="button"
                                  onClick={() => setBccEmailsInput(removeRecipientEmail(bccEmailsInput, addr))}
                                  className="hover:text-red-500 leading-none"
                                  aria-label={`Remove ${addr} from BCC`}
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        ) : null;
                      })()}
                    </div>
                  </div>
                </div>
                <DialogFooter className="flex gap-2">
                  <Button variant="outline" onClick={() => setDigestDialogOpen(false)}>
                    Cancel
                  </Button>
                  <Button
                    variant="outline"
                    onClick={handleSendTestEmail}
                    disabled={!selectedFrequency}
                    className="border-blue-300 text-blue-700 hover:bg-blue-50"
                  >
                    Send Test Mail
                  </Button>
                  <Button
                    onClick={handleSaveDigestPreference}
                    disabled={!selectedFrequency}
                    className="bg-gradient-to-r from-purple-600 to-blue-600 text-white"
                  >
                    Submit
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>

          {/* Row 3: Unified Multi-Select Filter Bar */}
          <div className="bg-white/90 backdrop-blur-md border border-gray-200/80 rounded-xl px-2.5 py-1.5 shadow-sm flex flex-wrap items-center gap-2 shrink-0">
            {/* Date Range Filter */}
            <Popover open={datePopoverOpen} onOpenChange={setDatePopoverOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  className="h-8 px-2.5 text-xs font-medium bg-white border-gray-200 rounded-lg justify-between gap-2 min-w-[180px] hover:bg-slate-50"
                >
                  <span className="flex items-center gap-1.5 truncate">
                    <Calendar className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                    <span className="truncate">{activeDateRange.label}</span>
                  </span>
                  <ChevronsUpDown className="h-3.5 w-3.5 text-gray-400 shrink-0" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[270px] p-3" align="start">
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-gray-700">Date Range</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {[
                      { id: "all", label: "All Dates" },
                      { id: "30d", label: "Last 30 Days" },
                      { id: "3m", label: "Last 3 Months" },
                      { id: "6m", label: "Last 6 Months" },
                      { id: "12m", label: "Last 12 Months" },
                      { id: "ytd", label: "This Year" },
                    ].map((preset) => (
                      <Button
                        key={preset.id}
                        type="button"
                        size="sm"
                        variant={datePreset === preset.id ? "default" : "outline"}
                        className={`h-7 text-[11px] px-2 ${
                          datePreset === preset.id
                            ? "bg-gradient-to-r from-blue-600 to-purple-600 text-white"
                            : ""
                        }`}
                        onClick={() => {
                          setDatePreset(preset.id as DatePreset);
                          if (preset.id !== "custom") {
                            setCustomStartDate("");
                            setCustomEndDate("");
                            setDatePopoverOpen(false);
                          }
                        }}
                      >
                        {preset.label}
                      </Button>
                    ))}
                  </div>
                  <div className="border-t border-gray-100 pt-2 space-y-2">
                    <p className="text-[11px] font-medium text-gray-500">Custom Range</p>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-gray-500 block mb-0.5">From</label>
                        <input
                          type="date"
                          value={customStartDate}
                          onChange={(e) => {
                            setCustomStartDate(e.target.value);
                            setDatePreset("custom");
                          }}
                          className="w-full h-7 text-[11px] px-1.5 rounded border border-gray-200 bg-white focus:outline-none focus:ring-1 focus:ring-purple-400"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-gray-500 block mb-0.5">To</label>
                        <input
                          type="date"
                          value={customEndDate}
                          onChange={(e) => {
                            setCustomEndDate(e.target.value);
                            setDatePreset("custom");
                          }}
                          className="w-full h-7 text-[11px] px-1.5 rounded border border-gray-200 bg-white focus:outline-none focus:ring-1 focus:ring-purple-400"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </PopoverContent>
            </Popover>

            {/* Company Multi-Select Filter (before All Industries) */}
            <MultiSelect
              options={filterOptions.companyOptions}
              selected={selectedCompanies}
              onChange={setSelectedCompanies}
              placeholder="Filter by companies..."
              compactSummary
              icon={<Building2 className="h-3.5 w-3.5 text-indigo-600 shrink-0" />}
              summaryNoun="companies"
              className="w-[195px] h-8 bg-white border-gray-200 rounded-lg"
              popoverClassName="w-[250px]"
            />

            {/* Industry Multi-Select Filter */}
            <MultiSelect
              options={filterOptions.industryOptions}
              selected={selectedIndustries}
              onChange={setSelectedIndustries}
              placeholder="All Industries"
              compactSummary
              icon={<Layers className="h-3.5 w-3.5 text-indigo-600 shrink-0" />}
              summaryNoun="industries"
              className="w-[180px] h-8 bg-white border-gray-200 rounded-lg"
              popoverClassName="w-[250px]"
            />

            {/* Role Multi-Select Filter */}
            <MultiSelect
              options={filterOptions.roleOptions}
              selected={selectedRoles}
              onChange={setSelectedRoles}
              placeholder="All Roles"
              compactSummary
              icon={<Briefcase className="h-3.5 w-3.5 text-indigo-600 shrink-0" />}
              summaryNoun="roles"
              className="w-[180px] h-8 bg-white border-gray-200 rounded-lg"
              popoverClassName="w-[250px]"
            />

            {/* Location Multi-Select Filter */}
            <MultiSelect
              options={filterOptions.locationOptions}
              selected={selectedLocations}
              onChange={setSelectedLocations}
              placeholder="All Locations"
              compactSummary
              icon={<MapPin className="h-3.5 w-3.5 text-indigo-600 shrink-0" />}
              summaryNoun="locations"
              className="w-[180px] h-8 bg-white border-gray-200 rounded-lg"
              popoverClassName="w-[240px]"
            />

            {/* Reset Filters */}
            <Button
              variant="outline"
              onClick={handleResetFilters}
              className={`ml-auto h-8 px-3 text-xs font-semibold rounded-lg border-purple-300 text-purple-700 hover:bg-purple-50 transition-all ${
                hasActiveFilters ? "bg-purple-50 ring-1 ring-purple-300" : "bg-white"
              }`}
            >
              <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
              Reset Filters
            </Button>
          </div>

          {loading ? (
            <div className="flex-1 flex items-center justify-center py-12 text-gray-600 font-semibold text-sm">
              Loading dashboard...
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex flex-col gap-2.5">
              {/* Row 4: 8 Compact Horizontal KPI Cards */}
              {isVisible("row_kpi_cards") && (
              <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2.5 shrink-0">
                {isVisible("kpi_total_applications") && (
                <KpiCard
                  title={getTitle("kpi_total_applications", "Total Applications")}
                  value={computed.totalApplications}
                  icon={FileText}
                  iconContainerClassName="bg-blue-100/80"
                  iconClassName="text-blue-600"
                  valueClassName="text-blue-700"
                  companies={Object.values(computed.companyDetails)}
                  aiContext={{
                    metricKey: "kpi_total_applications",
                    title: "Total Applications",
                    value: computed.totalApplications,
                    formulaHint: `Total Applications = COUNT(All Applications) = ${computed.totalApplications}`,
                    context: {
                      total_applications: computed.totalApplications,
                      unique_companies: Object.keys(computed.companyCounts).length,
                    },
                  }}
                  onClick={() => {
                    const companyNames = Object.keys(computed.companyDetails);
                    navigate(`/applications?companies=${encodeURIComponent(companyNames.join(","))}`);
                  }}
                />
                )}
                {isVisible("kpi_hr_screening") && (
                <KpiCard
                  title={getTitle("kpi_hr_screening", "HR Screening Done")}
                  value={hrCount}
                  icon={Users}
                  iconContainerClassName="bg-indigo-100/80"
                  iconClassName="text-indigo-600"
                  valueClassName="text-indigo-700"
                  companies={mapAppsToCompanies(computed.statusApplications["HR Screening Done"])}
                  aiContext={{
                    metricKey: "kpi_hr_screening",
                    title: "HR Screening Done",
                    value: hrCount,
                    formulaHint: `(HR Screening Done / Total Applications) × 100 = (${hrCount} / ${computed.totalApplications}) × 100 = ${getStagePct(hrCount)}%`,
                    context: {
                      stage_count: hrCount,
                      total_applications: computed.totalApplications,
                      why_multiply_100: "Converts the ratio into a percentage (%)",
                    },
                  }}
                  onClick={() => {
                    const names = [...new Set((computed.statusApplications["HR Screening Done"] || []).map(getCompanyName))];
                    navigate(`/applications?companies=${encodeURIComponent(names.join(","))}`);
                  }}
                />
                )}
                {isVisible("kpi_shortlisted") && (
                <KpiCard
                  title={getTitle("kpi_shortlisted", "Shortlisted")}
                  value={shortlistedCount}
                  icon={UserCheck}
                  iconContainerClassName="bg-purple-100/80"
                  iconClassName="text-purple-600"
                  valueClassName="text-indigo-700"
                  companies={mapAppsToCompanies(computed.statusApplications["Shortlisted"])}
                  aiContext={{
                    metricKey: "kpi_shortlisted",
                    title: "Shortlisted",
                    value: shortlistedCount,
                    formulaHint: `(Shortlisted / Total Applications) × 100 = (${shortlistedCount} / ${computed.totalApplications}) × 100 = ${getStagePct(shortlistedCount)}%`,
                    context: {
                      stage_count: shortlistedCount,
                      total_applications: computed.totalApplications,
                      why_multiply_100: "Converts the ratio into a percentage (%)",
                    },
                  }}
                  onClick={() => {
                    const names = [...new Set((computed.statusApplications["Shortlisted"] || []).map(getCompanyName))];
                    navigate(`/applications?companies=${encodeURIComponent(names.join(","))}`);
                  }}
                />
                )}
                {isVisible("kpi_interview_scheduled") && (
                <KpiCard
                  title={getTitle("kpi_interview_scheduled", "Interviews Scheduled")}
                  value={scheduledCount}
                  icon={Calendar}
                  iconContainerClassName="bg-purple-100/80"
                  iconClassName="text-purple-600"
                  valueClassName="text-indigo-700"
                  companies={mapAppsToCompanies(computed.statusApplications["Interview Scheduled"])}
                  aiContext={{
                    metricKey: "kpi_interview_scheduled",
                    title: "Interviews Scheduled",
                    value: scheduledCount,
                    formulaHint: `(Interview Scheduled / Total Applications) × 100 = (${scheduledCount} / ${computed.totalApplications}) × 100 = ${getStagePct(scheduledCount)}%`,
                    context: {
                      stage_count: scheduledCount,
                      total_applications: computed.totalApplications,
                      why_multiply_100: "Converts the ratio into a percentage (%)",
                    },
                  }}
                  onClick={() => {
                    const names = [...new Set((computed.statusApplications["Interview Scheduled"] || []).map(getCompanyName))];
                    navigate(`/applications?companies=${encodeURIComponent(names.join(","))}`);
                  }}
                />
                )}
                {isVisible("kpi_interview_rescheduled") && (
                <KpiCard
                  title={getTitle("kpi_interview_rescheduled", "Interview Rescheduled")}
                  value={rescheduledCount}
                  icon={RotateCcw}
                  iconContainerClassName="bg-purple-100/80"
                  iconClassName="text-purple-600"
                  valueClassName="text-indigo-700"
                  companies={mapAppsToCompanies(computed.statusApplications["Interview Rescheduled"])}
                  aiContext={{
                    metricKey: "kpi_interview_rescheduled",
                    title: "Interview Rescheduled",
                    value: rescheduledCount,
                    formulaHint: `(Interview Rescheduled / Total Applications) × 100 = (${rescheduledCount} / ${computed.totalApplications}) × 100 = ${getStagePct(rescheduledCount)}%`,
                    context: {
                      stage_count: rescheduledCount,
                      total_applications: computed.totalApplications,
                      why_multiply_100: "Converts the ratio into a percentage (%)",
                    },
                  }}
                  onClick={() => {
                    const names = [...new Set((computed.statusApplications["Interview Rescheduled"] || []).map(getCompanyName))];
                    navigate(`/applications?companies=${encodeURIComponent(names.join(","))}`);
                  }}
                />
                )}
                {isVisible("kpi_selected") && (
                <KpiCard
                  title={getTitle("kpi_selected", "Selected")}
                  value={selectedCount}
                  icon={CheckCircle2}
                  cardClassName="bg-gradient-to-br from-emerald-50/90 to-green-50/70 border-green-200/70"
                  iconContainerClassName="bg-green-100/90"
                  iconClassName="text-green-600"
                  valueClassName="text-green-600"
                  companies={mapAppsToCompanies(computed.statusApplications["Selected"])}
                  aiContext={{
                    metricKey: "kpi_selected",
                    title: "Selected",
                    value: selectedCount,
                    formulaHint: `(Selected / Total Applications) × 100 = (${selectedCount} / ${computed.totalApplications}) × 100 = ${getStagePct(selectedCount)}%`,
                    context: {
                      stage_count: selectedCount,
                      total_applications: computed.totalApplications,
                      why_multiply_100: "Converts the ratio into a percentage (%)",
                    },
                  }}
                  onClick={() => {
                    const names = [...new Set((computed.statusApplications["Selected"] || []).map(getCompanyName))];
                    navigate(`/applications?companies=${encodeURIComponent(names.join(","))}`);
                  }}
                />
                )}
                {isVisible("kpi_offers") && (
                <KpiCard
                  title={getTitle("kpi_offers", "Offers")}
                  value={offerCount}
                  icon={Gift}
                  cardClassName="bg-gradient-to-br from-emerald-50/90 to-green-50/70 border-green-200/70"
                  iconContainerClassName="bg-emerald-100/90"
                  iconClassName="text-emerald-600"
                  valueClassName="text-emerald-600"
                  companies={mapAppsToCompanies(computed.statusApplications["Offer Released"])}
                  aiContext={{
                    metricKey: "kpi_offers",
                    title: "Offers",
                    value: offerCount,
                    formulaHint: `(Offers / Total Applications) × 100 = (${offerCount} / ${computed.totalApplications}) × 100 = ${getStagePct(offerCount)}%`,
                    context: {
                      stage_count: offerCount,
                      total_applications: computed.totalApplications,
                      why_multiply_100: "Converts the ratio into a percentage (%)",
                    },
                  }}
                  onClick={() => {
                    const names = [...new Set((computed.statusApplications["Offer Released"] || []).map(getCompanyName))];
                    navigate(`/applications?companies=${encodeURIComponent(names.join(","))}`);
                  }}
                />
                )}
                {isVisible("kpi_rejected") && (
                <KpiCard
                  title={getTitle("kpi_rejected", "Rejected")}
                  value={rejectedCount}
                  icon={XCircle}
                  cardClassName="bg-gradient-to-br from-rose-50/90 to-red-50/70 border-red-200/70"
                  iconContainerClassName="bg-red-100/90"
                  iconClassName="text-red-500"
                  valueClassName="text-red-600"
                  companies={mapAppsToCompanies(computed.statusApplications["Rejected"])}
                  aiContext={{
                    metricKey: "kpi_rejected",
                    title: "Rejected",
                    value: rejectedCount,
                    formulaHint: `(Rejected / Total Applications) × 100 = (${rejectedCount} / ${computed.totalApplications}) × 100 = ${getStagePct(rejectedCount)}%`,
                    context: {
                      stage_count: rejectedCount,
                      total_applications: computed.totalApplications,
                      why_multiply_100: "Converts the ratio into a percentage (%)",
                    },
                  }}
                  onClick={() => {
                    const names = [...new Set((computed.statusApplications["Rejected"] || []).map(getCompanyName))];
                    navigate(`/applications?companies=${encodeURIComponent(names.join(","))}`);
                  }}
                />
                )}
              </div>
              )}

              {/* Row 5: Unified 6-Segment Conversion Rate Bar */}
              {isVisible("row_conversion_rates") && (
              <UiTooltipProvider>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 rounded-xl overflow-hidden border border-gray-200/80 bg-white/95 shadow-sm divide-y sm:divide-y-0 sm:divide-x divide-gray-200/60 shrink-0">
                  {conversionItems.filter((kpi) => isVisible(kpi.metricKey)).map((kpi) => {
                    const ItemIcon = kpi.icon;
                    return (
                      <UiTooltip key={kpi.metricKey} delayDuration={150}>
                        <UiTooltipTrigger asChild>
                          <div
                            className={`px-3 py-2 flex items-center justify-center gap-2.5 cursor-pointer hover:brightness-[0.98] transition-all ${kpi.bgClass}`}
                          >
                            <div
                              className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 ${kpi.iconWrapClass}`}
                            >
                              <ItemIcon className="h-4 w-4" />
                            </div>
                            <div className="text-left leading-tight">
                              <p className={`text-[11px] font-semibold ${kpi.labelClass}`}>
                                {getTitle(kpi.metricKey, kpi.title)}
                              </p>
                              <p className={`text-lg font-bold leading-snug ${kpi.valueClass}`}>
                                {kpi.rate.toFixed(1)}%
                              </p>
                              <p className="text-[10px] font-medium text-slate-600">
                                ({kpi.num} / {kpi.den})
                              </p>
                            </div>
                          </div>
                        </UiTooltipTrigger>
                        <UiTooltipContent
                          side="bottom"
                          className="glass-card border-gray-200 bg-white/98 shadow-2xl p-3 max-w-sm z-50"
                        >
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-4 pb-1.5 border-b border-gray-200">
                              <p className="font-bold text-sm text-gray-900">{kpi.title}</p>
                              <span className={`text-sm font-bold ${kpi.valueClass}`}>
                                {kpi.rate.toFixed(1)}%
                              </span>
                            </div>
                            <p className="text-xs text-gray-600">
                              {kpi.numeratorLabel}:{" "}
                              <span className="font-semibold text-gray-900">{kpi.num}</span> /{" "}
                              {kpi.denominatorLabel}:{" "}
                              <span className="font-semibold text-gray-900">{kpi.den}</span>
                            </p>
                            <AiKpiInsightBox
                              payload={{
                                metricKey: kpi.metricKey,
                                title: kpi.title,
                                value: `${kpi.rate.toFixed(1)}%`,
                                formulaHint: kpi.formulaHint,
                                context: {
                                  numerator: kpi.num,
                                  numerator_meaning: kpi.numeratorBreakdown,
                                  denominator: kpi.den,
                                  denominator_meaning: kpi.denominatorBreakdown,
                                  why_multiply_100: "Converts the decimal ratio into a percentage (%)",
                                },
                              }}
                            />
                          </div>
                        </UiTooltipContent>
                      </UiTooltip>
                    );
                  })}
                </div>
              </UiTooltipProvider>
              )}

              {/* Row 6: 3-Column Charts Row */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 xl:flex-[1.08] xl:min-h-0">
                {/* Application Funnel Pipeline */}
                {isVisible("chart_funnel") && (
                <Card className="glass-card border border-gray-200/75 bg-white/95 shadow-sm rounded-xl relative hover:z-40 focus-within:z-40 overflow-visible flex flex-col h-[270px] xl:h-full xl:min-h-[220px]">
                  <CardHeader className="px-3.5 pt-2.5 pb-1 shrink-0">
                    <div className="flex items-center gap-2">
                      <Filter className="h-4 w-4 text-indigo-600 shrink-0" />
                      <div>
                        <CardTitle className="text-sm font-bold text-slate-900 leading-tight">
                          {getTitle("chart_funnel", "Application Funnel Pipeline")}
                        </CardTitle>
                        <p className="text-[10px] text-slate-500">
                          {getSubtitle("chart_funnel", "Stage-wise application flow and conversion")}
                        </p>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="px-2 pb-2 pt-0 flex-1 min-h-0">
                    {computed.totalApplications === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-slate-400">
                        No matching data
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={computed.funnelData}
                          layout="vertical"
                          margin={{ top: 4, right: 62, left: 4, bottom: 0 }}
                        >
                          <defs>
                            <linearGradient id="funnelBlue" x1="0" y1="0" x2="1" y2="0">
                              <stop offset="0%" stopColor="#2563EB" />
                              <stop offset="100%" stopColor="#3B82F6" />
                            </linearGradient>
                            <linearGradient id="funnelPurple" x1="0" y1="0" x2="1" y2="0">
                              <stop offset="0%" stopColor="#7C3AED" />
                              <stop offset="100%" stopColor="#A855F7" />
                            </linearGradient>
                            <linearGradient id="funnelGreen" x1="0" y1="0" x2="1" y2="0">
                              <stop offset="0%" stopColor="#16A34A" />
                              <stop offset="100%" stopColor="#10B981" />
                            </linearGradient>
                            <linearGradient id="funnelRed" x1="0" y1="0" x2="1" y2="0">
                              <stop offset="0%" stopColor="#EF4444" />
                              <stop offset="100%" stopColor="#F87171" />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" horizontal={false} />
                          <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10, fill: "#64748B" }} />
                          <YAxis
                            type="category"
                            dataKey="name"
                            width={126}
                            tick={{ fontSize: 10, fill: "#334155" }}
                          />
                          <Tooltip
                            cursor={{ fill: "rgba(99,102,241,0.06)" }}
                            isAnimationActive={false}
                            allowEscapeViewBox={{ x: true, y: true }}
                            wrapperStyle={{ zIndex: 9999, pointerEvents: "none" }}
                            content={({ active, payload, coordinate }) => {
                              if (active && payload && payload.length) {
                                const status = payload[0].payload.name;
                                const apps = computed.statusApplications[status] || [];
                                const count = Number(payload[0].value || 0);
                                const sharePct = getStagePct(count);

                                const companyMap = new Map<
                                  string,
                                  { name: string; hr_name: string; hr_phone: string }
                                >();
                                apps.forEach((app) => {
                                  const companyName = getCompanyName(app);
                                  if (!companyMap.has(companyName)) {
                                    const hrName = app.companies?.hr_name || app.hr_name;
                                    const hrPhone = app.companies?.hr_phone || app.hr_phone;
                                    companyMap.set(companyName, {
                                      name: companyName,
                                      hr_name: hrName && hrName.trim() !== "" ? hrName : "NA",
                                      hr_phone: hrPhone && hrPhone.trim() !== "" ? hrPhone : "NA",
                                    });
                                  }
                                });
                                const companiesWithHR = Array.from(companyMap.values());

                                return (
                                  <ViewportChartTooltip coordinate={coordinate}>
                                    <div className="glass-card p-3 w-[340px] max-w-[calc(100vw-24px)] border-gray-200 bg-white/98 shadow-2xl rounded-xl">
                                      <div className="space-y-2">
                                        <div className="flex items-center gap-2 pb-1.5 border-b border-gray-200">
                                          <div
                                            className="w-2.5 h-2.5 rounded"
                                            style={{ background: COLORS[status] || "#6B7280" }}
                                          />
                                          <p className="font-bold text-sm">{status}</p>
                                        </div>
                                        <div className="grid grid-cols-2 gap-1 text-xs">
                                          <p className="text-gray-600">Applications:</p>
                                          <p className="font-bold text-purple-600">{count} ({sharePct}%)</p>
                                          <p className="text-gray-600">Companies:</p>
                                          <p className="font-semibold">{companiesWithHR.length}</p>
                                        </div>
                                        {companiesWithHR.length > 0 && (
                                          <div className="pt-1.5 border-t border-gray-200 space-y-1">
                                            {companiesWithHR.slice(0, 4).map((company, idx) => (
                                              <div
                                                key={idx}
                                                className="text-xs bg-gradient-to-r from-blue-50 to-purple-50 p-1.5 rounded border border-gray-100"
                                              >
                                                <p className="font-semibold text-gray-900">
                                                  {company.name}
                                                  <span className="text-gray-600 font-normal">
                                                    {" {"}HR Name: {company.hr_name}, HR No: {company.hr_phone}
                                                    {"}"}
                                                  </span>
                                                </p>
                                              </div>
                                            ))}
                                            {companiesWithHR.length > 4 && (
                                              <p className="text-xs text-gray-500 pl-1">
                                                +{companiesWithHR.length - 4} more
                                              </p>
                                            )}
                                          </div>
                                        )}
                                        <AiKpiInsightBox
                                          payload={{
                                            metricKey: `funnel_${status}`,
                                            title: `Interview Funnel: ${status}`,
                                            value: `${count} (${sharePct}%)`,
                                            formulaHint: `(${status} / Total Applications) × 100 = (${count} / ${computed.totalApplications}) × 100 = ${sharePct}%`,
                                            context: {
                                              stage: status,
                                              stage_count: count,
                                              total_applications: computed.totalApplications,
                                              unique_companies: companiesWithHR.length,
                                              why_multiply_100: "Converts the ratio into a percentage (%)",
                                            },
                                          }}
                                        />
                                      </div>
                                    </div>
                                  </ViewportChartTooltip>
                                );
                              }
                              return null;
                            }}
                          />
                          <Bar dataKey="count" radius={[0, 8, 8, 0]} barSize={18}>
                            {computed.funnelData.map((entry, index) => {
                              let fill = "url(#funnelBlue)";
                              if (entry.name === "HR Screening Done") fill = "url(#funnelBlue)";
                              else if (
                                ["Shortlisted", "Interview Scheduled", "Interview Rescheduled"].includes(
                                  entry.name
                                )
                              )
                                fill = "url(#funnelPurple)";
                              else if (["Selected", "Offer Released"].includes(entry.name))
                                fill = "url(#funnelGreen)";
                              else if (entry.name === "Rejected") fill = "url(#funnelRed)";
                              else if (entry.name === "Ghosted") fill = "#6B7280";
                              return <Cell key={`funnel-${index}`} fill={dashboardConfig.chartColors.chart_funnel || fill} />;
                            })}
                            <LabelList
                              dataKey="displayLabel"
                              position="right"
                              style={{ fontSize: 10, fill: "#334155", fontWeight: 600 }}
                            />
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </CardContent>
                </Card>
                )}

                {/* Status Distribution */}
                {isVisible("chart_status_distribution") && (
                <Card className="glass-card border border-gray-200/75 bg-white/95 shadow-sm rounded-xl relative hover:z-40 focus-within:z-40 overflow-visible flex flex-col h-[270px] xl:h-full xl:min-h-[220px]">
                  <CardHeader className="px-3.5 pt-2.5 pb-1 shrink-0">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-purple-600 shrink-0" />
                      <CardTitle className="text-sm font-bold text-slate-900 leading-tight">
                        {getTitle("chart_status_distribution", "Status Distribution")}
                      </CardTitle>
                    </div>
                  </CardHeader>
                  <CardContent className="px-3 pb-2 pt-0 flex-1 min-h-0">
                    {computed.totalApplications === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-slate-400">
                        No matching data
                      </div>
                    ) : (
                      <div className="h-full flex items-center gap-2">
                        <div className="relative w-[54%] h-full min-w-[140px]">
                          <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                              <Pie
                                data={computed.pieData}
                                cx="50%"
                                cy="50%"
                                labelLine={false}
                                label={({
                                  cx,
                                  cy,
                                  midAngle,
                                  innerRadius,
                                  outerRadius,
                                  percent,
                                }) => {
                                  if (!percent || percent < 0.08) return null;
                                  const rad = Math.PI / 180;
                                  const r = innerRadius + (outerRadius - innerRadius) * 0.52;
                                  const x = cx + r * Math.cos(-midAngle * rad);
                                  const y = cy + r * Math.sin(-midAngle * rad);
                                  return (
                                    <text
                                      x={x}
                                      y={y}
                                      fill="#FFFFFF"
                                      textAnchor="middle"
                                      dominantBaseline="central"
                                      fontSize={10}
                                      fontWeight={700}
                                    >
                                      {`${Math.round(percent * 100)}%`}
                                    </text>
                                  );
                                }}
                                outerRadius="82%"
                                innerRadius="46%"
                                paddingAngle={1.5}
                                dataKey="value"
                              >
                                {computed.pieData.map((entry, index) => (
                                  <Cell
                                    key={`pie-${index}`}
                                    fill={COLORS[entry.name] || "#94A3B8"}
                                  />
                                ))}
                              </Pie>
                              <Tooltip
                                isAnimationActive={false}
                                allowEscapeViewBox={{ x: true, y: true }}
                                wrapperStyle={{ zIndex: 9999, pointerEvents: "none" }}
                                content={({ active, payload, coordinate }) => {
                                  if (active && payload && payload.length) {
                                    const entry = payload[0].payload;
                                    const firstApp = entry.applications?.[0];
                                    const pct = getStagePct(Number(entry.value || 0));

                                    return (
                                      <ViewportChartTooltip coordinate={coordinate}>
                                        <div className="glass-card p-3 w-[320px] max-w-[calc(100vw-24px)] border-white/30 bg-white/98 shadow-2xl rounded-xl">
                                          <div className="space-y-1.5">
                                            <div className="flex items-center gap-2 pb-1.5 border-b border-gray-200">
                                              <Building2 className="h-4 w-4 text-purple-600" />
                                              <p className="font-bold text-sm">{entry.name}</p>
                                            </div>
                                            <div className="grid grid-cols-2 gap-1 text-xs">
                                              <p className="text-gray-600">Count:</p>
                                              <p className="font-semibold text-purple-600">
                                                {entry.value} ({pct}%)
                                              </p>
                                              {firstApp && (
                                                <>
                                                  <p className="text-gray-600">Industry:</p>
                                                  <p className="font-medium">
                                                    {firstApp.industry || firstApp.companies?.industry || "N/A"}
                                                  </p>
                                                </>
                                              )}
                                            </div>
                                            <div className="pt-1.5 border-t border-gray-200">
                                              <p className="text-xs font-medium text-gray-600 mb-0.5">
                                                Companies:
                                              </p>
                                              <p className="text-xs">
                                                {entry.companies.slice(0, 3).join(", ")}
                                                {entry.companies.length > 3
                                                  ? ` +${entry.companies.length - 3} more`
                                                  : ""}
                                              </p>
                                            </div>
                                            <AiKpiInsightBox
                                              payload={{
                                                metricKey: `pie_${entry.name}`,
                                                title: `Status Share: ${entry.name}`,
                                                value: `${pct}%`,
                                                formulaHint: `(${entry.name} / Total Applications) × 100 = (${entry.value} / ${computed.totalApplications}) × 100 = ${pct}%`,
                                                context: {
                                                  status: entry.name,
                                                  count: entry.value,
                                                  total_applications: computed.totalApplications,
                                                  percentage: `${pct}%`,
                                                  why_multiply_100: "Converts the ratio into a percentage (%)",
                                                },
                                              }}
                                            />
                                          </div>
                                        </div>
                                      </ViewportChartTooltip>
                                    );
                                  }
                                  return null;
                                }}
                              />
                            </PieChart>
                          </ResponsiveContainer>
                          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center leading-tight">
                            <span className="text-xl font-bold text-slate-900">
                              {computed.totalApplications}
                            </span>
                            <span className="text-[9px] font-medium text-slate-500">
                              Applications
                            </span>
                          </div>
                        </div>

                        <div className="w-[46%] space-y-1.5 pr-1">
                          {computed.pieData.map((entry) => (
                            <div
                              key={entry.name}
                              className="flex items-center gap-1.5 text-[10px] leading-tight"
                            >
                              <span
                                className="h-2.5 w-2.5 rounded-sm shrink-0"
                                style={{ backgroundColor: COLORS[entry.name] || "#94A3B8" }}
                              />
                              <span className="text-slate-700 font-medium truncate">
                                {entry.shortName}:{" "}
                                <span className="font-bold text-slate-900">{entry.value}</span>{" "}
                                <span className="text-slate-500">({entry.pct}%)</span>
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
                )}

                {/* Application Timeline */}
                {isVisible("chart_timeline") && (
                <Card className="glass-card border border-gray-200/75 bg-white/95 shadow-sm rounded-xl relative hover:z-40 focus-within:z-40 overflow-visible flex flex-col h-[270px] xl:h-full xl:min-h-[220px]">
                  <CardHeader className="px-3.5 pt-2.5 pb-1 shrink-0">
                    <div className="flex items-center gap-2">
                      <TrendingUp className="h-4 w-4 text-indigo-600 shrink-0" />
                      <div>
                        <CardTitle className="text-sm font-bold text-slate-900 leading-tight">
                          {getTitle("chart_timeline", "Application Timeline")}
                        </CardTitle>
                        <p className="text-[10px] text-slate-500">
                          {getSubtitle("chart_timeline", "Monthly application trend")}
                        </p>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="px-2 pb-2 pt-0 flex-1 min-h-0">
                    {computed.timelineData.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-slate-400">
                        No matching data
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        {getChartType("chart_timeline", "area") === "bar" ? (
                          <BarChart
                            data={computed.timelineData}
                            margin={{ top: 18, right: 14, left: -18, bottom: 0 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
                            <XAxis dataKey="month" tick={{ fontSize: 10, fill: "#64748B" }} />
                            <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: "#64748B" }} />
                            <Tooltip />
                            <Bar dataKey="count" fill={getChartColor("chart_timeline", "#2563EB")} radius={[6, 6, 0, 0]}>
                              <LabelList dataKey="count" position="top" style={{ fontSize: 10, fill: "#1E3A8A", fontWeight: 700 }} />
                            </Bar>
                          </BarChart>
                        ) : getChartType("chart_timeline", "area") === "line" ? (
                          <LineChart
                            data={computed.timelineData}
                            margin={{ top: 18, right: 14, left: -18, bottom: 0 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
                            <XAxis dataKey="month" tick={{ fontSize: 10, fill: "#64748B" }} />
                            <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: "#64748B" }} />
                            <Tooltip />
                            <Line
                              type="monotone"
                              dataKey="count"
                              stroke={getChartColor("chart_timeline", "#2563EB")}
                              strokeWidth={2.5}
                              dot={{ fill: getChartColor("chart_timeline", "#2563EB"), r: 4, stroke: "#FFFFFF", strokeWidth: 1.5 }}
                            >
                              <LabelList dataKey="count" position="top" offset={8} style={{ fontSize: 10, fill: "#1E3A8A", fontWeight: 700 }} />
                            </Line>
                          </LineChart>
                        ) : (
                        <AreaChart
                          data={computed.timelineData}
                          margin={{ top: 18, right: 14, left: -18, bottom: 0 }}
                        >
                          <defs>
                            <linearGradient id="timelineFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor={getChartColor("chart_timeline", "#2563EB")} stopOpacity={0.28} />
                              <stop offset="95%" stopColor={getChartColor("chart_timeline", "#2563EB")} stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
                          <XAxis dataKey="month" tick={{ fontSize: 10, fill: "#64748B" }} />
                          <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: "#64748B" }} />
                          <Tooltip
                            isAnimationActive={false}
                            allowEscapeViewBox={{ x: true, y: true }}
                            wrapperStyle={{ zIndex: 9999, pointerEvents: "none" }}
                            content={({ active, payload, coordinate }) => {
                              if (active && payload && payload.length) {
                                const monthLabel = payload[0].payload.month;
                                const countVal = Number(payload[0].value || 0);
                                const monthsTracked = computed.timelineData.length || 1;
                                const monthlyAvg =
                                  Math.round((computed.totalApplications / monthsTracked) * 10) / 10;

                                return (
                                  <ViewportChartTooltip coordinate={coordinate}>
                                    <div className="glass-card p-3 w-[310px] max-w-[calc(100vw-24px)] border-white/30 bg-white/98 shadow-2xl rounded-xl">
                                      <p className="font-bold text-sm">{monthLabel}</p>
                                      <p className="text-xs text-gray-600">
                                        Applications:{" "}
                                        <span className="font-semibold text-purple-600">{countVal}</span>
                                      </p>
                                      <AiKpiInsightBox
                                        payload={{
                                          metricKey: `timeline_${monthLabel}`,
                                          title: `Applications in ${monthLabel}`,
                                          value: countVal,
                                          formulaHint: `Monthly Average = Total Applications / Months Tracked = ${computed.totalApplications} / ${monthsTracked} = ${monthlyAvg}; ${monthLabel} Count = ${countVal}`,
                                          context: {
                                            month: monthLabel,
                                            monthly_applications: countVal,
                                            total_applications: computed.totalApplications,
                                            months_tracked: monthsTracked,
                                            monthly_average: monthlyAvg,
                                          },
                                        }}
                                      />
                                    </div>
                                  </ViewportChartTooltip>
                                );
                              }
                              return null;
                            }}
                          />
                          <Area
                            type="monotone"
                            dataKey="count"
                            stroke={getChartColor("chart_timeline", "#2563EB")}
                            strokeWidth={2.5}
                            fill="url(#timelineFill)"
                            dot={{ fill: getChartColor("chart_timeline", "#2563EB"), r: 4, stroke: "#FFFFFF", strokeWidth: 1.5 }}
                            activeDot={{ r: 5.5, fill: "#7C3AED" }}
                          >
                            <LabelList
                              dataKey="count"
                              position="top"
                              offset={8}
                              style={{ fontSize: 10, fill: "#1E3A8A", fontWeight: 700 }}
                            />
                          </Area>
                        </AreaChart>
                        )}
                      </ResponsiveContainer>
                    )}
                  </CardContent>
                </Card>
                )}
              </div>

              {/* Row 7: 5-Column Bottom Analytics Row */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2.5 xl:flex-1 xl:min-h-0">
                {/* 1. Company Summary */}
                {isVisible("chart_company_summary") && (
                <Card className="glass-card border border-gray-200/75 bg-white/95 shadow-sm rounded-xl relative hover:z-40 focus-within:z-40 overflow-visible flex flex-col h-[260px] xl:h-full xl:min-h-[210px]">
                  <CardHeader className="px-3 pt-2.5 pb-1 shrink-0">
                    <div className="flex items-center gap-1.5">
                      <Building2 className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                      <div>
                        <CardTitle className="text-xs font-bold text-slate-900 leading-tight">
                          {getTitle("chart_company_summary", "Company Summary")}
                        </CardTitle>
                        <p className="text-[10px] text-slate-500">
                          {getSubtitle("chart_company_summary", "Applications by company")}
                        </p>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="px-2.5 pb-2.5 pt-1 flex-1 min-h-0">
                    <UiTooltipProvider>
                      {Object.keys(computed.companyCounts).length === 0 ? (
                        <div className="h-full flex items-center justify-center text-xs text-slate-400">
                          No matching data
                        </div>
                      ) : (
                        <div className="h-full flex flex-col justify-between gap-1.5">
                          {Object.entries(computed.companyCounts)
                            .sort(([, a], [, b]) => b - a)
                            .slice(0, 5)
                            .map(([company, count]) => {
                              const details = computed.companyDetails[company];
                              const sharePct = getStagePct(count);

                              return (
                                <UiTooltip key={company} delayDuration={150}>
                                  <UiTooltipTrigger asChild>
                                    <div className="flex items-center justify-between px-2 py-1 rounded-lg bg-gradient-to-r from-blue-50/70 to-purple-50/70 hover:from-blue-100/80 hover:to-purple-100/80 transition-colors cursor-pointer border border-transparent hover:border-purple-200">
                                      <div className="flex items-center gap-2 min-w-0">
                                        <div className="p-1 rounded bg-blue-100/90 text-blue-600 shrink-0">
                                          <Building2 className="h-3 w-3" />
                                        </div>
                                        <p className="font-semibold text-[11px] text-slate-800 truncate">
                                          {company}
                                        </p>
                                      </div>
                                      <span className="font-bold text-xs text-purple-700 bg-purple-100/80 px-1.5 py-0.5 rounded min-w-[22px] text-center shrink-0">
                                        {count}
                                      </span>
                                    </div>
                                  </UiTooltipTrigger>
                                  <UiTooltipContent
                                    side="top"
                                    className="glass-card border-gray-200 bg-white/98 shadow-2xl p-3 max-w-sm z-50"
                                  >
                                    <div className="space-y-1">
                                      <p className="font-bold text-sm text-gray-900">{company}</p>
                                      <p className="text-xs text-gray-600">
                                        Industry:{" "}
                                        <span className="font-medium text-gray-800">
                                          {details?.industry || "N/A"}
                                        </span>{" "}
                                        • Applications:{" "}
                                        <span className="font-semibold text-purple-600">{count}</span>
                                      </p>
                                      <AiKpiInsightBox
                                        payload={{
                                          metricKey: `company_summary_${company}`,
                                          title: `Company Summary: ${company}`,
                                          value: `${count} (${sharePct}%)`,
                                          formulaHint: `(Company Applications / Total Applications) × 100 = (${count} / ${computed.totalApplications}) × 100 = ${sharePct}%`,
                                          context: {
                                            company,
                                            applications_at_company: count,
                                            total_applications: computed.totalApplications,
                                            industry: details?.industry || "N/A",
                                            why_multiply_100: "Converts the ratio into a percentage (%)",
                                          },
                                        }}
                                      />
                                    </div>
                                  </UiTooltipContent>
                                </UiTooltip>
                              );
                            })}
                        </div>
                      )}
                    </UiTooltipProvider>
                  </CardContent>
                </Card>
                )}

                {/* 2. Success Rate by Industry */}
                {isVisible("chart_industry_success") && (
                <Card className="glass-card border border-gray-200/75 bg-white/95 shadow-sm rounded-xl relative hover:z-40 focus-within:z-40 overflow-visible flex flex-col h-[260px] xl:h-full xl:min-h-[210px]">
                  <CardHeader className="px-3 pt-2.5 pb-1 shrink-0">
                    <div className="flex items-center gap-1.5">
                      <BarChart3 className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                      <div>
                        <CardTitle className="text-xs font-bold text-slate-900 leading-tight">
                          {getTitle("chart_industry_success", "Success Rate by Industry")}
                        </CardTitle>
                        <p className="text-[10px] text-slate-500">
                          {getSubtitle("chart_industry_success", "Offer/Selection success rate by industry")}
                        </p>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="px-1.5 pb-2 pt-0 flex-1 min-h-0">
                    {computed.byIndustry.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-slate-400">
                        No matching data
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={computed.byIndustry}
                          layout="vertical"
                          margin={{ top: 4, right: 36, left: 0, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" horizontal={false} />
                          <XAxis
                            type="number"
                            domain={[0, 100]}
                            tick={{ fontSize: 9, fill: "#64748B" }}
                            tickFormatter={(v) => `${v}%`}
                          />
                          <YAxis
                            type="category"
                            dataKey="industry"
                            width={88}
                            tick={{ fontSize: 9, fill: "#334155" }}
                            tickFormatter={(val: string) =>
                              val.length > 13 ? `${val.slice(0, 12)}…` : val
                            }
                          />
                          <Tooltip
                            isAnimationActive={false}
                            allowEscapeViewBox={{ x: true, y: true }}
                            wrapperStyle={{ zIndex: 9999, pointerEvents: "none" }}
                            content={({ active, payload, coordinate }) => {
                              if (active && payload && payload.length) {
                                const d = payload[0].payload;
                                return (
                                  <ViewportChartTooltip coordinate={coordinate} preferTop>
                                    <div className="glass-card p-3 w-[310px] max-w-[calc(100vw-24px)] bg-white/98 shadow-2xl border-gray-200 rounded-xl">
                                      <p className="font-bold text-sm">{d.industry}</p>
                                      <p className="text-xs">
                                        Apps: {d.total_apps} | Interviews: {d.interviews} | Offers:{" "}
                                        {d.offers}
                                      </p>
                                      <p className="text-xs text-green-600 font-semibold">
                                        Offer Rate: {d.offer_rate}%
                                      </p>
                                      <AiKpiInsightBox
                                        payload={{
                                          metricKey: `industry_${d.industry}`,
                                          title: `Success Rate by Industry: ${d.industry}`,
                                          value: `${d.offer_rate}%`,
                                          formulaHint: `(Offers / Industry Apps) × 100 = (${d.offers} / ${d.total_apps}) × 100 = ${d.offer_rate}%`,
                                          context: {
                                            industry: d.industry,
                                            total_apps: d.total_apps,
                                            interviews: d.interviews,
                                            offers: d.offers,
                                            offer_rate: d.offer_rate,
                                            why_multiply_100: "Converts the ratio into a percentage (%)",
                                          },
                                        }}
                                      />
                                    </div>
                                  </ViewportChartTooltip>
                                );
                              }
                              return null;
                            }}
                          />
                          <Bar
                            dataKey="offer_rate"
                            fill={getChartColor("chart_industry_success", "#16A34A")}
                            radius={[0, 6, 6, 0]}
                            barSize={16}
                            name="Offer Rate %"
                          >
                            <LabelList
                              dataKey="offer_rate"
                              position="right"
                              formatter={(value: unknown) => `${value ?? 0}%`}
                              style={{ fontSize: 9, fill: "#1E293B", fontWeight: 700 }}
                            />
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </CardContent>
                </Card>
                )}

                {/* 3. Best Day to Apply */}
                {isVisible("chart_best_day") && (
                <Card className="glass-card border border-gray-200/75 bg-white/95 shadow-sm rounded-xl relative hover:z-40 focus-within:z-40 overflow-visible flex flex-col h-[260px] xl:h-full xl:min-h-[210px]">
                  <CardHeader className="px-3 pt-2.5 pb-1 shrink-0">
                    <div className="flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                      <div>
                        <CardTitle className="text-xs font-bold text-slate-900 leading-tight">
                          {getTitle("chart_best_day", "Best Day to Apply")}
                        </CardTitle>
                        <p className="text-[10px] text-slate-500">
                          {getSubtitle("chart_best_day", "Application count by day of week")}
                        </p>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="px-1.5 pb-2 pt-0 flex-1 min-h-0">
                    {computed.totalApplications === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-slate-400">
                        No matching data
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        {getChartType("chart_best_day", "bar") === "line" ? (
                          <LineChart
                            data={computed.byDayOfWeek}
                            margin={{ top: 16, right: 6, left: -24, bottom: 0 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
                            <XAxis dataKey="shortDay" tick={{ fontSize: 10, fill: "#334155" }} />
                            <YAxis allowDecimals={false} tick={{ fontSize: 9, fill: "#64748B" }} />
                            <Tooltip />
                            <Line
                              type="monotone"
                              dataKey="applications"
                              stroke={getChartColor("chart_best_day", "#2563EB")}
                              strokeWidth={2.5}
                            >
                              <LabelList dataKey="applications" position="top" style={{ fontSize: 10, fill: "#1E293B", fontWeight: 700 }} />
                            </Line>
                          </LineChart>
                        ) : getChartType("chart_best_day", "bar") === "area" ? (
                          <AreaChart
                            data={computed.byDayOfWeek}
                            margin={{ top: 16, right: 6, left: -24, bottom: 0 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
                            <XAxis dataKey="shortDay" tick={{ fontSize: 10, fill: "#334155" }} />
                            <YAxis allowDecimals={false} tick={{ fontSize: 9, fill: "#64748B" }} />
                            <Tooltip />
                            <Area
                              type="monotone"
                              dataKey="applications"
                              stroke={getChartColor("chart_best_day", "#2563EB")}
                              fill={getChartColor("chart_best_day", "#2563EB")}
                              fillOpacity={0.2}
                            >
                              <LabelList dataKey="applications" position="top" style={{ fontSize: 10, fill: "#1E293B", fontWeight: 700 }} />
                            </Area>
                          </AreaChart>
                        ) : (
                        <BarChart
                          data={computed.byDayOfWeek}
                          margin={{ top: 16, right: 6, left: -24, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
                          <XAxis dataKey="shortDay" tick={{ fontSize: 10, fill: "#334155" }} />
                          <YAxis allowDecimals={false} tick={{ fontSize: 9, fill: "#64748B" }} />
                          <Tooltip
                            isAnimationActive={false}
                            allowEscapeViewBox={{ x: true, y: true }}
                            wrapperStyle={{ zIndex: 9999, pointerEvents: "none" }}
                            content={({ active, payload, coordinate }) => {
                              if (active && payload && payload.length) {
                                const d = payload[0].payload;
                                return (
                                  <ViewportChartTooltip coordinate={coordinate} preferTop>
                                    <div className="glass-card p-3 w-[310px] max-w-[calc(100vw-24px)] bg-white/98 shadow-2xl border-gray-200 rounded-xl">
                                      <p className="font-bold text-sm">{d.day_of_week}</p>
                                      <p className="text-xs">Applications: {d.applications}</p>
                                      <p className="text-xs">Response Rate: {d.response_rate}%</p>
                                      <p className="text-xs text-purple-600">
                                        Interview Rate: {d.interview_rate}%
                                      </p>
                                      <AiKpiInsightBox
                                        payload={{
                                          metricKey: `day_of_week_${d.day_of_week}`,
                                          title: `Best Day to Apply: ${d.day_of_week}`,
                                          value: `${d.applications} apps`,
                                          formulaHint: `(Responses / Day Apps) × 100 = (${d.responses} / ${d.applications}) × 100 = ${d.response_rate}%; (Interviews / Day Apps) × 100 = (${d.interviews} / ${d.applications}) × 100 = ${d.interview_rate}%`,
                                          context: {
                                            day_of_week: d.day_of_week,
                                            applications: d.applications,
                                            responses: d.responses,
                                            interviews: d.interviews,
                                            response_rate: d.response_rate,
                                            interview_rate: d.interview_rate,
                                            why_multiply_100: "Converts each ratio into a percentage (%)",
                                          },
                                        }}
                                      />
                                    </div>
                                  </ViewportChartTooltip>
                                );
                              }
                              return null;
                            }}
                          />
                          <Bar
                            dataKey="applications"
                            fill={getChartColor("chart_best_day", "#2563EB")}
                            radius={[6, 6, 0, 0]}
                            name="Applications"
                          >
                            <LabelList
                              dataKey="applications"
                              position="top"
                              style={{ fontSize: 10, fill: "#1E293B", fontWeight: 700 }}
                            />
                          </Bar>
                        </BarChart>
                        )}
                      </ResponsiveContainer>
                    )}
                  </CardContent>
                </Card>
                )}

                {/* 4. Success by Company Size */}
                {isVisible("chart_company_size") && (
                <Card className="glass-card border border-gray-200/75 bg-white/95 shadow-sm rounded-xl relative hover:z-40 focus-within:z-40 overflow-visible flex flex-col h-[260px] xl:h-full xl:min-h-[210px]">
                  <CardHeader className="px-3 pt-2.5 pb-1 shrink-0">
                    <div className="flex items-center gap-1.5">
                      <Layers className="h-3.5 w-3.5 text-purple-600 shrink-0" />
                      <CardTitle className="text-xs font-bold text-slate-900 leading-tight">
                        {getTitle("chart_company_size", "Success by Company Size")}
                      </CardTitle>
                    </div>
                  </CardHeader>
                  <CardContent className="px-1.5 pb-2 pt-0 flex-1 min-h-0">
                    {computed.byCompanySize.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-slate-400">
                        No matching data
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={computed.byCompanySize}
                          margin={{ top: 18, right: 6, left: -14, bottom: 2 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
                          <XAxis
                            dataKey="shortLabel"
                            tick={{ fontSize: 8.5, fill: "#334155" }}
                            interval={0}
                            tickFormatter={(val: string) =>
                              val.length > 10 ? `${val.slice(0, 9)}…` : val
                            }
                          />
                          <YAxis
                            domain={[0, 100]}
                            tick={{ fontSize: 9, fill: "#64748B" }}
                            tickFormatter={(v) => `${v}%`}
                          />
                          <Tooltip
                            isAnimationActive={false}
                            allowEscapeViewBox={{ x: true, y: true }}
                            wrapperStyle={{ zIndex: 9999, pointerEvents: "none" }}
                            content={({ active, payload, coordinate }) => {
                              if (active && payload && payload.length) {
                                const d = payload[0].payload;
                                return (
                                  <ViewportChartTooltip coordinate={coordinate} preferTop>
                                    <div className="glass-card p-3 w-[310px] max-w-[calc(100vw-24px)] bg-white/98 shadow-2xl border-gray-200 rounded-xl">
                                      <p className="font-bold text-sm">{d.company_size}</p>
                                      <p className="text-xs">
                                        Total: {d.total_apps} | Interviews: {d.interviews}
                                      </p>
                                      <p className="text-xs text-purple-600 font-semibold">
                                        Interview Rate: {d.interview_rate}%
                                      </p>
                                      <p className="text-xs text-green-600">
                                        Offer Rate: {d.offer_rate}%
                                      </p>
                                      <AiKpiInsightBox
                                        payload={{
                                          metricKey: `company_size_${d.company_size}`,
                                          title: `Company Size: ${d.company_size}`,
                                          value: `${d.interview_rate}% interview rate`,
                                          formulaHint: `(Interviews / Company Size Apps) × 100 = (${d.interviews} / ${d.total_apps}) × 100 = ${d.interview_rate}%; (Offers / Company Size Apps) × 100 = (${d.offers} / ${d.total_apps}) × 100 = ${d.offer_rate}%`,
                                          context: {
                                            company_size: d.company_size,
                                            total_apps: d.total_apps,
                                            interviews: d.interviews,
                                            offers: d.offers,
                                            interview_rate: d.interview_rate,
                                            offer_rate: d.offer_rate,
                                            why_multiply_100: "Converts each ratio into a percentage (%)",
                                          },
                                        }}
                                      />
                                    </div>
                                  </ViewportChartTooltip>
                                );
                              }
                              return null;
                            }}
                          />
                          <Bar
                            dataKey="interview_rate"
                            fill={getChartColor("chart_company_size", "#9333EA")}
                            radius={[6, 6, 0, 0]}
                            name="Interview Rate %"
                          >
                            <LabelList
                              dataKey="interview_rate"
                              position="top"
                              formatter={(value: unknown) => `${value ?? 0}%`}
                              style={{ fontSize: 9, fill: "#1E293B", fontWeight: 700 }}
                            />
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </CardContent>
                </Card>
                )}

                {/* 5. ATS Score vs. Success */}
                {isVisible("chart_ats_score") && (
                <Card className="glass-card border border-gray-200/75 bg-white/95 shadow-sm rounded-xl relative hover:z-40 focus-within:z-40 overflow-visible flex flex-col h-[260px] xl:h-full xl:min-h-[210px]">
                  <CardHeader className="px-3 pt-2.5 pb-1 shrink-0">
                    <div className="flex items-center gap-1.5">
                      <Target className="h-3.5 w-3.5 text-purple-600 shrink-0" />
                      <CardTitle className="text-xs font-bold text-slate-900 leading-tight">
                        {getTitle("chart_ats_score", "ATS Score vs. Success")}
                      </CardTitle>
                    </div>
                  </CardHeader>
                  <CardContent className="px-1.5 pb-2 pt-0 flex-1 min-h-0">
                    {computed.atsCorrelation.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-slate-400">
                        No matching data
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={computed.atsCorrelation}
                          margin={{ top: 18, right: 6, left: -14, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
                          <XAxis
                            dataKey="shortLabel"
                            tick={{ fontSize: 9, fill: "#334155" }}
                            interval={0}
                          />
                          <YAxis
                            domain={[0, 100]}
                            tick={{ fontSize: 9, fill: "#64748B" }}
                            tickFormatter={(v) => `${v}%`}
                          />
                          <Tooltip
                            isAnimationActive={false}
                            allowEscapeViewBox={{ x: true, y: true }}
                            wrapperStyle={{ zIndex: 9999, pointerEvents: "none" }}
                            content={({ active, payload, coordinate }) => {
                              if (active && payload && payload.length) {
                                const d = payload[0].payload;
                                return (
                                  <ViewportChartTooltip coordinate={coordinate} preferTop>
                                    <div className="glass-card p-3 w-[310px] max-w-[calc(100vw-24px)] bg-white/98 shadow-2xl border-gray-200 rounded-xl">
                                      <p className="font-bold text-sm">{d.score_range}</p>
                                      <p className="text-xs">Total: {d.total_apps} apps</p>
                                      <p className="text-xs text-blue-600">
                                        Interview Rate: {d.interview_rate}%
                                      </p>
                                      <p className="text-xs text-green-600">
                                        Offer Rate: {d.offer_rate}%
                                      </p>
                                      <AiKpiInsightBox
                                        payload={{
                                          metricKey: `ats_bucket_${d.score_range}`,
                                          title: `ATS Score Range: ${d.score_range}`,
                                          value: `${d.interview_rate}% interview / ${d.offer_rate}% offer`,
                                          formulaHint: `(Interviews / Score Bucket Apps) × 100 = (${d.interviews} / ${d.total_apps}) × 100 = ${d.interview_rate}%; (Offers / Score Bucket Apps) × 100 = (${d.offers} / ${d.total_apps}) × 100 = ${d.offer_rate}%`,
                                          context: {
                                            score_range: d.score_range,
                                            total_apps: d.total_apps,
                                            interviews: d.interviews,
                                            offers: d.offers,
                                            interview_rate: d.interview_rate,
                                            offer_rate: d.offer_rate,
                                            why_multiply_100: "Converts each ratio into a percentage (%)",
                                          },
                                        }}
                                      />
                                    </div>
                                  </ViewportChartTooltip>
                                );
                              }
                              return null;
                            }}
                          />
                          <Legend
                            iconSize={8}
                            wrapperStyle={{ fontSize: 10, paddingTop: 2 }}
                          />
                          <Bar
                            dataKey="interview_rate"
                            fill={getChartColor("chart_ats_score", "#2563EB")}
                            radius={[5, 5, 0, 0]}
                            name="Interview %"
                          >
                            <LabelList
                              dataKey="interview_rate"
                              position="top"
                              formatter={(value: unknown) => `${value ?? 0}%`}
                              style={{ fontSize: 8.5, fill: "#1E293B", fontWeight: 700 }}
                            />
                          </Bar>
                          <Bar
                            dataKey="offer_rate"
                            fill="#16A34A"
                            radius={[5, 5, 0, 0]}
                            name="Offer %"
                          >
                            <LabelList
                              dataKey="offer_rate"
                              position="top"
                              formatter={(value: unknown) => `${value ?? 0}%`}
                              style={{ fontSize: 8.5, fill: "#1E293B", fontWeight: 700 }}
                            />
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </CardContent>
                </Card>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
