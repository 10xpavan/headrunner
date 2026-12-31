// Draws the game and runs the title, play, pause and game-over screens.
// Stage 2 uses simple placeholder shapes; real pixel art arrives in stage 4.

import Phaser from "phaser";
import { World, Z_FAR, type Obj, type GameEvent } from "./world";
import { Tutorial, type InputSource } from "./tutorial";
import { makeLayout, project, type Layout } from "./layout";
import { Controls, type ControlEvent } from "./input";

type State = "title" | "playing" | "paused" | "dead";

const C = {
  space: 0x0b0d1f,
  star: 0xdfe6ff,
  road1: 0x2a3060,
  road2: 0x252a54,
  roadEdge: 0x161a3a,
  lane: 0x5ad1ff,
  rail: 0x3ee0ff,
  barrier: 0xff9f1c,
  barrierDark: 0x3a2200,
  beam: 0xff4d6d,
  beamLight: 0xffa3b4,
  post: 0x9aa3c7,
  wall: 0x7b84c0,
  wallTop: 0xaab2ea,
  wallDark: 0x4e5590,
  coin: 0xffd23f,
  coinEdge: 0xc98a00,
  shield: 0x3ee0ff,
  magnet: 0xc46bff,
  suit: 0xeef1ff,
  suitShade: 0xb9c0e6,
  pack: 0x8f98c4,
  hit: 0xff3355,
};

const STORE_BEST = "nodrunner.best";
const STORE_TUTORIAL = "nodrunner.tutorialDone";
const FONT = "ui-monospace, 'Cascadia Mono', 'DejaVu Sans Mono', Menlo, monospace";

interface Star {
  x: number;
  y: number;
  z: number;
}

interface Popup {
  text: Phaser.GameObjects.Text;
  life: number;
}

export class GameScene extends Phaser.Scene {
  state: State = "title";
  world!: World;
  tutorial: Tutorial | null = null;
  controls!: Controls;
  L!: Layout;
  best = 0;
  runs = 0;
  newBest = false;
  private deadAt = 0;
  private g!: Phaser.GameObjects.Graphics;
  private ui!: Phaser.GameObjects.Graphics;
  private stars: Star[] = [];
  private scoreText!: Phaser.GameObjects.Text;
  private coinText!: Phaser.GameObjects.Text;
  private bestText!: Phaser.GameObjects.Text;
  private powerText!: Phaser.GameObjects.Text;
  private promptText!: Phaser.GameObjects.Text;
  private titleText!: Phaser.GameObjects.Text;
  private subText!: Phaser.GameObjects.Text;
  private popups: Popup[] = [];
  private hitFlash = 0;
  private params = new URLSearchParams(location.search);
  private qpts = [0, 1, 2, 3].map(() => new Phaser.Math.Vector2());

  constructor() {
    super("game");
  }

  create(): void {
    this.best = Number(localStorage.getItem(STORE_BEST) ?? 0) || 0;
    this.g = this.add.graphics();
    this.ui = this.add.graphics();
    const base = { fontFamily: FONT, color: "#eef0ff", stroke: "#0b0d1f", strokeThickness: 4 };
    this.scoreText = this.add.text(0, 0, "", { ...base, fontSize: "28px", fontStyle: "bold" });
    this.coinText = this.add.text(0, 0, "", { ...base, fontSize: "20px", color: "#ffd23f" });
    this.bestText = this.add.text(0, 0, "", { ...base, fontSize: "15px", color: "#9aa0d0" });
    this.powerText = this.add.text(0, 0, "", { ...base, fontSize: "15px", color: "#3ee0ff" });
    this.promptText = this.add
      .text(0, 0, "", { ...base, fontSize: "20px", align: "center", fontStyle: "bold", color: "#ffd23f" })
      .setOrigin(0.5, 1);
    this.titleText = this.add
      .text(0, 0, "", { ...base, fontSize: "48px", fontStyle: "bold", align: "center", strokeThickness: 6 })
      .setOrigin(0.5);
    this.subText = this.add.text(0, 0, "", { ...base, fontSize: "18px", align: "center" }).setOrigin(0.5, 0);
    for (let i = 0; i < 6; i++) {
      const t = this.add
        .text(0, 0, "", { ...base, fontSize: "22px", fontStyle: "bold", color: "#7dffb0" })
        .setOrigin(0.5)
        .setVisible(false);
      this.popups.push({ text: t, life: 0 });
    }
    for (let i = 0; i < 160; i++) this.stars.push(this.newStar(true));

    this.controls = new Controls(this.game.canvas.parentElement ?? document.body);
    this.controls.on((e) => this.onControl(e));
    document.addEventListener("visibilitychange", () => document.hidden && this.pause());
    addEventListener("blur", () => this.pause());

    this.scale.on("resize", () => this.relayout());
    this.relayout();
    this.world = new World({ seed: 1, autoSpawn: false }); // scenery for the title screen
    this.showTitle();
  }

