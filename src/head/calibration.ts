// Guided calibration: find the face, sit still to set the resting position, then practise each move once.
// Shown before the first run, and any time from "Redo practice". It draws its own panel.

import { MIN_TILT_DEG, tunedSensitivity, type Gesture, type GestureDetector } from "./gestures";

type StepId = "face" | "still" | Gesture | "done";

const MOVES: Gesture[] = ["left", "right", "jump", "slide"];

const MOVE_TEXT: Record<Gesture, { title: string; how: string; icon: string }> = {
  left: { title: "Tilt LEFT", how: "Tip your left ear towards your shoulder, then back.", icon: "🙂" },
  right: { title: "Tilt RIGHT", how: "Tip your right ear towards your shoulder, then back.", icon: "🙂" },
  jump: { title: "Nod UP", how: "Tip your chin up quickly, then back.", icon: "🙂" },
  slide: { title: "Nod DOWN", how: "Tip your chin down quickly, then back.", icon: "🙂" },
};
const PHONE = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

const NAME: Record<Gesture, string> = { left: "LEFT", right: "RIGHT", jump: "UP", slide: "DOWN" };
export const STORE_CALIBRATED = "nodrunner.calibrated";

export class CalibrationWizard {
  step: StepId = "face";
  private el: HTMLDivElement;
  private stepStart = 0;
  private faceSince = 0;
  private stillSince = 0;
  private done = new Set<Gesture>();
  private feedbackUntil = 0;
  private easierOffered = false;
  /** Biggest tilt seen in each practice step (degrees), to fit the trigger to this player. */
  private peak = { left: 0, right: 0 };
  onFinish: () => void = () => {};
  onSkip: () => void = () => {};
  /** Called when "Make it easier" is pressed, so settings get saved. */
  onSettingsChange: () => void = () => {};

  constructor(parent: HTMLElement, private detector: GestureDetector) {
    injectStyle();
    this.el = document.createElement("div");
    this.el.className = "calib";
    this.el.innerHTML = `
      <div class="cb-card" role="dialog" aria-live="polite">
        <div class="cb-progress"></div>
        <div class="cb-icon"></div>
        <h2 class="cb-title"></h2>
        <p class="cb-how"></p>
        <div class="cb-bar"><i></i></div>
        <p class="cb-feedback"></p>
        <div class="cb-buttons">
          <button type="button" class="cb-easier" hidden>Make it easier</button>
          <button type="button" class="cb-skip">Skip</button>
        </div>
      </div>`;
    parent.appendChild(this.el);
    this.el.querySelector(".cb-skip")!.addEventListener("click", () => {
      this.close();
      this.onSkip();
    });
    this.el.querySelector(".cb-easier")!.addEventListener("click", () => this.makeEasier());
    this.close();
  }

  get open(): boolean {
    return this.el.style.display !== "none";
  }

  start(): void {
    this.done.clear();
    this.peak = { left: 0, right: 0 };
    this.el.style.display = "flex";
    this.go("face");
  }

  close(): void {
    this.el.style.display = "none";
  }

  private go(s: StepId): void {
    this.step = s;
    this.stepStart = performance.now();
    this.stillSince = 0;
    this.easierOffered = false;
    this.q<HTMLButtonElement>(".cb-easier").hidden = true;
    this.setFeedback("");
    if (s === "still") this.detector.recalibrate();
    this.render();
  }

  private q<T extends HTMLElement = HTMLElement>(sel: string): T {
    return this.el.querySelector<T>(sel)!;
  }

  private setFeedback(text: string, kind: "" | "good" | "warn" = "", ms = 0): void {
    const f = this.q(".cb-feedback");
    f.textContent = text;
    f.className = `cb-feedback ${kind}`;
    this.feedbackUntil = ms ? performance.now() + ms : 0;
  }

