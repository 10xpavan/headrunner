// The small mirrored webcam window: face marker, arrows that light up, face-lost warning,
// and buttons to recentre, shrink or hide it. The video is shown only here, on this device.

import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import type { Gesture } from "./gestures";

export interface CamRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type CamSize = "normal" | "small" | "hidden";
const STORE_SIZE = "nodrunner.camwindow.size";

const ARROW: Record<Gesture, string> = { left: "◀", right: "▶", jump: "▲", slide: "▼" };

export class CamWindow {
  readonly el: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private warn: HTMLDivElement;
  private dimTip: HTMLDivElement;
  private showBtn: HTMLButtonElement;
  private arrows = new Map<Gesture, HTMLDivElement>();
  private litUntil = new Map<Gesture, number>();
  private rects: { normal: CamRect; small: CamRect } = {
    normal: { x: 0, y: 0, w: 240, h: 180 },
    small: { x: 0, y: 0, w: 144, h: 108 },
  };
  size: CamSize;
  /** False when the camera is off: nothing is shown at all. */
  enabled = true;
  onRecentre: () => void = () => {};
  onSizeChange: (s: CamSize) => void = () => {};

  constructor(parent: HTMLElement, readonly video: HTMLVideoElement) {
    this.size = (localStorage.getItem(STORE_SIZE) as CamSize) || "normal";
    injectStyle();
    this.el = document.createElement("div");
    this.el.className = "camwin";
    this.el.innerHTML = `
      <div class="cw-frame">
        <canvas class="cw-overlay"></canvas>
        <div class="cw-arrow cw-left" data-g="left">${ARROW.left}</div>
        <div class="cw-arrow cw-right" data-g="right">${ARROW.right}</div>
        <div class="cw-arrow cw-jump" data-g="jump">${ARROW.jump}</div>
        <div class="cw-arrow cw-slide" data-g="slide">${ARROW.slide}</div>
        <div class="cw-warn" hidden>Can't see your face</div>
        <div class="cw-dim" hidden>Bit dark: face a lamp or window</div>
      </div>
      <div class="cw-buttons">
        <button type="button" class="cw-recentre" title="Recentre: sit still and tap">⟲</button>
        <button type="button" class="cw-resize" title="Smaller / bigger">▭</button>
        <button type="button" class="cw-hide" title="Hide camera window">✕</button>
      </div>`;
    const frame = this.el.querySelector<HTMLDivElement>(".cw-frame")!;
    video.classList.add("cw-video");
    video.muted = true;
    video.playsInline = true;
    frame.prepend(video);
    this.canvas = this.el.querySelector("canvas")!;
    this.ctx = this.canvas.getContext("2d")!;
    this.warn = this.el.querySelector(".cw-warn")!;
    this.dimTip = this.el.querySelector(".cw-dim")!;
    this.el.querySelectorAll<HTMLDivElement>(".cw-arrow").forEach((a) => this.arrows.set(a.dataset.g as Gesture, a));
    this.showBtn = document.createElement("button");
    this.showBtn.type = "button";
    this.showBtn.className = "camwin-show";
    this.showBtn.textContent = "📷 Show camera";
    parent.append(this.el, this.showBtn);

    this.el.querySelector(".cw-recentre")!.addEventListener("click", () => this.onRecentre());
    this.el.querySelector(".cw-resize")!.addEventListener("click", () => this.setSize(this.size === "small" ? "normal" : "small"));
    this.el.querySelector(".cw-hide")!.addEventListener("click", () => this.setSize("hidden"));
    this.showBtn.addEventListener("click", () => this.setSize("normal"));
    // Clicks on the window must not count as game taps.
    for (const ev of ["pointerdown", "pointerup", "click"]) {
      this.el.addEventListener(ev, (e) => e.stopPropagation());
      this.showBtn.addEventListener(ev, (e) => e.stopPropagation());
    }
    this.apply();
  }

  /** Where the window goes, in page pixels (the game passes its reserved corner). */
  setRects(normal: CamRect, small: CamRect): void {
    this.rects = { normal, small };
    this.apply();
  }

  setSize(s: CamSize): void {
    this.size = s;
    localStorage.setItem(STORE_SIZE, s);
    this.apply();
    this.onSizeChange(s);
  }

  get visible(): boolean {
    return this.size !== "hidden";
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.apply();
  }

