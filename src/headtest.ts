import { installErrorReporter, reportError, addReportInfo, makeCopyButton, buildReport } from "./ui/errors";
import { GestureDetector, type Gesture, type LateralMode } from "./head/gestures";
import { HeadTracker, explainCameraError } from "./head/tracker";
import { CamWindow } from "./head/camwindow";
import { CalibrationWizard } from "./head/calibration";

installErrorReporter();

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const params = new URLSearchParams(location.search);
const STORE_KEY = "nodrunner.headtest.settings";

// ---- Settings (remembered between visits; ?mode=lean overrides)
const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) ?? "{}");
  } catch {
    return {};
  }
})();
const detector = new GestureDetector({
  mode: (params.get("mode") as LateralMode) ?? saved.mode ?? "tilt",
  sensitivity: Number(params.get("sens") ?? saved.sensitivity ?? 1),
  vertSensitivity: Number(params.get("vsens") ?? saved.vertSensitivity ?? 1),
});
const tracker = new HeadTracker();
function saveSettings() {
  localStorage.setItem(STORE_KEY, JSON.stringify(detector.settings));
  syncSliders();
}

// ---- Webcam window, top right, the same component the game uses.
const video = document.createElement("video");
const cam = new CamWindow(document.body, video);
function placeCam() {
  const m = 12;
  const w = Math.min(240, Math.round(innerWidth * 0.34));
  const h = Math.round((w * 3) / 4);
  const sw = Math.round(w * 0.6);
  cam.setRects({ x: innerWidth - w - m, y: m, w, h }, { x: innerWidth - sw - m, y: m, w: sw, h: Math.round((sw * 3) / 4) });
}
placeCam();
addEventListener("resize", placeCam);

// ---- Calibration
const wizard = new CalibrationWizard(document.body, detector);
wizard.onSettingsChange = saveSettings;
wizard.onFinish = () => setStatus("Calibrated! Try the moves below.", "ok");
wizard.onSkip = () => setStatus("Practice skipped. You can redo it any time.", "warn");

// ---- State shown on the page and in reports
const counts: Record<Gesture, number> = { left: 0, right: 0, jump: 0, slide: 0 };
const log: { t: number; g: Gesture; mode: LateralMode }[] = [];
const startedAt = performance.now();
const trace: string[] = [];
let lastTraceT = 0;
let fps = 0;
let frames = 0;
let fpsWindowStart = performance.now();
let avgMs = 0;
let faceSeen = false;

(window as unknown as Record<string, unknown>).__headtest = { counts, log, detector, tracker, wizard, cam, report: buildReport };

addReportInfo(() => ({
  settings: detector.settings,
  counts,
  lastMoves: log.slice(-15).map((e) => `${(e.t / 1000).toFixed(1)}s ${e.g} (${e.mode})`),
  cameraOn: tracker.cameraOn,
  modelReady: tracker.ready,
  runsOn: tracker.delegate,
  fps: Math.round(fps),
  detectionMs: Number(avgMs.toFixed(1)),
  brightness: Math.round(cam.brightness),
  camWindow: cam.size,
  calibration: wizard.open ? wizard.step : "closed",
  face: detector.debug,
  trace: "time lr=left/right ud=up/down (1.00 = trigger point; negative = left/up). Last 15 s:\n" + trace.join("\n"),
}));

// ---- UI wiring
const statusEl = $("#status");
function setStatus(text: string, kind: "ok" | "warn" | "bad" | "" = "") {
  statusEl.textContent = text;
  statusEl.className = `status ${kind}`;
}

const startBtn = $<HTMLButtonElement>("#start");
const recalBtn = $<HTMLButtonElement>("#recal");
const redoBtn = $<HTMLButtonElement>("#redo");
const sens = $<HTMLInputElement>("#sens");
const vsens = $<HTMLInputElement>("#vsens");

function syncSliders() {
  sens.value = String(detector.settings.sensitivity);
  $("#sens-out").textContent = detector.settings.sensitivity.toFixed(1);
  vsens.value = String(detector.settings.vertSensitivity);
  $("#vsens-out").textContent = detector.settings.vertSensitivity.toFixed(1);
}
syncSliders();
sens.addEventListener("input", () => {
  detector.settings.sensitivity = Number(sens.value);
  saveSettings();
});
vsens.addEventListener("input", () => {
  detector.settings.vertSensitivity = Number(vsens.value);
  saveSettings();
});
function renderMode() {
  document.querySelectorAll<HTMLButtonElement>(".seg button").forEach((b) => {
    b.setAttribute("aria-checked", String(b.dataset.mode === detector.settings.mode));
  });
  $("#lat-name").textContent = detector.settings.mode === "tilt" ? "tilting head" : "leaning body";
}
document.querySelectorAll<HTMLButtonElement>(".seg button").forEach((b) =>
  b.addEventListener("click", () => {
    detector.settings.mode = b.dataset.mode as LateralMode;
    saveSettings();
    renderMode();
  }),
);
renderMode();

let recentring = false;
function recentre() {
  detector.recalibrate();
  recentring = true;
  setStatus("Recentring… sit still for a moment.", "warn");
}
recalBtn.addEventListener("click", recentre);
cam.onRecentre = recentre;
redoBtn.addEventListener("click", () => wizard.start());
$("#reset").addEventListener("click", () => {
  for (const g of Object.keys(counts) as Gesture[]) counts[g] = 0;
  log.length = 0;
  renderCounts();
  $("#log").innerHTML = "";
});
makeCopyButton($<HTMLButtonElement>("#copy-report"), "Copy test report");

