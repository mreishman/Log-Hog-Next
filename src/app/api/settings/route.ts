import { NextResponse } from "next/server";
import { clearBackups, getRawSettings, listBackups, resetSettings, restoreBackup, saveRawSettings } from "@/lib/config-service";
import { SETTING_KEYS } from "@/lib/legacy-settings";

export const dynamic = "force-dynamic";

/** GET → every setting in its original shape. GET ?backups=1 → saved config snapshots. */
export async function GET(req: Request) {
  if (new URL(req.url).searchParams.get("backups")) return NextResponse.json(await listBackups());
  return NextResponse.json(await getRawSettings());
}

/** PATCH {key: value, ...} → save known keys; unknown keys are rejected. */
export async function PATCH(req: Request) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const unknown = Object.keys(body).filter((k) => !SETTING_KEYS.includes(k));
  if (unknown.length) return NextResponse.json({ error: `Unknown settings: ${unknown.join(", ")}` }, { status: 400 });
  return NextResponse.json(await saveRawSettings(body));
}

/** POST {action: "reset" | "clearBackups" | "restore", id?} */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { action?: string; id?: number };
  if (body.action === "reset") return NextResponse.json(await resetSettings());
  if (body.action === "clearBackups") { await clearBackups(); return NextResponse.json({ ok: true }); }
  if (body.action === "restore" && Number.isInteger(body.id)) {
    const restored = await restoreBackup(body.id as number);
    return restored ? NextResponse.json(restored) : NextResponse.json({ error: "Backup not found" }, { status: 404 });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
