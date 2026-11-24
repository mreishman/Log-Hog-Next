import { access, constants, stat } from "node:fs/promises";
import { relative } from "node:path";
import { NextResponse } from "next/server";
import { listFiles } from "@/lib/logs/list";
import { safePath } from "@/lib/logs/paths";

export const dynamic = "force-dynamic";

type Info = { exists: boolean; type: "file" | "dir" | "unknown"; r: boolean; w: boolean; x: boolean };

async function info(p: string): Promise<Info> {
  try {
    const s = await stat(p);
    const ok = (m: number) => access(p, m).then(() => true, () => false);
    return { exists: true, type: s.isDirectory() ? "dir" : "file", r: await ok(constants.R_OK), w: await ok(constants.W_OK), x: await ok(constants.X_OK) };
  } catch {
    return { exists: false, type: "unknown", r: false, w: false, x: false };
  }
}

/** Status + permissions of a watch location and, for folders, the files its pattern matches (legacy "Files:" list). */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const path = q.get("path") ?? "";
  try {
    const real = await safePath(path);
    const self = await info(real);
    if (self.type !== "dir") return NextResponse.json({ ...self, files: [] });
    const files = await listFiles(real, { pattern: q.get("pattern") ?? ".log$", recursive: q.get("recursive") === "true" });
    return NextResponse.json({ ...self, files: await Promise.all(files.slice(0, 500).map(async (f) => ({ path: f, rel: relative(real, f), ...(await info(f)) }))) });
  } catch {
    return NextResponse.json({ exists: false, type: "unknown", r: false, w: false, x: false, files: [] });
  }
}
