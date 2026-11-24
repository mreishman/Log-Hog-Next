"use client";

import { Fragment, useState } from "react";
import { fontStack } from "@/lib/settingsStyle";
import { asBool, asList, asNum, optionsOf, toList, type RawSettings, type RowDef, type SectionDef, type VarDef } from "@/lib/legacy-settings";

interface Props {
  section: SectionDef;
  values: RawSettings;
  onSaved: (next: RawSettings) => void;
}

const MODULE_KEYS = ["advancedLogFormatEnabled", "backupNumConfigEnabled", "filterEnabled", "enableHistory", "enableMultiLog", "oneLogEnable", "rightClickMenuEnable", "themesEnabled"];

/** Settings that only applied to the PHP server; they have no effect in Log-Hog-Next so they are not shown. */
const HIDDEN = /^(shellOrPhp|sendCrashInfoPHP|showErrorPhpFileOpen|logTrimMacBSD|successVerifyNum|ipWhitelist|layoutVersion|logFormatPhp.*)$/;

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

export function SettingsSection({ section, values, onSaved }: Props) {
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
      if (name.startsWith("Re-do Setup")) return null; // the setup wizard no longer exists
      const run = async () => {
        if (name.startsWith("View restore")) {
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
        return <li key={i}><span className="settingsBuffer"> First Log Select: </span><input value={String(current("logSelectedFirstLoad") ?? "")} onChange={(e) => set("logSelectedFirstLoad")(e.target.value)} placeholder="path of log to select on load" /></li>;
      }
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
          <a className="linkSmall" onClick={() => void save()}>Save Changes</a> <span>{msg}</span>
        </div>
      </div>
      <div className="settingsDiv">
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
