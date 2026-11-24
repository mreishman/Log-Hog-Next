"use client";

import { Fragment, useEffect, useState } from "react";
import { fontStack } from "@/lib/settingsStyle";
import { asBool, asList, asNum, folderThemes, LAYOUTS, layoutPresets, windowCount, type FolderTheme, type LayoutLetter, type LayoutPresets, type TabColor, optionsOf, toList, type RawSettings, type RowDef, type SectionDef, type VarDef } from "@/lib/legacy-settings";

interface Props {
  section: SectionDef;
  values: RawSettings;
  onSaved: (next: RawSettings) => void;
  /** Told whenever unsaved changes appear or go away (the setup steps wait for a save). */
  onDirtyChange?: (dirty: boolean) => void;
}

const MODULE_KEYS = ["advancedLogFormatEnabled", "backupNumConfigEnabled", "filterEnabled", "enableHistory", "enableMultiLog", "oneLogEnable", "rightClickMenuEnable", "themesEnabled"];

/**
 * Settings not shown: ones that only applied to the PHP server, and the "Show More" button options, whose
 * More Info panel had no definitions to show in the original either (its arrOfMoreInfo was always empty).
 */
const HIDDEN = /^(shellOrPhp|sendCrashInfoPHP|showErrorPhpFileOpen|logTrimMacBSD|successVerifyNum|ipWhitelist|layoutVersion|logFormatShowMoreButton|logFormatShowMoreExtraInfo)$/;

