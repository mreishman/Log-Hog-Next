import { and, count, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { DEFAULT_PROFILE, ensureProfile } from "./config-service";

/**
 * First-run setup (legacy setup/ wizard and its setupProcess file).
 * "preStart" = the welcome page, "step1".."step4" = a step, "finished" = done.
 * Stored as a row in the settings table under the legacy key; it is not a user setting, so the settings API never lists it.
 */
export const SETUP_STEPS = ["step1", "step2", "step3", "step4"] as const;
export type SetupState = "preStart" | (typeof SETUP_STEPS)[number] | "finished";
const KEY = "setupProcess";
const VALID: SetupState[] = ["preStart", ...SETUP_STEPS, "finished"];

/**
 * The stored state, or, when none is stored: "preStart" for a new install (nothing saved and nothing watched yet)
 * and "finished" for an install that was configured before setup existed (or imported from the PHP version).
 */
export async function getSetupState(profile = DEFAULT_PROFILE): Promise<SetupState> {
  const [row] = await db.select().from(schema.settings).where(and(eq(schema.settings.profile, profile), eq(schema.settings.key, KEY)));
  if (row && VALID.includes(row.value as SetupState)) return row.value as SetupState;
  const [{ n: watched }] = await db.select({ n: count() }).from(schema.watchEntries).where(eq(schema.watchEntries.profile, profile)) as [{ n: number }];
  const [{ n: saved }] = await db.select({ n: count() }).from(schema.settings).where(eq(schema.settings.profile, profile)) as [{ n: number }];
  return watched > 0 || saved > 0 ? "finished" : "preStart";
}

export async function setSetupState(state: SetupState, profile = DEFAULT_PROFILE): Promise<SetupState> {
  if (!VALID.includes(state)) throw new Error("Invalid setup state");
  await ensureProfile(profile);
  await db
    .insert(schema.settings)
    .values({ profile, key: KEY, value: state })
    .onConflictDoUpdate({ target: [schema.settings.profile, schema.settings.key], set: { value: state, updatedAt: new Date() } });
  return state;
}

export const isValidSetupState = (v: unknown): v is SetupState => VALID.includes(v as SetupState);
