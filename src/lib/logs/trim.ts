import { open, readFile, rename, stat, writeFile } from "node:fs/promises";
import { lineCount } from "./read";

export type TrimType = "lines" | "size";

/** Legacy unit table (poll.php convertToSize): K=1000, KB=1024, M=1e6, MB=1024². */
export function toBytes(unit: "K" | "KB" | "M" | "MB", amount: number): number {
  switch (unit) {
    case "KB": return amount * 1024;
    case "M": return amount * 1000 * 1000;
    case "MB": return amount * 1024 * 1024;
    default: return amount * 1000;
  }
}

async function replaceFile(file: string, content: string) {
  const tmp = `${file}.loghog-tmp`;
  const { mode } = await stat(file);
  await writeFile(tmp, content, { mode });
  await rename(tmp, file);
}

/** Keep the first line (header) plus the last `keep` lines, as the legacy trim did. */
export async function trimLines(file: string, limit: number, buffer: number): Promise<boolean> {
  const count = await lineCount(file);
  if (count <= limit + buffer) return false;
  const lines = (await readFile(file, "utf8")).split("\n");
  const first = lines[0] ?? "";
  await replaceFile(file, [first, ...lines.slice(-limit)].join("\n"));
  return true;
}

export async function trimSize(file: string, limitBytes: number, buffer: number): Promise<boolean> {
  const { size } = await stat(file);
  if (size <= limitBytes + buffer) return false;
  const fh = await open(file, "r");
  try {
    const buf = Buffer.alloc(limitBytes);
    await fh.read(buf, 0, limitBytes, size - limitBytes);
    // drop the partial first line
    const text = buf.toString("utf8");
    const nl = text.indexOf("\n");
    await replaceFile(file, nl >= 0 ? text.slice(nl + 1) : text);
  } finally {
    await fh.close();
  }
  return true;
}

export async function clearFile(file: string): Promise<void> {
  await writeFile(file, "");
}