function Field({ v, value, set }: { v: VarDef; value: unknown; set: (val: unknown) => void }) {
  const text = value === undefined || value === null ? "" : String(value);
  const label = v.name ? <span className="settingsBuffer"> {v.name}: </span> : null;
  if (v.type === "dropdown") {
    const opts = optionsOf(v);
    return (
      <>
        {label}
        <div className="selectDiv">
          <select autoComplete="off" value={text} onChange={(e) => set(e.target.value)}>
            {opts.map((o) => <option key={String(o.value)} value={String(o.value)}>{o.name}</option>)}
            {!opts.some((o) => String(o.value) === text) && <option value={text}>{text}</option>}
          </select>
        </div>
        {v.postText ? <span> {v.postText}</span> : null}
      </>
    );
  }
  if (v.type === "number") return <>{label}<input autoComplete="off" type="number" value={text} onChange={(e) => set(e.target.value)} />{v.postText ? <span> {v.postText}</span> : null}</>;
  if (v.type === "color") return <>{label}<input autoComplete="off" type="color" value={/^#[0-9a-f]{6}$/i.test(text) ? text : "#000000"} onChange={(e) => set(e.target.value.toUpperCase())} /> <span>{text}</span></>;
  if (v.type === "hidden") return null;
  return <>{label}<input autoComplete="off" type="text" value={text} onChange={(e) => set(e.target.value)} />{v.postText ? <span> {v.postText}</span> : null}</>;
}

function PathPairs({ value, set, title }: { value: unknown; set: (v: string) => void; title: string }) {
  // Stored like the original: JSON list of alternating {name,value} cells (from, to, from, to, ...).
  let cells: { value: string }[] = [];
  try { const p = JSON.parse(String(value || "[]")); if (Array.isArray(p)) cells = p; } catch { /* keep empty */ }
  const pairs: [string, string][] = [];
  for (let i = 0; i < cells.length; i += 2) pairs.push([String(cells[i]?.value ?? ""), String(cells[i + 1]?.value ?? "")]);
  const write = (next: [string, string][]) =>
    set(JSON.stringify(next.flatMap(([a, b], i) => [{ name: `row[${i + 1}][0]`, value: a }, { name: `row[${i + 1}][1]`, value: b }])));
  return (
    <div style={{ margin: "10px 0" }}>
      <span className="settingsBuffer"> {title}: </span>
      <table>
        <tbody>
          {pairs.map(([a, b], i) => (
            <tr key={i}>
              <td><input value={a} placeholder="From" onChange={(e) => write(pairs.map((p, j) => (j === i ? [e.target.value, p[1]] : p)))} /></td>
              <td><input value={b} placeholder="To" onChange={(e) => write(pairs.map((p, j) => (j === i ? [p[0], e.target.value] : p)))} /></td>
              <td><span className="linkSmall" onClick={() => write(pairs.filter((_, j) => j !== i))}>Remove Row</span></td>
            </tr>
          ))}
        </tbody>
      </table>
      <span className="linkSmall" onClick={() => write([...pairs, ["", ""]])}>Add Row</span>
    </div>
  );
}

export function SettingsSection({ section, values, onSaved, onDirtyChange }: Props) {
  const [draft, setDraft] = useState<RawSettings>({});
  const [msg, setMsg] = useState("");
  const [backups, setBackups] = useState<{ id: number; createdAt: string }[] | null>(null);
  // Module toggles are stored as one list (moduleDisabledList); a module is enabled unless listed there.
  const disabledList = () => asList("moduleDisabledList" in draft ? draft.moduleDisabledList : values.moduleDisabledList);
  const current = (k: string) => (MODULE_KEYS.includes(k) ? (disabledList().includes(k) ? "false" : "true") : k in draft ? draft[k] : values[k]);
  const set = (k: string) => (val: unknown) => setDraft((d) => {
    if (!MODULE_KEYS.includes(k)) return { ...d, [k]: val };
    const list = new Set(asList("moduleDisabledList" in d ? d.moduleDisabledList : values.moduleDisabledList));
    if (String(val) === "false") list.add(k); else list.delete(k);
    return { ...d, moduleDisabledList: [...list] };
  });
  const dirty = Object.keys(draft).length > 0;
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);

  async function save() {
    const res = await fetch("/api/settings", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(draft) });
    if (!res.ok) { setMsg("Save failed"); return; }
    onSaved((await res.json()) as RawSettings);
    setDraft({});
    setMsg("Saved");
    setTimeout(() => setMsg(""), 2000);
  }

  async function post(action: string, id?: number) {
    const res = await fetch("/api/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, id }) });
    if (res.ok && action !== "clearBackups") onSaved((await res.json()) as RawSettings);
    setDraft({});
    return res.ok;
  }

  function renderRow(row: RowDef, i: number): React.ReactNode {
    const info = row.info ? <div style={{ fontSize: "80%", opacity: 0.7 }}>{row.info}</div> : null;
    if (row.type === "single" && row.var) {
      if (row.var.type === "hidden" || HIDDEN.test(row.var.key ?? "")) return null;
      return <li key={i}>{info}<Field v={row.var} value={current(row.var.key ?? "")} set={set(row.var.key ?? "")} /></li>;
    }
    if (row.type === "linked") {
      return <li key={i}>{toList(row.vars as RowDef[]).map((v, j) => {
        const vd = ((v as unknown as RowDef).var ?? (v as unknown as VarDef)) as VarDef;
        return <Fragment key={j}><Field v={vd} value={current(vd.key ?? "")} set={set(vd.key ?? "")} />{" "}</Fragment>;
      })}</li>;
    }
    if (row.type === "grouped" && row.var) {
      const on = asBool(current(row.var.key ?? ""));
      return (
        <li key={i}>
          {info}
          <Field v={{ ...row.var, name: row.var.name ?? row.name }} value={current(row.var.key ?? "")} set={set(row.var.key ?? "")} />
          {on && <ul>{toList(row.vars as RowDef[]).map((r, j) => renderRow(r, j))}</ul>}
        </li>
      );
    }
    if (row.type === "action" && row.var) {
      const name = row.var.name ?? "";
      const run = async () => {
        if (name.startsWith("Re-do Setup")) {
          // Back to step 1 of first-run setup (legacy href setup/step1.php); current settings and watch list are kept.
          const res = await fetch("/api/setup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ state: "step1" }) });
          if (res.ok) window.location.href = "/setup"; else setMsg("Could not start setup");
        } else if (name.startsWith("View restore")) {
          const res = await fetch("/api/settings?backups=1");
          setBackups(res.ok ? ((await res.json()) as { id: number; createdAt: string }[]) : []);
        } else if (name.startsWith("Clear Backup")) {
          if (await post("clearBackups")) { setBackups([]); setMsg("Backups cleared"); }
        } else if (name.startsWith("Reset Settings")) {
          if (confirm("Reset all settings back to their defaults?") && (await post("reset"))) setMsg("Settings reset");
        }
      };
      return <li key={i}><span className="link" style={{ cursor: "pointer" }} onClick={() => void run()}>{name}</span></li>;
    }
    if (row.type === "custom") {
      if (section.id === "settingsLogFormatVarsLinkedFiles" || section.menu.id.includes("LinkedFiles") || (row.custom ?? "").includes("filePathAlternativeSettings")) {
        return (
          <li key={i}>
            <PathPairs title="File Path Alternatives" value={current("filePathAlternatives")} set={set("filePathAlternatives")} />
            <PathPairs title="File Path View Alternatives" value={current("filePathViewAlternatives")} set={set("filePathViewAlternatives")} />
          </li>
        );
      }
      if ((row.custom ?? "").includes("logSelectedFirstLoad")) {
        return <li key={i}><LogPicker value={String(current("logSelectedFirstLoad") ?? "")} onChange={set("logSelectedFirstLoad")} /></li>;
      }
      if ((row.custom ?? "").includes("folderColorOptions")) return <li key={i}><FolderColorEditor themes={folderThemes({ folderColorArrays: current("folderColorArrays") })} selected={String(current("currentFolderColorTheme") ?? "")} setThemes={set("folderColorArrays")} setSelected={set("currentFolderColorTheme")} /></li>;
      if (section.menu.id === "fullScreenMenuLogStyle" && i === 0) return <li key={i}><LogStylePreview get={current} /></li>;
      return null; // other live-preview blocks from the PHP version
    }
    return null;
  }

  return (
    <form onSubmit={(e) => e.preventDefault()}>
      <div className="settingsHeader">
        {section.name}
        <div className="settingsHeaderButtons">
          {dirty ? <a className="linkSmall" onClick={() => setDraft({})}> Reset Current Changes</a> : <span> No Changes Detected</span>}
          {(dirty || asBool(values.saveButtonAlwaysVisible)) && <a className="linkSmall" onClick={() => void save()}>Save Changes</a>} <span>{msg}</span>
        </div>
      </div>
      <div className="settingsDiv">
        {section.menu.id === "settingsMainLogLayout" && <LayoutEditor value={current("logLoadLayout")} expand={String(values.logLayoutSettingsInfo ?? "expandWithValues")} set={set("logLoadLayout")} />}
        <ul style={{ listStyle: "none", padding: 10, margin: 0 }}>{toList(section.vars).map((r, i) => renderRow(r, i))}</ul>
        {backups && (
          <div style={{ padding: 10 }}>
            {backups.length === 0 ? "No config backups." : backups.map((b) => (
              <div key={b.id}>{new Date(b.createdAt).toLocaleString()} <a className="linkSmall" onClick={() => void post("restore", b.id).then((ok) => ok && setMsg("Restored"))}>Restore</a></div>
            ))}
          </div>
        )}
      </div>
    </form>
  );
}


const SAMPLE = [
  "16:05:04 [hphp] [28] BootStats: servers started done, took 2ms wall, 4ms cpu, 1 MB RSS",
  "16:05:04 [hphp] [29] all servers started",
  "16:05:04 [hphp] [30] BootStats: all done, took 188ms wall, 188ms cpu, 137 MB RSS total",
  "16:05:04 [hphp] [31] BootStats: ExecutionContext = 0ms wall, 0ms cpu, 0 MB RSS",
  "16:05:04 [hphp] [32] BootStats: ExtensionRegistry::moduleInit = 118ms wall, 120ms cpu, 7 MB RSS",
  "16:05:04 [hphp] [33] BootStats: PageletServer::Restart = 0ms wall, 0ms cpu, 0 MB RSS",
];

/** Live example of the Log Style settings, updated as the dropdowns and colour pickers change (before saving). */
function LogStylePreview({ get }: { get: (k: string) => unknown }) {
  const border = asBool(get("logLineBorder"));
  const pad = asNum(get("logLinePadding"), 6);
  return (
    <div style={{ margin: "4px 0 12px" }}>
      <div style={{ padding: "4px 8px", background: "var(--raised)", border: "1px solid var(--line)", borderBottom: 0, borderRadius: "8px 8px 0 0", color: "var(--muted)" }}>Example</div>
      <div style={{
        maxHeight: 260, overflow: "auto", border: "1px solid var(--line)", borderRadius: "0 0 8px 8px",
        background: String(get("backgroundColor") ?? "#292929"), color: String(get("logFontColor") ?? "#FFFFFF"),
        fontFamily: fontStack(get("fontFamily")) ?? "var(--mono)", fontSize: `${asNum(get("logFontSize"), 100)}%`,
      }}>
        {SAMPLE.map((l, i) => (
          <div key={i} style={{ padding: `${pad / 2}px 8px`, whiteSpace: "pre-wrap", borderBottom: border ? `${asNum(get("logLineBorderHeight"), 1)}px solid ${String(get("logLineBorderColor") ?? "#FFFFFF")}` : undefined }}>{l}</div>
        ))}
      </div>
    </div>
  );
}


const BLANK: TabColor = { background: "#FFFFFF", fontColor: "#000000" };
const GROUP_LABELS: [keyof FolderTheme, string][] = [["highlight", "Highlight"], ["active", "Updated"], ["highlightActive", "Updated highlight"]];
const MAX_MAIN = 5;

/** Two-part swatch: top picks the tab background, bottom picks its font colour. */
function Swatch({ c, onChange, onRemove }: { c: TabColor; onChange: (c: TabColor) => void; onRemove?: () => void }) {
  return (
    <span style={{ display: "inline-flex", flexDirection: "column", width: 26, border: "1px solid var(--line-strong)", borderRadius: 5, overflow: "hidden", position: "relative" }} title={`Background ${c.background} / font ${c.fontColor}`}>
      <input type="color" aria-label="Background colour" value={c.background} onChange={(e) => onChange({ ...c, background: e.target.value.toUpperCase() })} style={{ width: 26, height: 22, padding: 0, border: 0, background: "none" }} />
      <input type="color" aria-label="Font colour" value={c.fontColor} onChange={(e) => onChange({ ...c, fontColor: e.target.value.toUpperCase() })} style={{ width: 26, height: 22, padding: 0, border: 0, background: "none" }} />
      {onRemove && <a onClick={onRemove} title="Remove colour" style={{ position: "absolute", top: -1, right: 1, fontSize: 11, lineHeight: 1, color: "var(--muted)", cursor: "pointer" }}>×</a>}
    </span>
  );
}

function FolderColorEditor({ themes, selected, setThemes, setSelected }: { themes: Record<string, FolderTheme>; selected: string; setThemes: (v: unknown) => void; setSelected: (v: unknown) => void }) {
  const names = Object.keys(themes);
  const update = (name: string, fn: (t: FolderTheme) => FolderTheme) => setThemes({ ...themes, [name]: fn(themes[name]!) });
  const isDefault = (n: string) => /^theme-default-\d+$/.test(n);   // built-in rows cannot be renamed or removed
  const rename = (from: string, to: string, el: HTMLInputElement) => {
    const name = to.trim();
    if (!name || name === from) { el.value = from; return; }
    if (themes[name]) { el.value = from; return; }              // names must be unique
    setThemes(Object.fromEntries(Object.entries(themes).map(([k, v]) => [k === from ? name : k, v])));
    if (selected === from) setSelected(name);
  };
  const nextName = () => { let n = names.length + 1; while (themes[`theme-custom-${n}`]) n++; return `theme-custom-${n}`; };
  const addRow = () => {
    const base = themes[selected] ?? themes[names[0] ?? ""];
    const name = nextName();
    setThemes({ ...themes, [name]: base ? JSON.parse(JSON.stringify(base)) as FolderTheme : { main: { "main-1": { background: "#6B8E23", fontColor: "#FFFFFF" } }, highlight: { "highlight-1": { ...BLANK } }, active: { "active-1": { background: "#912A2C", fontColor: "#000000" } }, highlightActive: { "highlightActive-1": { background: "#FFDDFF", fontColor: "#000000" } } } });
  };
  const setOne = (t: FolderTheme, g: keyof FolderTheme, c: TabColor): FolderTheme => ({ ...t, [g]: { [`${g}-1`]: c } });
  const first = (o: Record<string, TabColor> | undefined) => Object.values(o ?? {})[0] ?? BLANK;
  return (
    <div style={{ margin: "4px 0" }}>
      <div style={{ marginBottom: 10 }}><a className="linkSmall" onClick={addRow}>Add Row</a> <span style={{ color: "var(--muted)" }}>Pick the row to use for the log tabs. Add Row copies the selected row; custom rows can be renamed and removed, the built-in rows cannot. Top of each swatch is the tab colour, bottom is its text colour.</span></div>
      {names.map((name) => {
        const t = themes[name]!;
        const main = Object.values(t.main ?? {});
        return (
          <div key={name} style={{ display: "flex", alignItems: "center", gap: 14, padding: "6px 0", borderBottom: "1px solid var(--line)", flexWrap: "wrap" }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, minWidth: 190 }}>
              <input type="radio" name="folderColorTheme" checked={selected === name} onChange={() => setSelected(name)} />
              {isDefault(name) ? name : <input aria-label="Row name" defaultValue={name} style={{ width: 130 }} onBlur={(e) => rename(name, e.currentTarget.value, e.currentTarget)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />}
            </label>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span className="settingsBuffer">Main Colors:</span>
              {main.map((c, i) => (
                <Swatch key={i} c={c} onChange={(nc) => update(name, (x) => ({ ...x, main: Object.fromEntries(main.map((m, j) => [`main-${j + 1}`, j === i ? nc : m])) }))}
                  onRemove={main.length > 1 ? () => update(name, (x) => ({ ...x, main: Object.fromEntries(main.filter((_, j) => j !== i).map((m, j) => [`main-${j + 1}`, m])) })) : undefined} />
              ))}
              {main.length < MAX_MAIN && <a className="linkSmall" title="Add colour" onClick={() => update(name, (x) => ({ ...x, main: { ...Object.fromEntries(main.map((m, j) => [`main-${j + 1}`, m])), [`main-${main.length + 1}`]: { ...(main[main.length - 1] ?? BLANK) } } }))}>+</a>}
            </span>
            {GROUP_LABELS.map(([g, label]) => (
              <span key={g} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <span className="settingsBuffer">{label}:</span>
                <Swatch c={first(t[g])} onChange={(nc) => update(name, (x) => setOne(x, g, nc))} />
              </span>
            ))}
            {!isDefault(name) && selected !== name && <a className="linkSmall" title="Remove this custom row" onClick={() => { const rest = { ...themes }; delete rest[name]; setThemes(rest); }}>Remove</a>}
          </div>
        );
      })}
    </div>
  );
}


/** "First Log Select": shows the chosen log and opens a list of watched logs to pick from. */
function LogPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const [logs, setLogs] = useState<{ path: string; name: string; group: string }[] | null>(null);
  const [msg, setMsg] = useState("");
  async function show() {
    setOpen(true); setMsg("");
    try {
      const res = await fetch("/api/poll", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sigs: {}, force: false, listOnly: true }) });
      if (!res.ok) throw new Error();
      setLogs(((await res.json()) as { files: { path: string; name: string; group: string }[] }).files);
    } catch { setLogs([]); setMsg("Could not load the list of logs."); }
  }
  const chosen = logs?.find((l) => l.path === value);
  return (
    <>
      <span className="settingsBuffer"> First Log Select: </span>
      <span title={value} style={{ marginRight: 12 }}>{value ? chosen?.name || value.split(/[\\/]/).pop() || value : "No Log Selected"}</span>
      <a className="linkSmall" onClick={() => void show()}>Select Log</a>
      {value && <> <a className="linkSmall" onClick={() => onChange("")}>Clear</a></>}
      {open && (
        <div id="popupBG" onClick={() => setOpen(false)}>
          <div id="popupContent" className="settingsDiv addBorder" style={{ height: 400, marginTop: -200, padding: 10 }} onClick={(e) => e.stopPropagation()}>
            <div className="settingsHeader" style={{ margin: 0 }}><span>Select the log to show first</span></div>
            <div className="addBorder" style={{ margin: "10px", height: 290, overflow: "auto" }}>
              {logs === null && <div style={{ padding: 10 }}>Loading logs…</div>}
              {msg && <div style={{ padding: 10, color: "#ff6b6b" }}>{msg}</div>}
              {logs && logs.length === 0 && !msg && <div style={{ padding: 10 }}>No logs are being watched yet. Add one in the Watchlist.</div>}
              {logs?.map((l) => (
                <div key={l.path} className={l.path === value ? "selected" : ""} style={{ padding: "6px 10px", cursor: "pointer" }} onClick={() => { onChange(l.path); setOpen(false); }}>
                  <b>{l.name || l.path.split(/[\\/]/).pop()}</b>{l.group ? <span style={{ color: "var(--muted)" }}> · {l.group}</span> : null}
                  <div style={{ color: "var(--muted)", fontSize: 12 }}>{l.path}</div>
                </div>
              ))}
            </div>
            <div style={{ textAlign: "right", padding: "0 10px" }}><a className="linkSmall" onClick={() => setOpen(false)}>Cancel</a></div>
          </div>
        </div>
      )}
    </>
  );
}


