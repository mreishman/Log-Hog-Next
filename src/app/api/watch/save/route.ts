import { NextResponse } from "next/server";
import { z } from "zod";
import { replaceWatch } from "@/lib/config-service";
import { insideRoots } from "@/lib/logs/paths";
import { watchSchema } from "@/lib/watch-schema";

export const dynamic = "force-dynamic";

const body = z.object({ entries: z.array(watchSchema.extend({ id: z.number().int().optional() })) });

/** The legacy watch list form saves every row at once ("Save Changes"). */
export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid watch list" }, { status: 400 });
  const bad = parsed.data.entries.find((e) => !insideRoots(e.path));
  if (bad) return NextResponse.json({ error: `${bad.path} is outside the allowed log roots` }, { status: 400 });
  return NextResponse.json(await replaceWatch(parsed.data.entries.map((e, i) => ({ ...e, sortOrder: i }))));
}
