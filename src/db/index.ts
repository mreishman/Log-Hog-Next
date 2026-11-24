import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { __loghogPool?: Pool };

export const pool =
  globalForDb.__loghogPool ??
  new Pool({ connectionString: process.env.DATABASE_URL ?? "postgres://loghog:loghog@localhost:5432/loghog" });

if (process.env.NODE_ENV !== "production") globalForDb.__loghogPool = pool;

export const db = drizzle(pool, { schema });
export { schema };
