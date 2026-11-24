export type DiffOp = "same" | "deleted" | "inserted";
export interface DiffLine {
  line: string;
  op: DiffOp;
}

/** Line diff via LCS with common prefix/suffix trimming (port of Stephen Morley's CC0 diff class). */
export function diffLines(a: string, b: string): DiffLine[] {
  const s1 = a.split(/\r\n|\r|\n/);
  const s2 = b.split(/\r\n|\r|\n/);
  let start = 0;
  let end1 = s1.length - 1;
  let end2 = s2.length - 1;
  while (start <= end1 && start <= end2 && s1[start] === s2[start]) start++;
  while (end1 >= start && end2 >= start && s1[end1] === s2[end2]) { end1--; end2--; }

  const n = end1 - start + 1;
  const m = end2 - start + 1;
  const table: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i]![j] = s1[start + i] === s2[start + j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
    }
  }

  const result: DiffLine[] = [];
  for (let i = 0; i < start; i++) result.push({ line: s1[i]!, op: "same" });
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (s1[start + i] === s2[start + j]) { result.push({ line: s1[start + i]!, op: "same" }); i++; j++; }
    else if (table[i + 1]![j]! >= table[i]![j + 1]!) { result.push({ line: s1[start + i]!, op: "deleted" }); i++; }
    else { result.push({ line: s2[start + j]!, op: "inserted" }); j++; }
  }
  while (i < n) result.push({ line: s1[start + i++]!, op: "deleted" });
  while (j < m) result.push({ line: s2[start + j++]!, op: "inserted" });
  for (let k = end1 + 1; k < s1.length; k++) result.push({ line: s1[k]!, op: "same" });
  return result;
}
