import { and, desc, eq } from "drizzle-orm";
import { readFile, stat } from "node:fs/promises";
import { db, schema } from "@/db";
import { DEFAULT_PROFILE, ensureProfile } from "./config-service";

export type HistoryKind = "history" | "archive";
const MAX_BYTES = 5 * 1024 * 1024;

/** Snapshot a file's content (last 5 MB) before it is cleared/deleted. */
export async function snapshotFile(path: string, kind: HistoryKind, profile = DEFAULT_PROFILE, keep?: number): Promise<number | null> {
  const { size } = await stat(path);
  if (size === 0) return null;
  let content = await readFile(path, "utf8");
  if (size > MAX_BYTES) content = content.slice(-MAX_BYTES);
  await ensureProfile(profile);
  const [row] = await db.insert(schema.logHistory).values({ profile, path, kind, content }).returning({ id: schema.logHistory.id });
  if (keep !== undefined && keep >= 0) {
    // retention: keep only the newest `keep` snapshots of this file for this kind
    const old = await db.select({ id: schema.logHistory.id }).from(schema.logHistory)
      .where(and(eq(schema.logHistory.profile, profile), eq(schema.logHistory.kind, kind), eq(schema.logHistory.path, path)))
      .orderBy(desc(schema.logHistory.id)).offset(Math.max(1, keep));
    for (const o of old) await db.delete(schema.logHistory).where(eq(schema.logHistory.id, o.id));
  }
  return row?.id ?? null;
}

export async function listHistory(kind: HistoryKind, profile = DEFAULT_PROFILE) {
  const rows = await db
    .select({ id: schema.logHistory.id, path: schema.logHistory.path, createdAt: schema.logHistory.createdAt, content: schema.logHistory.content })
    .from(schema.logHistory)
    .where(and(eq(schema.logHistory.profile, profile), eq(schema.logHistory.kind, kind)))
    .orderBy(desc(schema.logHistory.id));
  return rows.map(({ content, ...r }) => ({ ...r, bytes: Buffer.byteLength(content) }));
}

export async function getHistory(id: number, profile = DEFAULT_PROFILE) {
  const [row] = await db.select().from(schema.logHistory).where(and(eq(schema.logHistory.id, id), eq(schema.logHistory.profile, profile)));
  return row ?? null;
}

export async function deleteHistory(opts: { id?: number; kind?: HistoryKind }, profile = DEFAULT_PROFILE) {
  const base = eq(schema.logHistory.profile, profile);
  if (opts.id !== undefined) await db.delete(schema.logHistory).where(and(base, eq(schema.logHistory.id, opts.id)));
  else if (opts.kind) await db.delete(schema.logHistory).where(and(base, eq(schema.logHistory.kind, opts.kind)));
}
