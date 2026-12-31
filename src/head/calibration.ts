// Guided calibration: find the face, sit still to set the resting position, then practise each move once.
// Shown before the first run, and any time from "Redo practice". It draws its own panel.

import type { Gesture, GestureDetector } from "./gestures";

type StepId = "face" | "still" | Gesture | "done";

const MOVES: Gesture[] = ["left", "right", "jump", "slide"];

const MOVE_TEXT: Record<Gesture, { title: string; how: string; icon: string }> = {
  left: { title: "Tilt your head LEFT", how: "Lean your left ear towards your left shoulder, then come back.", icon: "↶" },
  right: { title: "Tilt your head RIGHT", how: "Lean your right ear towards your right shoulder, then come back.", icon: "↷" },
  jump: { title: "Move your head UP quickly", how: "A small, quick lift of your head (like a nod upwards), then come back.", icon: "⤒" },
  slide: { title: "Move your head DOWN quickly", how: "A small, quick dip of your head, then come back.", icon: "⤓" },
};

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
          <button type="button" class="cb-skip">Skip (use keys instead)</button>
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
      title = "Let's find your face";
      how = "Sit about an arm's length from the screen and look at it. Glasses are fine.";
    } else if (s === "still") {
      icon = "🧘";
      title = "Sit comfortably and hold still";
      how = "This sets your resting position.";
    } else if (s === "done") {
      icon = "✅";
      title = "All set!";
      how = "Every move worked. You can redo this any time.";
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
    this.q(".cb-skip").textContent = s === "done" ? "Close" : "Skip (use keys instead)";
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
  .calib{position:fixed;inset:0;z-index:40;display:flex;align-items:center;justify-content:center;background:#0b0d1fcc;padding:16px}
  .calib .cb-card{width:min(460px,100%);background:#151935;border:2px solid #2a3066;border-radius:16px;padding:22px 20px;text-align:center;color:#eef0ff;font:16px/1.45 system-ui,sans-serif;box-shadow:0 10px 40px #000a}
  .calib .cb-progress{display:flex;gap:6px;justify-content:center;margin-bottom:10px}
  .calib .cb-progress span{width:10px;height:10px;border-radius:50%;background:#2a3066}
  .calib .cb-progress span.on{background:#3ee08f}.calib .cb-progress span.cur{background:#ffd23f}
  .calib .cb-icon{font-size:56px;line-height:1.1;height:66px}
  .calib .cb-title{margin:6px 0 4px;font-size:22px}
  .calib .cb-how{margin:0 0 12px;color:#b6bbe6}
  .calib .cb-bar{height:10px;background:#0f1230;border-radius:5px;overflow:hidden;margin:0 30px 10px}
  .calib .cb-bar i{display:block;height:100%;width:0;background:#3ee08f;transition:width .1s}
  .calib .cb-feedback{min-height:1.5em;margin:4px 0 10px;font-weight:700}
  .calib .cb-feedback.good{color:#3ee08f}.calib .cb-feedback.warn{color:#ffd23f}
  .calib .cb-buttons{display:flex;gap:8px;justify-content:center;flex-wrap:wrap}
  .calib button{font:600 15px system-ui,sans-serif;color:#eef0ff;background:#262c5c;border:1px solid #2a3066;border-radius:9px;padding:9px 14px;cursor:pointer}
  .calib .cb-easier{background:#ffd23f;color:#1a1400;border-color:transparent}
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