  // ---------- states

  private showTitle(): void {
    this.state = "title";
    this.titleText.setText("NOD RUNNER");
    this.refreshTitleSub();
  }

  private refreshTitleSub(): void {
    const touch = this.controls.lastSource === "touch";
    this.subText.setText(
      [
        "Run along the space station!",
        "",
        touch ? "Tap to start" : "Press any key or tap to start",
        "",
        touch ? "Swipe ← → to change lane, ↑ jump, ↓ slide" : "← → change lane   ↑ jump   ↓ slide",
      ].join("\n"),
    );
  }

  startRun(opts: { tutorial?: boolean; seed?: number } = {}): void {
    const seedParam = this.params.get("seed");
    const seed = opts.seed ?? (seedParam ? Number(seedParam) : Date.now());
    const tutParam = this.params.get("tutorial");
    const wantTutorial =
      opts.tutorial ?? (tutParam === "1" ? true : tutParam === "0" ? false : !localStorage.getItem(STORE_TUTORIAL));
    this.world = new World({ seed, autoSpawn: !wantTutorial, forgiving: wantTutorial });
    this.tutorial = wantTutorial ? new Tutorial(this.world) : null;
    this.state = "playing";
    this.newBest = false;
    this.hitFlash = 0;
    this.runs++;
    this.titleText.setText("");
    this.subText.setText("");
    for (const p of this.popups) p.text.setVisible(false);
    console.info(`Run ${this.runs} started (seed ${seed}${wantTutorial ? ", tutorial" : ""})`);
  }

  private gameOver(): void {
    this.state = "dead";
    this.deadAt = this.time.now;
    const score = this.world.score;
    if (score > this.best) {
      this.best = score;
      this.newBest = true;
      localStorage.setItem(STORE_BEST, String(score));
    }
    const touch = this.controls.lastSource === "touch";
    this.titleText.setText("GAME OVER");
    this.subText.setText(
      [
        `Score ${score}${this.newBest ? "   NEW BEST!" : ""}`,
        `Coins ${this.world.coins}   Near misses ${this.world.nearMisses}`,
        `Best ${this.best}`,
        "",
        touch ? "Tap or swipe to play again" : "Press any key to play again",
      ].join("\n"),
    );
  }

  pause(): void {
    if (this.state !== "playing") return;
    this.state = "paused";
    this.titleText.setText("PAUSED");
    this.subText.setText(this.controls.lastSource === "touch" ? "Tap to continue" : "Press any key or tap to continue");
  }

  private resume(): void {
    this.state = "playing";
    this.titleText.setText("");
    this.subText.setText("");
  }

  private onControl(e: ControlEvent): void {
    switch (this.state) {
      case "title":
        this.startRun();
        return;
      case "paused":
        this.resume();
        return;
      case "dead":
        // A short pause so a move made just as you crash doesn't skip the score.
        if (this.time.now - this.deadAt > 450) this.startRun({ tutorial: false });
        return;
      case "playing":
        if (e.action !== "tap") this.world.act(e.action);
        return;
    }
  }

