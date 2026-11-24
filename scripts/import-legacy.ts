import { readFileSync } from "node:fs";
import { addWatch, ensureProfile, saveRawSettings } from "../src/lib/config-service";
import { SETTING_KEYS } from "../src/lib/legacy-settings";
import { convertLegacyConfig } from "../src/lib/legacy";
import { pool } from "../src/db";

const file = process.argv[2];
if (!file) {
  console.error("usage: npm run db:import-legacy -- profile.json   (made by scripts/export-legacy.php)");
  process.exit(1);
}
const { profile, config } = JSON.parse(readFileSync(file, "utf8")) as { profile: string; config: Record<string, unknown> };
const { watch } = convertLegacyConfig(config);
// Settings are kept in their original shape so every legacy option survives the move.
const settings = Object.fromEntries(Object.entries(config).filter(([k]) => SETTING_KEYS.includes(k)));
await ensureProfile(profile);
await saveRawSettings(settings, profile);
for (const w of watch) await addWatch(w, profile);
console.log(`imported profile "${profile}": ${Object.keys(settings).length} settings, ${watch.length} watch entries`);
await pool.end();
