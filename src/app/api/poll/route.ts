import { NextResponse } from "next/server";
import { z } from "zod";
import { getSettings, listWatch } from "@/lib/config-service";
import { pollFile, resolveWatchFiles } from "@/lib/logs/poll";

export const dynamic = "force-dynamic";

const body = z.object({
  sigs: z.record(z.string(), z.object({ size: z.number(), mtimeMs: z.number(), ino: z.number() })).default({}),
  force: z.boolean().default(false),
  /** Only read these files (the loading screen pre-loads logs one at a time). */
  only: z.array(z.string()).optional(),
  /** Return the file list and sizes without reading any log. */
  listOnly: z.boolean().default(false),
  /** Per-file line counts larger than the configured slice size ("Load More"). */
  lines: z.record(z.string(), z.number().int().min(1).max(1_000_000)).default({}),
});

/** Polls every watched file. Only files reachable through the saved watch list can be read. */
export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const { sigs, force, only, listOnly, lines } = parsed.data;
  const [settings, entries] = await Promise.all([getSettings(), listWatch()]);
  const files = await resolveWatchFiles(entries);
  const wanted = listOnly ? [] : only ? files.filter((f) => only.includes(f.path)) : files;
  const results = await Promise.all(wanted.map((f) => pollFile(f, settings, sigs[f.path], force, lines[f.path])));
  return NextResponse.json({
    files: files.map((f) => ({ path: f.path, name: f.eff.name, group: f.eff.group, alert: f.eff.alert, size: f.size })),
    results,
  });
}