  // ---------- frame

  override update(_time: number, deltaMs: number): void {
    const dt = Math.min(deltaMs / 1000, 0.1);
    if (this.state === "playing") {
      this.world.update(dt);
      this.tutorial?.update(dt);
      if (this.tutorial?.finished) {
        localStorage.setItem(STORE_TUTORIAL, "1");
        this.tutorial = null;
      }
      for (const e of this.world.events) this.onEvent(e);
      this.world.events.length = 0;
      if (!this.world.alive) this.gameOver();
    } else if (this.state === "title") {
      // Gentle scenery scroll behind the title.
      this.world.distance += dt * 6;
    }
    this.hitFlash = Math.max(0, this.hitFlash - dt * 2.5);
    this.draw(dt);
  }

  private onEvent(e: GameEvent): void {
    const L = this.L;
    switch (e.type) {
      case "nearMiss":
        this.popup(`Near miss +${e.points}`, L.cx, L.horizonY + (L.groundY - L.horizonY) * 0.45, "#7dffb0");
        break;
      case "powerup":
        this.popup(e.kind === "shield" ? "Shield!" : "Magnet!", L.cx, L.horizonY + (L.groundY - L.horizonY) * 0.35, e.kind === "shield" ? "#3ee0ff" : "#d9a3ff");
        break;
      case "shieldUsed":
        this.popup("Shield saved you!", L.cx, L.horizonY + (L.groundY - L.horizonY) * 0.35, "#3ee0ff");
        break;
      case "hit":
        this.hitFlash = 1;
        break;
    }
  }

  private popup(text: string, x: number, y: number, color: string): void {
    const p = this.popups.find((p) => p.life <= 0) ?? this.popups[0]!;
    p.text.setText(text).setColor(color).setPosition(x, y).setVisible(true).setAlpha(1);
    p.text.setFontSize(Math.round(Math.max(18, Math.min(this.L.W, this.L.H) * 0.035)));
    p.life = 1.1;
  }

  // ---------- layout

  private relayout(): void {
    const W = this.scale.width;
    const H = this.scale.height;
    this.L = makeLayout(W, H);
    const L = this.L;
    const k = Math.max(0.75, Math.min(1.6, Math.min(W, H) / 600));
    this.scoreText.setPosition(L.hud.x, L.hud.y).setFontSize(Math.round(28 * k));
    this.coinText.setPosition(L.hud.x, L.hud.y + 34 * k).setFontSize(Math.round(20 * k));
    this.bestText.setPosition(L.hud.x, L.hud.y + 60 * k).setFontSize(Math.round(15 * k));
    this.powerText.setPosition(L.hud.x, L.hud.y + 80 * k).setFontSize(Math.round(15 * k));
    this.promptText
      .setPosition(L.prompt.x, L.prompt.y)
      .setFontSize(Math.round(20 * k))
      .setWordWrapWidth(L.prompt.maxW);
    this.titleText.setPosition(L.cx, H * 0.4).setFontSize(Math.round(48 * k));
    this.subText
      .setPosition(L.cx, H * 0.4 + 40 * k)
      .setFontSize(Math.round(18 * k))
      .setWordWrapWidth(L.W * 0.9);
  }

  // ---------- drawing

  private newStar(anywhere: boolean): Star {
    return { x: (Math.random() - 0.5) * 60, y: (Math.random() - 0.3) * 40, z: anywhere ? Math.random() * 80 + 2 : 80 };
  }

