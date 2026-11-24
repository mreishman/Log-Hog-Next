"use client";

import { useCallback, useState } from "react";
import { SECTIONS, type RawSettings } from "@/lib/legacy-settings";
import { SettingsSection } from "./SettingsSection";
import { WatchlistPanel } from "./WatchlistPanel";

type State = "preStart" | "step1" | "step2" | "step3" | "step4" | "finished";
const STEPS = ["step1", "step2", "step3", "step4"] as const;

/**
 * First-run setup (legacy setup/welcome.php and step1-4.php): a welcome page, then the watch list, log settings,
 * poll settings and log tab colours. "Finish" on any step, or "Accept Default Settings", ends setup.
 * The PHP version's step 4 chose a theme; themes were not ported, so it sets the log tab colours instead.
 */
export function SetupWizard({ initialState, initialRaw }: { initialState: State; initialRaw: RawSettings }) {
  const [state, setState] = useState<State>(initialState === "finished" ? "preStart" : initialState);
  const [raw, setRaw] = useState(initialRaw);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [addReq, setAddReq] = useState<{ kind: "file" | "folder" | "other"; n: number } | null>(null);
  const onDirty = useCallback((d: boolean) => setDirty(d), []);

  async function go(next: State) {
    setBusy(true); setError("");
    const res = await fetch("/api/setup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ state: next }) });
    setBusy(false);
    if (!res.ok) { setError("Could not save the setup progress. Check the server and try again."); return; }
    if (next === "finished") { window.location.href = "/"; return; }
    setDirty(false); setState(next);
  }

  const stepNo = STEPS.indexOf(state as (typeof STEPS)[number]) + 1;
  const nextState: State = stepNo > 0 && stepNo < STEPS.length ? STEPS[stepNo]! : "finished";
  const request = (kind: "file" | "folder" | "other") => setAddReq((r) => ({ kind, n: (r?.n ?? 0) + 1 }));
  const section = (key: string) => SECTIONS[key] && <SettingsSection key={key} section={SECTIONS[key]!} values={raw} onSaved={setRaw} onDirtyChange={onDirty} />;

  return (
    <div id="setup" style={{ position: "fixed", inset: 0, overflow: "auto", padding: "30px 20px" }}>
      <div style={{ maxWidth: 1000, margin: "0 auto" }}>
        <div className="settingsHeader" style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span><img src="/img/favicon.png" height="24px" alt="" style={{ verticalAlign: "middle", marginRight: 8 }} />{state === "preStart" ? "Welcome!" : `Setup: step ${stepNo} of ${STEPS.length}`}</span>
          {stepNo > 0 && <span style={{ opacity: 0.7 }}>{["Watch List", "Log Settings", "Poll Settings", "Log Tab Colors"][stepNo - 1]}</span>}
        </div>

        {state === "preStart" && (
          <div className="settingsDiv" style={{ padding: 20 }}>
            <h2 style={{ marginTop: 0 }}>Thank you for installing Log-Hog-Next.</h2>
            <p>Follow these steps to finish setting up, or accept the default settings and add logs to watch later from the main menu → Watchlist.</p>
            <a className="link" onClick={() => !busy && void go("finished")}>Accept Default Settings</a>{" "}
            <a className="link" onClick={() => !busy && void go("step1")}>Customize Settings (advised)</a>
          </div>
        )}

        {state === "step1" && (
          <>
            <div className="settingsDiv" style={{ padding: 10 }}>
              <p style={{ marginTop: 0 }}>Watch List: these are the files and folders Log-Hog-Next will watch. Add the logs you want to follow, then save.</p>
              <a className="linkSmall" onClick={() => request("file")}>Add File</a>
              <a className="linkSmall" onClick={() => request("folder")}>Add Folder</a>
              <a className="linkSmall" onClick={() => request("other")}>Add Other</a>
            </div>
            <WatchlistPanel raw={raw} onChanged={() => undefined} addRequest={addReq} more={false} onDirtyChange={onDirty} />
          </>
        )}
        {state === "step2" && section("logVars")}
        {state === "step3" && section("pollVars")}
        {state === "step4" && section("logTabsColors")}

        {stepNo > 0 && (
          <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 10, margin: "15px 10px" }}>
            {dirty && <span style={{ opacity: 0.8 }}>Save your changes to continue.</span>}
            <a className="link" onClick={() => !busy && void go("finished")}>Finish</a>
            {nextState !== "finished" && <a className="link" style={dirty ? { opacity: 0.4, pointerEvents: "none" } : undefined} onClick={() => !busy && !dirty && void go(nextState)}>Continue</a>}
          </div>
        )}
        {error && <div className="errorMessageLog errorMessageRedBG" style={{ fontSize: "120%" }}>{error}</div>}
      </div>
    </div>
  );
}
