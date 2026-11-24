"use client";

import { useCallback, useEffect, useState } from "react";

type Kind = "history" | "archive";
interface Item { id: number; path: string; createdAt: string; bytes: number }
interface DiffLine { line: string; op: "same" | "deleted" | "inserted" }
interface Detail { id: number; path: string; content: string; diff?: DiffLine[] | null }

export function HistoryView({ kind }: { kind: Kind }) {
  const [items, setItems] = useState<Item[]>([]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [showDiff, setShowDiff] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/history?kind=${kind}`);
    setItems(res.ok ? ((await res.json()) as Item[]) : []);
  }, [kind]);
  useEffect(() => { setDetail(null); void load(); }, [load]);

  async function open(id: number, diff: boolean) {
    const res = await fetch(`/api/history?id=${id}${diff ? "&diff=1" : ""}`);
    if (res.ok) { setDetail((await res.json()) as Detail); setShowDiff(diff); }
  }
  async function remove(q: string) {
    await fetch(`/api/history?${q}`, { method: "DELETE" });
    setDetail(null);
    await load();
  }

  return (
    <div>
      <div className="settingsHeader">{kind === "history" ? "Temp Saves" : "Archived"}
        <div className="settingsHeaderButtons">
          <a className="linkSmall" onClick={() => void load()}>Refresh</a>{" "}
          <a className="linkSmall" onClick={() => { if (items.length && confirm(`Remove all ${kind} entries?`)) void remove(`kind=${kind}`); }}>Delete All</a>
        </div>
      </div>
      {items.length === 0 ? <div className="settingsDiv" style={{ padding: 10 }}>No saved logs.</div> : (
        <div className="settingsDiv"><table style={{ width: "100%" }}>
          <tbody>{items.map((i) => (
            <tr key={i.id}>
              <td>{i.path}</td><td>{new Date(i.createdAt).toLocaleString()}</td><td>{(i.bytes / 1024).toFixed(1)} KB</td>
              <td>
                <a className="linkSmall" onClick={() => void open(i.id, false)}>View</a>{" "}
                {kind === "history" && <a className="linkSmall" onClick={() => void open(i.id, true)}>Diff vs now</a>}{" "}
                <a className="linkSmall" onClick={() => void remove(`id=${i.id}`)}>Remove</a>
              </td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {detail && (
        <pre className="log" style={{ height: "50vh", overflow: "auto", margin: 10, whiteSpace: "pre-wrap" }}>
          {showDiff && detail.diff
            ? detail.diff.map((d, n) => <div key={n} style={{ background: d.op === "inserted" ? "#1f4d1f" : d.op === "deleted" ? "#5a1f1f" : undefined }}>{d.op === "inserted" ? "+ " : d.op === "deleted" ? "- " : "  "}{d.line}</div>)
            : detail.content}
        </pre>
      )}
    </div>
  );
}
