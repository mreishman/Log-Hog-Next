# Log-Hog-Next Next

Next.js (App Router) + TypeScript rewrite of the original PHP Log-Hog. Configuration lives in PostgreSQL instead of generated PHP files.

## Run

```sh
docker compose up -d --build        # app on http://localhost:1337, Postgres in a named volume
```

Local development:

```sh
cp .env.example .env
docker compose up -d db
npm install
npm run db:migrate
npm run dev
npm test
```

`LOGHOG_ROOTS` limits which directories can be watched or read (default `/var/www/logs`). Set `LOGHOG_PASSWORD` to require a shared password (HTTP Basic).

## Migrating from the PHP version

The only PHP left is `scripts/export-legacy.php`, a one-off exporter (needs `php` on the machine that has the old install).


```sh
php scripts/export-legacy.php /old/local/profiles/default/conf/config.php > default.json
npm run db:import-legacy -- default.json
```

Legacy `'true'`/`'false'` strings become booleans, the `watchList` array becomes `watch_entries` rows, and the `HHVM` template row is skipped.

## Theming

Only the default theme is supported. Its colours are CSS variables in `src/styles/*.css` (the original stylesheets, reused verbatim); the legacy theme system (Aqua, Areo, Glossy, Ocean, Space, Steampunk, Terminal, custom themes) is intentionally not ported, and legacy theme settings are ignored on import.

## Layout

| Legacy PHP | Replacement |
| --- | --- |
| `core/conf/config.php`, `local/profiles/*/conf/config.php` | `settings` table + `src/lib/settings.ts` (zod) |
| `watchList` array | `watch_entries` table |
| `ConfigBackup` module | `config_backups` table |
| History/archives in `tmp/` | `log_history` table |
| `core/php/class/poll.php`, `post/poll.php` | `src/lib/logs/*`, `POST /api/poll` |
| `diff.php` | `src/lib/logs/diff.ts` |

Fixed by design: shell injection via file names (no `shell_exec`; all reads are in-process), LH-001/002/006/008/009.

## Features

- Watch files and folders (pattern, recursive, per-watch grep filter), live tail with unread badges and optional title flash
- Single, One-log (recent updates from all logs) and Multi-log (grid, up to 3x3) views
- Filter with highlight, right-click menu, pause on unfocus
- Auto-trim by lines or size; clear/delete with history and archive (stored in PostgreSQL, with diff against the current file)
- Source context for file references in log lines (`in /app/x.php:12`); set `LOGHOG_SOURCE_ROOTS` to allow reading source outside `LOGHOG_ROOTS`
- Config backups and restore; modules can be switched off in Settings

Not carried over from the PHP version: custom themes (default only), setup wizard, in-app updater, Docker-Hub publishing scripts. The PHP version is in git history (`36b8e67`).

`docs/screenshots` still show the PHP interface and need refreshing.
