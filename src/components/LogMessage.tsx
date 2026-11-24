"use client";

import { Fragment, useState } from "react";
import { asBool, moduleOff, type RawSettings } from "@/lib/legacy-settings";

/**
 * Advanced log format options (legacy Modules/AdvancedLogFormatOptions): PHP error messages,
 * Magento-style "report.LEVEL:" lines and embedded JSON objects / arrays.
 */
export interface FormatOpts {
  php: boolean; phpHideExtra: boolean; phpImg: boolean;
  report: boolean; reportImg: boolean;
  json: boolean; jsonArr: boolean; jsonUnformatted: boolean;
}

export function formatOptsFrom(raw: RawSettings): FormatOpts | null {
  if (moduleOff(raw, "advancedLogFormatEnabled")) return null;
  const o: FormatOpts = {
    php: asBool(raw.logFormatPhpEnable, true), phpHideExtra: asBool(raw.logFormatPhpHideExtra), phpImg: asBool(raw.logFormatPhpShowImg, true),
    report: asBool(raw.logFormatReportEnable, true), reportImg: asBool(raw.logFormatReportShowImg, true),
    json: asBool(raw.logFormatJsObjectEnable, true), jsonArr: asBool(raw.logFormatJsObjectArrEnable, true), jsonUnformatted: asBool(raw.logFormatJsDefaultUnformatted),
  };
  return o.php || o.report || o.json ? o : null;
}

const RED_PHP = ["PHP Fatal", "PHP Parse error", "PHP Syntax error"], YELLOW_PHP = ["PHP Warning"];
const RED_REPORT = ["FATAL", "ERROR", "CRITICAL"], YELLOW_REPORT = ["WARNING"], INFO_REPORT = ["INFO", "NOTICE"];

function severityImg(snippet: string, red: string[], yellow: string[]) {
  const img = red.some((r) => snippet.includes(r)) ? "redWarning" : yellow.some((y) => snippet.includes(y)) ? "yellowWarning" : "info";
  return <img src={`/img/${img}.png`} height="15px" alt="" style={{ verticalAlign: "middle", marginRight: 4 }} />;
}

/** "report.ERROR" -> "ERROR", or null when the line is not a report line. */
export function reportLevel(message: string): string | null {
  for (const lvl of [...RED_REPORT, ...YELLOW_REPORT, ...INFO_REPORT]) if (message.includes(`report.${lvl}`)) return lvl;
  return null;
}

/** Splits the details nginx/php-fpm append to a PHP message (", client: …, server: …"). */
const EXTRA_KEYS: [string, string][] = [["client", "Client:"], ["server", "Server:"], ["request", "Request:"], ["upstream", "Upstream:"], ["host", "Host:"], ["referrer", "Referrer:"]];
function splitPhpExtras(rest: string): string[] {
  const found = EXTRA_KEYS.map(([k]) => ({ pos: rest.indexOf(`, ${k}:`) })).map((f, i) => ({ ...f, i })).filter((f) => f.pos >= 0).sort((a, b) => a.pos - b.pos);
  if (found.length === 0) return [rest];
  const parts = [rest.slice(0, found[0]!.pos)];
  found.forEach((f, j) => parts.push(rest.slice(f.pos + 1, found[j + 1]?.pos ?? rest.length)));
  return parts.map((p) => p.trim()).filter(Boolean);
}

