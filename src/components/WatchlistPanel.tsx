"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { asBool, warnOn, type RawSettings } from "@/lib/legacy-settings";

interface FileInfo { Include: boolean; Trim: boolean; Delete: boolean; Name: string; Alert: boolean; GrepFilter?: string }
interface Row {
  key: string; id?: number; name: string; path: string; kind: "file" | "folder"; pattern: string; recursive: boolean; alertEnabled: boolean;
  excludeTrim: boolean; grepFilter: string; autoDeleteFiles: string; groupName: string; saveGroup: boolean; sortOrder: number; fileInfo: Record<string, FileInfo>;
}
interface Inspect { exists: boolean; type: "file" | "dir" | "unknown"; r: boolean; w: boolean; x: boolean; files: { path: string; rel: string; type: string; exists: boolean; r: boolean; w: boolean; x: boolean }[] }
type Req = { kind: "file" | "folder" | "other"; n: number } | null;

/** Pattern choices from the legacy watch list form; anything else is a custom pattern. */
const PATTERNS = [{ value: ".log$", name: ".log" }, { value: ".txt$", name: ".txt" }, { value: ".out$", name: ".out" }, { value: "$", name: "Any File" }];
let counter = 0;
const newKey = () => `r${++counter}`;
const fromServer = (r: Omit<Row, "key">): Row => ({ ...r, key: newKey() });
const blank = (raw: RawSettings, kind: "file" | "folder", path: string): Row => ({
  key: newKey(), name: "", kind, path, pattern: String(raw.defaultNewAddPattern ?? ".log$"), recursive: asBool(raw.defaultNewAddRecursive),
  alertEnabled: asBool(raw.defaultNewAddAlertEnabled, true), excludeTrim: asBool(raw.defaultNewAddExcludeTrim), grepFilter: "",
  autoDeleteFiles: String(raw.defaultNewAddAutoDeleteFiles ?? ""), groupName: "", saveGroup: false, sortOrder: 0, fileInfo: {},
});
const sep = (p: string) => (p.includes("\\") ? "\\" : "/");
const baseName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;
const parentOf = (p: string) => p.replace(/[\\/][^\\/]+[\\/]?$/, "");
const permsOf = (i?: Inspect) => (!i ? "" : `${i.type === "dir" ? "d" : i.type === "file" ? "f" : "u"}${i.r ? "r" : "-"}${i.w ? "w" : "-"}${i.x ? "x" : "-"}`);
function iconFor(i: { exists: boolean; type: string; r: boolean; w: boolean } | undefined) {
  if (!i) return "yellowWarning.png";
  if (!i.exists) return "redWarning.png";
  if (i.type === "dir") return i.r ? (i.w ? "folderIcon.png" : "folderIconNW.png") : "folderIconNR.png";
  return i.r ? (i.w ? "fileIcon.png" : "fileIconNW.png") : "fileIconNR.png";
}
const tf = (v: boolean, on: (b: boolean) => void) => (
  <div className="selectDiv"><select autoComplete="off" value={String(v)} onChange={(e) => on(e.target.value === "true")}><option value="true">True</option><option value="false">False</option></select></div>
);

