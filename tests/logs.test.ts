import { mkdtemp, mkdir, readFile, realpath, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { diffLines } from "../src/lib/logs/diff";
import { listFiles } from "../src/lib/logs/list";
import { safePath } from "../src/lib/logs/paths";
import { lineCount, signature, signatureChanged, tail, tailWithGrep } from "../src/lib/logs/read";
import { toBytes, trimLines } from "../src/lib/logs/trim";
import { convertLegacyConfig } from "../src/lib/legacy";
import { settingsSchema } from "../src/lib/settings";
import { parseLine } from "../src/lib/lineFormat";
import { pollFile, resolveWatchFiles } from "../src/lib/logs/poll";
import { defaultSettings } from "../src/lib/settings";

let dir: string;
beforeAll(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), "loghog-")));
  process.env.LOGHOG_ROOTS = dir; // resolveWatchFiles only reads inside the allowed roots
});
afterAll(async () => { await rm(dir, { recursive: true, force: true }); });

describe("read", () => {
  it("tails the last N lines and handles paths with spaces (LH-001)", async () => {
    const f = join(dir, "with space.log");
    await writeFile(f, Array.from({ length: 10 }, (_, i) => `line${i}`).join("\n") + "\n");
    expect(await tail(f, 3)).toBe("line7\nline8\nline9");
    expect(await lineCount(f)).toBe(10);
  });
  it("grep filter returns matches without throwing (LH-006)", async () => {
    const f = join(dir, "g.log");
    await writeFile(f, "INFO a\nWARN b\nINFO c\nWARN d\n");
    expect(await tailWithGrep(f, 10, "WARN")).toBe("WARN b\nWARN d");
    expect(await tailWithGrep(f, 1, "WARN")).toBe("WARN d");
  });
  it("detects same-size replacements (LH-009)", async () => {
    const f = join(dir, "r.log");
    await writeFile(f, "aaaa\n");
    const before = await signature(f);
    await writeFile(f, "bbbb\n");
    await utimes(f, new Date(), new Date(Date.now() + 5000));
    expect(signatureChanged(before, await signature(f))).toBe(true);
  });
});

describe("list", () => {
  it("includes nested files with real paths when recursive (LH-002)", async () => {
    await mkdir(join(dir, "svc/sub"), { recursive: true });
    await writeFile(join(dir, "svc/a.log"), "x");
    await writeFile(join(dir, "svc/sub/worker.log"), "x");
    await writeFile(join(dir, "svc/skip.txt"), "x");
    expect(await listFiles(join(dir, "svc"), { pattern: ".log$", recursive: true })).toEqual([join(dir, "svc/a.log"), join(dir, "svc/sub/worker.log")]);
    expect(await listFiles(join(dir, "svc"), { pattern: ".log$", recursive: false })).toEqual([join(dir, "svc/a.log")]);
  });
});

describe("trim", () => {
  it("keeps the header and the newest lines", async () => {
    const f = join(dir, "t.log");
    await writeFile(f, ["HEAD", ...Array.from({ length: 50 }, (_, i) => `l${i}`)].join("\n"));
    expect(await trimLines(f, 5, 2)).toBe(true);
    const out = (await readFile(f, "utf8")).split("\n");
    expect(out[0]).toBe("HEAD");
    expect(out.slice(1)).toEqual(["l45", "l46", "l47", "l48", "l49"]);
  });
  it("uses legacy unit multipliers", () => {
    expect(toBytes("K", 2)).toBe(2000);
    expect(toBytes("KB", 2)).toBe(2048);
    expect(toBytes("M", 1)).toBe(1_000_000);
    expect(toBytes("MB", 1)).toBe(1_048_576);
  });
});

describe("paths", () => {
  it("rejects paths outside the allowed roots", async () => {
    await expect(safePath("/etc/passwd", [dir])).rejects.toThrow();
    await writeFile(join(dir, "ok.log"), "x");
    await expect(safePath(join(dir, "ok.log"), [dir])).resolves.toContain("ok.log");
  });
});

describe("diff", () => {
  it("marks inserted and deleted lines", () => {
    expect(diffLines("a\nb\nc", "a\nx\nc")).toEqual([
      { line: "a", op: "same" }, { line: "b", op: "deleted" }, { line: "x", op: "inserted" }, { line: "c", op: "same" },
    ]);
  });
});

describe("legacy import", () => {
  it("converts stringly-typed PHP config", () => {
    const { settings, watch } = convertLegacyConfig({
      logTrimOn: "true", sliceSize: "300", moduleDisabledList: "[\"x\"]",
      watchList: {
        HHVM: { Location: "" },
        Apache: { Location: "/var/log/apache2", FileType: "folder", Pattern: ".log$", Recursive: "true", AlertEnabled: "false", FileInformation: '{"/a.log":{"Include":"false","Trim":"true","Delete":"false","Name":"A","Alert":"true"}}' },
      },
    });
    expect(settings.logTrimOn).toBe(true);
    expect(settings.sliceSize).toBe(300);
    expect(settings.moduleDisabledList).toEqual(["x"]);
    expect(watch).toHaveLength(1);
    expect(watch[0]).toMatchObject({ kind: "folder", recursive: true, alertEnabled: false });
    expect(watch[0]?.fileInfo?.["/a.log"]).toMatchObject({ Include: false, Trim: true, Name: "A" });
  });
  it("defaults match legacy config.php", () => {
    const d = settingsSchema.parse({});
    expect([d.pollingRate, d.sliceSize, d.logSizeLimit, d.logTrimOn, d.TrimSize]).toEqual([500, 500, 2000, false, "K"]);
  });
});

