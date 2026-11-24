import { readFile } from "node:fs/promises";
import { NextResponse } from "next/server";
import { deleteHistory, getHistory, listHistory, type HistoryKind } from "@/lib/history";
import { diffLines } from "@/lib/logs/diff";
import { safePath } from "@/lib/logs/paths";

export const dynamic = "force-dynamic";

const kindOf = (v: string | null): HistoryKind | null => (v === "history" || v === "archive" ? v : null);

/** GET ?kind=history|archive → list; GET ?id=N[&diff=1] → content (and diff against the file as it is now). */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const id = q.get("id");
  if (id) {
    const row = await getHistory(Number(id));
    if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
    let diff;
    if (q.get("diff")) {
      try {
        diff = diffLines(row.content, await readFile(await safePath(row.path), "utf8"));
      } catch {
        diff = null; // file no longer exists
      }
    }
    return NextResponse.json({ ...row, diff });
  }
  const kind = kindOf(q.get("kind"));
  if (!kind) return NextResponse.json({ error: "kind required" }, { status: 400 });
  return NextResponse.json(await listHistory(kind));
}

export async function DELETE(req: Request) {
  const q = new URL(req.url).searchParams;
  const id = q.get("id");
  const kind = kindOf(q.get("kind"));
  if (!id && !kind) return NextResponse.json({ error: "id or kind required" }, { status: 400 });
  await deleteHistory({ id: id ? Number(id) : undefined, kind: kind ?? undefined });
  return NextResponse.json({ ok: true });
}
