// Head controls inside the game: camera + face tracker + gesture detector + webcam window + calibration.
// Gestures go to the game through the same path as keys and swipes. The video never leaves the device.

import { GestureDetector, type Gesture, type LateralMode } from "../head/gestures";
import { HeadTracker, explainCameraError } from "../head/tracker";
import { CamWindow, type CamRect } from "../head/camwindow";
import { CalibrationWizard, STORE_CALIBRATED } from "../head/calibration";
import { reportError, addReportInfo } from "../ui/errors";
import type { Calibration, Camera } from "../game/stats";

const STORE_SETTINGS = "nodrunner.headtest.settings"; // shared with the head test page
export const STORE_USE_HEAD = "nodrunner.useHead";

export type HeadStatus = "off" | "loading" | "calibrating" | "ready" | "error";

export class HeadControl {
  status: HeadStatus = "off";
  message = "";
  faceVisible = false;
  moves = 0;
  /** For the anonymous stats: did the camera start, and how did the setup guide go. */
  camera: Camera = "unused";
  calib: Calibration = "none";
  readonly detector: GestureDetector;
  readonly tracker = new HeadTracker();
  readonly cam: CamWindow;
  readonly wizard: CalibrationWizard;
  private video = document.createElement("video");
  private lostSince = 0;
  private foundSince = 0;
  private params = new URLSearchParams(location.search);

  /** A move was made (only when not calibrating). With position control, only jump and slide come here. */
  onGesture: (g: Gesture) => void = () => {};
  /** Position control: the head moved into another lane (-1, 0, 1). */
  onLane: (lane: number) => void = () => {};
  private lastLane = 0;
  /** The face has been missing for half a second. */
  onFaceLost: () => void = () => {};
  /** The face has been back and steady for a moment. */
  onFaceBack: () => void = () => {};
  onStatus: () => void = () => {};

  constructor(parent: HTMLElement) {
    let saved: { mode?: LateralMode; sensitivity?: number; vertSensitivity?: number } = {};
    try {
      saved = JSON.parse(localStorage.getItem(STORE_SETTINGS) ?? "{}");
    } catch {
      /* use defaults */
    }
    this.detector = new GestureDetector({
      mode: saved.mode ?? "tilt",
      sensitivity: saved.sensitivity ?? 1,
      vertSensitivity: saved.vertSensitivity ?? 1,
      position: false, // original: one lane per tilt (position control was tried and reverted by the owner)
    });
    this.cam = new CamWindow(parent, this.video);
    this.cam.setEnabled(false);
    this.cam.onRecentre = () => this.detector.recalibrate();
    this.wizard = new CalibrationWizard(parent, this.detector);
    this.wizard.onSettingsChange = () => localStorage.setItem(STORE_SETTINGS, JSON.stringify(this.detector.settings));
    this.wizard.onFinish = () => {
      this.calib = "done";
      this.setStatus("ready", "");
    };
    this.wizard.onSkip = () => {
      if (this.calib !== "done") this.calib = "skipped";
      this.setStatus("ready", "");
    };
    this.tracker.onDelegateChange = () => this.detector.softReset();
    this.tracker.onFrame = (f) => {
      const now = performance.now();
      if (!f.sample) {
        this.detector.lost();
        if (!this.lostSince) this.lostSince = now;
        this.foundSince = 0;
        const lost = now - this.lostSince > 500;
        this.cam.update(null, lost);
        this.wizard.onFrame(false, []);
        if (lost && this.faceVisible) {
          this.faceVisible = false;
          this.onFaceLost();
        }
        return;
      }
      this.lostSince = 0;
      if (!this.foundSince) this.foundSince = now;
      const fired = this.detector.update(f.sample);
      this.cam.update(f.landmarks, false);
      this.wizard.onFrame(true, fired);
      if (!this.faceVisible && now - this.foundSince > 600) {
        this.faceVisible = true;
        this.onFaceBack();
      }
      if (this.wizard.open) return;
      for (const g of fired) {
        this.moves++;
        this.cam.flash(g);
        if (g === "jump" || g === "slide" || !this.detector.settings.position) this.onGesture(g);
      }
      if (this.detector.lane !== this.lastLane) {
        this.lastLane = this.detector.lane;
        this.onLane(this.lastLane);
      }
    };
    addReportInfo(() => ({ head: {
      status: this.status,
      settings: this.detector.settings,
      runsOn: this.tracker.delegate,
      faceVisible: this.faceVisible,
      moves: this.moves,
      camWindow: this.cam.size,
      brightness: Math.round(this.cam.brightness),
    } }));
  }

  /** The lane the head is in right now. */
  get lane(): number {
    return this.detector.lane;
  }

  get active(): boolean {
    return this.status === "ready" || this.status === "calibrating";
  }

  setRects(normal: CamRect, small: CamRect): void {
    this.cam.setRects(normal, small);
  }

  private setStatus(s: HeadStatus, msg: string): void {
    this.status = s;
    this.message = msg;
    this.onStatus();
  }

  /** Turn the camera on, load the tracker, and calibrate the first time. */
  async start(): Promise<void> {
    if (this.status === "loading" || this.active) return;
    try {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
        throw Object.assign(new Error("Camera not available on this page address"), { name: "SecurityError" });
      this.setStatus("loading", "Loading face tracker…");
      if (!this.tracker.ready) await this.tracker.init();
      this.setStatus("loading", "Starting camera… allow access if your browser asks.");
      await this.tracker.startCamera(this.video);
    } catch (e) {
      const name = (e as { name?: string })?.name ?? "";
      this.camera = name === "NotAllowedError" || name === "SecurityError" ? "denied" : "failed";
      const msg = this.tracker.ready ? explainCameraError(e, "Play with your head") : "Head controls couldn't load. Check your internet connection and reload the page, or play with keys or swipes.";
      this.setStatus("error", msg);
      const expected = ["NotAllowedError", "SecurityError", "NotFoundError", "NotSupportedError", "OverconstrainedError", "NotReadableError", "AbortError"];
      if (this.tracker.ready && expected.includes(name)) console.warn(msg, name); // shown on the home screen, kept in the report log
      else reportError(e, msg);
      return;
    }
    localStorage.setItem(STORE_USE_HEAD, "1");
    this.camera = "allowed";
    this.cam.setEnabled(true);
    this.detector.recalibrate();
    if (!localStorage.getItem(STORE_CALIBRATED) && !this.params.has("skipcal")) {
      this.startSetup();
    } else this.setStatus("ready", "");
  }

  /** Open the setup guide (first time, or when the player asks for it). */
  startSetup(): void {
    if (this.calib !== "done") this.calib = "abandoned"; // until it's finished or skipped
    this.detector.recalibrate();
    this.setStatus("calibrating", "");
    this.wizard.start();
  }

  stop(): void {
    this.tracker.stopCamera();
    this.cam.setEnabled(false);
    this.wizard.close();
    this.faceVisible = false;
    localStorage.removeItem(STORE_USE_HEAD);
    this.setStatus("off", "");
  }
}
