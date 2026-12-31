import { appendFile, mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type APIResponse } from "@playwright/test";

const root = "/var/www/logs";
const nested = `${root}/nested/worker.log`;
const web = `${root}/web log.log`;
const empty = `${root}/empty.log`;
const ignored = `${root}/ignored.txt`;
const fixture = process.env.LOGHOG_LOG_DIR;

async function json(response: APIResponse) {
  expect(response.ok(), `${response.url()} returned ${response.status()}`).toBe(true);
  return response.json();
}

test.describe.serial("packaged Log-Hog", () => {
  test.beforeAll(async () => {
    if (!fixture) throw new Error("Set LOGHOG_LOG_DIR to the fixture directory mounted by the test Compose project");
    await mkdir(join(fixture, "nested"), { recursive: true });
    await Promise.all([
      writeFile(join(fixture, "web log.log"), "INFO request received\nWARN queue slow\n"),
      writeFile(join(fixture, "nested", "worker.log"), "INFO worker ready\n"),
      writeFile(join(fixture, "empty.log"), ""),
      writeFile(join(fixture, "ignored.txt"), "must not appear\n"),
    ]);
  });

  test("setup, settings backups, watch validation, and history", async ({ request }) => {
    expect(await json(await request.get("/api/setup"))).toEqual({ state: "preStart" });
    expect((await request.post("/api/setup", { data: { state: "invalid" } })).status()).toBe(400);
    expect(await json(await request.post("/api/setup", { data: { state: "finished" } }))).toEqual({ state: "finished" });
    expect(await json(await request.get("/api/setup"))).toEqual({ state: "finished" });
    expect((await request.get("/img/watchlist.png")).ok()).toBe(true);
    expect((await request.get("/update/updater.php")).status()).toBe(404);
    expect((await request.get("/api/files", { params: { path: "/etc" } })).status()).toBe(400);
    expect((await request.patch("/api/settings", { data: { unknownSetting: true } })).status()).toBe(400);
    const original = await json(await request.get("/api/settings"));
    await json(await request.patch("/api/settings", { data: { sliceSize: 73 } }));
    expect((await json(await request.get("/api/settings"))).sliceSize).toBe(73);
    const [backup] = await json(await request.get("/api/settings?backups=1"));
    expect((await json(await request.post("/api/settings", { data: { action: "restore", id: backup.id } }))).sliceSize).toBe(original.sliceSize);
    await json(await request.patch("/api/settings", { data: { logTrimOn: "false", pauseOnNotFocus: "false", hideEmptyLog: "false" } }));

    expect((await request.post("/api/watch", { data: { path: "/etc/passwd" } })).status()).toBe(400);
    await json(await request.post("/api/watch", { data: { path: root, kind: "folder", pattern: "[.]log$", recursive: true } }));
    await json(await request.post("/api/watch", { data: { path: web, name: "Web", grepFilter: "WARN" } }));
    const shallow = await json(await request.get("/api/watch/inspect", { params: { path: root, pattern: "[.]log$" } }));
    expect(shallow.files.map((file: { path: string }) => file.path)).not.toContain(nested);
    const poll = () => request.post("/api/poll", { data: {} }).then(json);
    const { files, results } = await poll();
    expect(files.map((file: { path: string }) => file.path).sort()).toEqual([empty, nested, web].sort());
    expect(files).toContainEqual(expect.objectContaining({ path: empty, size: 0 }));
    expect(results).toContainEqual(expect.objectContaining({ path: web, log: "WARN queue slow" }));
    expect((await request.post("/api/actions", { data: { action: "save", path: ignored } })).status()).toBe(404);

    const action = (action: string) => request.post("/api/actions", { data: { action, path: web } }).then(json);
    await action("save");
    const [snapshot] = await json(await request.get("/api/history?kind=history"));
    expect((await json(await request.get(`/api/history?id=${snapshot.id}`))).content).toContain("INFO request received");
    await action("clear");
    expect((await poll()).files).toContainEqual(expect.objectContaining({ path: web, size: 0 }));
    const comparison = await json(await request.get(`/api/history?id=${snapshot.id}&diff=1`));
    expect(comparison.diff).toContainEqual(expect.objectContaining({ op: "deleted", line: "WARN queue slow" }));
    await action("delete");
    expect((await poll()).files.map((file: { path: string }) => file.path)).not.toContain(web);
  });

  test("dashboard streams nested file changes, pauses, and catches up after rotation", async ({ page }) => {
    const log = join(fixture!, "nested", "worker.log");
    const stream = page.waitForResponse((response) => response.url().endsWith("/api/log-stream") && response.ok());
    await page.goto("/");
    await stream;
    await page.locator("#menu").getByText("worker", { exact: false }).first().click();
    const output = page.locator("[data-logscroll]").first();
    await expect(output).toContainText("INFO worker ready");
    await appendFile(log, "WARN task stalled\n");
    await expect(output).toContainText("WARN task stalled");
    await page.locator("#pauseImage").click();
    await expect(page.locator("#playImage")).toBeVisible();
    await appendFile(log, "INFO task resumed\n");
    await expect(output).not.toContainText("INFO task resumed");
    await page.locator("#playImage").click();
    await expect(output).toContainText("INFO task resumed");
    await rename(log, join(fixture!, "nested", "worker.old"));
    await writeFile(log, "INFO worker rotated\n");
    await expect(output).toContainText("INFO worker rotated");
    await expect(output).not.toContainText("WARN task stalled");
    await writeFile(join(fixture!, "nested", "late.log"), "INFO late arrival\n");
    await page.locator("#menu").getByText("late", { exact: false }).first().click();
    await expect(output).toContainText("INFO late arrival");
  });
});