/* ---------- modal file/folder browser (legacy "Add File" / "Add Folder" popup) ---------- */
function Browser({ title, folders, start, sortType, onAdd, onCancel }: { title: string; folders: boolean; start: string; sortType: string; onAdd: (p: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(start);
  const [dir, setDir] = useState("");
  const [entries, setEntries] = useState<{ name: string; type: string }[]>([]);
  const [msg, setMsg] = useState("");
  const load = useCallback(async (p: string) => {
    const res = await fetch(`/api/files${p ? `?path=${encodeURIComponent(p)}` : ""}`);
    const d = (await res.json()) as { path?: string; entries?: { name: string; type: string }[]; error?: string };
    if (!res.ok) { const up = p ? parentOf(p) : ""; if (p && up !== p) { await load(up); return; } setMsg(d.error ?? "Cannot read"); return; }
    setMsg(""); setDir(d.path ?? ""); setEntries(d.entries ?? []);
  }, []);
  // List the typed location, or its parent folder when it names a file / does not exist.
  useEffect(() => { const t = setTimeout(() => void load(value), 200); return () => clearTimeout(t); }, [value, load]);
  // "File popup sort" (sortTypeFileFolderPopup): entries matching the typed name go first, exact match, then starts with,
  // then (startsWithAndcontains) contains, then the rest; "none" keeps the folder order. Matches are highlighted either way.
  const typed = /[\\/]$/.test(value) ? "" : baseName(value);
  const rank = (e: { name: string }) => {
    const n = baseName(e.name);
    if (!typed || sortType === "none") return 3;
    if (n === typed) return 0;
    if (n.startsWith(typed)) return 1;
    return sortType === "startsWithAndcontains" && n.includes(typed) ? 2 : 3;
  };
  const visible = entries.filter((e) => !folders || e.type === "dir").map((e, i) => ({ e, i, r: rank(e) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.e);
  return (
    <div id="popupBG" onClick={onCancel}>
      <div id="popupContent" className="settingsDiv addBorder" style={{ height: 400, marginTop: -200, padding: 10 }} onClick={(e) => e.stopPropagation()}>
        <div className="settingsHeader" style={{ margin: 0 }}><span>{title}</span></div>
        <br />
        <div style={{ width: "100%", textAlign: "center" }}><input autoComplete="off" style={{ width: "90%" }} value={value} onChange={(e) => setValue(e.target.value)} /></div>
        <br />
        <div style={{ height: 30, paddingLeft: 20 }}>{dir && <a className="link" onClick={() => { const up = parentOf(dir); setValue(up); void load(up); }}>Navigate Up One Folder</a>}{msg && <span style={{ color: "#ff6b6b", marginLeft: 10 }}>{msg}</span>}</div>
        <div className="addBorder" style={{ margin: "0 10px", height: 200, overflow: "auto" }}>
          {visible.length === 0 ? " --- " : visible.map((e) => (
            <div key={e.name} className={`addBorderBottom ${typed && baseName(e.name).startsWith(typed) ? "selected noInvert" : ""}`} style={{ padding: 5, display: "flex", justifyContent: "space-between" }}>
              <span>{baseName(e.name)}</span>
              <span>{e.name === value ? <a className="linkSmallHover">Selected</a> : <a className="linkSmall" onClick={() => setValue(e.name)}>select</a>}{e.type === "dir" && <a className="linkSmall" onClick={() => { setValue(e.name + sep(e.name)); void load(e.name); }}>expand</a>}</span>
            </div>
          ))}
        </div>
        <div style={{ marginLeft: 125, marginTop: 25 }}><a className="link" style={{ marginRight: 50 }} onClick={() => value && onAdd(value)}>Add</a><a className="link" onClick={onCancel}>Cancel</a></div>
      </div>
    </div>
  );
}

export function WatchlistPanel({ raw, onChanged, addRequest, more, onDirtyChange }: { raw: RawSettings; onChanged: () => void; addRequest: Req; more: boolean; onDirtyChange?: (dirty: boolean) => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [saved, setSaved] = useState("[]");
  const [info, setInfo] = useState<Record<string, Inspect>>({});
  const [browse, setBrowse] = useState<{ kind: "file" | "folder"; forRow?: string; base?: string } | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const seen = useRef(0);
  const strip = (r: Row[]) => JSON.stringify(r.map(({ key, ...x }) => x));
  const dirty = strip(rows) !== saved;
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);

  const load = useCallback(async () => {
    const res = await fetch("/api/watch");
    if (!res.ok) return;
    const list = ((await res.json()) as Omit<Row, "key">[]).map(fromServer);
    setRows(list); setSaved(strip(list));
  }, []);
  useEffect(() => { void load(); }, [load]);

  const inspect = useCallback(async (r: Row) => {
    const q = new URLSearchParams({ path: r.path, pattern: r.pattern, recursive: String(r.recursive) });
    const res = await fetch(`/api/watch/inspect?${q}`);
    if (res.ok) { const d = (await res.json()) as Inspect; setInfo((i) => ({ ...i, [r.key]: d })); }
  }, []);
  const sig = (r: Row) => `${r.path}|${r.pattern}|${r.recursive}`;
  const lastSig = useRef<Record<string, string>>({});
  useEffect(() => {
    const t = setTimeout(() => { for (const r of rows) if (lastSig.current[r.key] !== sig(r)) { lastSig.current[r.key] = sig(r); void inspect(r); } }, 250);
    return () => clearTimeout(t);
  }, [rows, inspect]);

  // Requests from the sub-menu (Add File / Add Folder / Add Other).
  useEffect(() => {
    if (!addRequest || addRequest.n === seen.current) return;
    seen.current = addRequest.n;
    if (addRequest.kind === "other") { setRows((r) => [...r, blank(raw, "folder", "")]); return; }
    setBrowse({ kind: addRequest.kind });
  }, [addRequest, raw]);

  const patch = (key: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));
  const move = (i: number, d: number) => setRows((rs) => { const n = [...rs]; const j = i + d; if (j < 0 || j >= n.length) return rs; [n[i], n[j]] = [n[j]!, n[i]!]; return n; });
  const dup = (r: Row) => setRows((rs) => [...rs, { ...r, key: newKey(), id: undefined, fileInfo: { ...r.fileInfo } }]);
  const del = (r: Row) => { if (!warnOn(raw, "removeFolder") || confirm("Are you sure you want to remove this entry from your watchlist?")) setRows((rs) => rs.filter((x) => x.key !== r.key)); };
  const fi = (r: Row, path: string): FileInfo => ({ Include: true, Trim: r.excludeTrim, Delete: false, Name: "", Alert: r.alertEnabled, GrepFilter: "", ...r.fileInfo[path] });
  const setFi = (r: Row, path: string, p: Partial<FileInfo>) => patch(r.key, { fileInfo: { ...r.fileInfo, [path]: { ...fi(r, path), ...p } } });

  function addPicked(path: string) {
    const b = browse; setBrowse(null);
    if (!b) return;
    if (b.forRow) { patch(b.forRow, { path }); return; }
    setRows((rs) => [...rs, blank(raw, b.kind, path)]);
  }
  function split(r: Row) {
    const files = info[r.key]?.files ?? [];
    if (!files.length) return;
    if (warnOn(raw, "removeFolder") && !confirm("Are you sure you want to split the files into new watch blocks?")) return;
    setRows((rs) => {
      const at = rs.findIndex((x) => x.key === r.key);
      const made = files.filter((f) => fi(r, f.path).Include).map((f) => ({ ...blank(raw, "file", f.path), name: fi(r, f.path).Name, excludeTrim: fi(r, f.path).Trim, alertEnabled: fi(r, f.path).Alert, grepFilter: fi(r, f.path).GrepFilter ?? "", groupName: r.groupName }));
      const n = [...rs]; n.splice(at, 1, ...made); return n;
    });
  }
  async function save() {
    setBusy(true); setMsg("");
    const res = await fetch("/api/watch/save", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ entries: rows.map(({ key, ...x }) => x) }) });
    const d = (await res.json()) as { error?: unknown };
    setBusy(false);
    if (!res.ok) { setMsg(typeof d.error === "string" ? d.error : "Could not save the watch list"); return; }
    await load(); onChanged();
  }

  const cond: React.CSSProperties = more ? {} : { display: "none" };
  const li: React.CSSProperties = { padding: 10, listStyle: "none" };

  return (
    <div>
      <div className="settingsHeader">WatchList
        <div className="settingsHeaderButtons">
          {dirty && <a className="linkSmall" onClick={() => void load()}>Reset Current Changes</a>}{" "}
          {dirty && <a className="linkSmall" onClick={() => void save()}>{busy ? "Saving..." : "Save Changes"}</a>}
        </div>
      </div>
      <div className="settingsDiv">
        {msg && <div style={{ color: "#ff6b6b", padding: 10 }}>{msg}</div>}
        {rows.length === 0 && <div style={{ padding: 10 }}>No files or folders are being watched. Use Add File or Add Folder.</div>}
        <ul className="settingsUl" style={{ padding: 0, margin: 0 }}>
          {rows.map((r, i) => {
            const ins = info[r.key];
            const isFolder = r.kind === "folder";
            const custom = !PATTERNS.some((p) => p.value === r.pattern);
            return (
              <li key={r.key} className={`watchRow ${r.saveGroup ? "SaveGroupLog" : ""}`} style={{ listStyle: "none" }}>
                <div className="settingsHeader">
                  {String(i + 1).padStart(2, "0")}:
                  <div style={{ width: 100, display: "inline-block", textAlign: "center" }}>{permsOf(ins)}</div>
                  <span style={{ width: 50, display: "inline-block" }}><img className="watchlistImg" src={`/img/${iconFor(ins)}`} height="25px" alt="" /></span>
                  <a className="deleteIconPosition" onClick={() => del(r)}><img className="watchlistImg altImage" src="/img/trashCan.png" height="25px" alt="Remove" title="Remove" style={{ filter: "none" }} /></a>{" "}
                  {i > 0 && <a className="linkSmall" onClick={() => move(i, -1)}> Move Up </a>}{" "}
                  {i < rows.length - 1 && <a className="linkSmall" onClick={() => move(i, 1)}> Move Down </a>}{" "}
                  <a className="linkSmall" onClick={() => dup(r)}>Duplicate</a>{" "}
                  <a className="linkSmall" onClick={() => patch(r.key, { saveGroup: !r.saveGroup })}>{r.saveGroup ? "UnArchive" : "Archive"}</a>{" "}
                  <a className="linkSmall" onClick={() => setBrowse({ kind: "file", base: r.path })}> New file from base</a>{" "}
                  <a className="linkSmall" onClick={() => setBrowse({ kind: "folder", base: r.path })}> New folder from base</a>
                </div>
                <div className="settingsDiv">
                  <ul className="settingsUl" style={{ padding: 0, margin: 0 }}>
                    <li style={li}><span className="settingsBuffer">Location: </span>
                      <input autoComplete="off" style={{ width: 600 }} value={r.path} onChange={(e) => patch(r.key, { path: e.target.value })} />{" "}
                      <a className="linkSmall" onClick={() => setBrowse({ kind: r.kind, forRow: r.key, base: r.path })}>Browse</a></li>
                    {isFolder && <li style={li}><span className="settingsBuffer">Pattern: </span>
                      <span className="settingsBuffer"><div className="selectDiv"><select autoComplete="off" value={custom ? "__other" : r.pattern} onChange={(e) => patch(r.key, { pattern: e.target.value === "__other" ? "" : e.target.value })}>
                        {PATTERNS.map((p) => <option key={p.value} value={p.value}>{p.name}</option>)}<option value="__other">Other</option></select></div></span>
                      {custom && <input autoComplete="off" value={r.pattern} onChange={(e) => patch(r.key, { pattern: e.target.value })} />}</li>}
                    {!isFolder && <li style={li}><span className="settingsBuffer">Name: </span><input autoComplete="off" value={r.name} onChange={(e) => patch(r.key, { name: e.target.value })} /></li>}
                    <li style={li}><span className="settingsBuffer">Group: </span><input autoComplete="off" value={r.groupName} onChange={(e) => patch(r.key, { groupName: e.target.value })} />
                      <span className="settingsBuffer" style={{ marginLeft: 15 }}>FileType: </span>
                      <div className="selectDiv"><select autoComplete="off" value={r.kind} onChange={(e) => patch(r.key, { kind: e.target.value as "file" | "folder" })}><option value="folder">Folder</option><option value="file">File</option></select></div></li>
                    <span style={cond}>
                      {isFolder && <li style={li}><span className="settingsBuffer">Recursive: </span><span className="settingsBuffer">{tf(r.recursive, (b) => patch(r.key, { recursive: b }))}</span>
                        <span className="settingsBuffer" style={{ marginLeft: 15, width: 250 }}>Auto Delete Files After: </span><input autoComplete="off" style={{ width: 50 }} value={r.autoDeleteFiles} onChange={(e) => patch(r.key, { autoDeleteFiles: e.target.value })} /> Days No Change</li>}
                      <li style={li}><span className="settingsBuffer">Exclude Trim: </span><span className="settingsBuffer">{tf(r.excludeTrim, (b) => patch(r.key, { excludeTrim: b }))}</span>
                        <span className="settingsBuffer" style={{ marginLeft: 15, width: 250 }}>Alert on Update: </span>{tf(r.alertEnabled, (b) => patch(r.key, { alertEnabled: b }))}</li>
                      {!isFolder && <li style={li}><span className="settingsBuffer">Filter: </span><input autoComplete="off" value={r.grepFilter} onChange={(e) => patch(r.key, { grepFilter: e.target.value })} /></li>}
                      {isFolder && (
                        <li style={li}>
                          <div className="settingsHeader" style={{ margin: 0 }}>Files:
                            <div className="settingsHeaderButtons"><a className="linkSmall" onClick={() => void inspect(r)}>Refresh</a>{" "}<a className="linkSmall" onClick={() => split(r)}>Split Files</a></div>
                          </div>
                          <div className="settingsDiv" style={{ margin: 0, maxHeight: 150, overflow: "auto" }}>
                            <ul className="settingsUl" style={{ padding: 0, margin: 0 }}>
                              {(ins?.files ?? []).length === 0 ? <li>No Files Found In Folder</li> : ins!.files.map((f) => {
                                const x = fi(r, f.path);
                                return (
                                  <li key={f.path} style={{ listStyle: "none", padding: 5 }}>
                                    <img className="watchlistImg" src={`/img/${iconFor(f)}`} height="25px" alt="" />
                                    <div style={{ display: "inline-block", padding: 5 }}><span style={{ width: 300, overflow: "auto", display: "inline-block" }}>{sep(f.path)}{f.rel}</span></div>
                                    <div style={{ display: "inline-block", padding: 5 }}><span className="settingsBuffer">Include: {tf(x.Include, (b) => setFi(r, f.path, { Include: b }))}</span></div>
                                    <div style={{ display: "inline-block", padding: 5 }}><span className="settingsBuffer">Exclude Trim: {tf(x.Trim, (b) => setFi(r, f.path, { Trim: b }))}</span></div>
                                    <div style={{ display: "inline-block", padding: 5 }}><span className="settingsBuffer">Exclude Delete: {tf(x.Delete, (b) => setFi(r, f.path, { Delete: b }))}</span></div>
                                    <div style={{ display: "inline-block", padding: 5 }}><span className="settingsBuffer">Alert on Update: {tf(x.Alert, (b) => setFi(r, f.path, { Alert: b }))}</span></div>
                                    <div style={{ display: "inline-block", padding: 5 }}>Name: <input autoComplete="off" value={x.Name} onChange={(e) => setFi(r, f.path, { Name: e.target.value })} /></div>
                                    <div style={{ display: "inline-block", padding: 5 }}>Filter: <input autoComplete="off" value={x.GrepFilter ?? ""} onChange={(e) => setFi(r, f.path, { GrepFilter: e.target.value })} /></div>
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        </li>
                      )}
                    </span>
                  </ul>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="settingsHeader" id="watchKey">Key</div>
      <div className="settingsDiv">
        <ul className="settingsUl">
          <li><img className="watchlistImg" src="/img/redWarning.png" width="25px" alt="" /> - File / Folder not found! &nbsp; &nbsp; &nbsp; <img className="watchlistImg" src="/img/yellowWarning.png" width="25px" alt="" /> - Unknown</li>
          <li><img className="watchlistImg" src="/img/fileIcon.png" width="25px" alt="" /> - File &nbsp; &nbsp; &nbsp; <img className="watchlistImg" src="/img/fileIconNR.png" width="25px" alt="" /> - File Not Readable &nbsp; &nbsp; &nbsp; <img className="watchlistImg" src="/img/fileIconNW.png" width="25px" alt="" /> - File Not Writeable</li>
          <li><img className="watchlistImg" src="/img/folderIcon.png" width="25px" alt="" /> - Folder &nbsp; &nbsp; &nbsp; <img className="watchlistImg" src="/img/folderIconNR.png" width="25px" alt="" /> - Folder Not Readable &nbsp; &nbsp; &nbsp; <img className="watchlistImg" src="/img/folderIconNW.png" width="25px" alt="" /> - Folder Not Writeable</li>
          <li style={{ textAlign: "center" }}>f - file &nbsp; | &nbsp; d - directory &nbsp; | &nbsp; u - unknown / file not found &nbsp; | &nbsp; r - readable &nbsp; | &nbsp; w - writable &nbsp; | &nbsp; x - executable</li>
        </ul>
      </div>

      {browse && (
        <Browser
          title={browse.forRow ? "Select Location" : browse.kind === "file" ? "Add File" : "Add Folder"}
          folders={browse.kind === "folder"}
          start={browse.base ?? ""}
          sortType={String(raw.sortTypeFileFolderPopup ?? "startsWithAndcontains")}
          onAdd={addPicked}
          onCancel={() => setBrowse(null)}
        />
      )}
    </div>
  );
}
