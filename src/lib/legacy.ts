import type { FileInfo } from "@/db/schema";
import { coerceLegacy, type Settings } from "./settings";
import type { WatchInput } from "./config-service";

const bool = (v: unknown, fallback = false): boolean => (v === true || v === "true" ? true : v === false || v === "false" ? false : fallback);

export interface LegacyWatchRow {
  AlertEnabled?: string;
  AutoDeleteFiles?: string;
  ExcludeTrim?: string;
  FileInformation?: string;
  FileType?: string;
  GrepFilter?: string;
  Group?: string;
  Location?: string;
  Name?: string;
  Pattern?: string;
  Recursive?: string;
  SaveGroup?: string;
}

function parseFileInfo(raw: string | undefined): Record<string, FileInfo> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, Record<string, string>>;
    const out: Record<string, FileInfo> = {};
    for (const [path, v] of Object.entries(parsed)) {
      out[path] = {
        Include: bool(v.Include, true),
        Trim: bool(v.Trim),
        Delete: bool(v.Delete),
        Name: v.Name ?? "",
        Alert: bool(v.Alert),
        GrepFilter: v.GrepFilter ?? "",
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function convertLegacyWatchList(watchList: Record<string, LegacyWatchRow>): WatchInput[] {
  return Object.entries(watchList)
    // "HHVM" is a template row in the legacy default config ("used for base of loading watchlist keys").
    .filter(([, row]) => row.Location)
    .map(([label, row], index) => ({
      name: row.Name || label,
      path: row.Location ?? "",
      kind: row.FileType === "folder" ? ("folder" as const) : ("file" as const),
      pattern: row.Pattern ?? "",
      recursive: bool(row.Recursive),
      alertEnabled: bool(row.AlertEnabled, true),
      excludeTrim: bool(row.ExcludeTrim),
      grepFilter: row.GrepFilter ?? "",
      autoDeleteFiles: row.AutoDeleteFiles ?? "",
      groupName: row.Group ?? "",
      fileInfo: parseFileInfo(row.FileInformation),
      saveGroup: bool(row.SaveGroup),
      sortOrder: index,
    }));
}

/** Raw legacy settings -> the typed subset used by the log engine. */
export function normalizeLegacySettings(config: Record<string, unknown>): Partial<Settings> {
  const flat: Record<string, unknown> = { ...config };
  // Legacy keeps the unit in a separate key; the engine wants milliseconds.
  if (flat.pollingRateType === "Seconds" && flat.pollingRate !== undefined) flat.pollingRate = Number(flat.pollingRate) * 1000;
  if (flat.pauseOnNotFocus !== undefined) flat.pauseOnUnfocus = flat.pauseOnNotFocus;
  for (const key of ["moduleDisabledList", "filePathAlternatives", "filePathViewAlternatives"]) {
    if (typeof flat[key] === "string") {
      try { flat[key] = JSON.parse(flat[key] as string); } catch { delete flat[key]; }
    }
  }
  // Legacy stores alternatives as a flat [{value:a},{value:b},...] list of pairs.
  for (const key of ["filePathAlternatives", "filePathViewAlternatives"]) {
    const list = flat[key];
    if (Array.isArray(list)) {
      const pairs: { from: string; to: string }[] = [];
      for (let i = 0; i + 1 < list.length; i += 2) {
        pairs.push({ from: String((list[i] as { value: string }).value), to: String((list[i + 1] as { value: string }).value) });
      }
      flat[key] = pairs;
    }
  }
  return coerceLegacy(flat);
}

export function convertLegacyConfig(config: Record<string, unknown>): { settings: Partial<Settings>; watch: WatchInput[] } {
  const { watchList, ...rest } = config;
  return {
    settings: normalizeLegacySettings(rest),
    watch: convertLegacyWatchList((watchList ?? {}) as Record<string, LegacyWatchRow>),
  };
}
