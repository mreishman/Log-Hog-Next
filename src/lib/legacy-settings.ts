import defs from "./legacyDefs.json";

/**
 * Settings schema extracted from the original app (core/php/defaultConfData.php):
 * menu groups -> sections -> variables, plus every default value.
 * Values are stored in the original shape ('true'/'false' strings, numbers) so the
 * generated settings screens behave exactly like the PHP ones.
 */
export type RawSettings = Record<string, unknown>;

export interface Option { value: string | number; name: string | number }
export interface VarDef {
  key?: string; id?: string; name?: string; type?: string; info?: string; postText?: string;
  options?: Option[] | Record<string, Option>;
}
export interface RowDef {
  type: "single" | "grouped" | "linked" | "action" | "custom";
  var?: VarDef & { href?: string; onClick?: string };
  vars?: RowDef[] | Record<string, RowDef> | VarDef[];
  info?: string; name?: string; id?: string; custom?: string;
}
export interface SectionDef {
  id: string; name: string;
  menu: { groups: string[]; id: string; display: boolean; name: string };
  vars: RowDef[] | Record<string, RowDef>;
}
export interface GroupDef { name: string; display: boolean }

export const GROUPS = defs.groups as unknown as Record<string, GroupDef>;
export const SECTIONS = defs.sections as unknown as Record<string, SectionDef>;
export const DEFAULTS = defs.defaults as unknown as RawSettings;

/** Keys that are managed elsewhere (watch list table) or are not user settings. */
const EXCLUDED = new Set(["watchList", "configVersion", "cssVersion", "themeVersion", "currentTheme", "currentThemeBase", "displayName"]);
export const SETTING_KEYS = Object.keys(DEFAULTS).filter((k) => !EXCLUDED.has(k));

export const toList = <T,>(v: T[] | Record<string, T> | undefined): T[] => (Array.isArray(v) ? v : v ? Object.values(v) : []);
export const optionsOf = (v: VarDef): Option[] => toList(v.options);

export function rawDefaults(): RawSettings {
  const out: RawSettings = {};
  for (const k of SETTING_KEYS) out[k] = DEFAULTS[k];
  return out;
}

export function sectionsByGroup(): { key: string; group: GroupDef; sections: SectionDef[] }[] {
  return Object.entries(GROUPS).map(([key, group]) => ({
    key,
    group,
    sections: Object.values(SECTIONS).filter((s) => s.menu.groups.includes(key)),
  }));
}

export const asBool = (v: unknown, fallback = false): boolean => (v === true || v === "true" ? true : v === false || v === "false" ? false : fallback);
export const asNum = (v: unknown, fallback = 0): number => {
  const n = typeof v === "number" ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : fallback;
};
export function asList(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v === "string") { try { const p = JSON.parse(v); return Array.isArray(p) ? p.map(String) : []; } catch { return []; } }
  return [];
}
export const moduleOff = (raw: RawSettings, key: string) => asList(raw.moduleDisabledList).includes(key);

/** Confirmation prompts: popupWarnings is true (always ask), false (never ask) or custom (per-prompt switches). */
export function warnOn(raw: RawSettings, key: "saveSettings" | "blankFolder" | "deleteLog" | "removeFolder" | "versionCheck"): boolean {
  const mode = String(raw.popupWarnings ?? "true");
  if (mode === "false") return false;
  if (mode === "custom") return asBool(raw[key], true);
  return true;
}

/** Turns the Date Text Format choice (preset, hidden or custom pieces) into a template, or null to hide timestamps. */
export function dateTemplate(raw: RawSettings): string | null {
  const DEFAULT = "MM/|DD/|YYYY |hh:|mm:|ss";
  const v = String(raw.dateTextFormat ?? DEFAULT);
  if (v === "hidden") return null;
  if (v === "default") return DEFAULT;
  if (v !== "custom") return v;
  const none = (x: unknown) => (String(x ?? "none") === "none" ? "" : String(x));
  const parts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const m = none(raw[`DateFormat-${i}-M`]);
    if (m) parts.push(none(raw[`DateFormat-${i}-D1`]) + m + none(raw[`DateFormat-${i}-D2`]));
  }
  return parts.length ? parts.join("|") : DEFAULT;
}

/* ---- Log tab colour themes (legacy "Folder Color Options") ---- */
export interface TabColor { background: string; fontColor: string }
export interface FolderTheme {
  main: Record<string, TabColor>;
  highlight: Record<string, TabColor>;        // the selected tab
  active: Record<string, TabColor>;           // a tab with new updates
  highlightActive: Record<string, TabColor>;  // selected tab with new updates
}
export function folderThemes(raw: RawSettings): Record<string, FolderTheme> {
  let v: unknown = raw.folderColorArrays;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { v = null; } }
  const saved = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, FolderTheme>) : {};
  // Built-in rows always exist (a saved copy overrides their colours); custom rows follow them.
  return { ...(DEFAULTS.folderColorArrays as Record<string, FolderTheme>), ...saved };
}
export function currentFolderTheme(raw: RawSettings): FolderTheme | null {
  const all = folderThemes(raw);
  return all[String(raw.currentFolderColorTheme)] ?? Object.values(all)[0] ?? null;
}

/* ---- Multi-log layout presets (legacy logLoadLayout): layout -> window -> log path for versions A, B and C ---- */
export type LayoutLetter = "A" | "B" | "C";
export type LayoutPresets = Record<string, Record<LayoutLetter, string>[]>;
export const LAYOUTS = [1, 2, 3].flatMap((r) => [1, 2, 3].map((c) => `${r}x${c}`));
export const windowCount = (layout: string) => layout.split("x").reduce((a, n) => a * (parseInt(n, 10) || 1), 1);
export function layoutPresets(raw: RawSettings): LayoutPresets {
  let v: unknown = raw.logLoadLayout;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { v = null; } }
  return v && typeof v === "object" && !Array.isArray(v) ? (v as LayoutPresets) : {};
}
/** Preset log for one window, or "" when none is set. */
export const presetFor = (p: LayoutPresets, layout: string, win: number, letter: LayoutLetter) => String(p[layout]?.[win]?.[letter] ?? "");
