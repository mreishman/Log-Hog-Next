"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { diffLines } from "@/lib/logs/diff";
import { asBool, asNum, moduleOff, type RawSettings } from "@/lib/legacy-settings";
import { parseLine } from "@/lib/lineFormat";
import { FullScreenMenu, type MenuView, type Notification } from "./FullScreenMenu";

interface FileMeta { path: string; name: string; group: string; alert: boolean; size?: number }
interface Sig { size: number; mtimeMs: number; ino: number }
interface FileContext { match: string; visiblePath: string; line: number; lines?: { n: number; text: string }[]; error?: string; permissions?: string }
interface Result { path: string; log?: string; error?: string; unchanged?: boolean; lineCount?: number; sig?: Sig; fileData?: FileContext[] }
interface Update { id: number; path: string; name: string; lines: string[]; at: number; fresh: boolean }

const ONE_LOG = "oneLog";
const TOOLBAR_H = 330;
const icon = (n: string, h = 30, extra: React.CSSProperties = {}) => <img className="menuImage" src={`/img/${n}`} height={`${h}px`} alt="" style={extra} />;
const label = (f?: FileMeta) => (f ? f.name || f.path.split("/").pop() || f.path : "");
const formatBytes = (n: number) => { if (n < 1024) return `${n} B`; const u = ["KB", "MB", "GB", "TB"]; let i = -1; do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1); return `${n.toFixed(2)} ${u[i]}`; };
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function Dashboard({ initialRaw }: { initialRaw: RawSettings }) {
  const [raw, setRaw] = useState(initialRaw);
  const oneLogOn = asBool(raw.oneLogVisible, true) && !moduleOff(raw, "oneLogEnable");
  const multiOn = !moduleOff(raw, "enableMultiLog");
  const filterOn = !moduleOff(raw, "filterEnabled");

  const [files, setFiles] = useState<FileMeta[]>([]);
  const [logs, setLogs] = useState<Record<string, Result>>({});
  const [fresh, setFresh] = useState<Record<string, number>>({});          // path -> number of new lines (newLine highlight)
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [updates, setUpdates] = useState<Update[]>([]);
  const [notes, setNotes] = useState<Notification[]>([]);
  const [active, setActive] = useState<string>(oneLogOn ? ONE_LOG : "");
  const [windows, setWindows] = useState<string[]>([]);                    // multi-log window assignment
  const [layout, setLayout] = useState(String(raw.windowConfig ?? "1x1"));
  const [selectedWin, setSelectedWin] = useState(0);
  const [paused, setPaused] = useState(asBool(raw.pausePoll));
  const [singlePaused, setSinglePaused] = useState<Record<string, boolean>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState("");
  const [filterVisible, setFilterVisible] = useState(false);
  const [searchType, setSearchType] = useState(String(raw.filterDefault ?? "content"));
  const [ci, setCi] = useState(asBool(raw.caseInsensitiveSearch, true));
  const [invert, setInvert] = useState(asBool(raw.filterInvert));
  const [sideOpen, setSideOpen] = useState(false);
  const [menuView, setMenuView] = useState<MenuView | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<{ pct: number; info: string; count: string; lines: string[]; hidden: boolean } | null>({ pct: 0, info: "Loading Logs", count: "Loading...", lines: [], hidden: false });
  const [dims, setDims] = useState({ top: 99, h: 700 });

  const headerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const sigs = useRef<Record<string, Sig>>({});
  const logsRef = useRef<Record<string, Result>>({});
  const activeRef = useRef(active);
  const idRef = useRef(0);
  const singlePausedRef = useRef(singlePaused);
  const rawRef = useRef(raw);
  activeRef.current = active; singlePausedRef.current = singlePaused; rawRef.current = raw;

  /* ---------- layout measurements (the legacy page sized #main from the header/menu) ---------- */
  useEffect(() => {
    const measure = () => {
      const top = (menuRef.current?.getBoundingClientRect().bottom ?? 99);
      setDims({ top, h: window.innerHeight - top });
    };
    measure();
    window.addEventListener("resize", measure);
    const t = setTimeout(measure, 100);
    return () => { window.removeEventListener("resize", measure); clearTimeout(t); };
  }, [files.length, oneLogOn]);

  /* ---------- polling ---------- */
  const poll = useCallback(async (force = false, only?: string[]): Promise<FileMeta[]> => {
    try {
      const res = await fetch("/api/poll", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sigs: sigs.current, force, only, listOnly: only?.length === 0 }) });
      if (!res.ok) throw new Error(`Poll failed (${res.status})`);
      const data = (await res.json()) as { files: FileMeta[]; results: Result[] };
      setError(null);
      setFiles(data.files);
      const present = new Set(data.files.map((f) => f.path));
      const meta = new Map(data.files.map((f) => [f.path, f]));
      const prev = logsRef.current;
      const next: Record<string, Result> = {};
      for (const [p, v] of Object.entries(prev)) if (present.has(p)) next[p] = v; // files not polled this round keep their log
      const bumped: string[] = [];
      const newUpdates: Update[] = [];
      const freshNow: Record<string, number> = {};
      for (const r of data.results) {
        const m = meta.get(r.path);
        const skip = singlePausedRef.current[r.path] && !force;
        if (r.sig && !skip) sigs.current[r.path] = r.sig;
        const old = prev[r.path];
        next[r.path] = skip && old ? old : r.unchanged && old ? old : r;
        if (!skip && !r.unchanged && old && r.log !== old.log) {
          const added = diffLines(old.log ?? "", r.log ?? "").filter((d) => d.op === "inserted").map((d) => d.line);
          freshNow[r.path] = added.length;
          if (m?.alert && added.length) {
            newUpdates.push({ id: ++idRef.current, path: r.path, name: label(m), lines: added.slice(-200), at: Date.now(), fresh: true });
            if (r.path !== activeRef.current) bumped.push(r.path);
          }
        }
      }
      logsRef.current = next;
      setLogs(next);
      setFresh(freshNow);
      if (bumped.length) {
        setUnread((u) => { const n = { ...u }; for (const p of bumped) n[p] = (n[p] ?? 0) + 1; return n; });
        setNotes((n) => [...bumped.map((p) => ({ id: ++idRef.current, name: label(meta.get(p)), path: p, at: Date.now(), viewed: false })), ...n].slice(0, 50));
        if (asBool(rawRef.current.flashTitleUpdateLog) && document.hidden) document.title = "● Log updated";
      }
      if (newUpdates.length) {
        const max = asNum(rawRef.current.oneLogMaxLength, 50);
        setUpdates((u) => {
          const merge = asBool(rawRef.current.oneLogMergeLast);
          const list = [...u.map((x) => ({ ...x, fresh: false }))];
          for (const nu of newUpdates.reverse()) {
            if (merge && list[0]?.path === nu.path) list[0] = { ...nu, lines: [...list[0].lines, ...nu.lines].slice(-200) };
            else list.unshift(nu);
          }
          return list.slice(0, max);
        });
      }
      for (const p of Object.keys(sigs.current)) if (!present.has(p)) delete sigs.current[p];
      setActive((cur) => (cur === ONE_LOG || present.has(cur) ? cur : data.files[0]?.path ?? (oneLogOn ? ONE_LOG : "")));
      return data.files;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Poll failed");
      return [];
    }
  }, [oneLogOn]);

  /* First load: read every log one at a time behind the loading screen (legacy "Loading Logs" progress bar). */
  useEffect(() => {
    let cancelled = false;
    const log = (line: string) => setLoading((l) => (l ? { ...l, lines: [line, ...l.lines].slice(0, 200) } : l));
    const setStep = (pct: number, count: string) => setLoading((l) => (l ? { ...l, pct, count } : l));
    document.title = "Loading Logs";
    (async () => {
      setStep(5, "Generating File Object");
      const list = await poll(true, []);               // file list + sizes only
      const total = list.length;
      for (const [i, f] of list.entries()) {
        if (cancelled) return;
        setStep(10 + (90 * i) / Math.max(1, total), `Log: ${i + 1} of ${total}`);
        log(`${f.path} (${formatBytes(f.size ?? 0)})`);
        await poll(true, [f.path]);
      }
      setStep(100, "Finishing loading");
      const first = String(rawRef.current.logSelectedFirstLoad ?? "");
      if (first) setActive((cur) => (logsRef.current[first] ? first : cur));
      document.title = "Log-Hog-Next";
      setLoading((l) => (l ? { ...l, hidden: true } : l));   // fades out, then removed
      setTimeout(() => !cancelled && setLoading(null), 1500);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (paused || loading) return;
    const unit = (k: string) => (String(raw[k]) === "Seconds" ? 1000 : 1);
    const fg = Math.max(100, asNum(raw.pollingRate, 500) * unit("pollingRateType"));
    const bg = Math.max(100, asNum(raw.backgroundPollingRate, 5000) * unit("backgroundPollingRateType"));
    const pauseHidden = asBool(raw.pauseOnNotFocus, true);
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      if (document.hidden && pauseHidden) timer = setTimeout(tick, bg);
      else { void poll().finally(() => { timer = setTimeout(tick, document.hidden ? bg : fg); }); }
    };
    timer = setTimeout(tick, fg);
    const vis = () => { if (!document.hidden) document.title = "Log-Hog-Next"; };
    document.addEventListener("visibilitychange", vis);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", vis); };
  }, [paused, raw, poll, loading !== null]);

  /* ---------- actions ---------- */
  const select = (p: string) => {
    setActive(p); setUnread((u) => ({ ...u, [p]: 0 }));
    setNotes((n) => n.map((x) => (x.path === p ? { ...x, viewed: true } : x)));
    if (layout !== "1x1" && p !== ONE_LOG) setWindows((w) => { const n = [...w]; n[selectedWin] = p; return n; });
  };
  const act = async (action: "clear" | "delete", path: string) => {
    if (!path || path === ONE_LOG) return;
    if (action === "delete" && !confirm(`Delete ${path}?`)) return;
    const res = await fetch("/api/actions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, path }) });
    if (!res.ok) setError(((await res.json()) as { error?: string }).error ?? "Action failed");
    await poll(true);
  };
  const saveSnapshot = async (path: string) => { await fetch("/api/actions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "save", path }) }); };
  const clearAll = async () => {
    const mode = String(raw.truncateLog);
    if (mode === "false") return void act("clear", active);
    if (!confirm("Clear all logs?")) return;
    for (const f of files) await fetch("/api/actions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "clear", path: f.path }) });
    if (asBool(raw.oneLogAllLogClear)) setUpdates([]);
    await poll(true);
  };
  const refresh = async () => { setRefreshing(true); await poll(true); setRefreshing(false); };
  const reloadRaw = (r: RawSettings) => { setRaw(r); };
  const refetchRaw = async () => { const r = await fetch("/api/settings"); if (r.ok) setRaw((await r.json()) as RawSettings); await poll(true); };

  /* ---------- log rendering ---------- */
  const dateTpl = String(raw.dateTextFormat ?? "MM/|DD/|YYYY |hh:|mm:|ss");
  const dateOn = asBool(raw.dateTextFormatEnable, true);
  const dateBold = asBool(raw.dateTextBold, true);
  const hlLine = asBool(raw.filterContentHighlightLine, true);
  const limit = asBool(raw.filterContentLimit, true);
  const pad = asNum(raw.filterContentLinePadding, 3);
  const dirInvert = asBool(raw.logDirectionInvert);

  function renderLines(path: string) {
    const r = logs[path];
    const text = r?.error ?? r?.log ?? "";
    if (!text) return null;
    let lines = text.split("\n");
    const newCount = fresh[path] ?? 0;
    let matches: boolean[] | null = null;
    const needle = filterOn && searchType === "content" ? filter : "";
    let re: RegExp | null = null;
    if (needle) {
      re = new RegExp(esc(needle), ci ? "gi" : "g");
      matches = lines.map((l) => { re!.lastIndex = 0; return re!.test(l) !== invert; });
    }
    const idx = lines.map((_, i) => i);
    let visible = idx;
    if (matches) {
      const m = matches;
      visible = limit ? idx.filter((i) => { for (let k = Math.max(0, i - pad); k <= Math.min(lines.length - 1, i + pad); k++) if (m[k]) return true; return false; }) : idx;
    }
    if (dirInvert) visible = [...visible].reverse();
    lines = lines.slice();
    return (
      <table width="100%" style={{ borderSpacing: 0 }}><tbody>
        {visible.map((i) => {
          const pl = parseLine(lines[i] ?? "", dateTpl, dateOn);
          const isMatch = matches?.[i] ?? false;
          const isNew = asBool(raw.highlightNew, true) && i >= lines.length - newCount;
          const cls = [isMatch && hlLine ? "highlight" : "", isNew ? "newLine" : ""].filter(Boolean).join(" ");
          let content: React.ReactNode = pl.text;
          if (re && isMatch && !invert && asBool(raw.filterContentHighlight, true)) {
            const parts: React.ReactNode[] = []; let last = 0; re.lastIndex = 0;
            for (let m = re.exec(pl.text); m; m = re.exec(pl.text)) {
              parts.push(pl.text.slice(last, m.index), <div key={m.index} className="highlightDiv">{m[0]}</div>);
              last = m.index + m[0].length; if (m[0].length === 0) re.lastIndex++;
            }
            parts.push(pl.text.slice(last)); content = parts;
          }
          return (
            <Fragment key={i}>
              <tr valign="top" className={cls}>
                <td style={{ width: 31, padding: 0 }} />
                {pl.ts !== null && <td style={{ whiteSpace: "nowrap", width: "1%" }}>{dateBold ? <b>{pl.ts}</b> : pl.ts}</td>}
                {pl.ts !== null && <td style={{ width: 2 }} />}
                <td colSpan={pl.ts === null ? 3 : 1} style={{ whiteSpace: "pre-wrap", padding: 0 }}>{content}</td>
              </tr>
              <tr className="logLinePaddingHeight"><td className="logLineBorder" style={{ padding: 0 }} colSpan={4} /></tr>
            </Fragment>
          );
        })}
      </tbody></table>
    );
  }

  function Toolbar({ path, win, height }: { path: string; win: number; height: number }) {
    const top = Math.max(0, height / 2 - TOOLBAR_H / 2);
    const paused1 = !!singlePaused[path];
    const a = (id: string, title: string, onClick: () => void, img: string, hide = false) => (
      <a key={id} id={id} title={title} onClick={onClick} style={hide ? { display: "none" } : undefined}><img className="altImage" src={`/img/${img}`} alt={title} title={title} style={{ margin: 5 }} height="20px" /></a>
    );
    const scroll = (to: "top" | "bottom") => { const el = document.getElementById(`logTd${win}Width`)?.parentElement?.parentElement?.parentElement?.parentElement; if (el) (el as HTMLElement).scrollTo({ top: to === "top" ? 0 : el.scrollHeight }); };
    return (
      <div style={{ display: "block", position: "relative", height: 0, width: 0, padding: 0 }}>
        <div className="backgroundForSideBarMenu addBorder" id={`titleContainer${win}`} style={{ display: "inline-block", width: 31, padding: 0, position: "absolute", overflowX: "hidden", top, left: 0, zIndex: 3 }}>
          {a(`showInfoLink${win}`, "More Info", () => setInfo(path), "info.png")}
          {paused1 ? a(`playSingleLog${win}`, "Play", () => setSinglePaused((s) => ({ ...s, [path]: false })), "Play.png") : a(`pauseSingleLog${win}`, "Pause", () => setSinglePaused((s) => ({ ...s, [path]: true })), "Pause.png")}
          {a(`singleLogRefresh${win}`, "Refresh", () => { setSinglePaused((s) => ({ ...s, [path]: false })); void poll(true); }, "Refresh.png")}
          {filterOn && a(`showLogWindowFilter${win}`, "Filter", () => setFilterVisible(true), "search.png")}
          {a(`clearLogSideBar${win}`, "Clear Log", () => void act("clear", path), "eraser.png")}
          {a(`deleteLogSideBar${win}`, "Delete Log", () => void act("delete", path), "trashCan.png")}
          {!moduleOff(raw, "enableHistory") && a(`historySideBar${win}`, "History", () => setMenuView("history"), "history.png")}
          {!moduleOff(raw, "enableHistory") && a(`saveSideBar${win}`, "Save a copy to history", () => void saveSnapshot(path), "saveSideBar.png")}
          {a(`menuSideBar${win}`, "Menu", () => setMenuView("settings"), "menu.png")}
          {a(`upSideBar${win}`, "Scroll To Top", () => scroll("top"), "downArrowSideBar.png")}
          {a(`downSideBar${win}`, "Scroll To Bottom", () => scroll("bottom"), "downArrowSideBar.png")}
        </div>
      </div>
    );
  }

  const [rows, cols] = layout.split("x").map((n) => parseInt(n, 10) || 1) as [number, number];
  const winCount = multiOn ? rows * cols : 1;
  const winPath = (i: number) => (winCount === 1 ? active : windows[i] ?? files[i]?.path ?? "");
  const winH = dims.h / (multiOn ? rows : 1);

  function oneLogView() {
    const hl = String(raw.oneLogHighlight ?? "all");
    const maxH = asNum(raw.oneLogLogMaxHeight, 100);
    if (updates.length === 0) return (
      <div className="settingsHeader" style={{ paddingLeft: 40 }}>No Logs Updated
        <div className="settingsDiv" style={{ marginTop: 5 }}>No logs have been updated</div></div>
    );
    return <>{updates.map((u) => (
      <Fragment key={u.id}>
        <div className={`settingsHeader ${u.fresh && (hl === "titleBar" || hl === "all") ? "newLine" : ""}`} style={{ paddingLeft: 40, cursor: "pointer" }} onClick={() => select(u.path)}>{u.name}</div>
        <div className={`settingsDiv ${u.fresh && (hl === "body" || hl === "all") ? "newLine" : ""}`} style={{ maxHeight: maxH, overflow: "auto" }}>
          <table className="oneLogTable" width="100%" style={{ borderSpacing: 0 }}><tbody>{u.lines.map((l, i) => {
            const pl = parseLine(l, dateTpl, dateOn);
            return <tr key={i} valign="top"><td style={{ width: 31 }} />{pl.ts !== null && <td style={{ whiteSpace: "nowrap", width: "1%" }}>{dateBold ? <b>{pl.ts}</b> : pl.ts}</td>}<td style={{ whiteSpace: "pre-wrap" }}>{pl.text}</td></tr>;
          })}</tbody></table>
        </div>
      </Fragment>
    ))}</>;
  }

  function fileRefs(path: string) {
    const f = logs[path]?.fileData;
    if (!f || f.length === 0) return null;
    return (
      <div style={{ padding: "5px 31px" }}>
        {f.map((c) => (
          <div key={c.match} className="settingsDiv" style={{ margin: "5px 0", padding: 5 }}>
            <b>{c.visiblePath}:{c.line}</b>{c.permissions ? ` [${c.permissions}]` : ""}
            {c.error ? <div>{c.error}</div> : <pre style={{ margin: 0 }}>{c.lines?.map((l) => <div key={l.n} className={l.n === c.line ? "highlight" : ""}>{String(l.n).padStart(5)}  {l.text}</div>)}</pre>}
          </div>
        ))}
      </div>
    );
  }

  const groupIndex = (f: FileMeta) => Math.max(0, [...new Set(files.map((x) => x.group))].indexOf(f.group));
  const lastLine = (p: string) => (logs[p]?.log ?? "").trim().split("\n").pop() ?? "";
  const hdr = (id: string, title: string, img: string, onClick: () => void, hide = false) => (
    <div key={id} id={`${id}Div`} onClick={onClick} className="menuImageDiv" style={hide ? { display: "none" } : undefined}>
      <img className="menuImage" id={id} src={`/img/${img}`} height="30px" alt={title} title={title} />
    </div>
  );
  const truncMode = String(raw.truncateLog ?? "true");

  return (
    <>
      <div className="backgroundForMenus" id="header" ref={headerRef}>
        <div id="menuButtons" style={{ display: "block" }}>
          <span id="menuButtonLeft">
            {hdr("menuImage", "Menu", "menu.png", () => setMenuView("about"))}
            {hdr("notificationNotClicked", "Notifications", notes.some((n) => !n.viewed) ? "notificationFull.png" : "notification.png", () => setMenuView("notifications"), asBool(raw.hideNotificationIcon))}
            {hdr("gearImage", "Settings", "Gear.png", () => setSideOpen((s) => !s))}
            {paused ? hdr("playImage", "Play", "Play.png", () => setPaused(false)) : hdr("pauseImage", "Pause", "Pause.png", () => setPaused(true))}
            {refreshing ? hdr("refreshingImage", "Refreshing", "loading.gif", () => undefined) : hdr("refreshImage", "Refresh", "Refresh.png", () => void refresh())}
            {hdr("deleteImage", truncMode === "true" ? "Clear All" : "Clear", truncMode === "true" ? "eraserMulti.png" : "eraser.png", () => void clearAll(), truncMode === "hide")}
            {notes.length > 0 && !asBool(raw.hideClearAllNotifications) && hdr("notificationClearImage", "Clear Notifications", "notificationClear.png", () => { setNotes([]); setUnread({}); })}
          </span>
          <span id="menuButtonMiddle" />
          <div id="menuButtonRight" style={{ float: "right" }}>
            {filterOn && asBool(raw.filterSearchInHeader, true) && (filterVisible ? (
              <span className="indexHeaderFilterGroup">
                <span onClick={() => { setFilterVisible(false); if (asBool(raw.clearFilterValueOnClose, true)) setFilter(""); }} style={{ cursor: "pointer" }}><img className="menuImage" src="/img/close.png" height="30px" alt="Close" /></span>
                <input autoComplete="off" id="searchFieldInput" type="search" name="search" placeholder={`Filter ${searchType}`} value={filter} autoFocus onChange={(e) => setFilter(e.target.value)} />
              </span>
            ) : (
              <span style={{ cursor: "pointer", paddingRight: 5 }} onClick={() => setFilterVisible(true)}><img className="menuImage" id="showFilterTopBarImage" src="/img/search.png" height="30px" alt="Search" title="Search" /></span>
            ))}
          </div>
        </div>
      </div>

      <div className="backgroundForMenus" id="menu" ref={menuRef} style={{ position: "absolute", display: "block", top: headerRef.current?.offsetHeight ?? 50 }}>
        {oneLogOn && (
          <a title="oneLog" id="oneLog" className={`oneLogButton buttonColor1 IgnoreAllGroupLogicGroup allGroup index ${active === ONE_LOG ? "active" : ""}`} onClick={() => select(ONE_LOG)} style={{ display: "inline-block" }}>
            <span className="currentWindowNum" /> oneLog <span className="menuCounter" />
          </a>
        )}
        {files.map((f) => (
          <a key={f.path} title={lastLine(f.path) || f.path} id={f.path.replace(/\W/g, "")} className={`buttonColor${(groupIndex(f) % 5) + 2} allGroup index Group ${active === f.path ? "active" : ""} ${unread[f.path] ? "updated" : ""}`} onClick={() => select(f.path)}>
            {multiOn && winCount > 1 && windows.indexOf(f.path) >= 0 ? <span className="currentWindowNum">{windows.indexOf(f.path) + 1}. </span> : <span className="currentWindowNum" style={{ display: "none" }} />}
            {label(f)} <span className="menuCounter">{unread[f.path] || ""}</span>
          </a>
        ))}
      </div>

      <div id="main" className="addBorder" style={{ height: dims.h }}>
        {sideOpen && (
          <div id="settingsSideBar" className="fullScreenMenuLeftSidebar" style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 260, overflow: "auto", padding: 10, zIndex: 4 }}>
            <h2>Local Session Settings:</h2>
            {multiOn && <><h3 className="addBorderBottom">Window Layout</h3>
              <div className="selectDiv"><select value={layout} onChange={(e) => setLayout(e.target.value)}>
                {[1, 2, 3].flatMap((r) => [1, 2, 3].map((c) => <option key={`${r}x${c}`} value={`${r}x${c}`}>{`${r}x${c}`}</option>))}
              </select></div></>}
            {filterOn && <><h3 className="addBorderBottom">Filters</h3>
              <input autoComplete="off" type="search" placeholder="Filter content" value={filter} onChange={(e) => setFilter(e.target.value)} />
              <ul>
                <li><span className="settingsBuffer"> Search: </span><div className="selectDiv"><select value={searchType} onChange={(e) => setSearchType(e.target.value)}><option value="title">Title</option><option value="content">Content</option></select></div></li>
                <li><span className="settingsBuffer"> Case Insensitive Search: </span><div className="selectDiv"><select value={String(ci)} onChange={(e) => setCi(e.target.value === "true")}><option value="true">True</option><option value="false">False</option></select></div></li>
                <li><span className="settingsBuffer"> Invert Search: </span><div className="selectDiv"><select value={String(invert)} onChange={(e) => setInvert(e.target.value === "true")}><option value="true">True</option><option value="false">False</option></select></div></li>
              </ul></>}
          </div>
        )}
        {error && <div className="errorMessageLog" style={{ margin: 5 }}>{error}</div>}
        {active === ONE_LOG && oneLogOn ? (
          <div style={{ padding: 10 }}>{oneLogView()}</div>
        ) : files.length === 0 && !error ? (
          <div className="errorMessageLog errorMessageGreenBG" style={{ marginTop: "2%" }}> There are currently no logs to display. Add a file or folder from the main menu → Watchlist. </div>
        ) : (
          <table id="log" cellSpacing={0} cellPadding={0} style={{ width: "100%", display: "block", paddingLeft: sideOpen ? 260 : 0 }}>
            <tbody>
              {Array.from({ length: multiOn ? rows : 1 }, (_, r) => (
                <tr key={r}>
                  {Array.from({ length: multiOn ? cols : 1 }, (_, c) => {
                    const i = r * (multiOn ? cols : 1) + c;
                    const path = winPath(i);
                    return (
                      <td key={i} id={`logTd${i}Width`} className="logTdWidth addBorder" onClick={() => setSelectedWin(i)} style={{ padding: 0, verticalAlign: "top", width: `${100 / (multiOn ? cols : 1)}%` }}>
                        <div style={{ height: winH - 2, overflow: "auto", position: "relative" }}>
                          {path && <Toolbar path={path} win={i} height={winH} />}
                          {info === path && path && (
                            <div className="settingsDiv" style={{ margin: "5px 5px 5px 36px", padding: 8 }}>
                              <b>{path}</b><br />{logs[path]?.lineCount ?? "---"} lines · {logs[path]?.sig?.size ?? "?"} bytes · modified {logs[path]?.sig ? new Date(logs[path]!.sig!.mtimeMs).toLocaleString() : "?"}
                              {" "}<a className="linkSmall" onClick={() => setInfo(null)}>Close</a>
                            </div>
                          )}
                          <div className="log">{path ? renderLines(path) : null}{path ? fileRefs(path) : null}</div>
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {loading && (
        <>
          <span id="initialLoadContent" className={loading.hidden ? "hidden" : ""}>
            <span id="initialLoadContentContent">
              <table style={{ width: "100%", height: "100%", padding: 25 }}><tbody>
                <tr><td>
                  <h1>Log-Hog-Next</h1>
                  <h2 id="initialLoadContentInfo">{loading.info}</h2>
                  <h3><span id="initialLoadContentCountInfo">{loading.count}</span></h3>
                </td></tr>
                <tr><th><p><progress id="initialLoadProgress" value={loading.pct} max={100} style={{ width: "100%", height: 10 }} /></p></th></tr>
                {asBool(raw.enableInitialFileLoadLogging, true) && <tr><td><h4 id="initialLoadContentMoreInfo" style={{ height: 100, maxHeight: 100, overflow: "auto", backgroundColor: "#000", color: "#fff", padding: 10, border: "1px solid #fff", margin: 0, fontWeight: "normal" }}>{loading.lines.map((l, i) => <div key={i}>{l}</div>)}</h4></td></tr>}
              </tbody></table>
            </span>
            <span id="initialLoadContentBlurBackground" />
          </span>
          <span id="initialLoadContentBackground" className={loading.hidden ? "hidden" : ""} />
        </>
      )}

      <FullScreenMenu
        view={menuView} setView={setMenuView} raw={raw} onRawChanged={reloadRaw} onWatchChanged={() => void refetchRaw()}
        notifications={notes}
        onViewNotification={(n) => select(n.path)}
        onRemoveNotification={(id) => setNotes((x) => x.filter((n) => n.id !== id))}
        onClearNotifications={() => { setNotes([]); setUnread({}); }}
      />
    </>
  );
}
