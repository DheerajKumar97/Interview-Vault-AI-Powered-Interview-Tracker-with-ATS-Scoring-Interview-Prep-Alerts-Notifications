export interface TimezoneOption {
  value: string;
  label: string;
  offsetLabel: string;
  offsetMinutes: number;
}

const FRIENDLY_HINTS: Record<string, string> = {
  "Asia/Kolkata": "Chennai, Kolkata, Mumbai, New Delhi",
  "Asia/Calcutta": "Chennai, Kolkata, Mumbai, New Delhi",
  "Asia/Dubai": "Abu Dhabi, Muscat",
  "Asia/Singapore": "Kuala Lumpur, Singapore",
  "Asia/Tokyo": "Osaka, Sapporo, Tokyo",
  "Asia/Shanghai": "Beijing, Chongqing, Hong Kong",
  "Asia/Seoul": "Seoul",
  "Asia/Bangkok": "Bangkok, Hanoi, Jakarta",
  "Australia/Sydney": "Canberra, Melbourne, Sydney",
  "Europe/London": "Dublin, Edinburgh, Lisbon, London",
  "Europe/Paris": "Brussels, Copenhagen, Madrid, Paris",
  "Europe/Berlin": "Amsterdam, Berlin, Rome, Stockholm",
  "America/New_York": "Eastern Time (US & Canada)",
  "America/Chicago": "Central Time (US & Canada)",
  "America/Denver": "Mountain Time (US & Canada)",
  "America/Los_Angeles": "Pacific Time (US & Canada)",
  "America/Toronto": "Eastern Time (Canada)",
  "America/Sao_Paulo": "Brasilia",
  "Pacific/Auckland": "Auckland, Wellington",
  "UTC": "Coordinated Universal Time",
};

const FALLBACK_TIMEZONES = [
  "UTC",
  "Pacific/Honolulu",
  "America/Anchorage",
  "America/Los_Angeles",
  "America/Denver",
  "America/Chicago",
  "America/New_York",
  "America/Sao_Paulo",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Africa/Cairo",
  "Africa/Johannesburg",
  "Asia/Riyadh",
  "Asia/Dubai",
  "Asia/Karachi",
  "Asia/Kolkata",
  "Asia/Dhaka",
  "Asia/Bangkok",
  "Asia/Singapore",
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Asia/Seoul",
  "Australia/Sydney",
  "Pacific/Auckland",
];

function parseShortOffset(offsetText: string): { offsetLabel: string; offsetMinutes: number } {
  if (!offsetText || offsetText === "GMT" || offsetText === "UTC") {
    return { offsetLabel: "UTC+00:00", offsetMinutes: 0 };
  }
  const match = offsetText.match(/GMT([+-])(\d{1,2})(?::?(\d{2}))?/);
  if (!match) {
    return { offsetLabel: "UTC+00:00", offsetMinutes: 0 };
  }
  const sign = match[1] === "-" ? -1 : 1;
  const hours = parseInt(match[2], 10) || 0;
  const minutes = parseInt(match[3] || "0", 10) || 0;
  const totalMinutes = sign * (hours * 60 + minutes);
  const hh = String(hours).padStart(2, "0");
  const mm = String(minutes).padStart(2, "0");
  return {
    offsetLabel: `UTC${match[1]}${hh}:${mm}`,
    offsetMinutes: totalMinutes,
  };
}

let cachedOptions: TimezoneOption[] | null = null;

export function getAllTimezoneOptions(): TimezoneOption[] {
  if (cachedOptions) return cachedOptions;

  let rawZones: string[] = FALLBACK_TIMEZONES;
  try {
    const intlAny = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
    if (typeof intlAny.supportedValuesOf === "function") {
      const supported = intlAny.supportedValuesOf("timeZone");
      if (Array.isArray(supported) && supported.length > 0) {
        rawZones = supported.includes("UTC") ? supported : ["UTC", ...supported];
      }
    }
  } catch {
    rawZones = FALLBACK_TIMEZONES;
  }

  const now = new Date();
  const options: TimezoneOption[] = rawZones.map((zone) => {
    let shortOffset = "GMT";
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        timeZoneName: "shortOffset",
      }).formatToParts(now);
      shortOffset = parts.find((p) => p.type === "timeZoneName")?.value || "GMT";
    } catch {
      shortOffset = "GMT";
    }
    const { offsetLabel, offsetMinutes } = parseShortOffset(shortOffset);
    const hint = FRIENDLY_HINTS[zone];
    const displayZone = zone.replace(/_/g, " ");
    const label = hint
      ? `(${offsetLabel}) ${displayZone} — ${hint}`
      : `(${offsetLabel}) ${displayZone}`;

    return {
      value: zone,
      label,
      offsetLabel,
      offsetMinutes,
    };
  });

  options.sort(
    (a, b) => a.offsetMinutes - b.offsetMinutes || a.value.localeCompare(b.value)
  );
  cachedOptions = options;
  return options;
}

export function normalizeTimezoneValue(tz: string | null | undefined): string {
  const options = getAllTimezoneOptions();
  const raw = (tz || "").trim();
  if (raw === "Asia/Calcutta" && options.some((o) => o.value === "Asia/Kolkata")) {
    return "Asia/Kolkata";
  }
  if (raw && options.some((o) => o.value === raw)) {
    return raw;
  }
  return "Asia/Kolkata";
}

export function getDefaultUserTimezone(): string {
  try {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return normalizeTimezoneValue(detected);
  } catch {
    return "Asia/Kolkata";
  }
}
