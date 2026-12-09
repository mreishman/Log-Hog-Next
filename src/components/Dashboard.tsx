"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { diffLines } from "@/lib/logs/diff";
import { asBool, asNum, currentFolderTheme, dateTemplate, LAYOUTS, layoutPresets, moduleOff, presetFor, warnOn, windowCount, type LayoutLetter, type RawSettings } from "@/lib/legacy-settings";
import { settingsCss } from "@/lib/settingsStyle";
import { parseLine } from "@/lib/lineFormat";
import { FullScreenMenu, type MenuView, type Notification } from "./FullScreenMenu";
import { formatOptsFrom, Message, reportLevel } from "./LogMessage";
import { RandomMascot } from "./Mascots";

interface FileMeta { path: string; name: string; group: string; alert: boolean; size?: number }
interface Sig { size: number; mtimeMs: number; ino: number }
interface FileContext { match: string; visiblePath: string; line: number; lines?: { n: number; text: string }[]; error?: string; permissions?: string }
interface Result { path: string; log?: string; error?: string; unchanged?: boolean; lineCount?: number; sig?: Sig; fileData?: FileContext[]; stats?: string }
interface Update { id: number; path: string; name: string; lines: string[]; at: number; fresh: boolean }
interface Toast { id: number; name: string; path?: string; at: number }
interface MenuItem { label: string; run: () => void }
interface SavedWindows { layout: string; windows: (string | null)[]; pinned: boolean[] }

const ONE_LOG = "oneLog";
const MENU_PAGES = ["about", "history", "notifications", "settings", "watchlist"];
const SAVED_WINDOWS_KEY = "logHogNext.windows";   // legacy cookie "logDisplayArray" / "windowConfig"
const toastPos = (l: string): React.CSSProperties => ({
  center: { top: 8, left: "50%", transform: "translateX(-50%)" }, topLeft: { top: 70, left: 16 }, topRight: { top: 70, right: 16 },
  bottomLeft: { bottom: 16, left: 16 }, bottomRight: { bottom: 16, right: 16 },
} as Record<string, React.CSSProperties>)[l] ?? { top: 8, left: "50%", transform: "translateX(-50%)" };
const baseName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;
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
const msUnit = (raw: RawSettings, k: string) => (String(raw[k]) === "Seconds" ? 1000 : 1);
const json = (body: unknown) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return; } catch { /* fall back below */ }
  const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select();
  try { document.execCommand("copy"); } finally { t.remove(); }
}