  private apply(): void {
    const hidden = this.size === "hidden";
    if (!this.enabled) {
      this.el.style.display = this.showBtn.style.display = "none";
      return;
    }
    const r = this.size === "small" ? this.rects.small : this.rects.normal;
    Object.assign(this.el.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    this.el.style.display = hidden ? "none" : "block";
    this.el.classList.toggle("small", this.size === "small");
    this.showBtn.style.display = hidden ? "block" : "none";
    const sr = this.rects.small;
    Object.assign(this.showBtn.style, { left: `${sr.x + sr.w}px`, top: `${sr.y}px` });
  }

  flash(g: Gesture): void {
    this.litUntil.set(g, performance.now() + 350);
  }

  setDim(dim: boolean): void {
    this.dimTip.hidden = !dim;
  }

  private lightCanvas = document.createElement("canvas");
  private lastLightCheck = 0;
  /** Average brightness of the camera picture, 0 (black) to 255 (white). */
  brightness = -1;

  private lightCheckOff = new URLSearchParams(location.search).has("nolight");

  private checkLight(now: number): void {
    if (this.lightCheckOff || now - this.lastLightCheck < 1000 || this.video.readyState < 2) return;
    this.lastLightCheck = now;
    const c = this.lightCanvas;
    c.width = 16;
    c.height = 12;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(this.video, 0, 0, 16, 12);
    const d = ctx.getImageData(0, 0, 16, 12).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
    this.brightness = sum / (d.length / 4);
    this.setDim(this.brightness < 50);
  }

  /** Call once per camera frame. `landmarks` are raw (not mirrored); the canvas is mirrored by CSS. */
  update(landmarks: NormalizedLandmark[] | null, faceLost: boolean): void {
    const now = performance.now();
    this.checkLight(now);
    for (const [g, el] of this.arrows) el.classList.toggle("lit", (this.litUntil.get(g) ?? 0) > now);
    this.warn.hidden = !faceLost;
    this.el.classList.toggle("lost", faceLost);
    if (!this.visible) return;
    const c = this.canvas;
    const w = this.el.clientWidth;
    const h = this.el.clientHeight;
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    const ctx = this.ctx;
    ctx.clearRect(0, 0, w, h);
    if (!landmarks) return;
    // Map video coords to the element, matching object-fit: cover.
    const vw = this.video.videoWidth || 640;
    const vh = this.video.videoHeight || 480;
    const scale = Math.max(w / vw, h / vh);
    const ox = (w - vw * scale) / 2;
    const oy = (h - vh * scale) / 2;
    const P = (i: number) => {
      const p = landmarks[i]!;
      return { x: ox + p.x * vw * scale, y: oy + p.y * vh * scale };
    };
    const nose = P(1);
    const a = P(33);
    const b = P(263);
    const r = Math.max(6, Math.hypot(a.x - b.x, a.y - b.y) * 0.9);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(62,224,143,0.9)";
    ctx.beginPath();
    ctx.arc(nose.x, nose.y - r * 0.3, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#3ee08f";
    ctx.beginPath();
    ctx.arc(nose.x, nose.y, 4, 0, Math.PI * 2);
    ctx.fill();
  }
}

let styled = false;
function injectStyle(): void {
  if (styled) return;
  styled = true;
  const s = document.createElement("style");
  s.textContent = `
  .camwin{position:fixed;z-index:50;border-radius:10px;overflow:visible;font:600 12px system-ui,sans-serif;color:#fff}
  .camwin .cw-frame{position:absolute;inset:0;border-radius:10px;overflow:hidden;background:#05060f;border:2px solid #3ee08f55;box-shadow:0 4px 18px #0008}
  .camwin.lost .cw-frame{border-color:#ff5c74}
  .camwin .cw-video,.camwin .cw-overlay{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transform:scaleX(-1)}
  .camwin .cw-arrow{position:absolute;font-size:18px;line-height:1;color:#ffffff55;text-shadow:0 1px 2px #000;transition:color .25s,transform .25s}
  .camwin.small .cw-arrow{font-size:13px}
  .camwin .cw-arrow.lit{color:#ffd23f;transform:scale(1.5);transition:none;text-shadow:0 0 8px #ffd23f}
  .camwin .cw-left{left:5px;top:50%;margin-top:-9px}.camwin .cw-right{right:5px;top:50%;margin-top:-9px}
  .camwin .cw-jump{top:4px;left:50%;margin-left:-7px}.camwin .cw-slide{bottom:4px;left:50%;margin-left:-7px}
  .camwin .cw-warn{position:absolute;left:0;right:0;bottom:22%;text-align:center;background:#ff3355dd;padding:4px 2px}
  .camwin .cw-dim{position:absolute;left:0;right:0;top:22%;text-align:center;background:#ffb020dd;color:#1a1000;padding:3px 2px}
  .camwin .cw-buttons{position:absolute;left:0;top:100%;margin-top:4px;display:flex;gap:4px}
  .camwin button,.camwin-show{font:600 13px system-ui,sans-serif;color:#fff;background:#262c5ccc;border:1px solid #3a4280;border-radius:7px;padding:3px 8px;cursor:pointer}
  .camwin button:hover,.camwin-show:hover{background:#313874}
  .camwin-show{position:fixed;z-index:50;transform:translateX(-100%)}
  `;
  document.head.appendChild(s);
}