function JsonBlock({ before, json, after, value, opts, ctx }: { before: string; json: string; after: string; value: unknown; opts: FormatOpts; ctx: Ctx }) {
  const [raw, setRaw] = useState(opts.jsonUnformatted);
  const entries = Array.isArray(value) ? value.map((v, i) => [String(i), v] as const) : Object.entries(value as Record<string, unknown>);
  return (
    <table className="jsonTable" style={{ borderSpacing: 0 }}><tbody>
      {before.trim() && <tr><td colSpan={2}><Message text={before} opts={opts} ctx={ctx} /></td></tr>}
      <tr><td colSpan={2}>
        {raw ? (
          <table className="unformattedJson jsonTableData"><tbody>
            <tr><td><span className="linkSmall" onClick={() => setRaw(false)}>View Formatted</span> JSON Unformatted:</td></tr>
            <tr><td style={{ wordBreak: "break-all" }}>{json}</td></tr>
          </tbody></table>
        ) : (
          <table className="formattedJson jsonTableData"><tbody>
            <tr><td colSpan={2}><span className="linkSmall" onClick={() => setRaw(true)}>View Unformatted</span> JSON Formatted:</td></tr>
            {entries.map(([k, v]) => (
              <tr key={k} style={{ verticalAlign: "top" }}>
                <td style={{ wordBreak: "normal", paddingRight: 10 }}>{k}</td>
                <td>{v !== null && typeof v === "object" ? JSON.stringify(v) : <Message text={String(v)} opts={opts} ctx={ctx} />}</td>
              </tr>
            ))}
          </tbody></table>
        )}
      </td></tr>
      {after.trim() && <tr><td colSpan={2}><Message text={after} opts={opts} ctx={ctx} /></td></tr>}
    </tbody></table>
  );
}

function tryJson(message: string, open: string, close: string): { before: string; json: string; after: string; value: unknown } | null {
  const a = message.indexOf(open), b = message.lastIndexOf(close);
  if (a < 0 || b <= a) return null;
  const json = message.slice(a, b + 1);
  for (const candidate of [json, json.replace(/\\/g, "\\\\")]) {
    try {
      const value: unknown = JSON.parse(candidate);
      if (value !== null && typeof value === "object") return { before: message.slice(0, a), json, after: message.slice(b + 1), value };
    } catch { /* try the next form */ }
  }
  return null;
}

/** Neighbouring report lines with the same level and timestamp are drawn as one block (legacy formatReport.js). */
export interface Ctx { prevSameReport?: boolean; nextSameReport?: boolean }

export function Message({ text, opts, ctx = {} }: { text: string; opts: FormatOpts; ctx?: Ctx }): React.ReactNode {
  if (opts.php && text.includes("PHP message:")) {
    const [first, ...restParts] = text.split("PHP message:");
    const rest = restParts.join("PHP message:");
    const [warning = "", ...body] = rest.split(":");
    const detail = body.join(":");
    const lines = opts.phpHideExtra ? [splitPhpExtras(detail)[0] ?? ""] : splitPhpExtras(detail);
    return (
      <>
        {first?.trim() ? <Message text={first} opts={opts} /> : null}
        <div>{opts.phpImg && severityImg(warning, RED_PHP, YELLOW_PHP)}{warning.trim()}</div>
        <div className="settingsDiv">{lines.map((l, i) => <div key={i}><Message text={l} opts={{ ...opts, php: false }} /></div>)}</div>
      </>
    );
  }
  if (opts.report && text.includes("report.")) {
    const lvl = reportLevel(text);
    const colon = text.indexOf(":");
    if (lvl && colon > 0) {
      const head = text.slice(0, colon), body = text.slice(colon + 1);
      const cls = ["settingsDiv", ctx.prevSameReport ? "settingsDivRemoveTop" : "", ctx.nextSameReport ? "settingsDivRemoveBottom" : ""].filter(Boolean).join(" ");
      return (
        <>
          {!ctx.prevSameReport && <div>{opts.reportImg && severityImg(lvl, RED_REPORT, YELLOW_REPORT)}{head}</div>}
          {body.trim() && <div className={cls}><Message text={body} opts={{ ...opts, report: false }} /></div>}
        </>
      );
    }
  }
  // Like the original, only lines containing "{…}" are tried; the array form is the fallback when the object does not parse.
  if (opts.json && text.indexOf("{") >= 0 && text.lastIndexOf("}") > text.indexOf("{")) {
    const j = tryJson(text, "{", "}") ?? (opts.jsonArr ? tryJson(text, "[", "]") : null);
    if (j) return <JsonBlock {...j} opts={opts} ctx={ctx} />;
  }
  return <Fragment>{text}</Fragment>;
}
