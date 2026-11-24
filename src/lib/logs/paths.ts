import { realpath } from "node:fs/promises";
import { resolve, sep } from "node:path";

export function allowedRoots(): string[] {
  return (process.env.LOGHOG_ROOTS ?? "/var/www/logs")
    .split(",")
    .map((r) => r.trim())
    .filter(Boolean)
    .map((r) => resolve(r));
}

/** Resolve symlinks and ensure the target lives under an allowed root. Throws otherwise. */
export async function safePath(input: string, roots = allowedRoots()): Promise<string> {
  if (input.includes("\0")) throw new Error("Invalid path");
  const real = await realpath(resolve(input));
  const rootsReal = await Promise.all(roots.map((r) => realpath(r).catch(() => r)));
  if (!rootsReal.some((r) => real === r || real.startsWith(r + sep))) {
    throw new Error("Path is outside the allowed log roots");
  }
  return real;
}

/** Lexical check (no filesystem access) so entries for not-yet-existing paths can still be saved. */
export function insideRoots(input: string, roots = allowedRoots()): boolean {
  if (input.includes("\0")) return false;
  const p = resolve(input);
  return roots.some((r) => p === r || p.startsWith(r + sep));
}
