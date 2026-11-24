import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export interface FileInfo {
  Include: boolean;
  Trim: boolean;
  Delete: boolean;
  Name: string;
  Alert: boolean;
  GrepFilter?: string;
}

/** A profile replaces the legacy `local/profiles/<name>` directory. */
export const profiles = pgTable("profiles", {
  name: text("name").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** One row per setting. Values are validated against zod schemas in src/lib/settings.ts. */
export const settings = pgTable(
  "settings",
  {
    profile: text("profile").notNull().references(() => profiles.name, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value: jsonb("value").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.profile, t.key] })],
);

/** Replaces the serialized `logTrimOn`/watchlist arrays in config.php. */
export const watchEntries = pgTable(
  "watch_entries",
  {
    id: serial("id").primaryKey(),
    profile: text("profile").notNull().references(() => profiles.name, { onDelete: "cascade" }),
    /** Display label; the legacy watchList array key. */
    name: text("name").notNull().default(""),
    path: text("path").notNull(),
    kind: text("kind", { enum: ["file", "folder"] }).notNull().default("file"),
    pattern: text("pattern").notNull().default(".log$"),
    recursive: boolean("recursive").notNull().default(false),
    alertEnabled: boolean("alert_enabled").notNull().default(true),
    excludeTrim: boolean("exclude_trim").notNull().default(false),
    grepFilter: text("grep_filter").notNull().default(""),
    autoDeleteFiles: text("auto_delete_files").notNull().default(""),
    groupName: text("group_name").notNull().default(""),
    /** Per-file overrides for folder watches (legacy FileInformation JSON). */
    fileInfo: jsonb("file_info").$type<Record<string, FileInfo>>().notNull().default({}),
    /** Legacy "Archive" toggle (SaveGroup): the entry is kept in the watch list but not polled. */
    saveGroup: boolean("save_group").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("watch_profile_order").on(t.profile, t.sortOrder)],
);

/** Replaces `backupNumConfig` file copies and the restore flow. */
export const configBackups = pgTable("config_backups", {
  id: serial("id").primaryKey(),
  profile: text("profile").notNull().references(() => profiles.name, { onDelete: "cascade" }),
  snapshot: jsonb("snapshot").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Saved history/archive of log contents (replaces tmp/loghogBackup*). */
export const logHistory = pgTable(
  "log_history",
  {
    id: serial("id").primaryKey(),
    profile: text("profile").notNull().references(() => profiles.name, { onDelete: "cascade" }),
    path: text("path").notNull(),
    kind: text("kind", { enum: ["history", "archive"] }).notNull(),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("history_profile_path").on(t.profile, t.path)],
);