  private draw(dt: number): void {
    const g = this.g;
    const L = this.L;
    const w = this.world;
    g.clear();
    g.fillStyle(C.space, 1).fillRect(0, 0, L.W, L.H);

    // Starfield flying past, from the vanishing point outwards.
    const starSpeed = this.state === "playing" ? w.speed : 5;
    const vy = L.horizonY * 0.95;
    const f = Math.min(L.W, L.H) * 0.9;
    for (const s of this.stars) {
      s.z -= starSpeed * dt * 0.6;
      if (s.z < 1) Object.assign(s, this.newStar(false));
      const sx = L.cx + (s.x / s.z) * f;
      const sy = vy - (s.y / s.z) * f;
      if (sx < 0 || sx > L.W || sy < 0 || sy > L.H) {
        if (s.z < 70) Object.assign(s, this.newStar(false));
        continue;
      }
      const size = Math.max(1, Math.round(3 - s.z / 30));
      g.fillStyle(C.star, Math.min(1, 1.4 - s.z / 80)).fillRect(Math.round(sx), Math.round(sy), size, size);
    }

    this.drawRoad();

    // Far to near; the player is drawn between things ahead and things already passed.
    const objs = w.objs.filter((o) => !o.gone).sort((a, b) => b.z - a.z);
    for (const o of objs) if (o.z > 0) this.drawObj(o);
    if (this.state !== "title") this.drawPlayer();
    for (const o of objs) if (o.z <= 0) this.drawObj(o);

    if (this.hitFlash > 0) g.fillStyle(C.hit, this.hitFlash * 0.25).fillRect(0, 0, L.W, L.H);

    // Popups float up and fade.
    for (const p of this.popups) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.text.y -= dt * 40;
      p.text.setAlpha(Math.min(1, p.life * 2));
      if (p.life <= 0) p.text.setVisible(false);
    }