  private render(): void {
    const s = this.step;
    const dots = ["face", "still", ...MOVES]
      .map((id) => {
        const idx = ["face", "still", ...MOVES].indexOf(id);
        const cur = ["face", "still", ...MOVES, "done"].indexOf(s);
        return `<span class="${idx < cur ? "on" : idx === cur ? "cur" : ""}"></span>`;
      })
      .join("");
    this.q(".cb-progress").innerHTML = dots;
    const bar = this.q(".cb-bar");
    bar.style.visibility = s === "still" ? "visible" : "hidden";
    let icon = "";
    let title = "";
    let how = "";
    if (s === "face") {
      icon = "🙂";
      title = "Find your face";
      how = PHONE ? "Hold the phone in front of you so your whole face is in the camera box." : "Sit about an arm's length away and look at the screen. Glasses are fine.";
    } else if (s === "still") {
      icon = "✋";
      title = "Hold still";
      how = PHONE ? "Keep your head and the phone still for a second." : "Keep your head still for a second.";
    } else if (s === "done") {
      icon = "✅";
      title = "All set!";
      how = "Your head controls are ready.";
    } else {
      const m = MOVE_TEXT[s];
      icon = m.icon;
      title = m.title;
      how = m.how;
    }
    this.q(".cb-icon").textContent = icon;
    this.q(".cb-icon").className = `cb-icon ${MOVES.includes(s as Gesture) ? "anim-" + s : ""}`;
    this.q(".cb-title").textContent = title;
    this.q(".cb-how").textContent = how;
    this.q(".cb-skip").textContent = s === "done" ? "Close" : PHONE ? "Skip: use swipes" : "Skip: use keys";
  }

  private makeEasier(): void {
    const s = this.step;
    const st = this.detector.settings;
    if (s === "left" || s === "right") st.sensitivity = Math.min(2, +(st.sensitivity + 0.2).toFixed(1));
    else st.vertSensitivity = Math.min(2, +(st.vertSensitivity + 0.2).toFixed(1));
    this.onSettingsChange();
    this.setFeedback("Made it a little easier. Try again!", "good", 2500);
  }

  /** Feed every camera frame. */
  onFrame(faceFound: boolean, gestures: Gesture[]): void {
    if (!this.open) return;
    const now = performance.now();
    const elapsed = now - this.stepStart;
    if (this.feedbackUntil && now > this.feedbackUntil) this.setFeedback("");

    if (!faceFound && this.step !== "face" && this.step !== "done") {
      this.setFeedback("Can't see your face. Move back into view.", "warn");
      this.stillSince = 0;
      return;
    }

    switch (this.step) {
      case "face":
        if (!faceFound) {
          this.faceSince = 0;
          if (elapsed > 4000)
            this.setFeedback("Still looking… Turn on a light in front of you, and make sure your whole face is in view.", "warn");
          return;
        }
        if (!this.faceSince) this.faceSince = now;
        if (now - this.faceSince > 600) this.go("still");
        return;

      case "still": {
        const d = this.detector.debug;
        const lat = this.detector.settings.mode === "tilt" ? d.tilt / d.tiltThreshold : d.lean / d.leanThreshold;
        const moving = Math.abs(d.vertSpeed) > 0.6 || Math.abs(lat) > 0.5 || Math.abs(d.vert) > d.vertThreshold * 0.5;
        if (!d.calibrated || moving) {
          if (moving && d.calibrated && elapsed > 500) this.detector.recalibrate();
          this.stillSince = 0;
        } else if (!this.stillSince) this.stillSince = now;
        const p = this.stillSince ? Math.min(1, (now - this.stillSince) / 1200) : 0;
        this.q<HTMLElement>(".cb-bar i").style.width = `${p * 100}%`;
        if (p >= 1) this.go("left");
        return;
      }

      case "done":
        if (elapsed > 2200) this.finish();
        return;

      default: {
        const want = this.step;
        const d = this.detector.debug;
        if ((want === "left" || want === "right") && this.detector.settings.mode === "tilt") {
          // Keep measuring the natural tilt, also just after it counted (the full move goes further).
          const amount = want === "left" ? -d.tilt : d.tilt;
          if (amount > this.peak[want]) this.peak[want] = amount;
          // A clear tilt the right way that just doesn't reach the trigger: fit the trigger to this player.
          if (!this.done.has(want) && elapsed > 2500 && this.peak[want] >= MIN_TILT_DEG / 0.8 && amount < this.peak[want] * 0.6) {
            const st = this.detector.settings;
            st.sensitivity = tunedSensitivity(this.peak[want], this.peak[want], st.sensitivity);
            this.onSettingsChange();
            gestures = [want];
          }
        }
        if (this.done.has(want)) return; // passed, waiting a moment before the next move
        for (const g of gestures) {
          if (g === want) {
            this.done.add(want);
            this.setFeedback(`${NAME[want]} ✔`, "good");
            const next = MOVES[MOVES.indexOf(want) + 1];
            // A short pause so the return movement isn't read as the next move.
            setTimeout(() => this.open && this.step === want && this.go(next ?? "done"), 700);
            return;
          }
          this.setFeedback(`That was ${NAME[g]}. Try ${NAME[want]}.`, "warn", 1800);
        }
        if (!this.easierOffered && elapsed > 7000 && !this.done.has(want)) {
          this.easierOffered = true;
          this.q<HTMLButtonElement>(".cb-easier").hidden = false;
          this.setFeedback("Try a slightly bigger, quicker move, or press Make it easier.", "warn");
        }
      }
    }
  }