import { contextFor, extractFileRefs, mapPath } from "../src/lib/logs/format";

describe("format", () => {
  it("extracts file:line and 'on line' references", () => {
    const refs = extractFileRefs("PHP Fatal error: x in /var/www/a.php on line 12\nat /srv/app/b.js:45:7\nnothing here");
    expect(refs.map((r) => [r.path, r.line])).toEqual([["/srv/app/b.js", 45], ["/var/www/a.php", 12]]);
  });
  it("reads surrounding source lines through path alternatives and reports missing files", async () => {
    await mkdir(join(dir, "src"), { recursive: true });
    await writeFile(join(dir, "src/a.php"), Array.from({ length: 10 }, (_, i) => `L${i + 1}`).join("\n"));
    const mapped = await mapPath("/remote/a.php", [{ from: "/remote", to: join(dir, "src") }]);
    expect(mapped).toBe(join(dir, "src/a.php"));
    const ctx = await contextFor({ match: "m", path: "/remote/a.php", line: 5 }, { padding: 1, permissions: "never", alternatives: [{ from: "/remote", to: join(dir, "src") }], viewAlternatives: [], roots: [dir] });
    expect(ctx.lines).toEqual([{ n: 4, text: "L4" }, { n: 5, text: "L5" }, { n: 6, text: "L6" }]);
    const missing = await contextFor({ match: "m", path: join(dir, "nope.php"), line: 1 }, { padding: 1, permissions: "never", alternatives: [], viewAlternatives: [], roots: [dir] });
    expect(missing.error).toBeTruthy();
  });
});

describe("line timestamps", () => {
  const tpl = "MM/|DD/|YYYY |hh:|mm:|ss";
  it("recognises ISO, US and common-log formats", () => {
    expect(parseLine("2026-11-23T09:44:09Z boom", tpl, true)).toEqual({ ts: "11/23/2026 09:44:09", text: "boom" });
    expect(parseLine("11/23/2026 09:44:09 ERROR pay", tpl, true)).toEqual({ ts: "11/23/2026 09:44:09", text: "ERROR pay" });
    expect(parseLine('[23/Nov/2026:09:44:09 +0000] "GET /"', tpl, true)).toEqual({ ts: "11/23/2026 09:44:09", text: '"GET /"' });
  });
  it("leaves other lines alone and honours the enable switch", () => {
    expect(parseLine("no date here", tpl, true)).toEqual({ ts: null, text: "no date here" });
    expect(parseLine("11/23/2026 09:44:09 x", tpl, false).ts).toBeNull();
  });
});

describe("watch list rules", () => {
  const day = 86_400_000;
  type W = Parameters<typeof resolveWatchFiles>[0][number];
  const entry = (over: Partial<W>): W => ({ id: 1, profile: "default", name: "", path: dir, kind: "folder", pattern: ".log$", recursive: false, alertEnabled: true, excludeTrim: false, grepFilter: "", autoDeleteFiles: "", groupName: "", saveGroup: false, sortOrder: 0, fileInfo: {}, ...over });
  const make = async (name: string, ageDays: number) => {
    const p = join(dir, name);
    await writeFile(p, "a\nneedle\nb\n");
    const t = new Date(Date.now() - ageDays * day);
    await utimes(p, t, t);
    return p;
  };

  it("auto-deletes files unchanged for more than N days, except those marked Exclude Delete", async () => {
    const old = await make("wr-old.log", 10);
    const keep = await make("wr-keep.log", 10);
    const fresh = await make("wr-fresh.log", 1);
    const files = await resolveWatchFiles([entry({ autoDeleteFiles: "5", fileInfo: { [keep]: { Include: true, Trim: false, Delete: true, Name: "", Alert: true } } })]);
    const names = files.map((f) => f.path);
    expect(names).toContain(keep);
    expect(names).toContain(fresh);
    expect(names).not.toContain(old);
    await expect(readFile(old)).rejects.toThrow();
  });

  it("merges per-file overrides and skips archived entries", async () => {
    const p = await make("wr-override.log", 0);
    const info = { [p]: { Include: true, Trim: true, Delete: false, Name: "Custom", Alert: false, GrepFilter: "needle" } };
    const [file] = (await resolveWatchFiles([entry({ pattern: "wr-override", fileInfo: info })])).filter((f) => f.path === p);
    expect(file?.eff).toMatchObject({ name: "Custom", alert: false, excludeTrim: true, grepFilter: "needle" });
    expect(await resolveWatchFiles([entry({ pattern: "wr-override", saveGroup: true })])).toEqual([]);
  });

  it("lets a directly watched file win over a folder match", async () => {
    const p = await make("wr-direct.log", 0);
    const files = await resolveWatchFiles([entry({ pattern: "wr-direct" }), entry({ id: 2, kind: "file", path: p, name: "Direct" })]);
    expect(files.filter((f) => f.path === p)).toHaveLength(1);
    expect(files.find((f) => f.path === p)?.eff.name).toBe("Direct");
  });

  it("returns more lines when a larger count is asked for (Load More)", async () => {
    const p = join(dir, "wr-more.log");
    await writeFile(p, Array.from({ length: 30 }, (_, i) => `l${i}`).join("\n") + "\n");
    const [file] = (await resolveWatchFiles([entry({ pattern: "wr-more" })])).filter((f) => f.path === p);
    const settings = { ...defaultSettings, sliceSize: 10, logFormatFileEnable: false };
    expect((await pollFile(file!, settings, undefined, true)).log?.split("\n")).toHaveLength(10);
    expect((await pollFile(file!, settings, undefined, true, 25)).log?.split("\n")).toHaveLength(25);
  });
});
