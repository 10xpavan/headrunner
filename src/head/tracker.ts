// Runs the webcam through MediaPipe Face Landmarker, entirely on this device.
// Video never leaves the browser.

import { FaceLandmarker, FilesetResolver, type NormalizedLandmark } from "@mediapipe/tasks-vision";
import type { FaceSample } from "./gestures";
import { reportError } from "../ui/errors";

const WASM_PATH = `${import.meta.env.BASE_URL}mediapipe`;
const MODEL_PATH = `${import.meta.env.BASE_URL}models/face_landmarker.task`;

// Landmark numbers in MediaPipe's face mesh.
const NOSE_TIP = 1;
const EYE_OUTER_1 = 33;
const EYE_OUTER_2 = 263;

export interface FrameInfo {
  sample: FaceSample | null; // null when no face
  landmarks: NormalizedLandmark[] | null; // raw (not mirrored)
  inferenceMs: number;
}

/** Browsers built into apps (Instagram, Facebook, Snapchat, TikTok, LinkedIn, Line, Android web views) usually
 *  can't use the camera, or never ask. */
export function inAppBrowser(ua: string): boolean {
  return /Instagram|FBAN|FBAV|FB_IAB|FBIOS|Snapchat|musical_ly|TikTok|Bytedance|LinkedInApp|\bLine\/|; wv\)/i.test(ua);
}

export function inAppMessage(phone = true): string {
  return `Head controls can't use the camera inside this app. Open the link in ${phone ? "Chrome or Safari (tap ⋮ or ··· → Open in browser)" : "your normal browser"} to play with your head, or just play with ${phone ? "swipes" : "the arrow keys"}.`;
}

/** A plain-English explanation for camera errors. `retry` names the button to press again. */
export function explainCameraError(e: unknown, retry = "Start camera", phone = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches): string {
  const name = (e as { name?: string })?.name ?? "";
  const again = `then press ${retry} again.`;
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return phone
        ? `The camera is off. To use your head: tap the icon left of the web address, then Permissions (or Site settings) → Camera → Allow, ${again} Or just play with swipes.`
        : `The camera is off. To use your head: click the camera icon (or padlock) in the address bar, choose Allow, ${again} Or just play with the arrow keys.`;
    case "NotFoundError":
    case "NotSupportedError":
    case "OverconstrainedError":
      return `No camera was found. Switch on or plug in a camera, ${again} You can also play with ${phone ? "swipes" : "the arrow keys"}.`;
    case "NotReadableError":
    case "AbortError":
      return `The camera is busy in another app or tab (like a video call). Close it, ${again}`;
    default:
      return `The camera couldn't start. Check no other app is using it, ${again}`;
  }
}

export class HeadTracker {
  private landmarker: FaceLandmarker | null = null;
  private video: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private running = false;
  private lastVideoTime = -1;
  private lastErrorKey = "";
  private fileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>> | null = null;
  private speedSamples: number[] = [];
  private speedChecked = false;
  private switching = false;
  private lastTimestamp = 0;
  delegate: "GPU" | "CPU" | "none" = "none";
  onFrame: (f: FrameInfo) => void = () => {};
  /** Called after switching from graphics card to processor. Positions shift slightly: clear moves in progress. */
  onDelegateChange: () => void = () => {};

  get ready(): boolean {
    return this.landmarker !== null;
  }

  private initP: Promise<void> | null = null;

  /** Downloads and starts the face model (once, even if asked twice). Tries the graphics card first, then the processor. */
  init(): Promise<void> {
    this.initP ??= this.doInit().catch((e) => {
      this.initP = null; // allow another try
      throw e;
    });
    return this.initP;
  }

  /** Fetch the tracker files into the browser's cache in the background (no work on the page), so starting later is quick. */
  static prefetch(): void {
    for (const url of [`${WASM_PATH}/vision_wasm_internal.wasm`, `${WASM_PATH}/vision_wasm_internal.js`, MODEL_PATH])
      void fetch(url, { priority: "low" } as RequestInit).then((r) => r.arrayBuffer()).catch(() => {});
  }

  private async doInit(): Promise<void> {
    if (this.landmarker) return;
    const fileset = await FilesetResolver.forVisionTasks(WASM_PATH);
    this.fileset = fileset;
    const make = (delegate: "GPU" | "CPU") => this.make(delegate);
    const forceCpu = new URLSearchParams(location.search).get("device") === "cpu";
    try {
      if (forceCpu) throw new Error("processor-only mode requested with ?device=cpu");
      this.landmarker = await make("GPU");
      this.delegate = "GPU";
    } catch (e) {
      console.warn("GPU face tracking unavailable, using CPU", e);
      this.landmarker = await make("CPU");
      this.delegate = "CPU";
    }
  }

