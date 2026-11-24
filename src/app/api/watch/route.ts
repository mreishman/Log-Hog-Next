import { NextResponse } from "next/server";
import { addWatch, listWatch, removeWatch, updateWatch } from "@/lib/config-service";
import { watchSchema } from "@/lib/watch-schema";
import { safePath } from "@/lib/logs/paths";

export const dynamic = "force-dynamic";


export async function GET() {
  return NextResponse.json(await listWatch());
}

export async function POST(req: Request) {
  const parsed = watchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  try {
    await safePath(parsed.data.path);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Invalid path" }, { status: 400 });
  }
  return NextResponse.json(await addWatch(parsed.data), { status: 201 });
}

/** PUT → update an existing entry by id (path may change). */
export async function PUT(req: Request) {
  const raw = (await req.json().catch(() => null)) as { id?: number } | null;
  const parsed = watchSchema.safeParse(raw);
  if (!parsed.success || !raw || !Number.isInteger(raw.id)) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  try { await safePath(parsed.data.path); } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Invalid path" }, { status: 400 }); }
  const row = await updateWatch(raw.id as number, parsed.data);
  return row ? NextResponse.json(row) : NextResponse.json({ error: "Not found" }, { status: 404 });
}

export async function DELETE(req: Request) {
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!Number.isInteger(id)) return NextResponse.json({ error: "id required" }, { status: 400 });
  await removeWatch(id);
  return NextResponse.json({ ok: true });
}
