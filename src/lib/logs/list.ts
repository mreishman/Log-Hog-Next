import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";

export interface ListOptions {
  pattern: string;
  recursive: boolean;
  /** Per-file overrides (legacy FileInformation); Include:false hides a file. */
  fileInfo?: Record<string, { Include: boolean }>;
}

function compile(pattern: string): RegExp {
  try {
    return new RegExp(pattern || ".");
  } catch {
    return /./;
  }
}

/**
 * Returns absolute paths of matching files.
 * Fixes legacy LH-002: nested files come back as real paths, not numeric keys.
 */
export async function listFiles(dir: string, opts: ListOptions): Promise<string[]> {
  const re = compile(opts.pattern);
  const out: string[] = [];
  const walk = async (current: string) => {
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = join(current, e.name);
      if (e.isDirectory()) {
        if (opts.recursive) await walk(full);
      } else if (e.isFile() && re.test(e.name)) {
        if (opts.fileInfo?.[full]?.Include === false) continue;
        out.push(full);
      }
    }
  };
  await walk(dir);
  return out.sort();
}

export async function isDirectory(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isDirectory();
  } catch {
    return false;
  }
}