  private make(delegate: "GPU" | "CPU"): Promise<FaceLandmarker> {
    return FaceLandmarker.createFromOptions(this.fileset!, {
        baseOptions: { modelAssetPath: MODEL_PATH, delegate },
        runningMode: "VIDEO",
        numFaces: 1,
        minFaceDetectionConfidence: 0.5,
        minFacePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
        outputFaceBlendshapes: false,
        outputFacialTransformationMatrixes: false,
      });
  }

  /** Some computers have a slow or emulated graphics card. If face detection is slow on it, try the processor. */
  private checkSpeed(ms: number): void {
    if (this.delegate !== "GPU" || this.speedChecked) return;
    this.speedSamples.push(ms);
    if (this.speedSamples.length < 30) return;
    this.speedChecked = true;
    const sorted = [...this.speedSamples].sort((a, b) => a - b);
    const median = sorted[15]!;
    if (median < 40) return;
    console.info(`Graphics card detection is slow (${median.toFixed(0)} ms), switching to processor`);
    this.switching = true;
    this.make("CPU")
      .then((cpu) => {
        this.landmarker?.close();
        this.landmarker = cpu;
        this.delegate = "CPU";
        this.lastTimestamp = 0;
        this.onDelegateChange();
      })
      .catch((e) => console.warn("Could not switch to processor", e))
      .finally(() => (this.switching = false));
  }

  async startCamera(video: HTMLVideoElement): Promise<void> {
    await this.openCamera(video);
    this.beginTracking();
  }

  /** Ask for the camera and start the video (no tracking yet), so the permission question comes straight away. */
  async openCamera(video: HTMLVideoElement): Promise<void> {
    this.stopCamera();
    this.video = video;
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
    });
    video.srcObject = this.stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
  }

  /** Start tracking faces in the open camera (after init). */
  beginTracking(): void {
    this.running = true;
    this.lastVideoTime = -1;
    this.scheduleNext();
  }

  stopCamera(): void {
    this.running = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.video) this.video.srcObject = null;
  }

  get cameraOn(): boolean {
    return this.running;
  }

  get cameraLabel(): string {
    return this.stream?.getVideoTracks()[0]?.label ?? "";
  }

  private scheduleNext(): void {
    if (!this.running || !this.video) return;
    const v = this.video as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
    };
    // Run as soon as each new camera frame arrives, for the lowest delay.
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(() => this.tick());
    else requestAnimationFrame(() => this.tick());
  }

  private tick(): void {
    try {
      const v = this.video;
      if (!this.running || !v || !this.landmarker || this.switching) return;
      if (v.readyState >= 2 && v.currentTime !== this.lastVideoTime) {
        this.lastVideoTime = v.currentTime;
        // MediaPipe needs timestamps that always go up.
        const now = Math.max(performance.now(), this.lastTimestamp + 1);
        this.lastTimestamp = now;
        const res = this.landmarker.detectForVideo(v, now);
        const inferenceMs = performance.now() - now;
        this.checkSpeed(inferenceMs);
        const lm = res.faceLandmarks[0] ?? null;
        let sample: FaceSample | null = null;
        if (lm) {
          const n = lm[NOSE_TIP]!;
          const a = lm[EYE_OUTER_1]!;
          const b = lm[EYE_OUTER_2]!;
          // Mirror x so "left" means the player's left, like looking in a mirror.
          // Scale y by the frame's shape so angles and distances are true (x and y in the same units).
          const r = v.videoWidth > 0 ? v.videoHeight / v.videoWidth : 0.75;
          sample = {
            t: now,
            noseX: 1 - n.x,
            noseY: n.y * r,
            eyeAX: 1 - a.x,
            eyeAY: a.y * r,
            eyeBX: 1 - b.x,
            eyeBY: b.y * r,
          };
        }
        this.onFrame({ sample, landmarks: lm, inferenceMs });
      }
    } catch (e) {
      // Report each distinct problem once instead of 30 times a second.
      const key = String(e);
      if (key !== this.lastErrorKey) {
        this.lastErrorKey = key;
        reportError(e, "Face tracking hit a problem on a video frame.");
      }
    } finally {
      this.scheduleNext();
    }
  }
}
