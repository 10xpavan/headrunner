// Shows every error on screen with a "Copy error report" button (player-friendly wording; the report can be sent
// to whoever shared the game).
// Also keeps the last log lines so reports carry context.

type Extra = () => Record<string, unknown>;

const logLines: string[] = [];
const errors: string[] = [];
const extras: Extra[] = [];
let panel: HTMLDivElement | null = null;
let listEl: HTMLPreElement | null = null;

function stamp(): string {
  return new Date().toISOString().slice(11, 23);
}

function fmt(a: unknown): string {
  if (a instanceof Error) return `${a.name}: ${a.message}${a.stack ? "\n" + a.stack : ""}`;
  if (typeof a === "string") return a;
  try {
    return JSON.stringify(a);
  } catch {
    return String(a);
  }
}

function pushLog(level: string, args: unknown[]): void {
  logLines.push(`${stamp()} [${level}] ${args.map(fmt).join(" ")}`.slice(0, 2000));
  if (logLines.length > 80) logLines.shift();
}

/** Add more facts (settings, stats) to every error report. */
export function addReportInfo(fn: Extra): void {
  extras.push(fn);
}

export function buildReport(): string {
  const info: Record<string, unknown> = {};
  for (const fn of extras) {
    try {
      Object.assign(info, fn());
    } catch (e) {
      info.reportInfoError = String(e);
    }
  }
  return [
    "=== Nod Runner error report ===",
    `Time: ${new Date().toISOString()}`,
    `Page: ${location.href}`,
    `Browser: ${navigator.userAgent}`,
    `Screen: ${innerWidth}x${innerHeight} @${devicePixelRatio}x`,
    `Build: ${import.meta.env.MODE}`,
    "",
    "--- Errors ---",
    errors.length ? errors.join("\n\n") : "(none)",
    "",
    "--- Info ---",
    JSON.stringify(info, null, 2),
    "",
    "--- Recent log ---",
    logLines.join("\n"),
  ].join("\n");
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.cssText = "position:fixed;left:-9999px;top:0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

/** Wire a button so it copies the report and says so. */
export function makeCopyButton(btn: HTMLButtonElement, label = btn.textContent ?? "Copy error report"): void {
  btn.addEventListener("click", async () => {
    const ok = await copyText(buildReport());
    btn.textContent = ok ? "Copied!" : "Copy failed: select the text below";
    if (!ok && listEl) listEl.textContent = buildReport();
    setTimeout(() => (btn.textContent = label), 2500);
  });
}

function ensurePanel(): void {
  if (panel) return;
  panel = document.createElement("div");
  panel.id = "error-panel";
  panel.setAttribute("role", "alert");
  panel.innerHTML = `
    <div class="ep-head">
      <strong>Oops, something went wrong</strong>
      <span class="ep-sub">Reloading the page usually fixes it. If it keeps happening, copy the report and send it to whoever shared the game with you.</span>
    </div>
    <pre class="ep-list"></pre>
    <div class="ep-buttons">
      <button type="button" class="ep-copy">Copy error report</button>
      <button type="button" class="ep-close">Hide</button>
    </div>`;
  const style = document.createElement("style");
  style.textContent = `
    #error-panel{position:fixed;left:12px;right:12px;bottom:12px;z-index:99999;max-height:45vh;display:flex;flex-direction:column;
      background:#2a0d12;color:#ffe9ec;border:2px solid #ff5c74;border-radius:10px;padding:12px;font:14px/1.4 system-ui,sans-serif;
      box-shadow:0 8px 30px rgba(0,0,0,.5)}
    #error-panel .ep-head{display:flex;flex-wrap:wrap;gap:8px;align-items:baseline;margin-bottom:6px}
    #error-panel .ep-sub{opacity:.8}
    #error-panel .ep-list{flex:1;overflow:auto;margin:0 0 8px;padding:8px;background:#00000055;border-radius:6px;
      font:12px/1.35 ui-monospace,monospace;white-space:pre-wrap;user-select:text}
    #error-panel .ep-buttons{display:flex;gap:8px}
    #error-panel button{font:600 15px system-ui,sans-serif;padding:10px 16px;border-radius:8px;border:0;cursor:pointer}
    #error-panel .ep-copy{background:#ff5c74;color:#fff}
    #error-panel .ep-close{background:#ffffff22;color:#fff}`;
  document.head.appendChild(style);
  document.body.appendChild(panel);
  listEl = panel.querySelector(".ep-list");
  makeCopyButton(panel.querySelector(".ep-copy")!);
  panel.querySelector(".ep-close")!.addEventListener("click", () => panel && (panel.style.display = "none"));
}

/** Show an error on screen. `hint` is a plain-English explanation of what to do. */
export function reportError(err: unknown, hint?: string): void {
  const text = `${stamp()} ${hint ? hint + "\n  " : ""}${fmt(err)}`;
  errors.push(text);
  if (errors.length > 20) errors.shift();
  pushLog("error", [hint ?? "", err]);
  const show = () => {
    ensurePanel();
    panel!.style.display = "flex";
    listEl!.textContent = errors.join("\n\n");
  };
  if (document.body) show();
  else addEventListener("DOMContentLoaded", show);
}

export function errorCount(): number {
  return errors.length;
}

/** Call once, as early as possible. */
export function installErrorReporter(): void {
  for (const level of ["log", "info", "warn"] as const) {
    const orig = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      pushLog(level, args);
      orig(...args);
    };
  }
  const origError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    pushLog("error", args);
    origError(...args);
  };
  addEventListener("error", (e: ErrorEvent) => {
    const where = e.filename ? ` (${e.filename}:${e.lineno}:${e.colno})` : "";
    reportError(e.error ?? `${e.message}${where}`);
  });
  addEventListener("unhandledrejection", (e: PromiseRejectionEvent) => reportError(e.reason, "A background task failed."));
  // Lets us check the panel works: open the page with ?testerror
  if (new URLSearchParams(location.search).has("testerror")) {
    setTimeout(() => {
      throw new Error("This is a test error (you opened the page with ?testerror)");
    }, 300);
  }
}
