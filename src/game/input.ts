// Keyboard and touch controls. Head controls plug into the same `emit` in stage 3.

import type { Action } from "./world";
import type { InputSource } from "./tutorial";

export type ControlEvent = { action: Action; source: InputSource } | { action: "tap"; source: InputSource };

const KEYS: Record<string, Action> = {
  ArrowLeft: "left",
  KeyA: "left",
  ArrowRight: "right",
  KeyD: "right",
  ArrowUp: "jump",
  KeyW: "jump",
  Space: "jump",
  ArrowDown: "slide",
  KeyS: "slide",
};

export class Controls {
  lastSource: InputSource;
  private listeners: ((e: ControlEvent) => void)[] = [];
  private start: { x: number; y: number; id: number; fired: boolean; t: number } | null = null;

  constructor(private el: HTMLElement) {
    this.lastSource = matchMedia("(pointer: coarse)").matches ? "touch" : "keyboard";
    addEventListener("keydown", this.onKey, { passive: false });
    el.addEventListener("pointerdown", this.onDown);
    el.addEventListener("pointermove", this.onMove);
    el.addEventListener("pointerup", this.onUp);
    el.addEventListener("pointercancel", () => (this.start = null));
    // Stop the page scrolling or zooming while swiping on the game.
    el.style.touchAction = "none";
  }

  on(fn: (e: ControlEvent) => void): void {
    this.listeners.push(fn);
  }

  emit(e: ControlEvent): void {
    if (e.source !== this.lastSource) this.lastSource = e.source;
    for (const fn of this.listeners) fn(e);
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const a = KEYS[e.code];
    if (a) {
      e.preventDefault();
      this.emit({ action: a, source: "keyboard" });
    } else if (e.code === "Enter") {
      this.emit({ action: "tap", source: "keyboard" });
    }
  };

  private swipeMin(): number {
    return Math.max(24, Math.min(innerWidth, innerHeight) * 0.05);
  }

  private onDown = (e: PointerEvent) => {
    if (e.target instanceof HTMLElement && e.target.closest("button")) return;
    this.start = { x: e.clientX, y: e.clientY, id: e.pointerId, fired: false, t: performance.now() };
  };

  // Fire as soon as the finger has moved far enough, not on release: feels quicker.
  private onMove = (e: PointerEvent) => {
    const s = this.start;
    if (!s || s.id !== e.pointerId || s.fired) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < this.swipeMin()) return;
    s.fired = true;
    const src: InputSource = e.pointerType === "mouse" ? "keyboard" : "touch";
    if (Math.abs(dx) > Math.abs(dy)) this.emit({ action: dx < 0 ? "left" : "right", source: src });
    else this.emit({ action: dy < 0 ? "jump" : "slide", source: src });
  };

  private onUp = (e: PointerEvent) => {
    const s = this.start;
    this.start = null;
    if (!s || s.id !== e.pointerId || s.fired) return;
    if (performance.now() - s.t < 500) this.emit({ action: "tap", source: e.pointerType === "mouse" ? "keyboard" : "touch" });
  };
}