  private finish(): void {
    // Fit left/right to how far this player naturally tilts (only ever easier, never below 7°).
    if (this.detector.settings.mode === "tilt" && this.peak.left > 0 && this.peak.right > 0) {
      const st = this.detector.settings;
      const k = tunedSensitivity(this.peak.left, this.peak.right, st.sensitivity);
      if (k !== st.sensitivity) {
        st.sensitivity = k;
        this.onSettingsChange();
      }
    }
    localStorage.setItem(STORE_CALIBRATED, "1");
    this.close();
    this.onFinish();
  }
}

let styled = false;
function injectStyle(): void {
  if (styled) return;
  styled = true;
  const s = document.createElement("style");
  s.textContent = `
  .calib{position:fixed;inset:0;z-index:40;display:flex;align-items:center;justify-content:center;background:#05031099;padding:16px}
  .calib .cb-card{width:min(420px,100%);background:linear-gradient(160deg,#1a0c40f2,#0a0620f2);border:2px solid #6ff7ff;border-radius:22px;padding:20px 20px 18px;
    text-align:center;color:#fff;font:16px/1.45 system-ui,sans-serif;box-shadow:0 0 30px #29c8ff66}
  .calib .cb-progress{display:flex;gap:6px;justify-content:center;margin-bottom:8px}
  .calib .cb-progress span{width:8px;height:8px;border-radius:50%;background:#ffffff33}
  .calib .cb-progress span.on{background:#6ff7ff;box-shadow:0 0 8px #29c8ff}.calib .cb-progress span.cur{background:#ff4fd8;box-shadow:0 0 8px #ff3fd6}
  .calib .cb-icon{font-size:54px;line-height:1.1;height:64px}
  .calib .cb-title{margin:6px 0 4px;font:900 clamp(20px,5vw,28px) Orbitron,system-ui,sans-serif;letter-spacing:2px;
    background:linear-gradient(90deg,#6ff7ff,#ff4fd8);-webkit-background-clip:text;background-clip:text;color:transparent}
  .calib .cb-how{margin:0 0 12px;color:#e8e4ff}
  .calib .cb-bar{height:8px;background:#ffffff1a;border-radius:4px;overflow:hidden;margin:0 30px 10px}
  .calib .cb-bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#29c8ff,#7dffb0);transition:width .1s}
  .calib .cb-feedback{min-height:1.5em;margin:4px 0 10px;font-weight:700}
  .calib .cb-feedback.good{color:#7dffb0}.calib .cb-feedback.warn{color:#ffd23f}
  .calib .cb-buttons{display:flex;gap:8px;justify-content:center;flex-wrap:wrap}
  .calib button{font:700 13px Orbitron,system-ui,sans-serif;color:#fff;background:#ffffff10;border:2px solid #ffffff44;border-radius:999px;padding:9px 16px;cursor:pointer}
  .calib .cb-easier{background:linear-gradient(90deg,#ff3fa4,#a855f7);border-color:transparent}
  .calib .anim-left{animation:cbtiltL 1.6s ease-in-out infinite}.calib .anim-right{animation:cbtiltR 1.6s ease-in-out infinite}
  .calib .anim-jump{animation:cbup 1.2s ease-in-out infinite}.calib .anim-slide{animation:cbdown 1.2s ease-in-out infinite}
  @keyframes cbtiltL{0%,60%,100%{transform:rotate(0)}25%,40%{transform:rotate(-25deg)}}
  @keyframes cbtiltR{0%,60%,100%{transform:rotate(0)}25%,40%{transform:rotate(25deg)}}
  @keyframes cbup{0%,50%,100%{transform:translateY(0)}20%{transform:translateY(-14px)}}
  @keyframes cbdown{0%,50%,100%{transform:translateY(0)}20%{transform:translateY(14px)}}
  @media (prefers-reduced-motion: reduce){.calib [class*="anim-"]{animation:none}}
  `;
  document.head.appendChild(s);
}
