import { and, asc, desc, eq, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { normalizeLegacySettings } from "./legacy";
import { asNum, rawDefaults, SETTING_KEYS, type RawSettings } from "./legacy-settings";
import { defaultSettings, settingsSchema, type Settings } from "./settings";

export const DEFAULT_PROFILE = "default";

export async function ensureProfile(profile: string): Promise<void> {
  await db.insert(schema.profiles).values({ name: profile }).onConflictDoNothing();
}

/** Every known setting in its original (PHP-era) shape: defaults overlaid with stored values. */
export async function getRawSettings(profile = DEFAULT_PROFILE): Promise<RawSettings> {
  const rows = await db.select().from(schema.settings).where(eq(schema.settings.profile, profile));
  const merged = rawDefaults();
  for (const row of rows) if (SETTING_KEYS.includes(row.key)) merged[row.key] = row.value;
  return merged;
}

/** Typed subset used by the log engine, derived from the raw values. */
export async function getSettings(profile = DEFAULT_PROFILE): Promise<Settings> {
  const raw = await getRawSettings(profile);
  const parsed = settingsSchema.safeParse({ ...defaultSettings, ...normalizeLegacySettings(raw) });
  return parsed.success ? parsed.data : defaultSettings;
}

export async function saveRawSettings(patch: RawSettings, profile = DEFAULT_PROFILE): Promise<RawSettings> {
  await ensureProfile(profile);
  await snapshot(profile);
  await db.transaction(async (tx) => {
    for (const [key, value] of Object.entries(patch)) {
      if (!SETTING_KEYS.includes(key) || value === undefined) continue;
      await tx
        .insert(schema.settings)
        .values({ profile, key, value })
        .onConflictDoUpdate({ target: [schema.settings.profile, schema.settings.key], set: { value, updatedAt: new Date() } });
    }
  });
  return getRawSettings(profile);
}

export async function resetSettings(profile = DEFAULT_PROFILE): Promise<RawSettings> {
  await ensureProfile(profile);
  await snapshot(profile);
  await db.delete(schema.settings).where(and(eq(schema.settings.profile, profile), ne(schema.settings.key, "setupProcess")));   // setup progress is not a setting
  return getRawSettings(profile);
}

export async function listBackups(profile = DEFAULT_PROFILE) {
  return db
    .select({ id: schema.configBackups.id, createdAt: schema.configBackups.createdAt })
    .from(schema.configBackups)
    .where(eq(schema.configBackups.profile, profile))
    .orderBy(desc(schema.configBackups.id));
}

export async function restoreBackup(id: number, profile = DEFAULT_PROFILE): Promise<RawSettings | null> {
  const [row] = await db
    .select()
    .from(schema.configBackups)
    .where(and(eq(schema.configBackups.id, id), eq(schema.configBackups.profile, profile)));
  if (!row) return null;
  await db.delete(schema.settings).where(and(eq(schema.settings.profile, profile), ne(schema.settings.key, "setupProcess")));   // setup progress is not a setting
  return saveRawSettings(row.snapshot as RawSettings, profile);
}

export async function clearBackups(profile = DEFAULT_PROFILE) {
  await db.delete(schema.configBackups).where(eq(schema.configBackups.profile, profile));
}

/** Keep the last `backupNumConfig` snapshots, mirroring the legacy config backup behaviour. */
async function snapshot(profile: string): Promise<void> {
  const current = await getRawSettings(profile);
  await db.insert(schema.configBackups).values({ profile, snapshot: current });
  const keep = Math.max(asNum(current.backupNumConfig, 5), 1);
  const rows = await db
    .select({ id: schema.configBackups.id })
    .from(schema.configBackups)
    .where(eq(schema.configBackups.profile, profile))
    .orderBy(desc(schema.configBackups.id));
  for (const old of rows.slice(keep)) {
    await db.delete(schema.configBackups).where(eq(schema.configBackups.id, old.id));
  }
}

export async function listWatch(profile = DEFAULT_PROFILE) {
  return db
    .select()
    .from(schema.watchEntries)
    .where(eq(schema.watchEntries.profile, profile))
    .orderBy(asc(schema.watchEntries.sortOrder), asc(schema.watchEntries.id));
}

export type WatchInput = Omit<typeof schema.watchEntries.$inferInsert, "id" | "profile">;

export async function addWatch(input: WatchInput, profile = DEFAULT_PROFILE) {
  await ensureProfile(profile);
  const [row] = await db.insert(schema.watchEntries).values({ ...input, profile }).returning();
  return row;
}

/** Replace the whole watch list (the legacy "Save Changes" button): keeps ids, deletes removed rows, order = array order. */
export async function replaceWatch(entries: (WatchInput & { id?: number })[], profile = DEFAULT_PROFILE) {
  await ensureProfile(profile);
  return db.transaction(async (tx) => {
    const existing = await tx.select({ id: schema.watchEntries.id }).from(schema.watchEntries).where(eq(schema.watchEntries.profile, profile));
    const keep = new Set(entries.map((e) => e.id).filter((x): x is number => typeof x === "number"));
    for (const row of existing) if (!keep.has(row.id)) await tx.delete(schema.watchEntries).where(eq(schema.watchEntries.id, row.id));
    const existingIds = new Set(existing.map((e) => e.id));
    for (const [i, entry] of entries.entries()) {
      const { id, ...values } = entry;
      if (id !== undefined && existingIds.has(id)) {
        await tx.update(schema.watchEntries).set({ ...values, sortOrder: i }).where(and(eq(schema.watchEntries.id, id), eq(schema.watchEntries.profile, profile)));
      } else {
        await tx.insert(schema.watchEntries).values({ ...values, sortOrder: i, profile });
      }
    }
    return tx.select().from(schema.watchEntries).where(eq(schema.watchEntries.profile, profile)).orderBy(asc(schema.watchEntries.sortOrder), asc(schema.watchEntries.id));
  });
}

export async function updateWatch(id: number, input: WatchInput, profile = DEFAULT_PROFILE) {
  const [row] = await db
    .update(schema.watchEntries)
    .set(input)
    .where(and(eq(schema.watchEntries.id, id), eq(schema.watchEntries.profile, profile)))
    .returning();
  return row ?? null;
}

export async function removeWatch(id: number, profile = DEFAULT_PROFILE) {
  await db.delete(schema.watchEntries).where(and(eq(schema.watchEntries.id, id), eq(schema.watchEntries.profile, profile)));
}
