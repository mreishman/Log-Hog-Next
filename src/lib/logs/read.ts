import { createReadStream } from "node:fs";
import { open, stat } from "node:fs/promises";
import { createInterface } from "node:readline";

/** Last `lines` lines of a file, reading backwards in chunks (no full-file load). */
export async function tail(file: string, lines: number): Promise<string> {
  const fh = await open(file, "r");
  try {
    const { size } = await fh.stat();
    const chunkSize = 64 * 1024;
    let pos = size;
    let data = Buffer.alloc(0);
    let newlines = 0;
    while (pos > 0 && newlines <= lines) {
      const len = Math.min(chunkSize, pos);
      pos -= len;
      const buf = Buffer.alloc(len);
      await fh.read(buf, 0, len, pos);
      data = Buffer.concat([buf, data]);
      newlines = 0;
      for (const b of data) if (b === 10) newlines++;
    }
    const all = data.toString("utf8").replace(/\r?\n$/, "").split(/\r?\n/);
    return all.slice(-lines).join("\n");
  } finally {
    await fh.close();
  }
}

/** Last `limit` lines containing `needle` (plain substring, like the legacy GrepFilter). */
export async function tailWithGrep(file: string, limit: number, needle: string): Promise<string> {
  const ring: string[] = [];
  const rl = createInterface({ input: createReadStream(file, { encoding: "utf8" }), crlfDelay: Infinity });
  for await (const line of rl) {
    if (line.includes(needle)) {
      ring.push(line);
      if (ring.length > limit) ring.shift();
    }
  }
  return ring.join("\n");
}

export async function lineCount(file: string): Promise<number> {
  let n = 0;
  for await (const chunk of createReadStream(file)) {
    for (const b of chunk as Buffer) if (b === 10) n++;
  }
  return n;
}

export interface FileSignature {
  size: number;
  mtimeMs: number;
  ino: number;
}

/** size alone misses same-size replacements (legacy LH-009); mtime+inode catch them. */
export async function signature(file: string): Promise<FileSignature> {
  const s = await stat(file);
  return { size: s.size, mtimeMs: s.mtimeMs, ino: s.ino };
}

export function signatureChanged(a: FileSignature | undefined, b: FileSignature): boolean {
  return !a || a.size !== b.size || a.mtimeMs !== b.mtimeMs || a.ino !== b.ino;
}
