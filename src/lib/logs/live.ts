import { watch, type FSWatcher } from "node:fs";
import { dirname } from "node:path";
import { getSettings, listWatch } from "@/lib/config-service";
import { safePath } from "./paths";
import { resolveWatchFiles } from "./poll";

const listeners = new Set<() => void>();
const watchers = new Map<string, FSWatcher>();
let reconciliation: ReturnType<typeof setInterval> | undefined;
let snapshot: ReturnType<typeof scan> | undefined;
let latestScan: ReturnType<typeof scan> | undefined;
let subscriptionCycle = 0;

function invalidate() {
  snapshot = undefined;
  for (const listener of listeners) listener();
}

async function scan(cycle: number) {
  const [settings, entries] = await Promise.all([getSettings(), listWatch()]);
  const directories = new Map<string, boolean>();
  for (const entry of entries) {
    if (entry.saveGroup) continue;
    const folder = entry.kind === "folder";
    const path = await safePath(folder ? entry.path : dirname(entry.path)).catch(() => undefined);
    if (path) directories.set(path, Boolean(directories.get(path) || (folder && entry.recursive)));
  }
  if (listeners.size && cycle === subscriptionCycle) {
    const wanted = new Set<string>();
    for (const [path, recursive] of directories) {
      const key = JSON.stringify([path, recursive]);
      wanted.add(key);
      if (watchers.has(key)) continue;
      try {
        const watcher = watch(path, { recursive, persistent: false }, (event) => {
          if (watchers.get(key) !== watcher) return;
          if (event === "rename") {
            watchers.delete(key);
            watcher.close();
          }
          invalidate();
        });
        watchers.set(key, watcher);
        watcher.on("error", () => {
          if (watchers.get(key) === watcher) watchers.delete(key);
          watcher.close();
        });
      } catch {
        // Reconciliation also covers unavailable directories and unsupported mounts.
      }
    }
    for (const [key, watcher] of watchers) {
      if (wanted.has(key)) continue;
      watchers.delete(key);
      watcher.close();
    }
  }
  const files = await resolveWatchFiles(entries);
  return { settings, files, config: JSON.stringify([settings, entries]) };
}

export function liveSnapshot() {
  if (snapshot) return snapshot;
  const cycle = subscriptionCycle;
  const pending = latestScan
    ? latestScan.catch(() => undefined).then(() => scan(cycle))
    : scan(cycle);
  latestScan = pending;
  snapshot = pending;
  void pending.catch(() => { if (snapshot === pending) snapshot = undefined; }).finally(() => {
    if (latestScan === pending) latestScan = undefined;
  });
  return pending;
}

export function subscribeToLogs(listener: () => void) {
  // A reconnect after a manual action needs fresh file metadata even on a silent mount.
  if (!latestScan) snapshot = undefined;
  listeners.add(listener);
  reconciliation ??= setInterval(invalidate, 15_000);
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    subscriptionCycle++;
    clearInterval(reconciliation);
    reconciliation = undefined;
    snapshot = undefined;
    for (const watcher of watchers.values()) watcher.close();
    watchers.clear();
  };
}
