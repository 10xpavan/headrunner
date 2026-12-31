// Online features on the game side: leaderboard screen, nickname, score submission, daily challenge link,
// and sharing (score card picture + "beat my score" link). Talks to functions/api/scores.ts.
// If the server can't be reached (offline, or the local dev server), everything else keeps working.

import { checkName, dayKey, type RunReport } from "../game/online";

const STORE_NAME = "nodrunner.nickname";
type Board = "week" | "all" | "day";

interface Row {
  name: string;
  score: number;
  distance: number;
}

export interface SubmitResult {
  ok: boolean;
  why?: string;
  ranks?: Partial<Record<Board, number>>;
}

async function api<T>(path: string, init?: RequestInit, ms = 6000): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}api/${path}`, { ...init, signal: ctl.signal });
    const type = r.headers.get("content-type") ?? "";
    if (!type.includes("application/json")) throw new Error("The leaderboard isn't available here.");
    return (await r.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export class Online {
  nickname = localStorage.getItem(STORE_NAME) ?? "";
  open = false;
  private el: HTMLDivElement | null = null;
  onClose: () => void = () => {};

  setNickname(raw: string): string | null {
    const r = checkName(raw);
    if ("why" in r) return r.why;
    this.nickname = r.name;
    localStorage.setItem(STORE_NAME, r.name);
    return null;
  }

  async submit(run: RunReport): Promise<SubmitResult> {
    if (!this.nickname) return { ok: false, why: "no-name" };
    try {
      return await api<SubmitResult>("scores", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...run, name: this.nickname }),
      });
    } catch (e) {
      return { ok: false, why: (e as Error).name === "AbortError" ? "The leaderboard didn't answer." : (e as Error).message };
    }
  }

  async top(board: Board): Promise<Row[]> {
    const r = await api<{ scores: Row[] }>(`scores?board=${board}${board === "day" ? `&day=${dayKey()}` : ""}`);
    return r.scores;
  }

  // ---- leaderboard screen

  show(board: Board = "week"): void {
    this.open = true;
    if (!this.el) {
      this.el = document.createElement("div");
      this.el.id = "boards";
      for (const ev of ["pointerdown", "pointerup", "click", "keydown"]) this.el.addEventListener(ev, (e) => e.stopPropagation());
      document.body.appendChild(this.el);
    }
    this.el.hidden = false;
    void this.render(board);
  }

  hide(): void {
    if (!this.open) return;
    this.open = false;
    if (this.el) this.el.hidden = true;
    this.onClose();
  }

  private async render(board: Board, note = ""): Promise<void> {
    const el = this.el!;
    const tab = (b: Board, label: string) => `<button data-b="${b}" class="${b === board ? "on" : ""}">${label}</button>`;
    el.innerHTML = `<div class="top"><h2>LEADERBOARD</h2><button class="close">✕ Close</button></div>
      <form class="nick"><label>Your nickname</label><input maxlength="16" placeholder="e.g. NeonFox" value="${esc(this.nickname)}">
        <button type="submit">Save</button><small>${esc(note)}</small></form>
      <div class="tabs">${tab("week", "This week")}${tab("all", "All time")}${tab("day", "Today's challenge")}</div>
      <ol class="rows"><li class="msg">Loading…</li></ol>
      <p class="fine">Only your nickname and scores are shared. Your camera never leaves your device.</p>`;
    el.querySelector(".close")!.addEventListener("click", () => this.hide());
    el.querySelectorAll<HTMLButtonElement>("[data-b]").forEach((b) => b.addEventListener("click", () => void this.render(b.dataset.b as Board)));
    const form = el.querySelector("form")!;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const why = this.setNickname((form.querySelector("input") as HTMLInputElement).value);
      void this.render(board, why ?? "Saved! Your next runs go on the board.");
    });
    const list = el.querySelector(".rows")!;
    try {
      const rows = await this.top(board);
      if (!this.open) return;
      list.innerHTML = rows.length
        ? rows
            .map(
              (r, i) =>
                `<li class="${r.name === this.nickname ? "me" : ""}"><b>${i + 1}</b><span>${esc(r.name)}</span><em>${r.score.toLocaleString()}</em><small>${r.distance} m</small></li>`,
            )
            .join("")
        : `<li class="msg">No scores yet${board === "day" ? " today" : ""}. Be the first!</li>`;
    } catch (e) {
      list.innerHTML = `<li class="msg">The leaderboard isn't reachable right now. Your scores are still saved on this device.</li>`;
      console.info("Leaderboard:", (e as Error).message);
    }
  }

  // ---- sharing

  /** The "beat my score" link. */
  link(score: number, daily?: string, seed?: number, ghost?: string): string {
    const u = new URL(location.origin + import.meta.env.BASE_URL);
    u.searchParams.set("beat", String(score));
    if (this.nickname) u.searchParams.set("by", this.nickname);
    if (daily) u.searchParams.set("daily", daily);
    else if (seed !== undefined) u.searchParams.set("gs", String(seed));
    // The run's moves, so the friend can race your ghost on the same course.
    if (ghost) u.searchParams.set("g", ghost);
    return u.toString();
  }

  /** Draw a score card picture (portrait, good for stories and chats). */
  async card(run: { score: number; distance: number; bestCombo: number; daily?: string }): Promise<Blob> {
    const W = 1080, H = 1350;
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const g = c.getContext("2d")!;
    try {
      await document.fonts.load("900 120px Orbitron");
    } catch {
      /* the fallback font is fine */
    }
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#14062e");
    bg.addColorStop(0.55, "#2a0b5c");
    bg.addColorStop(1, "#ff3fa4");
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    // Neon grid floor.
    g.strokeStyle = "#29c8ff66";
    g.lineWidth = 3;
    const hy = H * 0.68;
    for (let i = -10; i <= 10; i++) {
      g.beginPath();
      g.moveTo(W / 2 + i * 30, hy);
      g.lineTo(W / 2 + i * 260, H);
      g.stroke();
    }
    for (let k = 0; k < 9; k++) {
      const y = hy + (H - hy) * Math.pow(k / 8, 1.8);
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(W, y);
      g.stroke();
    }
    const text = (s: string, y: number, size: number, color: string, weight = 900, glow = color) => {
      g.font = `${weight} ${size}px Orbitron, system-ui, sans-serif`;
      g.textAlign = "center";
      g.shadowColor = glow;
      g.shadowBlur = size * 0.35;
      g.fillStyle = color;
      g.fillText(s, W / 2, y);
      g.shadowBlur = 0;
    };
    text("NOD RUNNER", 170, 96, "#ffffff", 900, "#ff4fd8");
    text("played with head movements", 235, 34, "#cfe8ff", 700, "#000");
    if (run.daily) text(`DAILY CHALLENGE · ${run.daily}`, 330, 38, "#ffe066", 700);
    text(run.score.toLocaleString(), 520, 210, "#6ff7ff", 900, "#29c8ff");
    text("POINTS", 590, 44, "#ffffff", 700, "#000");
    text(`${Math.floor(run.distance).toLocaleString()} m  ·  best combo ${run.bestCombo}`, 680, 44, "#ffffff", 700, "#000");
    if (this.nickname) text(`by ${this.nickname}`, 770, 52, "#ffe066", 700);
    text("Can you beat me?", 1120, 70, "#ffffff", 900, "#ff4fd8");
    text(location.host, 1210, 40, "#ffffff", 700, "#000");
    return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("no image"))), "image/png"));
  }

  /** Share the card and link (phone share sheet), or download the card and copy the link. Returns what happened. */
  async share(run: { score: number; distance: number; bestCombo: number; daily?: string; seed?: number; ghost?: string }): Promise<string> {
    const url = this.link(run.score, run.daily, run.seed, run.ghost);
    const msg = `I scored ${run.score.toLocaleString()} in Nod Runner, steering with my head! Can you beat me?`;
    const blob = await this.card(run);
    const file = new File([blob], "nod-runner-score.png", { type: "image/png" });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    try {
      if (nav.share && nav.canShare?.({ files: [file] })) {
        await nav.share({ files: [file], text: `${msg} ${url}`, title: "Nod Runner" });
        return "Shared!";
      }
      if (nav.share) {
        await nav.share({ text: msg, url, title: "Nod Runner" });
        return "Shared!";
      }
    } catch (e) {
      if ((e as Error).name === "AbortError") return "";
    }
    // Computer: download the picture and copy the link.
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "nod-runner-score.png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    try {
      await navigator.clipboard.writeText(`${msg} ${url}`);
      return "Score card saved and link copied. Paste it anywhere!";
    } catch {
      return "Score card saved.";
    }
  }
}
