export type DashboardDatePreset = "all" | "30d" | "3m" | "6m" | "12m" | "ytd" | "custom";
export type DashboardChartType = "bar" | "area" | "line";

export interface DashboardPendingFilters {
  companies?: string[];
  industries?: string[];
  roles?: string[];
  locations?: string[];
  datePreset?: DashboardDatePreset;
  customStartDate?: string;
  customEndDate?: string;
  reset?: boolean;
}

export interface DashboardTitleOverride {
  title?: string;
  subtitle?: string;
}

export interface DashboardCustomizationConfig {
  hiddenElements: string[];
  titleOverrides: Record<string, DashboardTitleOverride>;
  chartColors: Record<string, string>;
  chartTypes: Record<string, DashboardChartType>;
  pendingFilters?: DashboardPendingFilters | null;
}

export interface DashboardPatch {
  operation:
    | "set_filters"
    | "reset_filters"
    | "set_visibility"
    | "rename_element"
    | "set_chart_color"
    | "set_chart_type"
    | "reset_all_customizations";
  elementId?: string;
  elementLabel?: string;
  visible?: boolean;
  newTitle?: string;
  newSubtitle?: string;
  accentColor?: string;
  chartType?: DashboardChartType;
  filters?: DashboardPendingFilters;
}

export interface ApplicationsFilterPatch {
  operation: "set_filters" | "clear_filters";
  statuses?: string[];
  companies?: string[];
}

export const DASHBOARD_UPDATED_EVENT = "interview-vault:dashboard-updated";
export const APPLICATIONS_UPDATED_EVENT = "interview-vault:applications-updated";
export const APPLICATIONS_FILTER_UPDATED_EVENT = "interview-vault:applications-filter-updated";
export const OPEN_ACCOUNT_SETTINGS_EVENT = "interview-vault:open-account-settings";

const PENDING_APP_FILTER_KEY = "interview_vault_pending_app_filter";

export function savePendingApplicationsFilterPatch(patch: ApplicationsFilterPatch): void {
  try {
    sessionStorage.setItem(PENDING_APP_FILTER_KEY, JSON.stringify(patch));
  } catch {
    // ignore storage errors
  }
}

export function consumePendingApplicationsFilterPatch(): ApplicationsFilterPatch | null {
  try {
    const raw = sessionStorage.getItem(PENDING_APP_FILTER_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(PENDING_APP_FILTER_KEY);
    const parsed = JSON.parse(raw);
    if (parsed?.operation === "clear_filters" || parsed?.operation === "set_filters") {
      return parsed as ApplicationsFilterPatch;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function dispatchApplicationsFilterPatch(patch: ApplicationsFilterPatch): void {
  savePendingApplicationsFilterPatch(patch);
  window.dispatchEvent(
    new CustomEvent(APPLICATIONS_FILTER_UPDATED_EVENT, {
      detail: patch,
    })
  );
}

export const EMPTY_DASHBOARD_CONFIG: DashboardCustomizationConfig = {
  hiddenElements: [],
  titleOverrides: {},
  chartColors: {},
  chartTypes: {},
  pendingFilters: null,
};

const getStorageKey = (userId: string) => `interview_vault_dashboard_config_${userId}`;

export function loadDashboardConfig(userId: string | null | undefined): DashboardCustomizationConfig {
  if (!userId) return { ...EMPTY_DASHBOARD_CONFIG };
  try {
    const raw = localStorage.getItem(getStorageKey(userId));
    if (!raw) return { ...EMPTY_DASHBOARD_CONFIG };
    const parsed = JSON.parse(raw);
    return {
      hiddenElements: Array.isArray(parsed.hiddenElements) ? parsed.hiddenElements : [],
      titleOverrides:
        parsed.titleOverrides && typeof parsed.titleOverrides === "object"
          ? parsed.titleOverrides
          : {},
      chartColors:
        parsed.chartColors && typeof parsed.chartColors === "object" ? parsed.chartColors : {},
      chartTypes:
        parsed.chartTypes && typeof parsed.chartTypes === "object" ? parsed.chartTypes : {},
      pendingFilters: parsed.pendingFilters || null,
    };
  } catch {
    return { ...EMPTY_DASHBOARD_CONFIG };
  }
}

export function saveDashboardConfig(
  userId: string | null | undefined,
  config: DashboardCustomizationConfig
): void {
  if (!userId) return;
  try {
    localStorage.setItem(getStorageKey(userId), JSON.stringify(config));
  } catch (error) {
    console.error("Failed to save dashboard config:", error);
  }
}

export function applyDashboardPatches(
  userId: string | null | undefined,
  patches: DashboardPatch[]
): DashboardCustomizationConfig {
  if (!userId || !Array.isArray(patches) || patches.length === 0) {
    return loadDashboardConfig(userId);
  }

  let config = loadDashboardConfig(userId);

  for (const patch of patches) {
    switch (patch.operation) {
      case "reset_all_customizations":
        config = {
          hiddenElements: [],
          titleOverrides: {},
          chartColors: {},
          chartTypes: {},
          pendingFilters: { reset: true },
        };
        break;

      case "reset_filters":
        config = {
          ...config,
          pendingFilters: { reset: true },
        };
        break;

      case "set_filters":
        if (patch.filters) {
          config = {
            ...config,
            pendingFilters: {
              ...(config.pendingFilters && !config.pendingFilters.reset
                ? config.pendingFilters
                : {}),
              ...patch.filters,
              reset: false,
            },
          };
        }
        break;

      case "set_visibility":
        if (patch.elementId && typeof patch.visible === "boolean") {
          const set = new Set(config.hiddenElements);
          if (patch.visible) {
            set.delete(patch.elementId);
          } else {
            set.add(patch.elementId);
          }
          config = {
            ...config,
            hiddenElements: Array.from(set),
          };
        }
        break;

      case "rename_element":
        if (patch.elementId && (patch.newTitle || patch.newSubtitle)) {
          const existing = config.titleOverrides[patch.elementId] || {};
          config = {
            ...config,
            titleOverrides: {
              ...config.titleOverrides,
              [patch.elementId]: {
                title: patch.newTitle ?? existing.title,
                subtitle: patch.newSubtitle ?? existing.subtitle,
              },
            },
          };
        }
        break;

      case "set_chart_color":
        if (patch.elementId && patch.accentColor) {
          config = {
            ...config,
            chartColors: {
              ...config.chartColors,
              [patch.elementId]: patch.accentColor,
            },
          };
        }
        break;

      case "set_chart_type":
        if (patch.elementId && patch.chartType) {
          config = {
            ...config,
            chartTypes: {
              ...config.chartTypes,
              [patch.elementId]: patch.chartType,
            },
          };
        }
        break;

      default:
        break;
    }
  }

  saveDashboardConfig(userId, config);
  window.dispatchEvent(
    new CustomEvent(DASHBOARD_UPDATED_EVENT, {
      detail: { userId, patches, config },
    })
  );
  return config;
}
