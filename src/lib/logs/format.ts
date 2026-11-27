import { readFile, stat } from "node:fs/promises";
import { normalize } from "node:path";
import { allowedRoots, safePath } from "./paths";

export interface FileRef {
  /** Text as it appeared in the log, e.g. "in /app/x.php:12". */
  match: string;
  path: string;
  line: number;
}

export interface FileContext {
  match: string;
  path: string;
  visiblePath: string;
  line: number;
  lines?: { n: number; text: string }[];
  error?: string;
  permissions?: string;
}

export interface PathAlternative { from: string; to: string }

// "in /path/file.php:123"  /  "at /path/file.js:45:7"  /  "in /path/file.php on line 123"
const COLON = /\b(?:in|at) \(?(\/[^\s:()'"<>]+):(\d{1,10})(?::\d+)?\)?/g;
const ON_LINE = /\b(?:in|at) (\/[^\s:()'"<>]+?) on line (\d{1,10})/g;

/** Unique file/line references found in log text (port of the regexes in legacy post/poll.php). */
export function extractFileRefs(text: string): FileRef[] {
  const seen = new Map<string, FileRef>();
  for (const re of [COLON, ON_LINE]) {
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      if (!seen.has(m[0])) seen.set(m[0], { match: m[0], path: m[1]!, line: Number(m[2]) });
    }
  }
  return [...seen.values()];
}

/** Apply the first alternative whose `from` is a substring and whose result exists. */
export async function mapPath(path: string, alternatives: PathAlternative[]): Promise<string> {
  for (const alt of alternatives) {
    if (alt.from && path.includes(alt.from)) {
      const candidate = normalize(path.replace(alt.from, alt.to)); // one separator style, even on Windows
      try { await stat(candidate); return candidate; } catch { /* try next */ }
    }
  }
  return path;
}

export function viewPath(path: string, alternatives: PathAlternative[]): string {
  for (const alt of alternatives) if (alt.from && path.includes(alt.from)) return path.replace(alt.from, alt.to);
  return path;
}

export async function contextFor(
  ref: FileRef,
  opts: { padding: number; permissions: "never" | "sometimes" | "always"; alternatives: PathAlternative[]; viewAlternatives: PathAlternative[]; roots?: string[] },
): Promise<FileContext> {
  const out: FileContext = { match: ref.match, path: ref.path, visiblePath: viewPath(ref.path, opts.viewAlternatives), line: ref.line };
  const mapped = await mapPath(ref.path, opts.alternatives);
  try {
    // Source files are only readable under the allowed roots (LOGHOG_ROOTS + LOGHOG_SOURCE_ROOTS).
    const extra = (process.env.LOGHOG_SOURCE_ROOTS ?? "").split(",").map((r) => r.trim()).filter(Boolean);
    const real = await safePath(mapped, opts.roots ?? [...allowedRoots(), ...extra]);
    const all = (await readFile(real, "utf8")).split(/\r?\n/);
    if (ref.line > all.length) {
      out.error = "File changed, line no longer in file";
    } else {
      const from = Math.max(1, ref.line - opts.padding);
      const to = Math.min(all.length, ref.line + opts.padding);
      out.lines = all.slice(from - 1, to).map((text, i) => ({ n: from + i, text }));
    }
    if (opts.permissions === "always") out.permissions = await perms(real);
  } catch (e) {
    const err = e as NodeJS.ErrnoException;
    out.error = err.code === "ENOENT" ? "File not found" : err.code === "EACCES" ? "File not readable" : err.message;
    if (opts.permissions !== "never" && (err.code === "EACCES" || opts.permissions === "always")) out.permissions = await perms(mapped);
  }
  return out;
}

async function perms(path: string): Promise<string> {
  try { return (await stat(path)).mode.toString(8).slice(-4); } catch { return ""; }
}
