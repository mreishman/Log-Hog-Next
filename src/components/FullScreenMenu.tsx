"use client";

import { useMemo, useState } from "react";
import { asBool, GROUPS, moduleOff, sectionsByGroup, type RawSettings } from "@/lib/legacy-settings";
import { HistoryView } from "./HistoryView";
import { SettingsSection } from "./SettingsSection";
import { WatchlistPanel } from "./WatchlistPanel";

export type MenuView = "none" | "about" | "history" | "notifications" | "settings" | "watchlist";
export interface Notification { id: number; name: string; path: string; at: number; viewed: boolean; preview?: string[] }

interface Props {
  view: MenuView | null;
  setView: (v: MenuView | null) => void;
  raw: RawSettings;
  onRawChanged: (r: RawSettings) => void;
  onWatchChanged: () => void;
  notifications: Notification[];
  onViewNotification: (n: Notification) => void;
  onRemoveNotification: (id: number) => void;
  onClearNotifications: () => void;
  /** Right-click on a main menu item (legacy "Open in new window"). */
  onItemContextMenu?: (v: MenuView, e: React.MouseEvent) => void;
}

const img = (n: string) => <img className="menuImage mainMenuImage" src={`/img/${n}`} height="30px" alt="" />;

export function FullScreenMenu(p: Props) {
  const [section, setSection] = useState("settingsMainPoll");
  const [historyKind, setHistoryKind] = useState<"history" | "archive">("history");
  const [addReq, setAddReq] = useState<{ kind: "file" | "folder" | "other"; n: number } | null>(null);
  const [more, setMore] = useState(asBool(p.raw.logShowMoreOptions, false));
  const request = (kind: "file" | "folder" | "other") => setAddReq((r) => ({ kind, n: (r?.n ?? 0) + 1 }));
  const [previewId, setPreviewId] = useState<number | null>(null);
  const smallScreen = typeof window !== "undefined" && window.innerWidth < 800 && asBool(p.raw.notificationPreviewHideWidth, true);
  const [aboutTab, setAboutTab] = useState<"about" | "changelog">("about");
  const groups = useMemo(() => sectionsByGroup(), []);
  const open = p.view !== null;
  if (!open) return null;

  const item = (id: string, v: MenuView, label: string, icon: string, hidden = false) => (
    <li id={id} key={id} style={hidden ? { display: "none" } : undefined} className={p.view === v ? "selected" : ""} onClick={() => p.setView(v)} onContextMenu={p.onItemContextMenu ? (e) => p.onItemContextMenu!(v, e) : undefined}>
      <div className="menuImageDiv">{img(icon)}</div><span className="fullScreenMenuText">{label}</span>
    </li>
  );

  const selectedSection = groups.flatMap((g) => g.sections).find((s) => s.menu.id === section);
  const sub = (title: string, children: React.ReactNode) => (
    <ul className="settingsUl fullScreenMenuUL settingsUlSub" style={{ width: 200, left: 200, position: "absolute", top: 52, bottom: 0, overflowY: "auto", margin: 0, paddingInlineStart: 0 }}>
      <li className="menuTitle">{title}</li>{children}
    </ul>
  );

  return (
    <div id="fullScreenMenu" className="smallBlur" style={{ display: "block" }}>
      <div className="addBorderBottom padding55105 backgroundForSideBarMenu" style={{ height: 52 }}>
        <table width="100%"><tbody><tr>
          <td width="33%"><div onClick={() => p.setView(null)} className="menuImageDiv"><img className="menuImage altImage" src="/img/close.png" height="30px" alt="Close" title="Close" /></div></td>
          <td width="33%" style={{ textAlign: "center" }}>Log-Hog-Next</td><td width="33%" />
        </tr></tbody></table>
      </div>

      <ul id="mainFullScreenMenu" className="settingsUl settingsUlFS fullScreenMenuUL" style={{ width: 200 }}>
        <li className="menuTitle fullScreenMenuText subMenuTitle">Main Menu</li>
        {item("mainMenuAbout", "about", "About", "info.png")}
        {item("mainMenuHistory", "history", "History", "history.png", moduleOff(p.raw, "enableHistory"))}
        {item("mainMenuNotifications", "notifications", "Notifications", "notification.png")}
        {item("mainMenuSettings", "settings", "Settings", "Gear.png")}
        {item("mainMenuWatchlist", "watchlist", "Watchlist", "watchlist.png")}
      </ul>

      {p.view === "about" && sub("About", <>
        <li className={aboutTab === "about" ? "selected" : ""} onClick={() => setAboutTab("about")}>About Log-Hog-Next</li>
        <li className={aboutTab === "changelog" ? "selected" : ""} onClick={() => setAboutTab("changelog")}>Changelog</li>
      </>)}
      {p.view === "history" && sub("History", <>
        <li className={historyKind === "history" ? "selected" : ""} onClick={() => setHistoryKind("history")}>Temp Saves</li>
        <li className={historyKind === "archive" ? "selected" : ""} onClick={() => setHistoryKind("archive")}>Archived</li>
      </>)}
      {p.view === "watchlist" && sub("Watchlist", <>
        <li onClick={() => request("file")}>Add File</li>
        <li onClick={() => request("folder")}>Add Folder</li>
        <li onClick={() => request("other")}>Add Other</li>
        <li id="condensedLink" onClick={() => setMore((m) => !m)}>{more ? "Show Condensed Options" : "Show More Options"}</li>
      </>)}
      {p.view === "settings" && sub("Settings", groups.map(({ key, group, sections }) => (
        <div key={key} style={group.display ? undefined : { display: "none" }}>
          <li className="menuTitle fullScreenMenuText subMenuTitle">{GROUPS[key]?.name}</li>
          {sections.filter((s) => s.menu.display).map((s) => (
            <li key={s.menu.id} className={`fullScreenMenuSettingsFormTitle ${section === s.menu.id ? "selected" : ""}`} onClick={() => setSection(s.menu.id)}>{s.menu.name}</li>
          ))}
        </div>
      )))}

      <div style={{ position: "absolute", left: p.view === "notifications" ? 200 : 400, right: 0, top: 52, bottom: 0, overflow: "auto" }}>
        {p.view === "about" && (aboutTab === "about"
          ? <div className="settingsDiv" style={{ margin: 10, padding: 10 }}><h2>Log-Hog-Next</h2><p>Watch log files and folders from a browser: live tail, filtering, multi-log view, history and archive. Built with Next.js and PostgreSQL.</p></div>
          : <div className="settingsDiv" style={{ margin: 10, padding: 10 }}><h2>Changelog</h2><p>10.0 — rewritten in TypeScript on Next.js; configuration moved to PostgreSQL.</p></div>)}
        {p.view === "history" && <HistoryView kind={historyKind} />}
        {p.view === "notifications" && (
          <div>
            {p.notifications.length === 0 && <div className="settingsHeader">No notifications</div>}
            {p.notifications.map((n) => (
              <div key={n.id} className="notificationContainer"><div className="notificationDiv addBorder themeDiv"><span><table><tbody>
                <tr><td className="actionView" rowSpan={2}>{n.viewed ? "" : "•"}</td><td className="actionTime" rowSpan={2}>{new Date(n.at).toLocaleTimeString()}</td>
                  <td className="notificationText"><b>{n.name}</b></td><td className="actionLink2"><span onClick={() => p.onRemoveNotification(n.id)}>X</span></td></tr>
                <tr><td className="actionLink"><span className="linkSmall" onClick={() => { p.onViewNotification(n); p.setView(null); }}>View</span>{n.preview?.length && !smallScreen ? <> <span className="linkSmall" onClick={() => setPreviewId(previewId === n.id ? null : n.id)}>{previewId === n.id ? "Hide preview" : "Preview"}</span></> : null}</td></tr>
                {previewId === n.id && n.preview && <tr><td colSpan={4}><pre className="notificationPreview" style={{ margin: "6px 0 0", maxHeight: 220, overflow: "auto", whiteSpace: "pre-wrap", fontSize: 12 }}>{n.preview.join("\n")}</pre></td></tr>}
              </tbody></table></span></div></div>
            ))}
            {p.notifications.length > 0 && <div className="notificationButtons"><table className="buttonTable addBorderTop"><tbody><tr><th><span className="linkSmall" onClick={p.onClearNotifications}>Clear</span></th></tr></tbody></table></div>}
          </div>
        )}
        {p.view === "settings" && selectedSection && <SettingsSection key={selectedSection.menu.id} section={selectedSection} values={p.raw} onSaved={p.onRawChanged} />}
        {p.view === "watchlist" && <WatchlistPanel raw={p.raw} onChanged={p.onWatchChanged} addRequest={addReq} more={more} />}
      </div>
    </div>
  );
}
