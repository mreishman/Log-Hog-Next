import { unlink } from "node:fs/promises";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getRawSettings, getSettings, listWatch } from "@/lib/config-service";
import { snapshotFile } from "@/lib/history";
import { resolveWatchFiles } from "@/lib/logs/poll";
import { clearFile } from "@/lib/logs/trim";
import { moduleEnabled } from "@/lib/settings";

const body = z.object({ action: z.enum(["clear", "delete", "save"]), path: z.string() });

export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const { action, path } = parsed.data;
  const files = await resolveWatchFiles(await listWatch());
  if (!files.some((f) => f.path === path)) return NextResponse.json({ error: "Not a watched file" }, { status: 404 });
  try {
    const settings = await getSettings();
    const rawS = await getRawSettings();
    const keepHist = Number(rawS.saveTmpLogNum ?? 2);
    const keepArch = String(rawS.saveArchiveLogLimit ?? "true") === "false" ? undefined : Number(rawS.saveArchiveLogNum ?? 5);
    // "Save a copy" stores one history snapshot and nothing else.
    if (action === "save") {
      await snapshotFile(path, "history", undefined, keepHist);
      return NextResponse.json({ ok: true });
    }
    // History keeps cleared logs, archive keeps deleted ones (legacy tmp/loghogBackup{History,Archive}Logs).
    if (settings.saveTmpLogOnClear && moduleEnabled(settings, "enableHistory")) {
      await snapshotFile(path, action === "clear" ? "history" : "archive", undefined, action === "clear" ? keepHist : keepArch);
    }
    if (action === "clear") await clearFile(path);
    else await unlink(path);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 500 });
  }
}
