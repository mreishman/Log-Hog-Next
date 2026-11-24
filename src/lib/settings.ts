import { z } from "zod";

/**
 * Typed replacement for core/conf/config.php `$defaultConfig`.
 * Legacy stringly-typed booleans ('true'/'false') become real booleans.
 * Only keys read by the ported features are listed; unknown legacy keys are
 * preserved by the importer under `legacy.*` rather than dropped.
 */
export const settingsSchema = z.object({
  allLogsVisible: z.boolean().default(true),
  autoMoveUpdateLog: z.boolean().default(false),
  backgroundColor: z.string().default("#292929"),
  backgroundHeaderColor: z.string().default("#222222"),
  backgroundPollingRate: z.number().int().min(100).default(5000),
  backupNumConfig: z.number().int().min(0).default(5),
  buffer: z.number().int().min(0).default(500),
  caseInsensitiveSearch: z.boolean().default(true),
  clearFilterValueOnClose: z.boolean().default(true),
  dateTextBold: z.boolean().default(true),
  dateTextFormat: z.string().default("MM/|DD/|YYYY |hh:|mm:|ss"),
  dateTextFormatEnable: z.boolean().default(true),
  dateTextGroup: z.boolean().default(true),
  defaultNewAddAlertEnabled: z.boolean().default(true),
  defaultNewAddExcludeTrim: z.boolean().default(false),
  defaultNewAddPattern: z.string().default(".log$"),
  defaultNewAddRecursive: z.boolean().default(false),
  defaultNewPathFile: z.string().default("/var/"),
  defaultNewPathFolder: z.string().default("/var/"),
  enableLogging: z.boolean().default(false),
  filePathAlternatives: z.array(z.object({ from: z.string(), to: z.string() })).default([]),
  filePathViewAlternatives: z.array(z.object({ from: z.string(), to: z.string() })).default([]),
  filterContentHighlight: z.boolean().default(true),
  filterContentLimit: z.boolean().default(true),
  filterDefault: z.enum(["content", "title"]).default("content"),
  filterInvert: z.boolean().default(false),
  flashTitleUpdateLog: z.boolean().default(false),
  pollingRate: z.number().int().min(100).default(500),
  sliceSize: z.number().int().min(1).default(500),
  logTrimOn: z.boolean().default(false),
  logTrimType: z.enum(["lines", "size"]).default("lines"),
  logSizeLimit: z.number().int().min(1).default(2000),
  TrimSize: z.enum(["K", "KB", "M", "MB"]).default("K"),
  moduleDisabledList: z.array(z.string()).default([]),
  saveTmpLogOnClear: z.boolean().default(true),
  pauseOnUnfocus: z.boolean().default(true),
  /** "Line count from": true = the browser counts the lines it loaded (cheaper), false = the server counts the whole file. */
  lineCountFromJS: z.boolean().default(true),
  logFormatFileEnable: z.boolean().default(false),
  logFormatFileLinePadding: z.number().int().min(0).max(50).default(3),
  logFormatFilePermissions: z.enum(["never", "sometimes", "always"]).default("sometimes"),
});

/** Legacy module keys (the old per-module module.json files). A module is on unless listed in moduleDisabledList. */
export const MODULES = [
  { key: "advancedLogFormatEnabled", name: "Advanced log format (file context)" },
  { key: "enableHistory", name: "History & archive" },
  { key: "enableMultiLog", name: "Multi-log view" },
  { key: "oneLogEnable", name: "One-log view" },
  { key: "rightClickMenuEnable", name: "Right-click menu" },
  { key: "filterEnabled", name: "Filter" },
] as const;
export type ModuleKey = (typeof MODULES)[number]["key"];
export const moduleEnabled = (s: { moduleDisabledList: string[] }, key: ModuleKey) => !s.moduleDisabledList.includes(key);

export type Settings = z.infer<typeof settingsSchema>;
export const defaultSettings: Settings = settingsSchema.parse({});

/** Convert legacy PHP values ('true'/'false'/'12') to the schema's types before parsing. */
export function coerceLegacy(raw: Record<string, unknown>): Partial<Settings> {
  const shape = settingsSchema.shape;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!(key in shape)) continue;
    let v: unknown = value;
    if (v === "true") v = true;
    else if (v === "false") v = false;
    else if (typeof v === "string" && /^-?\d+$/.test(v) && shape[key as keyof typeof shape] instanceof z.ZodDefault) {
      const inner = (shape[key as keyof typeof shape] as z.ZodDefault<z.ZodTypeAny>)._def.innerType;
      if (inner instanceof z.ZodNumber) v = Number(v);
    }
    out[key] = v;
  }
  const result = settingsSchema.partial().safeParse(out);
  return result.success ? result.data : {};
}
