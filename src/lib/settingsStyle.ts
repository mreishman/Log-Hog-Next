import { asBool, asNum, type RawSettings } from "./legacy-settings";

const FONTS: Record<string, string> = {
  monospace: "monospace", "sans-serif": "sans-serif", "sans-seri": "sans-serif", Courier: "Courier, monospace",
  Monaco: "Monaco, monospace", Verdana: "Verdana, sans-serif", Geneva: "Geneva, sans-serif", Helvetica: "Helvetica, sans-serif",
  Tahoma: "Tahoma, sans-serif", Charcoal: "Charcoal, sans-serif", Impact: "Impact, sans-serif", cursive: "cursive",
  Gadget: "Gadget, sans-serif", Arial: "Arial, sans-serif",
};

export const fontStack = (v: unknown): string | undefined => FONTS[String(v ?? "")];

const color = (v: unknown): string | null => {
  const s = String(v ?? "").trim();
  return /^(#[0-9a-f]{3,8}|[a-z]+|rgba?\([\d\s.,%]+\))$/i.test(s) ? s : null;
};
/** Legacy scrollbar settings are stored as a CSS declaration like "background: #CCC;". */
const decl = (v: unknown): string | null => {
  const s = String(v ?? "").trim();
  return /^[a-z-]+\s*:\s*[#\w\s.,()%-]+;?$/i.test(s) ? s.replace(/;?$/, ";") : null;
};

/** Turns legacy appearance settings into a stylesheet layered after theme.css. */
export function settingsCss(raw: RawSettings): string {
  const out: string[] = [];
  const root: string[] = [];
  const main = color(raw.mainFontColor), logFont = color(raw.logFontColor);
  if (main && !/^#?fff(fff)?$/i.test(main)) root.push(`--text:${main}`);
  const ff = FONTS[String(raw.fontFamily ?? "")];
  if (root.length) out.push(`:root{${root.join(";")}}`);

  const size = asNum(raw.logFontSize, 100);
  const logRules: string[] = [];
  if (ff && String(raw.fontFamily) !== "monospace") logRules.push(`font-family:${ff}`);
  if (size !== 100) logRules.push(`font-size:${size}%`);
  if (logFont && !/^#?fff(fff)?$/i.test(logFont)) logRules.push(`color:${logFont}`);
  if (logRules.length) out.push(`#log td{${logRules.join(";")}}`);

  const headerBg = color(raw.backgroundHeaderColor);   // legacy customCSS.php: header and log tab bar
  if (headerBg && headerBg.toUpperCase() !== "#222222") out.push(`#menu,.backgroundForMenus{background:${headerBg}}`);

  const lbg = color(raw.backgroundColor);
  if (lbg && lbg.toUpperCase() !== "#292929") out.push(`#main,#log,#log td,.log{background:${lbg}}`);

  const hbg = color(raw.highlightColorBG), hfg = color(raw.highlightColorFont);
  if (hbg || hfg) out.push(`.highlightDiv,.highlight td.highlightDiv{${hbg ? `background:${hbg};` : ""}${hfg ? `color:${hfg};` : ""}}`);
  const nbg = color(raw.highlightNewColorBG), nfg = color(raw.highlightNewColorFont);
  if (nbg || nfg) out.push(`tr.newLine td{${nbg ? `background:${nbg};` : ""}${nfg ? `color:${nfg};` : ""}}`);
  const obg = color(raw.oneLogColorBG), ofg = color(raw.oneLogColorFont);
  if (asBool(raw.oneLogCustomStyle) && (obg || ofg)) out.push(`.oneLogBlock,.oneLogLine{${obg ? `background:${obg};` : ""}${ofg ? `color:${ofg};` : ""}}`);

  const bc = color(raw.logLineBorderColor), bh = asNum(raw.logLineBorderHeight, 1), lp = asNum(raw.logLinePadding, 6);
  out.push(`.logLineBorder{height:${asBool(raw.logLineBorder) ? bh : 0}px;${bc ? `background:${bc};` : ""}}.logLinePaddingHeight{height:${lp}px}`);

  const h = decl(raw.scrollBarHandle), t = decl(raw.scrollBarTrack);
  if (h) out.push(`::-webkit-scrollbar-thumb{${h}}`);
  if (t) out.push(`::-webkit-scrollbar-track{${t}}`);

  const bright = asNum(raw.overallBrightness, 100);
  if (bright !== 100) out.push(`#main,#menu{filter:brightness(${Math.min(300, Math.max(10, bright))}%)}`);
  if (asBool(raw.invertMenuImages)) out.push(`.menuImage,#menuButtons img{filter:invert(1)}`);
  const mh = asNum(raw.maxHeightLogTabs, 0);
  if (mh > 0 && !["left", "right"].includes(String(raw.logMenuLocation))) out.push(`#menu{max-height:${mh}px;overflow-y:auto}`);

  const loc = String(raw.logMenuLocation ?? "top");
  if (loc === "left" || loc === "right") out.push(`#menu a.index{display:block;margin:2px 0}`);

  // Advanced log format (file context blocks)
  const fb = color(raw.logFormatFileBackground), ff2 = color(raw.logFormatFileFontColor);
  out.push(`.fileContext{${fb ? `background:${fb};` : ""}${ff2 ? `color:${ff2};` : ""}max-height:${asNum(raw.logFormatFileMaxHeight, 265)}px;overflow:auto}`);
  const tb = color(raw.logFormatTitleBackground), tf = color(raw.logFormatTitleFontColor);
  if (tb || tf) out.push(`.fileContext .fileContextTitle{${tb ? `background:${tb};` : ""}${tf ? `color:${tf};` : ""}padding:2px 6px;border-radius:4px}`);

  const ib = color(raw.notificationInlineBGColor), ifc = color(raw.notificationInlineFontColor);
  out.push(`#inlineNotification{${ib ? `background:${ib};` : ""}${ifc ? `color:${ifc};` : ""}}`);
  return out.join("\n");
}