    this.drawHud();
  }

  private quad(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: number, alpha = 1): void {
    // A flat quad on the ground (y0 = y1) or a vertical face (z0 = z1).
    const L = this.L;
    const a = project(L, x0, y0, z0);
    const b = project(L, x1, y0, z0);
    const c = project(L, x1, y1, z1);
    const d = project(L, x0, y1, z1);
    this.g.fillStyle(color, alpha);
    const q = this.qpts;
    q[0]!.set(a.sx, a.sy);
    q[1]!.set(b.sx, b.sy);
    q[2]!.set(c.sx, c.sy);
    q[3]!.set(d.sx, d.sy);
    this.g.fillPoints(q, true);
  }

  private drawRoad(): void {
    const w = this.world;
    const seg = 2;
    const off = w.distance % (seg * 2);
    // Edge shadow under the platform.
    this.quad(-1.75, 1.75, 0, 0, -2, Z_FAR, C.roadEdge);
    for (let z = -2 - off; z < Z_FAR; z += seg) {
      const z0 = Math.max(-2, z);
      const z1 = Math.min(Z_FAR, z + seg);
      if (z1 <= z0) continue;
      const odd = Math.round((z + off) / seg) % 2 === 0;
      this.quad(-1.55, 1.55, 0, 0, z0, z1, odd ? C.road1 : C.road2);
      // Lane dividers, dashed.
      if (odd) for (const x of [-0.5, 0.5]) this.quad(x - 0.025, x + 0.025, 0, 0, z0, z1, C.lane, 0.55);
    }
    // Glowing side rails with posts.
    const L = this.L;
    for (const x of [-1.6, 1.6]) {
      const a = project(L, x, 0.3, -2);
      const b = project(L, x, 0.3, Z_FAR);
      this.g.lineStyle(Math.max(1, 3 * a.s), C.rail, 0.8).lineBetween(a.sx, a.sy, b.sx, b.sy);
      for (let z = -2 - (w.distance % 4); z < Z_FAR; z += 4) {
        if (z < -2) continue;
        this.quad(x - 0.04, x + 0.04, 0, 0.3, z, z, C.post, Math.min(1, (Z_FAR - z) / 8));
      }
    }
  }

  private drawObj(o: Obj): void {
    const L = this.L;
    const t = this.time.now / 1000;
    const x = o.x ?? o.lane;
    const fade = Math.max(0, Math.min(1, (Z_FAR - o.z) / 8));
    const g = this.g;
    switch (o.kind) {
      case "barrier":
        this.quad(x - 0.42, x + 0.42, 0.45, 0.45, o.z, o.z + 0.3, C.barrier, fade); // top
        this.quad(x - 0.42, x + 0.42, 0, 0.45, o.z, o.z, C.barrier, fade);
        this.quad(x - 0.42, x + 0.42, 0.12, 0.2, o.z, o.z, C.barrierDark, fade);
        this.quad(x - 0.42, x + 0.42, 0.28, 0.36, o.z, o.z, C.barrierDark, fade);
        break;
      case "beam":
        this.quad(x - 0.47, x - 0.41, 0, 1.3, o.z, o.z, C.post, fade);
        this.quad(x + 0.41, x + 0.47, 0, 1.3, o.z, o.z, C.post, fade);
        this.quad(x - 0.47, x + 0.47, 0.8, 1.25, o.z, o.z, C.beam, fade);
        this.quad(x - 0.47, x + 0.47, 1.15, 1.25, o.z, o.z, C.beamLight, fade);
        break;
      case "wall":
        this.quad(x - 0.46, x + 0.46, 1.6, 1.6, o.z, o.z + 0.6, C.wallTop, fade);
        this.quad(x - 0.46, x + 0.46, 0, 1.6, o.z, o.z, C.wall, fade);
        this.quad(x - 0.46, x + 0.46, 0, 0.12, o.z, o.z, C.wallDark, fade);
        this.quad(x - 0.3, x + 0.3, 0.6, 1.1, o.z, o.z, C.wallDark, fade);
        break;
      case "coin": {
        const p = project(L, x, o.y, o.z);
        const r = 0.17 * L.lanePx * p.s;
        const spin = Math.abs(Math.cos(t * 4 + o.id * 0.7));
        g.fillStyle(C.coinEdge, fade).fillEllipse(p.sx, p.sy, r * 2 * Math.max(0.2, spin), r * 2);
        g.fillStyle(C.coin, fade).fillEllipse(p.sx, p.sy, r * 1.5 * Math.max(0.15, spin), r * 1.5);
        break;
      }
      case "shield":
      case "magnet": {
        const p = project(L, x, 0.55 + Math.sin(t * 3) * 0.08, o.z);
        const r = 0.22 * L.lanePx * p.s;
        const col = o.kind === "shield" ? C.shield : C.magnet;
        g.fillStyle(col, 0.3 * fade).fillCircle(p.sx, p.sy, r * 1.5);
        g.fillStyle(col, fade).fillCircle(p.sx, p.sy, r);
        g.fillStyle(0xffffff, fade);
        if (o.kind === "shield") g.fillCircle(p.sx, p.sy, r * 0.45);
        else {
          // A little U for the magnet.
          g.fillRect(p.sx - r * 0.5, p.sy - r * 0.45, r * 0.25, r * 0.8);
          g.fillRect(p.sx + r * 0.25, p.sy - r * 0.45, r * 0.25, r * 0.8);
          g.fillRect(p.sx - r * 0.5, p.sy + r * 0.2, r, r * 0.25);
        }
        break;
      }
    }
  }

  private drawPlayer(): void {
    const L = this.L;
    const w = this.world;
    const g = this.g;
    const h = w.jumpHeight;
    const ground = project(L, w.laneX, 0, 0);
    const p = project(L, w.laneX, h, 0);
    const u = L.lanePx * p.s;
    const t = this.time.now / 1000;
    const alpha = w.invulnerableLeft > 0 ? 0.55 : 1;

    // Shadow shrinks as you go up.
    const sh = 1 - Math.min(0.6, h / 2);
    g.fillStyle(0x000000, 0.35).fillEllipse(ground.sx, ground.sy, u * 0.55 * sh, u * 0.13 * sh);

    const x = p.sx;
    const feet = p.sy;
    if (w.sliding) {
      // Low and stretched.
      g.fillStyle(C.suitShade, alpha).fillRect(x - u * 0.28, feet - u * 0.18, u * 0.56, u * 0.18);
      g.fillStyle(C.pack, alpha).fillRect(x - u * 0.16, feet - u * 0.34, u * 0.32, u * 0.18);
      g.fillStyle(C.suit, alpha).fillCircle(x, feet - u * 0.42, u * 0.16);
    } else {
      const running = h === 0 && this.state === "playing";
      const swing = running ? Math.sin(t * 16) * u * 0.07 : 0;
      const legH = h > 0 ? u * 0.22 : u * 0.32;
      // Legs
      g.fillStyle(C.suitShade, alpha);
      g.fillRect(x - u * 0.17, feet - legH + swing, u * 0.13, legH - swing);
      g.fillRect(x + u * 0.04, feet - legH - swing, u * 0.13, legH + swing);
      // Body
      const bodyTop = feet - legH - u * 0.42;
      g.fillStyle(C.suit, alpha).fillRect(x - u * 0.23, bodyTop, u * 0.46, u * 0.44);
      // Arms
      g.fillStyle(C.suitShade, alpha);
      g.fillRect(x - u * 0.33, bodyTop + u * 0.05 - swing, u * 0.1, u * 0.3);
      g.fillRect(x + u * 0.23, bodyTop + u * 0.05 + swing, u * 0.1, u * 0.3);
      // Backpack
      g.fillStyle(C.pack, alpha).fillRect(x - u * 0.16, bodyTop + u * 0.06, u * 0.32, u * 0.3);
      g.fillStyle(0x5ad1ff, alpha).fillRect(x - u * 0.1, bodyTop + u * 0.12, u * 0.2, u * 0.05);
      // Helmet (seen from behind)
      g.fillStyle(C.suit, alpha).fillCircle(x, bodyTop - u * 0.12, u * 0.2);
      g.fillStyle(C.suitShade, alpha).fillRect(x - u * 0.2, bodyTop - u * 0.04, u * 0.4, u * 0.05);
    }
    if (w.shield) {
      g.lineStyle(Math.max(2, u * 0.03), C.shield, 0.7).strokeCircle(x, feet - u * 0.5, u * 0.62);
      g.fillStyle(C.shield, 0.08).fillCircle(x, feet - u * 0.5, u * 0.62);
    }
    if (w.magnetLeft > 0) g.lineStyle(Math.max(2, u * 0.025), C.magnet, 0.6).strokeCircle(x, feet - u * 0.5, u * 0.72);
  }

  private drawHud(): void {
    const w = this.world;
    const ui = this.ui;
    ui.clear();
    const playing = this.state !== "title";
    this.scoreText.setText(playing ? String(w.score) : "");
    this.coinText.setText(playing ? `● ${w.coins}` : "");
    this.bestText.setText(this.best > 0 ? `BEST ${this.best}` : "");
    const powers: string[] = [];
    if (playing && w.shield) powers.push("SHIELD");
    if (playing && w.magnetLeft > 0) powers.push(`MAGNET ${Math.ceil(w.magnetLeft)}`);
    this.powerText.setText(powers.join("  "));

    const prompt = this.state === "playing" && this.tutorial ? this.tutorial.text(this.controls.lastSource as InputSource) : "";
    this.promptText.setText(prompt);
    if (prompt) {
      const b = this.promptText.getBounds();
      ui.fillStyle(0x0b0d1f, 0.75).fillRoundedRect(b.x - 12, b.y - 8, b.width + 24, b.height + 16, 10);
    }
    if (this.state !== "playing" && this.titleText.text) {
      // Darken behind title, pause and game over text so it reads clearly.
      const a = this.titleText.getBounds();
      const s = this.subText.getBounds();
      const x0 = Math.min(a.x, s.x) - 24;
      const x1 = Math.max(a.right, s.right) + 24;
      ui.fillStyle(0x0b0d1f, 0.72).fillRoundedRect(x0, a.y - 16, x1 - x0, s.bottom - a.y + 32, 14);
    }
  }
}
