import { installErrorReporter, reportError, addReportInfo, makeCopyButton } from "./ui/errors";
import { GestureDetector, type Gesture, type LateralMode } from "./head/gestures";
import { HeadTracker, explainCameraError, type FrameInfo } from "./head/tracker";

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
}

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

(window as unknown as Record<string, unknown>).__headtest = { counts, log, detector, tracker };

addReportInfo(() => ({
  settings: detector.settings,
  counts,
  lastMoves: log.slice(-15).map((e) => `${(e.t / 1000).toFixed(1)}s ${e.g} (${e.mode})`),
  camera: tracker.cameraLabel,
  cameraOn: tracker.cameraOn,
  modelReady: tracker.ready,
  runsOn: tracker.delegate,
  fps: Math.round(fps),
  detectionMs: Number(avgMs.toFixed(1)),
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
const sens = $<HTMLInputElement>("#sens");
const sensOut = $<HTMLOutputElement>("#sens-out");
const vsens = $<HTMLInputElement>("#vsens");
const vsensOut = $<HTMLOutputElement>("#vsens-out");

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
    vsens.value = String(detector.settings.vertSensitivity);
vsensOut.textContent = detector.settings.vertSensitivity.toFixed(1);
vsens.addEventListener("input", () => {
  detector.settings.vertSensitivity = Number(vsens.value);
  vsensOut.textContent = detector.settings.vertSensitivity.toFixed(1);
  saveSettings();
});
renderMode();
  }),
);
sens.value = String(detector.settings.sensitivity);
sensOut.textContent = detector.settings.sensitivity.toFixed(1);
sens.addEventListener("input", () => {
  detector.settings.sensitivity = Number(sens.value);
  sensOut.textContent = detector.settings.sensitivity.toFixed(1);
  saveSettings();
});
vsens.value = String(detector.settings.vertSensitivity);
vsensOut.textContent = detector.settings.vertSensitivity.toFixed(1);
vsens.addEventListener("input", () => {
  detector.settings.vertSensitivity = Number(vsens.value);
  vsensOut.textContent = detector.settings.vertSensitivity.toFixed(1);
  saveSettings();
});
renderMode();

recalBtn.addEventListener("click", () => {
  detector.recalibrate();
  setStatus("Recentring… sit still and look at the screen.", "warn");
});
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

// ---- Drawing the face points and meters
const video = $<HTMLVideoElement>("#video");
const canvas = $<HTMLCanvasElement>("#overlay");
const ctx = canvas.getContext("2d")!;
const latDot = $("#lat-dot");
const vertDot = $("#vert-dot");

function placeDot(el: HTMLElement, value: number, thr: number) {
  const r = Math.max(-2, Math.min(2, value / thr));
  el.style.left = `${50 + r * 25}%`;
  el.style.background = Math.abs(r) >= 1 ? "var(--go)" : "var(--text)";
}

function draw(f: FrameInfo) {
  if (canvas.width !== video.videoWidth) {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
  }
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!f.landmarks) return;
  ctx.fillStyle = "rgba(255,204,51,0.8)";
  for (let i = 0; i < f.landmarks.length; i += 4) {
    const p = f.landmarks[i]!;
    ctx.fillRect(p.x * canvas.width - 1, p.y * canvas.height - 1, 2, 2);
  }
  ctx.fillStyle = "#3ee08f";
  for (const i of [1, 33, 263]) {
    const p = f.landmarks[i]!;
    ctx.beginPath();
    ctx.arc(p.x * canvas.width, p.y * canvas.height, 5, 0, Math.PI * 2);
    ctx.fill();
  }
}

tracker.onDelegateChange = () => detector.recalibrate();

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
  draw(f);
  $("#st-dev").textContent = tracker.delegate === "GPU" ? "graphics card" : "processor";

  if (!f.sample) {
    detector.lost();
    if (!lostSince) lostSince = now;
    $("#st-face").textContent = "not found";
    if (now - lostSince > 500)
      setStatus(faceSeen ? "Can't see your face. Move back into view." : "Looking for your face… face the camera with light on you.", "warn");
    return;
  }
  lostSince = 0;
  faceSeen = true;
  $("#st-face").textContent = "found";
  const fired = detector.update(f.sample);
  for (const g of fired) onGesture(g);
  if (now - lastTraceT >= 100 || fired.length) {
    lastTraceT = now;
    const d = detector.debug;
    const lat = detector.settings.mode === "tilt" ? d.tilt / d.tiltThreshold : d.lean / d.leanThreshold;
    trace.push(`${((now - startedAt) / 1000).toFixed(1)} lr=${lat.toFixed(2)} ud=${(d.vert / d.vertThreshold).toFixed(2)}${fired.length ? " <" + fired.join(",") : ""}`);
    if (trace.length > 150) trace.shift();
  }

  const d = detector.debug;
  if (!d.calibrated) setStatus("Hold still a moment…", "warn");
  else setStatus("Tracking! Try the moves below.", "ok");
  if (detector.settings.mode === "tilt") placeDot(latDot, d.tilt, d.tiltThreshold);
  else placeDot(latDot, d.lean, d.leanThreshold);
  placeDot(vertDot, d.vert, d.vertThreshold);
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
      $("#st-dev").textContent = tracker.delegate === "GPU" ? "graphics card" : "processor";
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
    $("#cam-placeholder").style.display = "none";
    detector.recalibrate();
    recalBtn.disabled = false;
    startBtn.textContent = "Camera on";
    setStatus("Looking for your face…", "warn");
  } catch (e) {
    setStatus("The face tracker failed to load.", "bad");
    reportError(e, "The face tracker failed to load. Check your internet connection and reload the page.");
    startBtn.disabled = false;
  }
}
startBtn.addEventListener("click", start);
if (params.has("autostart")) start();
