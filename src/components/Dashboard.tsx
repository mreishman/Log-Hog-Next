"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { diffLines } from "@/lib/logs/diff";
import { asBool, asNum, currentFolderTheme, dateTemplate, moduleOff, warnOn, type RawSettings } from "@/lib/legacy-settings";
import { settingsCss } from "@/lib/settingsStyle";
import { parseLine } from "@/lib/lineFormat";
import { FullScreenMenu, type MenuView, type Notification } from "./FullScreenMenu";

interface FileMeta { path: string; name: string; group: string; alert: boolean; size?: number }
interface Sig { size: number; mtimeMs: number; ino: number }
interface FileContext { match: string; visiblePath: string; line: number; lines?: { n: number; text: string }[]; error?: string; permissions?: string }
interface Result { path: string; log?: string; error?: string; unchanged?: boolean; lineCount?: number; sig?: Sig; fileData?: FileContext[] }
interface Update { id: number; path: string; name: string; lines: string[]; at: number; fresh: boolean }

const ONE_LOG = "oneLog";
const icon = (n: string, h = 30, extra: React.CSSProperties = {}) => <img className="menuImage" src={`/img/${n}`} height={`${h}px`} alt="" style={extra} />;
const toastPos = (l: string): React.CSSProperties => ({
  center: { top: "45%", left: "50%", transform: "translateX(-50%)" }, topLeft: { top: 70, left: 16 }, topRight: { top: 70, right: 16 },
  bottomLeft: { bottom: 16, left: 16 }, bottomRight: { bottom: 16, right: 16 },
} as Record<string, React.CSSProperties>)[l] ?? { top: "45%", left: "50%" };
const label = (f?: FileMeta, raw?: RawSettings) => {
  if (!f) return "";
  const parts = f.path.split(/[\\/]/).filter(Boolean);
  const fmt = String(raw?.logNameFormat ?? "default");
  let n = f.name || parts[parts.length - 1] || f.path;
  if (!f.name || f.name === parts[parts.length - 1]) {
    if (fmt === "firstFolder") n = `${parts[0] ?? ""}/${n}`;
    else if (fmt === "lastFolder") n = `${parts[parts.length - 2] ?? ""}/${n}`;
    else if (fmt === "fullPath") n = f.path;
  }
  if (raw && !asBool(raw.logNameExtension, true)) n = n.replace(/\.[^./]+$/, "");
  return raw && asBool(raw.logNameGroup) && f.group ? `${f.group}: ${n}` : n;
};
const formatBytes = (n: number) => { if (n < 1024) return `${n} B`; const u = ["KB", "MB", "GB", "TB"]; let i = -1; do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1); return `${n.toFixed(2)} ${u[i]}`; };
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function Dashboard({ initialRaw }: { initialRaw: RawSettings }) {
  const [raw, setRaw] = useState(initialRaw);
  const oneLogOn = asBool(raw.oneLogVisible, true) && !moduleOff(raw, "oneLogEnable");
  const multiOn = !moduleOff(raw, "enableMultiLog");
  const dirInvert = asBool(raw.logDirectionInvert);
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
  const [dims, setDims] = useState({ top: 99, h: 700, menuH: 0 });
  const [groupSel, setGroupSel] = useState("");
  const menuLoc = ["top", "bottom", "left", "right"].includes(String(raw.logMenuLocation)) ? String(raw.logMenuLocation) : "top";

  const headerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const sigs = useRef<Record<string, Sig>>({});
  const logsRef = useRef<Record<string, Result>>({});
  const activeRef = useRef(active);
  const idRef = useRef(0);
  const singlePausedRef = useRef(singlePaused);
  const [toast, setToast] = useState<string | null>(null);
  const rawRef = useRef(raw);
  const unreadRef = useRef(unread);
  activeRef.current = active; singlePausedRef.current = singlePaused; rawRef.current = raw; unreadRef.current = unread;
  /** Page title with the unread count (notificationCountTitle), read from refs so event handlers get current values. */
  const pageTitle = () => {
    const rr = rawRef.current;
    const total = Object.values(unreadRef.current).reduce((a, b) => a + b, 0);
    const l = String(rr.notificationTitleCountLeftMod ?? "("), r = String(rr.notificationTitleCountRightMod ?? ")");
    return total && asBool(rr.notificationCountTitle, true) ? `${l}${total}${r} Log-Hog-Next` : "Log-Hog-Next";
  };

  /* ---------- layout measurements (the legacy page sized #main from the header/menu) ---------- */
  useEffect(() => {
    const measure = () => {
      const hdrH = headerRef.current?.offsetHeight ?? 50;
      const mh = menuRef.current?.offsetHeight ?? 0;
      if (menuLoc === "top") { const top = menuRef.current?.getBoundingClientRect().bottom ?? 99; setDims({ top, h: window.innerHeight - top, menuH: 0 }); }
      else if (menuLoc === "bottom") setDims({ top: hdrH, h: window.innerHeight - hdrH - mh, menuH: mh });
      else setDims({ top: hdrH, h: window.innerHeight - hdrH, menuH: 0 });
    };
    measure();
    window.addEventListener("resize", measure);
    const t = setTimeout(measure, 100);
    return () => { window.removeEventListener("resize", measure); clearTimeout(t); };
  }, [files.length, oneLogOn, menuLoc, raw.maxHeightLogTabs, raw.hideEmptyLog]);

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
      const addedBy: Record<string, string[]> = {};
      for (const r of data.results) {
        const m = meta.get(r.path);
        const skip = singlePausedRef.current[r.path] && !force;
        if (r.sig && !skip) sigs.current[r.path] = r.sig;
        const old = prev[r.path];
        next[r.path] = skip && old ? old : r.unchanged && old ? old : r;
        if (!skip && !r.unchanged && old && r.log !== old.log) {
          const added = diffLines(old.log ?? "", r.log ?? "").filter((d) => d.op === "inserted").map((d) => d.line);
          freshNow[r.path] = added.length; addedBy[r.path] = added;
          if (m?.alert && added.length) {
            newUpdates.push({ id: ++idRef.current, path: r.path, name: label(m), lines: added.slice(-200), at: Date.now(), fresh: true });
            if (r.path !== activeRef.current) bumped.push(r.path);
          }
        }
      }
      logsRef.current = next;
      setLogs(next);
      setFresh(freshNow);
      if (bumped.length && !(asBool(rawRef.current.oneLogVisibleDisableUpdate) && activeRef.current === ONE_LOG) && asBool(rawRef.current.notificationNewLine, true) && asBool(rawRef.current.offscreenLogNotify, true)) {
        const rr = rawRef.current;
        const badge = asBool(rr.notificationNewLineBadge, true), hl = asBool(rr.notificationNewLineHighlight, true), dd = asBool(rr.notificationNewLineDropdown, true);
        if (badge || hl) setUnread((u) => { const n = { ...u }; for (const p of bumped) n[p] = (n[p] ?? 0) + 1; return n; });
        if (dd) {
          const cnt = Math.max(1, asNum(rr.notificationPreviewLineCount, 50)), onlyNew = asBool(rr.notificationPreviewOnlyNew);
          const previewOf = (p: string) => (asBool(rr.notificationPreviewShow, true) ? (onlyNew ? addedBy[p] ?? [] : (next[p]?.log ?? "").split("\n")).slice(-cnt) : undefined);
          setNotes((n) => [...bumped.map((p) => ({ id: ++idRef.current, name: label(meta.get(p)), path: p, at: Date.now(), viewed: false, preview: previewOf(p) })), ...n].slice(0, 50));
        }
        if (asBool(rr.notificationInlineShow, true)) {
          setToast(`${bumped.map((p) => label(meta.get(p))).slice(0, 3).join(", ")} updated`);
          setTimeout(() => setToast(null), Math.max(1, asNum(rr.notificationInlineDisplayTime, 3)) * 1000);
        }
        if (asBool(rr.flashTitleUpdateLog) && document.hidden) document.title = "● Log updated";
      }
      if (newUpdates.length) {
        const max = asNum(rawRef.current.oneLogMaxLength, 50);
        setUpdates((u) => {
          const merge = asBool(rawRef.current.oneLogMergeLast);
          const list = [...u.map((x) => ({ ...x, fresh: false }))];
          for (const nu of newUpdates.reverse()) {
            if (merge && list[0]?.path === nu.path) list[0] = { ...nu, lines: [...list[0].lines, ...nu.lines].slice(-200) };
            else if (String(rawRef.current.oneLogNewBlockLocation) === "bottom") list.push(nu);
            else list.unshift(nu);
          }
          return list.slice(0, max);
        });
      }
      for (const p of Object.keys(sigs.current)) if (!present.has(p)) delete sigs.current[p];
      // A removed log can no longer be clicked, so its unread count would never clear (and would stay in the title).
      setUnread((u) => (Object.keys(u).some((p) => !present.has(p)) ? Object.fromEntries(Object.entries(u).filter(([p]) => present.has(p))) : u));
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
      const page = String(rawRef.current.fullScreenMenuDefaultPage ?? "none");   // "none" opens nothing
      if (["about", "history", "notifications", "settings", "watchlist"].includes(page) && !(page === "history" && moduleOff(rawRef.current, "enableHistory"))) setMenuView(page as MenuView);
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
    const forceEvery = Math.max(1, asNum(raw.pollForceTrue, 60)), refreshEvery = Math.max(1, asNum(raw.pollRefreshAll, 120));
    const timeLog = asBool(raw.enablePollTimeLogging);
    let timer: ReturnType<typeof setTimeout>, count = 0;
    const tick = () => {
      if (document.hidden && pauseHidden) timer = setTimeout(tick, bg);
      else {
        count++;
        const force = count % refreshEvery === 0 || count % forceEvery === 0;   // legacy: re-read everything every N polls
        const t0 = performance.now();
        void poll(force).finally(() => {
          if (timeLog) console.log(`[Log-Hog-Next] poll #${count}${force ? " (forced)" : ""}: ${Math.round(performance.now() - t0)}ms`);
          timer = setTimeout(tick, document.hidden ? bg : fg);
        });
      }
    };
    timer = setTimeout(tick, fg);
    const vis = () => { if (!document.hidden) document.title = pageTitle(); };   // clears the "● Log updated" flash, keeps the count
    document.addEventListener("visibilitychange", vis);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", vis); };
  }, [paused, raw, poll, loading !== null]);

  /* Logs show their most recent entries: scrolled to the bottom, or to the top when "reverse log text" is on. */
  const scrollLogs = (force: boolean) => {
    document.querySelectorAll<HTMLElement>("[data-logscroll]").forEach((el) => {
      const prev = Number(el.dataset.prevH ?? 0);
      const wasAtEdge = !prev || (dirInvert ? el.scrollTop <= 40 : el.scrollTop + el.clientHeight >= prev - 40);
      if (force || wasAtEdge || asBool(raw.scrollEvenIfScrolled, true)) el.scrollTo({ top: dirInvert ? 0 : el.scrollHeight });
      el.dataset.prevH = String(el.scrollHeight);
    });
  };
  // on updates (scrollOnUpdate / scrollEvenIfScrolled)
  useEffect(() => {
    if (!asBool(raw.scrollOnUpdate, true)) { document.querySelectorAll<HTMLElement>("[data-logscroll]").forEach((el) => { el.dataset.prevH = String(el.scrollHeight); }); return; }
    scrollLogs(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logs]);
  // when a log is first shown: tab switch, layout change, loading finished, direction setting changed
  useEffect(() => {
    const t = setTimeout(() => scrollLogs(true), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, windows, layout, loading === null, dirInvert, menuView === null]);

  /* title count (notificationCountTitle) */
  useEffect(() => {
    if (loading) return;
    document.title = pageTitle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unread, loading === null]);

  /** Page the full-screen menu opens on: the fullScreenMenuDefaultPage setting, or no page when it is "none". */
  const defaultMenuPage = (): MenuView => {
    const page = String(raw.fullScreenMenuDefaultPage ?? "none");
    return (["about", "history", "notifications", "settings", "watchlist"].includes(page) && !(page === "history" && moduleOff(raw, "enableHistory")) ? page : "none") as MenuView;
  };

  /* ---------- actions ---------- */
  const select = (p: string) => {
    setActive(p); setUnread((u) => ({ ...u, [p]: 0 }));
    setNotes((n) => n.map((x) => (x.path === p ? { ...x, viewed: true } : x)));
    if (layout !== "1x1" && p !== ONE_LOG) setWindows((w) => { const n = [...w]; n[selectedWin] = p; return n; });
  };
  const act = async (action: "clear" | "delete", path: string) => {
    if (!path || path === ONE_LOG) return;
    if (action === "delete" && warnOn(raw, "deleteLog") && !confirm(`Delete ${path}?`)) return;
    const res = await fetch("/api/actions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, path }) });
    if (!res.ok) setError(((await res.json()) as { error?: string }).error ?? "Action failed");
    await poll(true);
  };
  const saveSnapshot = async (path: string) => { await fetch("/api/actions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "save", path }) }); };
  const clearAll = async () => {
    const mode = String(raw.truncateLog);
    if (mode === "false") return void act("clear", active);
    if (warnOn(raw, "blankFolder") && !confirm("Clear all logs?")) return;
    for (const f of files) await fetch("/api/actions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "clear", path: f.path }) });
    if (asBool(raw.oneLogAllLogClear)) setUpdates([]);
    await poll(true);
  };
  const refresh = async () => { setRefreshing(true); await poll(true); setRefreshing(false); };
  const reloadRaw = (r: RawSettings) => { setRaw(r); };
  const refetchRaw = async () => { const r = await fetch("/api/settings"); if (r.ok) setRaw((await r.json()) as RawSettings); await poll(true); };

  /* ---------- log rendering ---------- */
  const dateTpl = dateTemplate(raw) ?? "MM/|DD/|YYYY |hh:|mm:|ss";
  const dateOn = asBool(raw.dateTextFormatEnable, true) && dateTemplate(raw) !== null;
  const dateBold = asBool(raw.dateTextBold, true);
  const hlLine = asBool(raw.filterContentHighlightLine, true);
  const limit = asBool(raw.filterContentLimit, true);
  const pad = asNum(raw.filterContentLinePadding, 3);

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
    if (!asBool(raw.bottomBarIndexShow, true)) return null;
    const winInner = height - 2;                       // visible height of the log window
    const place = String(raw.bottomBarIndexType ?? "center");
    const pos: React.CSSProperties = place === "top" ? { top: 0 }
      : place === "bottom" ? { top: winInner, transform: "translateY(-100%)" }
      : place === "full" ? { top: 0, height: winInner, display: "flex", flexDirection: "column", justifyContent: "space-evenly" }
      : { top: winInner / 2, transform: "translateY(-50%)" };
    const paused1 = !!singlePaused[path];
    const a = (id: string, title: string, onClick: () => void, img: string, hide = false) => (
      <a key={id} id={id} title={title} onClick={onClick} style={hide ? { display: "none" } : undefined}><img className="altImage" src={`/img/${img}`} alt={title} title={title} style={{ margin: 5 }} height="20px" /></a>
    );
    const scroll = (to: "top" | "bottom") => { const el = document.getElementById(`logTd${win}Width`)?.querySelector<HTMLElement>("[data-logscroll]"); el?.scrollTo({ top: to === "top" ? 0 : el.scrollHeight }); };
    return (
      <div style={{ display: "block", position: "sticky", top: 0, height: 0, width: 0, padding: 0, zIndex: 3 }}>
        <div className="backgroundForSideBarMenu addBorder" id={`titleContainer${win}`} style={{ display: "inline-block", width: 31, padding: 0, position: "absolute", overflowX: "hidden", left: 0, zIndex: 3, ...pos }}>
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
  const hdrH = headerRef.current?.offsetHeight ?? 50;
  const menuStyle: React.CSSProperties = menuLoc === "bottom" ? { position: "fixed", display: "block", left: 0, right: 0, bottom: 0, top: "auto", borderTop: "1px solid var(--line)", borderBottom: 0 }
    : menuLoc === "left" || menuLoc === "right" ? { position: "fixed", display: "block", top: hdrH, bottom: 0, [menuLoc]: 0, width: 180, overflowY: "auto", maxHeight: "none", borderBottom: 0 }
    : { position: "absolute", display: "block", top: hdrH };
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
        <div className={`settingsHeader ${u.fresh && (hl === "titleBar" || hl === "all") ? "newLine" : ""}`} style={{ paddingLeft: 40, cursor: "pointer" }} onClick={() => { if (asBool(raw.oneLogNewBlockClick, true)) select(u.path); }}>{u.name}</div>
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
    if (!f || f.length === 0 || moduleOff(raw, "advancedLogFormatEnabled") || !asBool(raw.logFormatFileEnable, true)) return null;
    const hideMissing = asBool(raw.logFormatFileHideError, true), hideUnreadable = asBool(raw.logFormatFileHideReadError, true);
    const blocks = f.filter((c) => !(c.error && (/not exist|no longer|ENOENT|not found/i.test(c.error) ? hideMissing : hideUnreadable)));
    if (blocks.length === 0) return null;
    const lineNums = asBool(raw.logFormatFileLineCount, true), sepTitle = asBool(raw.logFormatFileTitleSeperateLine, true);
    return (
      <div style={{ padding: "5px 31px" }}>
        {blocks.map((c) => (
          <div key={c.match} className="fileContext settingsDiv" style={{ margin: "5px 0", padding: 5 }}>
            <div className="fileContextTitle" style={sepTitle ? { display: "block", marginBottom: 4 } : { display: "inline-block" }}><b>{c.visiblePath}:{c.line}</b>{c.permissions ? ` [${c.permissions}]` : ""}</div>
            {c.error ? <div>{c.error}</div> : <pre style={{ margin: 0 }}>{c.lines?.map((l) => <div key={l.n} className={l.n === c.line ? "highlight" : ""}>{lineNums ? `${String(l.n).padStart(5)}  ` : ""}{l.text}</div>)}</pre>}
          </div>
        ))}
      </div>
    );
  }


  const groupKey = (f: FileMeta) => (String(raw.groupByType) === "file" ? f.path : f.group);
  const groupIndex = (f: FileMeta) => (asBool(raw.groupByColorEnabled, true) ? Math.max(0, [...new Set(files.map(groupKey))].indexOf(groupKey(f))) : 0);
  const tabTheme = currentFolderTheme(raw);
  const tabVars = (f: FileMeta): React.CSSProperties | undefined => {
    if (!tabTheme || !asBool(raw.groupByColorEnabled, true)) return undefined;
    const main = Object.values(tabTheme.main ?? {});
    const one = (o?: Record<string, { background: string; fontColor: string }>) => Object.values(o ?? {})[0];
    const m = main.length ? main[groupIndex(f) % main.length] : undefined, hl = one(tabTheme.highlight), up = one(tabTheme.active), uh = one(tabTheme.highlightActive);
    const v: Record<string, string> = {};
    if (m) { v["--tab"] = m.background; v["--tab-fg"] = m.fontColor; }
    if (hl) { v["--sel-bg"] = hl.background; v["--sel-fg"] = hl.fontColor; }
    if (up) { v["--upd-bg"] = up.background; v["--upd-fg"] = up.fontColor; }
    if (uh) { v["--updsel-bg"] = uh.background; v["--updsel-fg"] = uh.fontColor; }
    return v as React.CSSProperties;
  };
  const groups = [...new Set(files.map((f) => f.group).filter(Boolean))];
  const shownFiles = files.filter((f) => {
    if (asBool(raw.hideEmptyLog) && !(logs[f.path]?.log ?? "").trim() && active !== f.path) return false;
    if (groupSel && f.group !== groupSel) return false;
    if (filterOn && searchType === "title" && filter) {
      const hay = [label(f, raw), asBool(raw.filterTitleIncludeGroup, true) ? f.group : "", asBool(raw.filterTitleIncludePath, true) ? f.path : ""].join("\n");
      const hit = new RegExp(esc(filter), ci ? "i" : "").test(hay);
      return hit !== invert;
    }
    return true;
  });
  const lastLine = (p: string) => (logs[p]?.log ?? "").trim().split("\n").pop() ?? "";
  const hdr = (id: string, title: string, img: string, onClick: () => void, hide = false) => (
    <div key={id} id={`${id}Div`} onClick={onClick} className="menuImageDiv" style={hide ? { display: "none" } : undefined}>
      <img className="menuImage" id={id} src={`/img/${img}`} height="30px" alt={title} title={title} />
    </div>
  );
  const truncMode = String(raw.truncateLog ?? "true");

  return (
    <>
      <style>{settingsCss(raw)}</style>
      {toast && <div id="inlineNotification" role="status" style={{ position: "fixed", zIndex: 50, padding: "8px 14px", borderRadius: 8, boxShadow: "0 6px 24px rgba(0,0,0,.4)", ...toastPos(String(raw.notificationInlineLocation ?? "center")) }}>{toast}</div>}
      <div className="backgroundForMenus" id="header" ref={headerRef}>
        <div id="menuButtons">
          <span id="menuButtonLeft">
            {hdr("menuImage", "Menu", "menu.png", () => setMenuView(defaultMenuPage()))}
            {hdr("notificationNotClicked", "Notifications", notes.some((n) => !n.viewed) ? "notificationFull.png" : "notification.png", () => setMenuView("notifications"), asBool(raw.hideNotificationIcon))}
            {hdr("gearImage", "Settings", "Gear.png", () => setSideOpen((s) => !s))}
            {paused ? hdr("playImage", "Play", "Play.png", () => setPaused(false)) : hdr("pauseImage", "Pause", "Pause.png", () => setPaused(true))}
            {refreshing ? hdr("refreshingImage", "Refreshing", "loading.gif", () => undefined) : hdr("refreshImage", "Refresh", "Refresh.png", () => void refresh())}
            {hdr("deleteImage", truncMode === "true" ? "Clear All" : "Clear", truncMode === "true" ? "eraserMulti.png" : "eraser.png", () => void clearAll(), truncMode === "hide")}
            {notes.length > 0 && !asBool(raw.hideClearAllNotifications) && hdr("notificationClearImage", "Clear Notifications", "notificationClear.png", () => { setNotes([]); setUnread({}); })}
          </span>
          <span id="menuButtonMiddle" />
          <div id="menuButtonRight" style={{ float: "right" }}>
            {asBool(raw.groupDropdownInHeader, true) && groups.length > 1 && (
              <span className="selectDiv" style={{ marginRight: 6 }}><select title="Group" value={groupSel} onChange={(e) => setGroupSel(e.target.value)}>
                <option value="">All groups</option>{groups.map((g) => <option key={g} value={g}>{g}</option>)}
              </select></span>
            )}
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

      <div className="backgroundForMenus" id="menu" ref={menuRef} style={menuStyle}>
        {oneLogOn && (
          <a title="oneLog" id="oneLog" className={`oneLogButton buttonColor1 IgnoreAllGroupLogicGroup allGroup index ${active === ONE_LOG ? "active" : ""}`} onClick={() => select(ONE_LOG)} style={{ display: "inline-block" }}>
            <span className="currentWindowNum" /> oneLog <span className="menuCounter" />
          </a>
        )}
        {shownFiles.map((f) => (
          <a key={f.path} title={String(raw.logTitle) === "filePath" ? f.path : lastLine(f.path) || f.path} id={f.path.replace(/\W/g, "")} className={`buttonColor${(groupIndex(f) % 5) + 2} allGroup index Group ${active === f.path ? "active" : ""} ${unread[f.path] ? "updated" : ""}`} style={tabVars(f)} onClick={() => select(f.path)}>
            {multiOn && winCount > 1 && windows.indexOf(f.path) >= 0 ? <span className="currentWindowNum">{windows.indexOf(f.path) + 1}. </span> : <span className="currentWindowNum" style={{ display: "none" }} />}
            {label(f, raw)} <span className="menuCounter">{unread[f.path] || ""}</span>
          </a>
        ))}
      </div>

      <div id="main" className="addBorder" style={{ height: dims.h, ...(menuLoc === "bottom" ? { bottom: dims.menuH } : {}), ...(menuLoc === "left" ? { left: 180, width: "calc(100% - 180px)" } : menuLoc === "right" ? { width: "calc(100% - 180px)" } : {}) }}>
        {sideOpen && (
          <div id="settingsSideBar" className="fullScreenMenuLeftSidebar" style={{ display: "block", position: "absolute", left: 0, top: 0, bottom: 0, width: 260, overflow: "auto", padding: 10, zIndex: 4 }}>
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
          <table id="log" cellSpacing={0} cellPadding={0} style={{ display: "table", width: sideOpen ? "calc(100% - 260px)" : "100%", marginLeft: sideOpen ? 260 : 0 }}>
            <tbody>
              {Array.from({ length: multiOn ? rows : 1 }, (_, r) => (
                <tr key={r}>
                  {Array.from({ length: multiOn ? cols : 1 }, (_, c) => {
                    const i = r * (multiOn ? cols : 1) + c;
                    const path = winPath(i);
                    return (
                      <td key={i} id={`logTd${i}Width`} className="logTdWidth addBorder" onClick={() => setSelectedWin(i)} style={{ padding: 0, verticalAlign: "top", width: `${100 / (multiOn ? cols : 1)}%` }}>
                        <div data-logscroll style={{ height: winH - 2, overflow: "auto", position: "relative" }}>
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