/**
 * "Multi-Log Layout": which log each window opens with, per layout, in up to three versions (A, B, C).
 * Version A is used on load; B and C are switched to from the session sidebar.
 * logLayoutSettingsInfo picks which layouts start expanded: all, those with a log set, all if any has one, or none.
 */
function LayoutEditor({ value, expand, set }: { value: unknown; expand: string; set: (v: unknown) => void }) {
  const presets = layoutPresets({ logLoadLayout: value });
  const hasValue = (l: string) => (presets[l] ?? []).some((w) => w && (w.A || w.B || w.C));
  const [open, setOpen] = useState<Record<string, boolean>>(() => {
    const any = LAYOUTS.some(hasValue);
    return Object.fromEntries(LAYOUTS.map((l) => [l, expand === "all" || (expand === "expandWithValues" && hasValue(l)) || (expand === "expandWithValue" && any)]));
  });
  const [logs, setLogs] = useState<{ path: string; name: string }[]>([]);
  useEffect(() => {
    void fetch("/api/poll", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sigs: {}, listOnly: true }) })
      .then((r) => (r.ok ? r.json() : { files: [] }))
      .then((d: { files: { path: string; name: string }[] }) => setLogs(d.files))
      .catch(() => setLogs([]));
  }, []);
  const write = (lay: string, win: number, letter: LayoutLetter, path: string) => {
    const next: LayoutPresets = JSON.parse(JSON.stringify(presets)) as LayoutPresets;
    const rows = next[lay] ?? [];
    for (let i = 0; i < windowCount(lay); i++) rows[i] ??= { A: "", B: "", C: "" };
    rows[win]![letter] = path;
    next[lay] = rows;
    set(next);
  };
  const name = (p: string) => logs.find((l) => l.path === p)?.name || p.split(/[\\/]/).pop() || p;
  return (
    <div style={{ padding: 10 }}>
      <span className="linkSmall" onClick={() => setOpen(Object.fromEntries(LAYOUTS.map((l) => [l, true])))}>Show All Options</span>
      <span className="linkSmall" onClick={() => setOpen(Object.fromEntries(LAYOUTS.map((l) => [l, false])))}>Hide All Options</span>
      {LAYOUTS.map((lay) => (
        <div key={lay} className="settingsDiv" style={{ marginTop: 8, padding: 6 }}>
          <b>{lay}</b>{" "}
          <span className="linkSmall" onClick={() => setOpen((o) => ({ ...o, [lay]: !o[lay] }))}>{open[lay] ? "Hide Options" : "Show Options"}</span>
          {open[lay] && (
            <table style={{ marginTop: 6 }}><tbody>
              <tr><th>Window</th>{(["A", "B", "C"] as const).map((l) => <th key={l}>{l}</th>)}</tr>
              {Array.from({ length: windowCount(lay) }, (_, w) => (
                <tr key={w}>
                  <td>{w + 1}</td>
                  {(["A", "B", "C"] as const).map((letter) => {
                    const cur = presets[lay]?.[w]?.[letter] ?? "";
                    return (
                      <td key={letter}><div className="selectDiv"><select aria-label={`${lay} window ${w + 1} version ${letter}`} value={cur} onChange={(e) => write(lay, w, letter, e.target.value)} style={{ maxWidth: 220 }}>
                        <option value="">No Log Selected</option>
                        {logs.map((l) => <option key={l.path} value={l.path}>{l.name || name(l.path)}</option>)}
                        {cur && !logs.some((l) => l.path === cur) && <option value={cur}>{name(cur)} (not watched)</option>}
                      </select></div></td>
                    );
                  })}
                </tr>
              ))}
            </tbody></table>
          )}
        </div>
      ))}
    </div>
  );
}
