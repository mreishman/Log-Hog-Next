import { appendFile, mkdtemp, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { POST } from "@/app/api/log-stream/route";
import { getSettings, listWatch } from "@/lib/config-service";
import { defaultSettings } from "@/lib/settings";

vi.mock("@/lib/config-service", () => ({
  getSettings: vi.fn(),
  listWatch: vi.fn(),
}));

it("streams watched log snapshots on append and rotation with the requested tail size", async () => {
  const directory = await mkdtemp(join(await realpath(tmpdir()), "loghog-live-"));
  const path = join(directory, "active.log");
  const request = new AbortController();
  vi.stubEnv("LOGHOG_ROOTS", directory);
  vi.mocked(getSettings).mockResolvedValue({ ...defaultSettings, sliceSize: 1 });
  vi.mocked(listWatch).mockResolvedValue([{
    id: 1, profile: "default", kind: "file", path, name: "", groupName: "",
    alertEnabled: true, excludeTrim: false, grepFilter: "", fileInfo: {},
    pattern: "", recursive: false, autoDeleteFiles: "", saveGroup: false, sortOrder: 0,
  }]);
  try {
    await writeFile(path, "first\nsecond\n");
    const response = await POST(new Request("http://localhost/api/log-stream", {
      method: "POST",
      body: JSON.stringify({ lines: { [path]: 2 }, interval: 100 }),
      signal: request.signal,
    }));
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    const next = async () => {
      const { value } = await reader.read();
      return JSON.parse(value!.slice(6));
    };
    expect((await next()).results[0].log).toBe("first\nsecond");
    await appendFile(path, "third\n");
    expect((await next()).results[0].log).toBe("second\nthird");
    await rename(path, join(directory, "rotated.log"));
    await writeFile(path, "after rotation\n");
    expect((await next()).results[0].log).toBe("after rotation");
    request.abort();
    expect((await reader.read()).done).toBe(true);

    await appendFile(path, "while disconnected\n");
    const reconnected = await POST(new Request("http://localhost/api/log-stream", {
      method: "POST",
      body: JSON.stringify({ lines: { [path]: 2 }, interval: 100 }),
    }));
    const resumed = reconnected.body!.pipeThrough(new TextDecoderStream()).getReader();
    try {
      const { value } = await resumed.read();
      expect(JSON.parse(value!.slice(6)).results[0].log).toBe("after rotation\nwhile disconnected");
    } finally {
      await resumed.cancel();
    }
  } finally {
    request.abort();
    vi.unstubAllEnvs();
    await rm(directory, { recursive: true, force: true });
  }
});
