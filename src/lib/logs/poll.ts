import type { schema } from "@/db";
import { moduleEnabled, type Settings } from "@/lib/settings";
import { contextFor, extractFileRefs, type FileContext } from "./format";
import { listFiles } from "./list";
import { safePath } from "./paths";
import { lineCount, signature, signatureChanged, tail, tailWithGrep, type FileSignature } from "./read";
import { toBytes, trimLines, trimSize } from "./trim";
import { stat, unlink } from "node:fs/promises";

type Watch = typeof schema.watchEntries.$inferSelect;

export interface PollRequestFile {
  path: string;
  /** Client's last-seen signature; if unchanged the server skips reading. */
  sig?: FileSignature;
  force?: boolean;
}

export interface PollResult {
  path: string;
  log?: string;
  error?: string;
  lineCount?: number;
  sig?: FileSignature;
  unchanged?: boolean;
  fileData?: FileContext[];
  /** "File Info Logging" (enableLogging): trim limit, line count and read time, like the legacy poll.php "data" field. */
  stats?: string;
}

/** Per-file settings after folder-level and per-file overrides are merged (legacy pollCheck.php). */
export interface Effective {
  name: string;
  alert: boolean;
  excludeTrim: boolean;
  grepFilter: string;
  group: string;
}

export interface WatchFile { path: string; entry: Watch; eff: Effective; size: number }

function effectiveFor(path: string, entry: Watch): Effective {
  if (entry.kind === "file") {
    return { name: entry.name, alert: entry.alertEnabled, excludeTrim: entry.excludeTrim, grepFilter: entry.grepFilter, group: entry.groupName };
  }
  const info = entry.fileInfo[path];
  return {
    name: info?.Name ?? "",
    // A folder with alerts off stays off; otherwise the file's own Alert wins (legacy rule).
    alert: entry.alertEnabled ? (info ? info.Alert : true) : false,
    excludeTrim: info ? info.Trim : entry.excludeTrim,
    grepFilter: info?.GrepFilter ?? "",
    group: entry.groupName,
  };
}

/**
 * Expand watch entries into concrete files. Removed files simply disappear from the list (LH-008).
 * Archived entries (SaveGroup) are skipped. Folders with "Auto Delete Files After N days" delete files that have not
 * changed for more than N days, unless the file is marked "Exclude Delete". A file listed directly wins over a folder match.
 */
export async function resolveWatchFiles(entries: Watch[], now = Date.now()): Promise<WatchFile[]> {
  const byPath = new Map<string, WatchFile>();
  for (const entry of entries) {
    if (entry.saveGroup) continue; // archived entries are kept but not polled
    try {
      const base = await safePath(entry.path);
      const found = entry.kind === "folder"
        ? await listFiles(base, { pattern: entry.pattern, recursive: entry.recursive, fileInfo: entry.fileInfo })
        : [base];
      const days = entry.kind === "folder" && /^\d+$/.test(entry.autoDeleteFiles.trim()) ? Number(entry.autoDeleteFiles) : null;
      for (const path of found) {
        let size = 0;
        try {
          const s = await stat(path);
          size = s.size;
          if (days !== null && entry.fileInfo[path]?.Delete !== true && Math.round((now - s.mtimeMs) / 86_400_000) > days) {
            await unlink(path);
            continue;
          }
        } catch {
          continue;
        }
        const existing = byPath.get(path);
        if (existing && (existing.entry.kind === "file" || entry.kind === "folder")) continue;
        byPath.set(path, { path, entry, eff: effectiveFor(path, entry), size });
      }
    } catch {
      /* missing or disallowed paths are skipped */
    }
  }
  return [...byPath.values()];
}

/** `lines` overrides the number of lines returned (legacy "Load More" raises it per log). */
export async function pollFile(file: WatchFile, settings: Settings, prev?: FileSignature, force = false, lines?: number): Promise<PollResult> {
  const { path, eff } = file;
  const slice = lines && lines > 0 ? lines : settings.sliceSize;
  const started = performance.now();
  try {
    const real = await safePath(path);
    const s = await stat(real);
    if (s.size === 0) return { path, log: "", lineCount: 0, sig: await signature(real) };

    if (settings.logTrimOn && !eff.excludeTrim) {
      if (settings.logTrimType === "lines") await trimLines(real, settings.logSizeLimit, settings.buffer);
      else await trimSize(real, toBytes(settings.TrimSize, settings.logSizeLimit), settings.buffer);
    }

    const sig = await signature(real);
    if (!force && !signatureChanged(prev, sig)) return { path, unchanged: true, sig };

    const log = eff.grepFilter
      ? await tailWithGrep(real, slice, eff.grepFilter)
      : await tail(real, slice);
    let fileData: FileContext[] | undefined;
    if (settings.logFormatFileEnable && moduleEnabled(settings, "advancedLogFormatEnabled")) {
      const opts = {
        padding: settings.logFormatFileLinePadding,
        permissions: settings.logFormatFilePermissions,
        alternatives: settings.filePathAlternatives,
        viewAlternatives: settings.filePathViewAlternatives,
      };
      fileData = await Promise.all(extractFileRefs(log).slice(-20).map((r) => contextFor(r, opts)));
    }
    // The server counts the file's lines for "Line count from: PHP" and for File Info Logging; otherwise the browser counts what it loaded.
    const count = !settings.lineCountFromJS || settings.enableLogging ? await lineCount(real) : undefined;
    const stats = settings.enableLogging
      ? `Limit: ${settings.logSizeLimit}(${settings.logSizeLimit + settings.buffer}) ${settings.logTrimType === "lines" ? "lines" : settings.TrimSize} | Line Count: ${count} | Time: ${Math.round(performance.now() - started)}`
      : undefined;
    return { path, log, lineCount: settings.lineCountFromJS ? undefined : count, sig, fileData, stats };
  } catch (e) {
    return { path, error: e instanceof Error ? e.message : "Unknown error" };
  }
}