function renderCounts() {
  for (const g of Object.keys(counts) as Gesture[]) {
    const tile = $(`.tile[data-g="${g}"]`);
    tile.querySelector(".count")!.textContent = String(counts[g]);
    tile.classList.toggle("done", counts[g] >= 5);
  }
}

function onGesture(g: Gesture) {
  counts[g]++;
  cam.flash(g);
  const e = { t: performance.now() - startedAt, g, mode: detector.settings.mode };
  log.push(e);
  if (log.length > 200) log.shift();
  renderCounts();
  const tile = $(`.tile[data-g="${g}"]`);
  tile.classList.add("flash");
  setTimeout(() => tile.classList.remove("flash"), 250);
  const li = document.createElement("li");
  li.innerHTML = `<b>${g}</b> at ${(e.t / 1000).toFixed(1)}s`;
  const list = $("#log");
  list.prepend(li);
  while (list.children.length > 12) list.lastElementChild!.remove();
}

const latDot = $("#lat-dot");
const vertDot = $("#vert-dot");
function placeDot(el: HTMLElement, value: number, thr: number) {
  const r = Math.max(-2, Math.min(2, value / thr));
  el.style.left = `${50 + r * 25}%`;
  el.style.background = Math.abs(r) >= 1 ? "var(--go)" : "var(--text)";
}

// After switching to the processor, positions shift slightly; keep the resting position (it self-corrects).
tracker.onDelegateChange = () => detector.softReset();

let lostSince = 0;
tracker.onFrame = (f) => {
  frames++;
  avgMs = avgMs ? avgMs * 0.9 + f.inferenceMs * 0.1 : f.inferenceMs;
  const now = performance.now();
  if (now - fpsWindowStart >= 1000) {
    fps = (frames * 1000) / (now - fpsWindowStart);
    frames = 0;
    fpsWindowStart = now;
    $("#st-fps").textContent = String(Math.round(fps));
    $("#st-ms").textContent = `${avgMs.toFixed(0)} ms`;
  }
  $("#st-dev").textContent = tracker.delegate === "GPU" ? "graphics card" : "processor";

  if (!f.sample) {
    detector.lost();
    if (!lostSince) lostSince = now;
    const lost = now - lostSince > 500;
    cam.update(null, lost && faceSeen);
    wizard.onFrame(false, []);
    $("#st-face").textContent = "not found";
    if (lost)
      setStatus(faceSeen ? "Can't see your face. Move back into view." : "Looking for your face… face the camera with light on you.", "warn");
    return;
  }
  lostSince = 0;
  faceSeen = true;
  $("#st-face").textContent = "found";
  const fired = detector.update(f.sample);
  for (const g of fired) onGesture(g);
  cam.update(f.landmarks, false);
  wizard.onFrame(true, fired);

  const d = detector.debug;
  if (!wizard.open) {
    if (!d.calibrated) setStatus(recentring ? "Recentring… sit still for a moment." : "Hold still a moment…", "warn");
    else if (recentring) {
      recentring = false;
      setStatus("Recentred ✓ Try the moves below.", "ok");
    } else if (!statusEl.classList.contains("ok")) setStatus("Tracking! Try the moves below.", "ok");
  }
  if (detector.settings.mode === "tilt") placeDot(latDot, d.tilt, d.tiltThreshold);
  else placeDot(latDot, d.lean, d.leanThreshold);
  placeDot(vertDot, d.vert, d.vertThreshold);

  if (now - lastTraceT >= 100 || fired.length) {
    lastTraceT = now;
    const lat = detector.settings.mode === "tilt" ? d.tilt / d.tiltThreshold : d.lean / d.leanThreshold;
    trace.push(`${((now - startedAt) / 1000).toFixed(1)} lr=${lat.toFixed(2)} ud=${(d.vert / d.vertThreshold).toFixed(2)}${fired.length ? " <" + fired.join(",") : ""}`);
    if (trace.length > 150) trace.shift();
  }
};

// ---- Start
async function start() {
  startBtn.disabled = true;
  try {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw Object.assign(new Error("Camera API not available (page must be opened via http://localhost or https)"), {
        name: "SecurityError",
      });
    }
    if (!tracker.ready) {
      setStatus("Loading face tracker (first time takes a few seconds)…", "warn");
      await tracker.init();
    }
    setStatus("Starting camera… allow access if your browser asks.", "warn");
    try {
      await tracker.startCamera(video);
    } catch (e) {
      const msg = explainCameraError(e);
      setStatus(msg, "bad");
      reportError(e, msg);
      startBtn.disabled = false;
      return;
    }
    detector.recalibrate();
    recalBtn.disabled = false;
    redoBtn.disabled = false;
    startBtn.textContent = "Camera on";
    setStatus("Camera on.", "warn");
    if (!params.has("skipcal")) wizard.start();
  } catch (e) {
    setStatus("The face tracker failed to load.", "bad");
    reportError(e, "The face tracker failed to load. Check your internet connection and reload the page.");
    startBtn.disabled = false;
  }
}
startBtn.addEventListener("click", start);
if (params.has("autostart")) start();
