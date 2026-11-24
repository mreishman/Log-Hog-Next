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