export function Dashboard({ initialRaw }: { initialRaw: RawSettings }) {
  const [raw, setRaw] = useState(initialRaw);
  // Session switches in the sidebar's "Header Bar" section start from the saved settings (legacy oneLogVisible / allLogsVisible).
  const [oneLogShown, setOneLogShown] = useState(asBool(raw.oneLogVisible, true));
  const [tabsVisible, setTabsVisible] = useState(asBool(raw.allLogsVisible, true));
  const oneLogOn = oneLogShown && !moduleOff(raw, "oneLogEnable");
  const multiOn = !moduleOff(raw, "enableMultiLog");
  const dirInvert = asBool(raw.logDirectionInvert);
  const filterOn = !moduleOff(raw, "filterEnabled");
  const rightClickOn = !moduleOff(raw, "rightClickMenuEnable");
  const fmt = formatOptsFrom(raw);

  const [files, setFiles] = useState<FileMeta[]>([]);
  const [logs, setLogs] = useState<Record<string, Result>>({});
  const [fresh, setFresh] = useState<Record<string, { n: number; at: number }>>({});   // path -> new lines (newLine highlight) and when
  const [unread, setUnread] = useState<Record<string, number>>({});        // path -> new lines since last viewed
  const [updates, setUpdates] = useState<Update[]>([]);
  const [notes, setNotes] = useState<Notification[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [toastHover, setToastHover] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [active, setActive] = useState<string>(oneLogOn ? ONE_LOG : "");
  const [windows, setWindows] = useState<(string | null)[]>([]);           // multi-log: path per window, "" = closed, null/missing = automatic
  const [pinned, setPinned] = useState<boolean[]>([]);
  const [letter, setLetter] = useState<LayoutLetter>("A");
  const [layout, setLayout] = useState(String(raw.windowConfig ?? "1x1"));
  const [selectedWin, setSelectedWin] = useState(0);
  const [paused, setPaused] = useState(asBool(raw.pausePoll));
  const [pauseHidden, setPauseHidden] = useState(asBool(raw.pauseOnNotFocus, true));
  const [singlePaused, setSinglePaused] = useState<Record<string, boolean>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState("");
  const [filterVisible, setFilterVisible] = useState(false);
  const [winFilter, setWinFilter] = useState<Record<number, string | undefined>>({});   // per-window filter (undefined = closed)
  const [searchType, setSearchType] = useState(String(raw.filterDefault ?? "content"));
  const [ci, setCi] = useState(asBool(raw.caseInsensitiveSearch, true));
  const [invert, setInvert] = useState(asBool(raw.filterInvert));
  const [sideOpen, setSideOpen] = useState(false);
  const [menuView, setMenuView] = useState<MenuView | null>(null);
  const [menuSlow, setMenuSlow] = useState<"BGrate" | "Pause" | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failCount, setFailCount] = useState(0);
  const [loading, setLoading] = useState<{ pct: number; info: string; count: string; lines: string[]; hidden: boolean } | null>({ pct: 0, info: "Loading Logs", count: "Loading...", lines: [], hidden: false });
  const [dims, setDims] = useState({ top: 99, h: 700, menuH: 0 });
  const [vw, setVw] = useState(1920);
  const [groupSel, setGroupSel] = useState("");
  const [newLogs, setNewLogs] = useState<string[]>([]);                    // tabs highlighted by a new-log notification
  const [hiddenLogs, setHiddenLogs] = useState<string[]>([]);              // right-click "Tmp Hide Log"
  const [alertOverride, setAlertOverride] = useState<Record<string, boolean>>({});   // right-click "Enable/Disable Alerts"
  const [extraLines, setExtraLines] = useState<Record<string, number>>({});          // "Load More"
  const [reveal, setReveal] = useState<Record<string, number>>({});        // progressive loading: lines shown so far
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [logPopup, setLogPopup] = useState<{ win: number; x: number; y: number } | null>(null);
  const menuLoc = ["top", "bottom", "left", "right"].includes(String(raw.logMenuLocation)) ? String(raw.logMenuLocation) : "top";

  const headerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const sigs = useRef<Record<string, Sig>>({});
  const logsRef = useRef<Record<string, Result>>({});
  const activeRef = useRef(active);
  const idRef = useRef(0);
  const singlePausedRef = useRef(singlePaused);
  const rawRef = useRef(raw);
  const notesRef = useRef(notes);
  const alertRef = useRef(alertOverride);
  const linesRef = useRef(extraLines);
  const shownRef = useRef<string[]>([]);              // paths currently visible in a log window
  const knownRef = useRef<Set<string> | null>(null);  // files seen so far (new-log notifications)
  const revealedRef = useRef<Set<string>>(new Set());
  const selectRef = useRef<(p: string) => void>(() => undefined);   // lets the poll switch logs (autoMoveUpdateLog)
  activeRef.current = active; singlePausedRef.current = singlePaused; rawRef.current = raw; notesRef.current = notes;
  alertRef.current = alertOverride; linesRef.current = extraLines;

  /** Page title with the notification count (notificationCountVisibleTitle / notificationCountViewedOnly). */
  const pageTitle = () => {
    const rr = rawRef.current;
    const n = notesRef.current;
    const total = asBool(rr.notificationCountViewedOnly, true) ? n.filter((x) => !x.viewed).length : n.length;
    const l = String(rr.notificationTitleCountLeftMod ?? "("), r = String(rr.notificationTitleCountRightMod ?? ")");
    return total && asBool(rr.notificationCountVisibleTitle, true) ? `${l}${total}${r} Log-Hog Next` : "Log-Hog Next";
  };

  /* ---------- layout measurements (the legacy page sized #main from the header/menu) ---------- */
  useEffect(() => {
    const measure = () => {
      setVw(window.innerWidth);
      const hdrH = headerRef.current?.offsetHeight ?? 50;
      const mh = menuRef.current?.offsetHeight ?? 0;
      if (!tabsVisible) setDims({ top: hdrH, h: window.innerHeight - hdrH, menuH: 0 });
      else if (menuLoc === "top") { const top = menuRef.current?.getBoundingClientRect().bottom ?? 99; setDims({ top, h: window.innerHeight - top, menuH: 0 }); }
      else if (menuLoc === "bottom") setDims({ top: hdrH, h: window.innerHeight - hdrH - mh, menuH: mh });
      else setDims({ top: hdrH, h: window.innerHeight - hdrH, menuH: 0 });
    };
    measure();
    window.addEventListener("resize", measure);
    const t = setTimeout(measure, 100);
    return () => { window.removeEventListener("resize", measure); clearTimeout(t); };
  }, [files.length, oneLogOn, menuLoc, raw.maxHeightLogTabs, raw.hideEmptyLog, failCount > 0, hiddenLogs.length, tabsVisible]);

  /* ---------- notifications ---------- */
  /** Adds a notification; notificationGroupType merges it with an earlier one for the same log (Never / OnlyRead = unread only / Always). */
  const addNote = (path: string, name: string, preview?: string[]) => setNotes((n) => {
    const mode = String(rawRef.current.notificationGroupType ?? "OnlyRead");
    const idx = mode === "Never" ? -1 : n.findIndex((x) => x.path === path && (mode === "Always" || !x.viewed));
    const note: Notification = { id: ++idRef.current, name, path, at: Date.now(), viewed: false, preview };
    return [note, ...n.filter((_, i) => i !== idx)].slice(0, 50);
  });
  const queueToast = (name: string, path?: string) => setToasts((t) => [...t, { id: ++idRef.current, name, path, at: Date.now() }].slice(-20));

  const liveRequest = useRef<AbortController | null>(null);
  const pendingReads = useRef(0);
  const [liveRevision, restartLive] = useReducer((revision: number) => revision + 1, 0);

  const applyLogs = useCallback((data: { files: FileMeta[]; results: Result[] }, force = false) => {
    setError(null);
    setFailCount(0);
    setFiles(data.files);
    const rr = rawRef.current;
    const present = new Set(data.files.map((f) => f.path));
    const meta = new Map(data.files.map((f) => [f.path, f]));
    const alertOf = (p: string) => alertRef.current[p] ?? meta.get(p)?.alert ?? false;

    // New log notifications (files that appeared after the first load).
    if (knownRef.current && asBool(rr.notificationNewLog, true)) {
      const added = data.files.filter((f) => !knownRef.current!.has(f.path) && alertOf(f.path));
      for (const f of added) {
        if (asBool(rr.notificationNewLogHighlight, true)) setNewLogs((n) => [...n, f.path]);
        if (asBool(rr.notificationNewLogBadge, true)) addNote(f.path, `New Log ${label(f, rr)}`);
        if (asBool(rr.notificationNewLogDropdown, true) && asBool(rr.notificationInlineShow, true)) queueToast(`New Log ${label(f, rr)}`, f.path);
      }
    }
    if (knownRef.current) knownRef.current = present;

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
        if (alertOf(r.path) && added.length) {
          newUpdates.push({ id: ++idRef.current, path: r.path, name: label(m), lines: added.slice(-200), at: Date.now(), fresh: true });
          // Logs on screen (any multi-log window) are not "unread"; legacy checkIfDisplay.
          if (!shownRef.current.includes(r.path)) bumped.push(r.path);
        }
      }
    }
    logsRef.current = next;
    setLogs(next);
    if (Object.keys(freshNow).length) { const at = Date.now(); setFresh((f) => ({ ...f, ...Object.fromEntries(Object.entries(freshNow).map(([p, n]) => [p, { n, at }])) })); }
    if (bumped.length && !(asBool(rr.oneLogVisibleDisableUpdate) && activeRef.current === ONE_LOG) && asBool(rr.notificationNewLine, true) && asBool(rr.offscreenLogNotify, true)) {
      const badge = asBool(rr.notificationNewLineBadge, true), hl = asBool(rr.notificationNewLineHighlight, true), dd = asBool(rr.notificationNewLineDropdown, true);
      // "Auto show log on update": switch to the updated log instead of marking its tab.
      if (asBool(rr.autoMoveUpdateLog)) selectRef.current(bumped[bumped.length - 1]!);
      else if (hl) setUnread((u) => { const n = { ...u }; for (const p of bumped) n[p] = (n[p] ?? 0) + (addedBy[p]?.length ?? 1); return n; });
      const cnt = Math.max(1, asNum(rr.notificationPreviewLineCount, 50)), onlyNew = asBool(rr.notificationPreviewOnlyNew);
      const previewOf = (p: string) => (asBool(rr.notificationPreviewShow, true) ? (onlyNew ? addedBy[p] ?? [] : (next[p]?.log ?? "").split("\n")).slice(-cnt) : undefined);
      for (const p of bumped) {
        const name = label(meta.get(p), rr);
        if (badge) addNote(p, name, previewOf(p));
        if (dd && asBool(rr.notificationInlineShow, true)) queueToast(`${name} Update (${addedBy[p]?.length ?? 1})`, p);
      }
      if (asBool(rr.flashTitleUpdateLog) && document.hidden) document.title = "● Log updated";
    }
    if (newUpdates.length) {
      const max = asNum(rr.oneLogMaxLength, 50);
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
    // A removed log can no longer be clicked, so its counts and notifications would never clear.
    setUnread((u) => (Object.keys(u).some((p) => !present.has(p)) ? Object.fromEntries(Object.entries(u).filter(([p]) => present.has(p))) : u));
    setNotes((n) => (n.some((x) => !present.has(x.path)) ? n.filter((x) => present.has(x.path)) : n));
    setActive((cur) => (cur === ONE_LOG || present.has(cur) ? cur : data.files[0]?.path ?? (oneLogOn ? ONE_LOG : "")));
    return data.files;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [oneLogOn]);

  const poll = useCallback(async (force = false, only?: string[]): Promise<FileMeta[]> => {
    pendingReads.current++;
    liveRequest.current?.abort();
    try {
      const res = await fetch("/api/poll", json({ sigs: sigs.current, force, only, listOnly: only?.length === 0, lines: linesRef.current }));
      if (!res.ok) throw new Error(`Log read failed (${res.status})`);
      return applyLogs(await res.json(), force);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Log read failed");
      setFailCount((count) => count + 1);
      return [];
    } finally {
      if (--pendingReads.current === 0) restartLive();
    }
  }, [applyLogs]);

  /** Window contents after the first load: last session (logLoadPrevious), else layout preset A, else logSelectedFirstLoad. */
  const initialWindows = (present: Set<string>) => {
    const rr = rawRef.current;
    if (asBool(rr.logLoadPrevious)) {
      try {
        const saved = JSON.parse(localStorage.getItem(SAVED_WINDOWS_KEY) ?? "null") as SavedWindows | null;
        if (saved && LAYOUTS.includes(saved.layout)) {
          setLayout(saved.layout);
          setWindows(saved.windows.map((p) => (p && !present.has(p) ? null : p)));
          setPinned(saved.pinned ?? []);
          if (saved.layout === "1x1" && saved.windows[0] && present.has(saved.windows[0])) setActive(saved.windows[0]);
          return;
        }
      } catch { /* ignore a bad saved value */ }
    }
    const presets = layoutPresets(rr);
    const lay = String(rr.windowConfig ?? "1x1");
    const fromPreset = Array.from({ length: windowCount(lay) }, (_, i) => { const p = presetFor(presets, lay, i, "A"); return p && present.has(p) ? p : null; });
    const first = String(rr.logSelectedFirstLoad ?? "");
    if (!fromPreset[0] && first && present.has(first)) fromPreset[0] = first;
    setWindows(fromPreset);
    if (fromPreset[0]) setActive(fromPreset[0]);
  };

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
      const present = new Set(list.map((f) => f.path));
      knownRef.current = present;
      initialWindows(present);
      // ?menu=settings opens that page (right-click "Open in new window" on a main menu item).
      const asked = new URLSearchParams(window.location.search).get("menu") ?? "";
      const page = MENU_PAGES.includes(asked) ? asked : String(rawRef.current.fullScreenMenuDefaultPage ?? "none");   // "none" opens nothing
      if (MENU_PAGES.includes(page) && !(page === "history" && moduleOff(rawRef.current, "enableHistory"))) setMenuView(page as MenuView);
      document.title = "Log-Hog Next";
      setLoading((l) => (l ? { ...l, hidden: true } : l));   // fades out, then removed
      setTimeout(() => !cancelled && setLoading(null), 1500);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Full screen menu open: after fullScreenMenuPollSwitchDelay seconds, deliver updates at the background rate or pause. */
  useEffect(() => {
    if (menuView === null) { setMenuSlow(null); return; }
    const t = setTimeout(() => setMenuSlow(String(raw.fullScreenMenuPollSwitchType) === "Pause" ? "Pause" : "BGrate"), Math.max(0, asNum(raw.fullScreenMenuPollSwitchDelay, 0)) * 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuView === null, raw.fullScreenMenuPollSwitchType, raw.fullScreenMenuPollSwitchDelay]);

  const isLoading = loading !== null;
  useEffect(() => {
    if (paused || isLoading || menuSlow === "Pause") return;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let connection: AbortController | undefined;
    const disconnect = () => {
      clearTimeout(retry);
      connection?.abort();
    };
    const connect = async () => {
      disconnect();
      if (pendingReads.current || (document.hidden && pauseHidden)) return;
      const background = document.hidden || menuSlow === "BGrate";
      const interval = background
        ? asNum(raw.backgroundPollingRate, 5000) * msUnit(raw, "backgroundPollingRateType")
        : asNum(raw.pollingRate, 500) * msUnit(raw, "pollingRateType");
      const request = new AbortController();
      connection = liveRequest.current = request;
      try {
        const response = await fetch("/api/log-stream", {
          ...json({ lines: linesRef.current, interval: Math.min(60_000, Math.max(100, interval)) }),
          signal: request.signal,
        });
        if (!response.ok || !response.body) throw new Error(`Log stream failed (${response.status})`);
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        try {
          let buffer = "";
          while (!request.signal.aborted) {
            const { value, done } = await reader.read();
            if (done || request.signal.aborted) break;
            buffer += value;
            let end: number;
            while ((end = buffer.indexOf("\n\n")) !== -1) {
              const event = buffer.slice(0, end);
              buffer = buffer.slice(end + 2);
              if (event.startsWith("data: ")) applyLogs(JSON.parse(event.slice(6)));
            }
          }
        } finally {
          await reader.cancel().catch(() => undefined);
          reader.releaseLock();
        }
        if (!request.signal.aborted) throw new Error("Log stream disconnected");
      } catch (error) {
        if (request.signal.aborted) return;
        setError(error instanceof Error ? error.message : "Log stream disconnected");
        setFailCount((count) => count + 1);
        retry = setTimeout(() => void connect(), 2000);
      }
    };
    const onVisibility = () => {
      if (!document.hidden) document.title = pageTitle();
      void connect();
    };
    void connect();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused, isLoading, raw, applyLogs, liveRevision, menuSlow, pauseHidden, singlePaused]);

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

  /* new-line highlight fades out timeoutHighlight ms after the update (legacy fadeHighlight; the CSS transition does the fade) */
  useEffect(() => {
    const entries = Object.entries(fresh);
    if (!entries.length) return;
    const ttl = Math.max(0, asNum(raw.timeoutHighlight, 30));
    const due = Math.min(...entries.map(([, v]) => v.at + ttl)) - Date.now();
    const t = setTimeout(() => setFresh((f) => Object.fromEntries(Object.entries(f).filter(([, v]) => v.at + ttl > Date.now()))), Math.max(0, due));
    return () => clearTimeout(t);
  }, [fresh, raw.timeoutHighlight]);

  /* title count */
  useEffect(() => {
    if (loading) return;
    document.title = pageTitle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes, loading === null, raw]);

  /* inline notifications: one at a time for notificationInlineDisplayTime seconds, held while hovered, not while the full screen menu is open */
  const toastNow = menuView === null ? toasts[0] : undefined;
  useEffect(() => {
    if (!toastNow || toastHover) return;
    const t = setTimeout(() => setToasts((q) => q.filter((x) => x.id !== toastNow.id)), Math.max(1, asNum(raw.notificationInlineDisplayTime, 3)) * 1000);
    return () => clearTimeout(t);
  }, [toastNow, toastHover, raw.notificationInlineDisplayTime]);
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(null), 1500); return () => clearTimeout(t); }, [flash]);

  /* context menu closes on click, Escape and resize */
  useEffect(() => {
    if (!ctxMenu && !logPopup) return;
    const close = () => { setCtxMenu(null); setLogPopup(null); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("click", close); window.addEventListener("resize", close); window.addEventListener("keyup", key);
    return () => { window.removeEventListener("click", close); window.removeEventListener("resize", close); window.removeEventListener("keyup", key); };
  }, [ctxMenu, logPopup]);

  /* ---------- multi-log windows ---------- */
  const [rows, cols] = layout.split("x").map((n) => parseInt(n, 10) || 1) as [number, number];
  const winCount = multiOn ? rows * cols : 1;
  const visibleFiles = files.filter((f) => !hiddenLogs.includes(f.path));
  /** Log shown in each window: the chosen one, or (when not chosen) the first visible log not already shown. */
  const winPaths: string[] = (() => {
    if (winCount === 1) return [active];
    const out: string[] = [];
    const taken = new Set(windows.slice(0, winCount).filter((p): p is string => !!p));
    const pool = visibleFiles.map((f) => f.path).filter((p) => !taken.has(p));
    for (let i = 0; i < winCount; i++) {
      const w = windows[i];
      out.push(w === "" ? "" : w ? w : pool.shift() ?? "");
    }
    return out;
  })();
  shownRef.current = loading ? [] : winPaths.filter((p) => p && p !== ONE_LOG);

  // Remember the window setup (restored on load when logLoadPrevious is on).
  useEffect(() => {
    if (loading) return;
    try { localStorage.setItem(SAVED_WINDOWS_KEY, JSON.stringify({ layout, windows: winCount === 1 ? [active === ONE_LOG ? null : active] : winPaths, pinned } satisfies SavedWindows)); } catch { /* storage full or blocked */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, windows, pinned, active, loading === null]);

  /** Apply layout preset `ltr` to `lay`. clearAll empties unpinned windows that have no preset; otherwise they keep their log. */
  const applyPreset = (lay: string, ltr: LayoutLetter, clearAll: boolean, base: (string | null)[]) => {
    const presets = layoutPresets(raw);
    const present = new Set(files.map((f) => f.path));
    return Array.from({ length: windowCount(lay) }, (_, i) => {
      if (pinned[i]) return base[i] ?? null;
      const p = presetFor(presets, lay, i, ltr);
      if (p && present.has(p)) return p;
      return clearAll ? null : base[i] ?? null;
    });
  };
  /** Layout dropdown (legacy generateWindowDisplay with logSwitchKeepCurrent / logSwitchABCClearAll). */
  const changeLayout = (lay: string) => {
    const keep = String(raw.logSwitchKeepCurrent ?? "true"), clearAll = asBool(raw.logSwitchABCClearAll);
    const current = winCount === 1 ? [active === ONE_LOG ? null : active] : winPaths;
    let next: (string | null)[];
    if (keep === "true") next = current.map((p, i) => (pinned[i] || p ? p : null));
    else if (keep === "onlyIfPresetDefined") next = applyPreset(lay, letter, clearAll, current);
    else next = applyPreset(lay, letter, true, current.map((p, i) => (pinned[i] ? p : null)));
    setLayout(lay);
    setWindows(next.slice(0, windowCount(lay)));
    setPinned((p) => p.slice(0, windowCount(lay)));
    if (selectedWin >= windowCount(lay)) setSelectedWin(0);
    if (lay === "1x1" && next[0]) setActive(next[0]);
  };
  /** Layout version A / B / C (legacy swapLayoutLetters); "Reset Selection" re-applies the current one. */
  const switchLetter = (ltr: LayoutLetter) => {
    setLetter(ltr);
    const next = applyPreset(layout, ltr, asBool(raw.logSwitchABCClearAll), winPaths);
    setWindows(next);
    if (winCount === 1 && next[0]) setActive(next[0]);
  };
  /** "Save Current Layout To A / B / C" (legacy saveLayoutTo). */
  const saveLayoutTo = async (ltr: LayoutLetter) => {
    const presets = layoutPresets(raw);
    const rowsFor = Array.from({ length: winCount }, (_, i) => ({ A: "", B: "", C: "", ...(presets[layout]?.[i] ?? {}) }));
    winPaths.forEach((p, i) => { rowsFor[i]![ltr] = p === ONE_LOG ? "" : p; });
    const res = await fetch("/api/settings", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ logLoadLayout: { ...presets, [layout]: rowsFor } }) });
    if (res.ok) { setRaw((await res.json()) as RawSettings); setFlash(`Saved layout ${layout} to ${ltr}`); }
  };
  const putInWindow = (win: number, p: string) => {
    if (winCount === 1) { select(p); return; }
    // Start from what is on screen so automatically filled windows keep their log instead of shifting.
    const n = [...winPaths];
    for (let i = 0; i < winCount; i++) if (i !== win && n[i] === p) n[i] = "";
    n[win] = p;
    setWindows(n);
    setUnread((u) => ({ ...u, [p]: 0 }));
    markViewed(p);
  };
  /** Close a window (legacy removeLogFromDisplay): back to oneLog in a single window, otherwise the window is emptied. */
  const closeWindow = (win: number) => {
    if (winCount === 1) { setActive(oneLogOn ? ONE_LOG : ""); return; }
    const n = [...winPaths]; n[win] = ""; setWindows(n);
    setPinned((p) => { const n = [...p]; n[win] = false; return n; });
  };

  /* ---------- actions ---------- */
  /** Marks a log's notifications viewed; with OnlyRead grouping, viewed notifications of one log collapse into one. */
  const markViewed = (p: string) => setNotes((n) => {
    const out = n.map((x) => (x.path === p ? { ...x, viewed: true } : x));
    if (String(rawRef.current.notificationGroupType ?? "OnlyRead") !== "OnlyRead") return out;
    const seen = new Set<string>();
    return out.filter((x) => { if (!x.viewed) return true; if (seen.has(x.path)) return false; seen.add(x.path); return true; });
  });
  selectRef.current = (p: string) => select(p);
  const select = (p: string) => {
    setActive(p); setUnread((u) => ({ ...u, [p]: 0 })); setNewLogs((n) => n.filter((x) => x !== p));
    markViewed(p);
    if (winCount > 1 && p !== ONE_LOG) putInWindow(selectedWin, p);
  };
  const act = async (action: "clear" | "delete", path: string) => {
    if (!path || path === ONE_LOG) return;
    if (action === "delete" && warnOn(raw, "deleteLog") && !confirm(`Delete ${path}?`)) return;
    const res = await fetch("/api/actions", json({ action, path }));
    if (!res.ok) setError(((await res.json()) as { error?: string }).error ?? "Action failed");
    await poll(true);
  };
  const saveSnapshot = async (path: string) => { await fetch("/api/actions", json({ action: "save", path })); setFlash("Saved a copy to history"); };
  const clearAllNow = async () => {
    if (warnOn(raw, "blankFolder") && !confirm("Clear all logs?")) return;
    for (const f of files) await fetch("/api/actions", json({ action: "clear", path: f.path }));
    if (asBool(raw.oneLogAllLogClear)) setUpdates([]);
    await poll(true);
  };
  const currentLog = () => (winCount === 1 ? active : winPaths[selectedWin] ?? "");
  const clearAll = async () => {
    if (String(raw.truncateLog) === "false") return void act("clear", currentLog());
    await clearAllNow();
  };
  const refresh = async () => { setRefreshing(true); await poll(true); setRefreshing(false); };
  const reloadRaw = (r: RawSettings) => { setRaw(r); };
  const refetchRaw = async () => { const r = await fetch("/api/settings"); if (r.ok) setRaw((await r.json()) as RawSettings); await poll(true); };
  const loadMore = (path: string) => {
    const slice = Math.max(1, asNum(raw.sliceSize, 500));
    const n = (linesRef.current[path] ?? slice) + slice;
    linesRef.current = { ...linesRef.current, [path]: n };
    setExtraLines(linesRef.current);
    void poll(true, [path]);
  };
  const removeAlerts = (p: string) => { setNotes((n) => n.filter((x) => x.path !== p)); setUnread((u) => ({ ...u, [p]: 0 })); setNewLogs((n) => n.filter((x) => x !== p)); };

  /* ---------- right-click menus (legacy RightClickMenu module) ---------- */
  const openMenu = (e: React.MouseEvent, items: MenuItem[]) => {
    if (!rightClickOn) return;
    e.preventDefault(); e.stopPropagation();
    setLogPopup(null);
    setCtxMenu({ x: Math.min(e.clientX, window.innerWidth - 200), y: Math.min(e.clientY, window.innerHeight - 34 * items.length - 10), items });
  };
  const logMenu = (f: FileMeta): MenuItem[] => {
    const alertsOn = alertOverride[f.path] ?? f.alert;
    return [
      ...(notes.some((n) => n.path === f.path) ? [{ label: "Remove Alert", run: () => removeAlerts(f.path) }] : []),
      { label: "Copy Filepath", run: () => void copyText(f.path) },
      { label: "Copy File Name", run: () => void copyText(baseName(f.path)) },
      { label: alertsOn ? "Disable Alerts" : "Enable Alerts", run: () => setAlertOverride((a) => ({ ...a, [f.path]: !alertsOn })) },
      { label: "Delete Log", run: () => void act("delete", f.path) },
      { label: "Clear Log", run: () => void act("clear", f.path) },
      { label: "Tmp Hide Log", run: () => { setHiddenLogs((h) => [...h, f.path]); if (active === f.path) setActive(oneLogOn ? ONE_LOG : ""); setWindows((w) => w.map((p) => (p === f.path ? null : p))); } },
    ];
  };
  const clearMenu: MenuItem[] = [
    { label: "Delete Current Log", run: () => void act("delete", currentLog()) },
    { label: "Clear Current Log", run: () => void act("clear", currentLog()) },
    { label: "Clear All Logs", run: () => void clearAllNow() },
  ];
  const pauseMenu: MenuItem[] = [{ label: "Toggle pause on unfocus", run: () => { setPauseHidden(!pauseHidden); setFlash(pauseHidden ? "Toggled off auto pause in background" : "Toggled on auto pause in background"); } }];
  const notificationMenu: MenuItem[] = [{ label: "Clear All Notifications", run: () => { setNotes([]); setUnread({}); } }];
  const searchMenu: MenuItem[] = [{ label: "Toggle search type", run: () => setSearchType((t) => (t === "content" ? "title" : "content")) }];

  /* ---------- progressive loading (logLoadType "Visible - Poll") ---------- */
  const progressive = String(raw.logLoadType ?? "Full") === "Visible - Poll";
  const step = Math.max(1, asNum(raw.logLoadPollLineSize, 250));
  const shownKey = shownRef.current.join("\n");
  useEffect(() => {
    if (!progressive || loading) return;
    const start: Record<string, number> = {};
    // a log that left the screen loads progressively again next time it is shown
    for (const p of [...revealedRef.current]) if (!shownRef.current.includes(p)) revealedRef.current.delete(p);
    for (const p of shownRef.current) {
      if (revealedRef.current.has(p)) continue;
      revealedRef.current.add(p);
      const total = (logsRef.current[p]?.log ?? "").split("\n").length;
      if (total > step) start[p] = step;
    }
    if (Object.keys(start).length) setReveal((r) => ({ ...r, ...start }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownKey, progressive, loading === null, logs]);
  useEffect(() => {
    if (!Object.keys(reveal).length) return;
    const pauseBg = asBool(raw.logLoadPauseOnNotFocus);
    const fg = Math.max(1, asNum(raw.logLoadPollRate, 10) * msUnit(raw, "logLoadPollRateType"));
    const bg = Math.max(1, asNum(raw.logLoadPollBackgroundRate, 100) * msUnit(raw, "logLoadPollBackgroundRateType"));
    const t = setTimeout(() => {
      if (document.hidden && pauseBg) return setReveal((r) => ({ ...r }));
      // remember each window's distance from the bottom so revealing older lines does not move the view
      document.querySelectorAll<HTMLElement>("[data-logscroll]").forEach((el) => { el.dataset.bottomOff = String(el.scrollHeight - el.scrollTop); });
      setReveal((r) => {
        const n: Record<string, number> = {};
        for (const [p, v] of Object.entries(r)) {
          const total = (logsRef.current[p]?.log ?? "").split("\n").length;
          if (v + step < total) n[p] = v + step;
        }
        return n;
      });
    }, document.hidden ? bg : fg);
    return () => clearTimeout(t);
  }, [reveal, step, raw]);
  useLayoutEffect(() => {
    if (!progressive) return;
    const toBottom = asBool(raw.logLoadForceScrollToBot);
    document.querySelectorAll<HTMLElement>("[data-logscroll]").forEach((el) => {
      if (toBottom) el.scrollTop = dirInvert ? 0 : el.scrollHeight;
      else if (!dirInvert && el.dataset.bottomOff) el.scrollTop = el.scrollHeight - Number(el.dataset.bottomOff);
      delete el.dataset.bottomOff;
    });
  }, [reveal, progressive, dirInvert, raw.logLoadForceScrollToBot]);

  /* ---------- log rendering ---------- */
  const dateTpl = dateTemplate(raw) ?? "MM/|DD/|YYYY |hh:|mm:|ss";
  const dateOn = asBool(raw.dateTextFormatEnable, true) && dateTemplate(raw) !== null;
  const dateBold = asBool(raw.dateTextBold, true);
  const hlLine = asBool(raw.filterContentHighlightLine, true);
  const limit = asBool(raw.filterContentLimit, true);
  const pad = asNum(raw.filterContentLinePadding, 3);

  /* Timestamp layout: dateTextFormatColumn (own column always / on screens wider than 1000px / never),
     dateTimePadding (gap after the column) and dateTextGroup (blank out a timestamp repeated from the line above). */
  const groupTs = String(raw.dateTextGroup ?? "true");
  const colMode = String(raw.dateTextFormatColumn ?? "auto");
  const tsColumn = colMode === "true" || (colMode === "auto" && vw > 1000);
  const tsPad = asNum(raw.dateTimePadding, 2);
  function tsCells(ts: string | null, repeat: boolean, content: React.ReactNode) {
    if (ts === null) return <td colSpan={3} style={{ whiteSpace: "pre-wrap", padding: 0 }}>{content}</td>;
    const shown = repeat ? "" : dateBold ? <b>{ts}</b> : ts;
    if (tsColumn) return <>
      <td style={{ whiteSpace: "nowrap", width: "1%" }}>{shown}</td>
      <td style={{ width: tsPad, padding: 0 }} />
      <td style={{ whiteSpace: "pre-wrap", padding: 0 }}>{content}</td>
    </>;
    return <td colSpan={3} style={{ whiteSpace: "pre-wrap", padding: 0 }}>{shown}{shown ? <span style={{ width: 5, display: "inline-block" }} /> : null}{content}</td>;
  }

  function renderLines(path: string, win: number) {
    const r = logs[path];
    const text = r?.error ?? r?.log ?? "";
    if (!text) return null;
    const lines = text.split("\n");
    const newCount = fresh[path]?.n ?? 0;
    let matches: boolean[] | null = null;
    // A window's own filter (toolbar) wins over the header filter, like legacy getFilterTextField(window).
    const needle = filterOn && (winFilter[win] || (searchType === "content" ? filter : ""));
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
    if (reveal[path] !== undefined) visible = visible.slice(-reveal[path]);
    if (dirInvert) visible = [...visible].reverse();
    const parsed = visible.map((i) => parseLine(lines[i] ?? "", dateTpl, dateOn));
    const rawTs = visible.map((i, k) => (lines[i] ?? "").slice(0, Math.max(0, (lines[i] ?? "").length - parsed[k]!.text.length)).trim());
    const sameReport = (a?: number, b?: number) => {
      if (a === undefined || b === undefined) return false;
      const pa = parsed[a]!, pb = parsed[b]!;
      const la = reportLevel(pa.text);
      return !!la && la === reportLevel(pb.text) && pa.ts === pb.ts;
    };
    return (
      <table width="100%" style={{ borderSpacing: 0 }}><tbody>
        {visible.map((i, k) => {
          const pl = parsed[k]!;
          const isMatch = matches?.[i] ?? false;
          const isNew = asBool(raw.highlightNew, true) && i >= lines.length - newCount;
          const repeatTs = k > 0 && pl.ts !== null && (groupTs === "preFormat" ? rawTs[k] === rawTs[k - 1] : groupTs !== "false" && pl.ts === parsed[k - 1]!.ts);
          const cls = [isMatch && hlLine ? "highlight" : "", isNew ? "newLine" : ""].filter(Boolean).join(" ");
          let content: React.ReactNode = pl.text;
          if (re && isMatch && !invert && asBool(raw.filterContentHighlight, true)) {
            const parts: React.ReactNode[] = []; let last = 0; re.lastIndex = 0;
            for (let m = re.exec(pl.text); m; m = re.exec(pl.text)) {
              parts.push(pl.text.slice(last, m.index), <div key={m.index} className="highlightDiv">{m[0]}</div>);
              last = m.index + m[0].length; if (m[0].length === 0) re.lastIndex++;
            }
            parts.push(pl.text.slice(last)); content = parts;
          } else if (fmt && !r?.error) {
            content = <Message text={pl.text} opts={fmt} ctx={{ prevSameReport: sameReport(k - 1 >= 0 ? k - 1 : undefined, k), nextSameReport: sameReport(k, k + 1 < parsed.length ? k + 1 : undefined) }} />;
          }
          return (
            <Fragment key={i}>
              <tr className={cls} style={{ verticalAlign: "top" }}>
                <td style={{ width: 31, padding: 0 }} />
                {tsCells(pl.ts, repeatTs, content)}
              </tr>
              <tr className="logLinePaddingHeight"><td className="logLineBorder" style={{ padding: 0 }} colSpan={4} /></tr>
            </Fragment>
          );
        })}
      </tbody></table>
    );
  }

  /** "Load More" (legacy singleLogLoadMore): shown when the file has more lines than are loaded. */
  function loadMoreLink(path: string) {
    const r = logs[path];
    if (!r?.log) return null;
    const loaded = r.log.split("\n").length;
    const asked = extraLines[path] ?? Math.max(1, asNum(raw.sliceSize, 500));
    // The whole file (or every grep match) is loaded when fewer lines came back than were asked for.
    // The server only counts the file's lines when "Line count from" is PHP (lineCountFromJS false).
    if (loaded < asked || (r.lineCount !== undefined && r.lineCount <= loaded)) return null;
    return <div style={{ padding: "4px 36px" }}><a className="linkSmall" onClick={() => loadMore(path)}>Load More</a> <span style={{ opacity: 0.7 }}>({r.lineCount !== undefined ? `${loaded} of ${r.lineCount}` : loaded} lines)</span></div>;
  }

  function revealIndicator(path: string) {
    if (reveal[path] === undefined) return null;
    const total = (logs[path]?.log ?? "").split("\n").length;
    const txt = String(raw.logLoadPollDisplayType) === "linecount" ? `${reveal[path]} / ${total}` : `${Math.round((reveal[path]! / Math.max(1, total)) * 100)}%`;
    return <div id={`loadLineCountForWindow${path}`} style={{ position: "sticky", top: 0, float: "right", zIndex: 3, padding: "2px 8px", fontSize: 12, background: "var(--raised)", borderRadius: 6 }}>{txt}</div>;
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
    const isLog = path !== ONE_LOG;
    const a = (id: string, title: string, onClick: (e: React.MouseEvent) => void, img: string) => (
      <a key={id} id={id} title={title} onClick={(e) => { e.stopPropagation(); onClick(e); }}><img className="altImage" src={`/img/${img}`} alt={title} title={title} style={{ margin: 5 }} height="20px" /></a>
    );
    const scroll = (to: "top" | "bottom") => { const el = document.getElementById(`logTd${win}Width`)?.querySelector<HTMLElement>("[data-logscroll]"); el?.scrollTo({ top: to === "top" ? 0 : el.scrollHeight }); };
    return (
      <div style={{ display: "block", position: "sticky", top: 0, height: 0, width: 0, padding: 0, zIndex: 3 }}>
        <div className="backgroundForSideBarMenu addBorder" id={`titleContainer${win}`} style={{ display: "inline-block", width: 31, padding: 0, position: "absolute", overflowX: "hidden", left: 0, zIndex: 3, ...pos }}>
          {isLog && a(`showInfoLink${win}`, "More Info", () => setInfo(info === path ? null : path), "info.png")}
          {isLog && (paused1 ? a(`playSingleLog${win}`, "Play", () => setSinglePaused((s) => ({ ...s, [path]: false })), "Play.png") : a(`pauseSingleLog${win}`, "Pause", () => setSinglePaused((s) => ({ ...s, [path]: true })), "Pause.png"))}
          {isLog && a(`singleLogRefresh${win}`, "Refresh", () => { setSinglePaused((s) => ({ ...s, [path]: false })); void poll(true, [path]); }, "Refresh.png")}
          {isLog && filterOn && a(`showLogWindowFilter${win}`, "Filter this window", () => setWinFilter((f) => ({ ...f, [win]: f[win] === undefined ? "" : undefined })), "search.png")}
          {winCount > 1 && a(`pinWindow${win}`, pinned[win] ? "Un-Pin Window" : "Pin Window", () => setPinned((p) => { const n = [...p]; n[win] = !n[win]; return n; }), pinned[win] ? "pinPinned.png" : "pin.png")}
          {isLog && a(`clearLogSideBar${win}`, "Clear Log", () => void act("clear", path), "eraser.png")}
          {isLog && a(`deleteLogSideBar${win}`, "Delete Log", () => void act("delete", path), "trashCan.png")}
          {isLog && !moduleOff(raw, "enableHistory") && a(`historySideBar${win}`, "History", () => setMenuView("history"), "history.png")}
          {isLog && !moduleOff(raw, "enableHistory") && a(`saveSideBar${win}`, "Save a copy to history", () => void saveSnapshot(path), "saveSideBar.png")}
          {a(`selectLogSideBar${win}`, "Select Log", (e) => { setCtxMenu(null); setSelectedWin(win); setLogPopup((p) => (p?.win === win ? null : { win, x: e.clientX + 20, y: e.clientY })); }, "menu.png")}
          {a(`closeLogSideBar${win}`, "Close Log", () => closeWindow(win), "close.png")}
          {a(`upSideBar${win}`, "Scroll To Top", () => scroll("top"), "downArrowSideBar.png")}
          {a(`downSideBar${win}`, "Scroll To Bottom", () => scroll("bottom"), "downArrowSideBar.png")}
        </div>
      </div>
    );
  }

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
            const repeat = i > 0 && pl.ts !== null && groupTs !== "false" && pl.ts === parseLine(u.lines[i - 1] ?? "", dateTpl, dateOn).ts;
            return <tr key={i} style={{ verticalAlign: "top" }}><td style={{ width: 31 }} />{tsCells(pl.ts, repeat, fmt ? <Message text={pl.text} opts={fmt} /> : pl.text)}</tr>;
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
  const shownFiles = visibleFiles.filter((f) => {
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
  const hdr = (id: string, title: string, img: string, onClick: () => void, hide = false, onCtx?: (e: React.MouseEvent) => void) => (
    <div key={id} id={`${id}Div`} onClick={onClick} onContextMenu={onCtx} className="menuImageDiv" style={hide ? { display: "none" } : undefined}>
      <img className="menuImage" id={id} src={`/img/${img}`} height="30px" alt={title} title={title} />
    </div>
  );
  const truncMode = String(raw.truncateLog ?? "true");
  const diffCountOn = asBool(raw.notificationCountVisible, true);
  const diffL = String(raw.logDiffCountLeftMod ?? "("), diffR = String(raw.logDiffCountRightMod ?? ")");
  const noticeAt = asNum(raw.pollForceTrueNotice, 120), warnAt = asNum(raw.pollForceTrueWarning, 240);

  return (
    <>
      <style>{settingsCss(raw)}</style>
      {toastNow && (
        <div id="inlineNotifications" className="inlineNotificationsClass" role="status" onMouseEnter={() => setToastHover(true)} onMouseLeave={() => setToastHover(false)}
          style={{ display: "block", position: "fixed", zIndex: 50, width: "auto", minWidth: 280, margin: 0, padding: "8px 14px", boxShadow: "0 6px 24px rgba(0,0,0,.4)", ...toastPos(String(raw.notificationInlineLocation ?? "center")) }}>
          <table style={{ width: "100%" }}><tbody><tr>
            <td style={{ width: 70, opacity: 0.8 }}>{new Date(toastNow.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</td>
            <td>{toastNow.name}</td>
            <td style={{ textAlign: "right" }}><span className="closeInlineNotification" title="Close" onClick={() => { setToastHover(false); setToasts((q) => q.slice(1)); }}>X</span></td>
          </tr></tbody></table>
          {toastNow.path && (!asBool(raw.notificationInlineButtonHover, true) || toastHover) && (
            <div className="notificationContainerInlineButtons"><span className="linkSmall" onClick={() => { select(toastNow.path!); setToastHover(false); setToasts((q) => q.slice(1)); }}>View</span></div>
          )}
        </div>
      )}
      {flash && <div role="status" className="inlineNotificationsClass" style={{ position: "fixed", zIndex: 51, top: 8, left: "50%", transform: "translateX(-50%)", padding: "10px 16px" }}>{flash}</div>}
      {ctxMenu && (
        <nav className="context-menu context-menu--active" style={{ position: "fixed", left: ctxMenu.x, top: ctxMenu.y, minWidth: 180 }} onClick={(e) => e.stopPropagation()}>
          <ul className="context-menu__items">
            {ctxMenu.items.map((it) => <li key={it.label} className="context-menu__item" onClick={() => { setCtxMenu(null); it.run(); }}><a className="context-menu__link"> {it.label} </a></li>)}
          </ul>
        </nav>
      )}
      {logPopup && (
        <div id="popupSelectContainer" className="dropdownHolder" style={{ display: "block", position: "fixed", left: Math.min(logPopup.x, window.innerWidth - 260), top: Math.max(10, Math.min(logPopup.y - 100, window.innerHeight - 330)), width: 250, maxHeight: 320, overflow: "auto", padding: 5 }} onClick={(e) => e.stopPropagation()}>
          <div className="settingsHeader" style={{ margin: 0 }}>Select Log</div>
          {oneLogOn && winCount === 1 && <div className="context-menu__item" onClick={() => { select(ONE_LOG); setLogPopup(null); }}>oneLog</div>}
          {visibleFiles.map((f) => (
            <div key={f.path} className={`context-menu__item ${winPaths[logPopup.win] === f.path ? "selected" : ""}`} title={f.path} onClick={() => { putInWindow(logPopup.win, f.path); if (winCount === 1) setActive(f.path); setLogPopup(null); }}>
              {winPaths.indexOf(f.path) >= 0 && winCount > 1 ? `${winPaths.indexOf(f.path) + 1}. ` : ""}{label(f, raw)}
            </div>
          ))}
        </div>
      )}
      <div className="backgroundForMenus" id="header" ref={headerRef}>
        <div id="menuButtons">
          <span id="menuButtonLeft">
            {hdr("menuImage", "Menu", "menu.png", () => setMenuView(defaultMenuPage()))}
            {hdr("notificationNotClicked", "Notifications", notes.some((n) => !n.viewed) ? "notificationFull.png" : "notification.png", () => setMenuView("notifications"), asBool(raw.hideNotificationIcon), (e) => openMenu(e, notificationMenu))}
            {hdr("gearImage", "Settings", "Gear.png", () => setSideOpen((s) => !s))}
            {paused ? hdr("playImage", "Play", "Play.png", () => setPaused(false), false, (e) => openMenu(e, pauseMenu)) : hdr("pauseImage", "Pause", "Pause.png", () => setPaused(true), false, (e) => openMenu(e, pauseMenu))}
            {refreshing ? hdr("refreshingImage", "Refreshing", "loading.gif", () => undefined) : hdr("refreshImage", "Refresh", "Refresh.png", () => void refresh())}
            {hdr("deleteImage", truncMode === "true" ? "Clear All" : "Clear", truncMode === "true" ? "eraserMulti.png" : "eraser.png", () => void clearAll(), truncMode === "hide", (e) => openMenu(e, clearMenu))}
            {notes.length > 0 && !asBool(raw.hideClearAllNotifications) && hdr("notificationClearImage", "Clear Notifications", "notificationClear.png", () => { setNotes([]); setUnread({}); }, false, (e) => openMenu(e, notificationMenu))}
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
                <input autoComplete="off" id="searchFieldInput" type="search" name="search" placeholder={`Filter ${searchType}`} value={filter} autoFocus onChange={(e) => setFilter(e.target.value)} onContextMenu={(e) => openMenu(e, searchMenu)} />
              </span>
            ) : (
              <span style={{ cursor: "pointer", paddingRight: 5 }} onClick={() => setFilterVisible(true)}><img className="menuImage" id="showFilterTopBarImage" src="/img/search.png" height="30px" alt="Search" title="Search" /></span>
            ))}
          </div>
        </div>
        {failCount > noticeAt && (
          <div className="noticeBar">
            {failCount > warnAt
              ? <span id="connectionWarning">Warning - {failCount} log requests have failed. Please check server connectivity or refresh page.</span>
              : <span id="connectionNotice">Notice - {failCount} log requests have failed. Please check server connectivity or refresh page.</span>}
          </div>
        )}
      </div>

      <div className="backgroundForMenus" id="menu" ref={menuRef} style={{ ...menuStyle(), ...(tabsVisible ? {} : { display: "none" }) }}>
        {oneLogOn && (
          <a title="oneLog" id="oneLog" className={`oneLogButton buttonColor1 IgnoreAllGroupLogicGroup allGroup index ${winCount === 1 && active === ONE_LOG ? "active" : ""}`} onClick={() => select(ONE_LOG)} style={{ display: "inline-block" }}>
            <span className="currentWindowNum" /> oneLog <span className="menuCounter" />
          </a>
        )}
        {shownFiles.map((f) => {
          const shownAt = winCount > 1 ? winPaths.indexOf(f.path) : -1;
          const isActive = winCount > 1 ? shownAt >= 0 : active === f.path;
          return (
            <a key={f.path} title={String(raw.logTitle) === "filePath" ? f.path : lastLine(f.path) || f.path} id={f.path.replace(/\W/g, "")} className={`buttonColor${(groupIndex(f) % 5) + 2} allGroup index Group ${isActive ? "active" : ""} ${(unread[f.path] ?? 0) > 0 || newLogs.includes(f.path) ? "updated" : ""}`}
              style={tabVars(f)} onClick={() => select(f.path)} onContextMenu={(e) => openMenu(e, logMenu(f))}>
              {shownAt >= 0 ? <span className="currentWindowNum">{shownAt + 1}. </span> : <span className="currentWindowNum" style={{ display: "none" }} />}
              {label(f, raw)} <span className="menuCounter">{diffCountOn && unread[f.path] ? `${diffL}${unread[f.path]}${diffR}` : ""}</span>
            </a>
          );
        })}
      </div>

      <div id="main" className="addBorder" style={{ height: dims.h, ...(menuLoc === "bottom" ? { bottom: dims.menuH } : {}), ...(!tabsVisible ? {} : menuLoc === "left" ? { left: 180, width: "calc(100% - 180px)" } : menuLoc === "right" ? { width: "calc(100% - 180px)" } : {}) }}>
        {sideOpen && (
          <div id="settingsSideBar" className="fullScreenMenuLeftSidebar" style={{ display: "block", position: "absolute", left: 0, top: 0, bottom: 0, width: 260, overflow: "auto", padding: 10, zIndex: 4 }}>
            <h2>Local Session Settings:</h2>
            {multiOn && <><h3 className="addBorderBottom">Window Layout</h3>
              <div className="selectDiv"><select id="windowConfig" value={layout} onChange={(e) => changeLayout(e.target.value)}>
                {LAYOUTS.map((l) => <option key={l} value={l}>{l}</option>)}
              </select></div>
              <div style={{ marginTop: 10 }}>Layout Version<br />
                {(["A", "B", "C"] as const).map((l) => <span key={l} className={`linkSmall ${letter === l ? "selected" : ""}`} onClick={() => switchLetter(l)}>{l}</span>)}
              </div>
              <div style={{ marginTop: 10 }}><span className="linkSmall" onClick={() => switchLetter(letter)}>Reset Selection</span></div>
              <div style={{ marginTop: 10 }}>Save Current Layout To<br />
                {(["A", "B", "C"] as const).map((l) => <span key={l} className="linkSmall" onClick={() => void saveLayoutTo(l)}>{l}</span>)}
              </div></>}
            {filterOn && <><h3 className="addBorderBottom">Filters</h3>
              <input autoComplete="off" type="search" placeholder="Filter content" value={filter} onChange={(e) => setFilter(e.target.value)} onContextMenu={(e) => openMenu(e, searchMenu)} />
              <ul>
                <li><span className="settingsBuffer"> Search: </span><div className="selectDiv"><select id="searchType" value={searchType} onChange={(e) => setSearchType(e.target.value)}><option value="title">Title</option><option value="content">Content</option></select></div></li>
                <li><span className="settingsBuffer"> Case Insensitive Search: </span><div className="selectDiv"><select value={String(ci)} onChange={(e) => setCi(e.target.value === "true")}><option value="true">True</option><option value="false">False</option></select></div></li>
                <li><span className="settingsBuffer"> Invert Search: </span><div className="selectDiv"><select value={String(invert)} onChange={(e) => setInvert(e.target.value === "true")}><option value="true">True</option><option value="false">False</option></select></div></li>
              </ul></>}
            <h3 className="addBorderBottom">Header Bar</h3>
            <ul>
              {!moduleOff(raw, "oneLogEnable") && <li><span className="settingsBuffer"> Show One Log: </span><div className="selectDiv"><select id="oneLogVisible" value={String(oneLogShown)} onChange={(e) => { const on = e.target.value === "true"; setOneLogShown(on); if (!on && active === ONE_LOG) setActive(visibleFiles[0]?.path ?? ""); }}><option value="true">True</option><option value="false">False</option></select></div></li>}
              <li><span className="settingsBuffer"> Hide Log Tabs: </span><div className="selectDiv"><select id="allLogsVisible" value={String(!tabsVisible)} onChange={(e) => setTabsVisible(e.target.value !== "true")}><option value="true">True</option><option value="false">False</option></select></div></li>
            </ul>
            {hiddenLogs.length > 0 && <><h3 className="addBorderBottom">Hidden Logs</h3>
              <span className="linkSmall" onClick={() => setHiddenLogs([])}>Show {hiddenLogs.length} hidden log{hiddenLogs.length === 1 ? "" : "s"}</span></>}
          </div>
        )}
        {error && <div className="errorMessageLog" style={{ margin: 5 }}>{error}</div>}
        {winCount === 1 && active === ONE_LOG && oneLogOn ? (
          <div id="logTd0Width" style={{ marginLeft: sideOpen ? 260 : 0 }}>
            <div data-logscroll style={{ height: winH - 2, overflow: "auto", position: "relative", overflowWrap: "anywhere" }}>
              <Toolbar path={ONE_LOG} win={0} height={winH} />
              <div style={{ padding: 10 }}>{oneLogView()}</div>
            </div>
          </div>
        ) : files.length === 0 && !error ? (
          <div className="errorMessageLog errorMessageGreenBG" style={{ marginTop: "2%" }}> There are currently no logs to display. Add a file or folder from the main menu → Watchlist. </div>
        ) : (
          <table id="log" cellSpacing={0} cellPadding={0} style={{ display: "table", tableLayout: "fixed", width: sideOpen ? "calc(100% - 260px)" : "100%", marginLeft: sideOpen ? 260 : 0 }}>
            <tbody>
              {Array.from({ length: multiOn ? rows : 1 }, (_, r) => (
                <tr key={r}>
                  {Array.from({ length: multiOn ? cols : 1 }, (_, c) => {
                    const i = r * (multiOn ? cols : 1) + c;
                    const path = winPaths[i] ?? "";
                    return (
                      <td key={i} id={`logTd${i}Width`} className="logTdWidth addBorder" onClick={() => setSelectedWin(i)} style={{ padding: 0, verticalAlign: "top", textAlign: "left", width: `${100 / (multiOn ? cols : 1)}%`, ...(winCount > 1 && selectedWin === i ? { outline: "1px solid var(--accent, #4fb3a0)", outlineOffset: -1 } : {}) }}>
                        <div data-logscroll style={{ height: winH - 2, overflow: "auto", position: "relative", overflowWrap: "anywhere" }}>
                          <Toolbar path={path} win={i} height={winH} />
                          {path && revealIndicator(path)}
                          {winFilter[i] !== undefined && (
                            <div style={{ position: "sticky", top: 0, zIndex: 2, padding: "4px 4px 4px 36px", background: "var(--raised)" }}>
                              <input autoComplete="off" type="search" id={`searchFieldInput-${i}`} placeholder="Filter this window" value={winFilter[i]} autoFocus onClick={(e) => e.stopPropagation()} onChange={(e) => setWinFilter((f) => ({ ...f, [i]: e.target.value }))} />
                              <a className="linkSmall" onClick={(e) => { e.stopPropagation(); setWinFilter((f) => ({ ...f, [i]: undefined })); }}>Close</a>
                            </div>
                          )}
                          {info === path && path && (
                            <div className="settingsDiv" style={{ margin: "5px 5px 5px 36px", padding: 8 }}>
                              <b>{path}</b><br />{logs[path]?.lineCount !== undefined ? `${logs[path]!.lineCount} lines` : `${(logs[path]?.log ?? "").split("\n").length} lines loaded`} · {formatBytes(logs[path]?.sig?.size ?? 0)} · modified {logs[path]?.sig ? new Date(logs[path]!.sig!.mtimeMs).toLocaleString() : "?"}
                              {logs[path]?.stats && <><br />{logs[path]!.stats} ms</>}
                              {" "}<a className="linkSmall" onClick={() => setInfo(null)}>Close</a>
                            </div>
                          )}
                          {path && !dirInvert && loadMoreLink(path)}
                          {!path && winCount > 1 && <div style={{ padding: "10px 40px", opacity: 0.7 }}>No log selected. Click a log tab, or use Select Log.</div>}
                          <div className="log">{path ? renderLines(path, i) : null}{path ? fileRefs(path) : null}</div>
                          {path && dirInvert && loadMoreLink(path)}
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
              <div className="launchCard">
                <RandomMascot size={132} />
                <h1>Log-Hog <span>Next</span></h1>
                <h2 id="initialLoadContentInfo">{loading.info}</h2>
                <progress id="initialLoadProgress" value={loading.pct} max={100} />
                <h3 className="launchCount">
                  <span id="initialLoadContentCountInfo">{loading.count}</span>
                  <span>{Math.round(loading.pct)}%</span>
                </h3>
                {asBool(raw.enableInitialFileLoadLogging, true) && <h4 id="initialLoadContentMoreInfo">{loading.lines.map((l, i) => <div key={i}>{l}</div>)}</h4>}
              </div>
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
        onItemContextMenu={rightClickOn ? (v, e) => openMenu(e, [{ label: "Open in new window", run: () => window.open(`/?menu=${v}`, "_blank") }]) : undefined}
      />
    </>
  );

  /** Page the full-screen menu opens on: the fullScreenMenuDefaultPage setting, or no page when it is "none". */
  function defaultMenuPage(): MenuView {
    const page = String(raw.fullScreenMenuDefaultPage ?? "none");
    return (MENU_PAGES.includes(page) && !(page === "history" && moduleOff(raw, "enableHistory")) ? page : "none") as MenuView;
  }
  function menuStyle(): React.CSSProperties {
    const hdrH = headerRef.current?.offsetHeight ?? 50;
    return menuLoc === "bottom" ? { position: "fixed", display: "block", left: 0, right: 0, bottom: 0, top: "auto", borderTop: "1px solid var(--line)", borderBottom: 0 }
      : menuLoc === "left" || menuLoc === "right" ? { position: "fixed", display: "block", top: hdrH, bottom: 0, [menuLoc]: 0, width: 180, overflowY: "auto", maxHeight: "none", borderBottom: 0 }
      : { position: "absolute", display: "block", top: hdrH };
  }
}
