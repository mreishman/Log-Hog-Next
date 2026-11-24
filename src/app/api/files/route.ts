import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { NextResponse } from "next/server";
import { allowedRoots, safePath } from "@/lib/logs/paths";

export const dynamic = "force-dynamic";

/** Directory browser for the "add to watch list" picker. No path = list the allowed roots. */
export async function GET(req: Request) {
  const path = new URL(req.url).searchParams.get("path");
  if (!path) return NextResponse.json({ path: "", entries: allowedRoots().map((r) => ({ name: r, type: "dir" })) });
  try {
    const real = await safePath(path);
    const entries = await readdir(real, { withFileTypes: true });
    return NextResponse.json({
      path: real,
      entries: entries.map((e) => ({ name: join(real, e.name), type: e.isDirectory() ? "dir" : "file" })).sort((a, b) => a.name.localeCompare(b.name)),
    });
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    const msg = code === "ENOENT" ? "Folder not found" : code === "ENOTDIR" ? "Not a folder" : code === "EACCES" || code === "EPERM" ? "Permission denied" : e instanceof Error ? e.message : "Cannot read directory";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
