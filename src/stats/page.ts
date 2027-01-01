// The owner's private stats page: asks for the password, then shows the anonymous player stats as simple charts,
// each with a plain-English explanation. Signing in here also leaves this device out of the stats.
import { installErrorReporter } from "../ui/errors";
installErrorReporter();

import { confidence, margin, pct, type Count, type Summary } from "../game/stats";
import { STORE_NO_STATS } from "../game3d/stats";

const PW = "nodrunner.statspw"; // kept for this browser tab only (sessionStorage)
const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const form = $<HTMLFormElement>("#login");
const out = $<HTMLDivElement>("#out");
const why = $<HTMLParagraphElement>("#why");
const tip = $<HTMLDivElement>("#tip");
let days: "7" | "30" | "all" = "30";

form.addEventListener("submit", (e) => {
  e.preventDefault();
  void load($<HTMLInputElement>("#pw").value);
});
const saved = sessionStorage.getItem(PW);
if (saved) void load(saved);

async function load(pw: string): Promise<void> {
  why.textContent = "Loading…";
  let r: Response;
  try {
    r = await fetch(`/api/stats?days=${days}`, { headers: { authorization: `Bearer ${pw}` } });
  } catch {
    why.textContent = "Couldn't reach the server. Check your internet connection.";
    return;
  }
  const body = (await r.json().catch(() => ({}))) as { ok?: boolean; why?: string; summary?: Summary };
  if (!r.ok || !body.ok || !body.summary) {
    why.textContent = body.why ?? `The server said no (${r.status}).`;
    sessionStorage.removeItem(PW);
    form.hidden = false;
    out.hidden = true;
    return;
  }
  sessionStorage.setItem(PW, pw);
  localStorage.setItem(STORE_NO_STATS, "1"); // the owner's own runs on this device are left out from now on
  why.textContent = "";
  form.hidden = true;
  out.hidden = false;
  render(body.summary, pw);
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function bars(items: Count[]): string {
  const total = items.reduce((a, b) => a + b.n, 0);
  const max = Math.max(1, ...items.map((i) => i.n));
  return `<div class="bars">${items
    .map(
      (i) => `<div class="lab">${esc(i.label)}</div><div class="track" tabindex="0" data-tip="<b>${pct(i.n, total)}%</b> · ${i.n} of ${total}<br>${esc(i.label)}">
        <div class="bar" style="width:${(i.n / max) * 75}%"></div><span class="val">${pct(i.n, total)}% (${i.n})</span></div>`,
    )
    .join("")}</div>`;
}

function chart(title: string, means: string, body: string, n: number, what = "runs"): string {
  const c = confidence(n);
  return `<section class="card chart"><h2>${title}</h2><p class="means">${means}</p>${body}<p class="sure">How sure: based on ${c.text.replace(/^(\d+)/, `$1 ${what}`)}.</p></section>`;
}

const top = (items: Count[]) => [...items].sort((a, b) => b.n - a.n)[0];
const share = (items: Count[], label: string) => {
  const total = items.reduce((a, b) => a + b.n, 0);
  return pct(items.find((i) => i.label === label)?.n ?? 0, total);
};
const sum = (items: Count[]) => items.reduce((a, b) => a + b.n, 0);

function render(s: Summary, pw: string): void {
  const range = `<div class="range">${(["7", "30", "all"] as const)
    .map((d) => `<button class="ghost ${d === days ? "on" : ""}" data-d="${d}">${d === "all" ? "All time" : `Last ${d} days`}</button>`)
    .join("")}<button class="ghost" data-out>Sign out</button></div>`;
  if (!s.visits) {
    out.innerHTML = range + `<section class="card"><p>No player stats yet for this period. They appear after people play on the live site.</p></section>`;
    wire(pw);
    return;
  }
  const againPct = Math.round(s.againRate * 100);
  const tiles = `<div class="tiles">
    <div class="tile"><b>${s.runs}</b><span>runs played</span></div>
    <div class="tile"><b>${s.noRun}</b><span>visits that never started a run</span></div>
    <div class="tile"><b>${againPct}%</b><span>of crashes followed by "play again"</span></div>
    <div class="tile"><b>${s.avgSecs} s</b><span>average run length</span></div>
  </div>`;

  const parts: string[] = [];
  if (s.byDay.length > 1) {
    const max = Math.max(...s.byDay.map((d) => d.n));
    parts.push(
      chart(
        "Players per day",
        `Each bar is one day (records from runs and visits). The busiest day had ${max}.`,
        `<div class="cols">${s.byDay.map((d) => `<i tabindex="0" style="height:${(d.n / max) * 100}%" data-tip="<b>${d.n}</b> records<br>${d.label}"></i>`).join("")}</div>
         <div class="axis"><span>${s.byDay[0]!.label}</span><span>${s.byDay.at(-1)!.label}</span></div>`,
        s.visits,
        "records",
      ),
    );
  }
  if (s.noRun) {
    const t = top(s.noRunBecause)!;
    parts.push(
      chart(
        "People who left before playing",
        `${s.noRun} of ${s.visits} visits (${pct(s.noRun, s.visits)}%) ended before a single run. The most common point: <b>${esc(t.label.toLowerCase())}</b>.`,
        bars(s.noRunBecause),
        s.noRun,
        "visits",
      ),
    );
  }
  if (s.camera.length) {
    const n = sum(s.camera);
    const yes = share(s.camera, "Allowed");
    parts.push(
      chart(
        "Camera permission",
        `Of the people who pressed "Play with your head", ${yes}% allowed the camera (give or take ${margin(yes / 100, n)} points). ${yes < 70 ? "That's low: the camera request may feel scary or unclear." : "Most people trust the camera request."}`,
        bars(s.camera),
        n,
        "visits",
      ),
    );
  }
  if (s.calibration.length) {
    const n = sum(s.calibration);
    const done = share(s.calibration, "Finished the setup");
    parts.push(
      chart(
        "Head setup",
        `${done}% of people who started the head setup finished it. ${share(s.calibration, "Gave up on the setup")}% gave up part-way${done < 70 ? ", so the setup may be too long or confusing" : ""}.`,
        bars(s.calibration),
        n,
        "records",
      ),
    );
  }
  if (s.runs) {
    parts.push(chart("Controls used", `Most runs were played with <b>${esc(top(s.controls)!.label.toLowerCase())}</b>.`, bars(s.controls), s.runs));
    const crashes = s.ends.filter((e) => e.label !== "Left mid-run");
    const worst = top(crashes);
    parts.push(
      chart(
        "What ended the runs",
        worst
          ? `The wall type that ends the most runs: <b>${esc(worst.label.toLowerCase())}</b>. Walls come in about 45% side gaps, 28% high gaps and 28% low gaps, so a type well above its share is harder than it should be.`
          : "No crashes yet.",
        bars(s.ends),
        s.runs,
      ),
    );
    const slow = pct(s.fps[0]!.n + s.fps[1]!.n, s.runs);
    parts.push(
      chart(
        "How smoothly the game ran",
        `Average frames per second during each run. ${slow}% of runs ran below 30 (slow)${slow > 20 ? ": the game may need to be lighter on some devices" : ""}.`,
        bars(s.fps),
        s.runs,
      ),
    );
    const short = pct(s.length[0]!.n, s.runs);
    parts.push(
      chart(
        "How long runs lasted",
        `${short}% of runs lasted under 10 seconds${short > 40 ? ": many players crash almost straight away, so the start may be too hard" : ""}. The average was ${s.avgSecs} seconds and the average score ${s.avgScore}.`,
        bars(s.length),
        s.runs,
      ),
    );
    parts.push(
      chart(
        "By device",
        "How each kind of device compares. Lower smoothness or fewer replays on one device points to a problem there.",
        `<table><tr><th>Device</th><th>Runs</th><th>Smoothness (fps)</th><th>Average run</th><th>Played again</th></tr>${s.byDevice
          .map((d) => `<tr><td>${d.dev === "desktop" ? "Laptop / desktop" : d.dev === "phone" ? "Phone" : "Tablet"}</td><td>${d.runs}</td><td>${d.fps}</td><td>${d.secs} s</td><td>${Math.round(d.again * 100)}%</td></tr>`)
          .join("")}</table>`,
        s.runs,
      ),
    );
    parts.push(
      chart(
        "By controls",
        "Head players should last about as long as keyboard and touch players. If they crash much sooner, head controls are the problem.",
        `<table><tr><th>Controls</th><th>Runs</th><th>Average run</th><th>Average score</th><th>Played again</th></tr>${s.byControls
          .map((c) => `<tr><td>${c.ctl === "head" ? "Head" : c.ctl === "keys" ? "Keyboard" : "Touch"}</td><td>${c.runs}</td><td>${c.secs} s</td><td>${c.score}</td><td>${Math.round(c.again * 100)}%</td></tr>`)
          .join("")}</table>`,
        s.runs,
      ),
    );
    if (s.tracked) {
      const dark = pct(s.light[0]!.n, s.tracked);
      const slow = pct(s.tracker[0]!.n, s.tracked);
      parts.push(
        chart(
          "Head tracking: light",
          `How bright the camera picture was during head runs. ${dark}% were in the dark${dark > 25 ? ": many players play in poor light, so tracking in the dark matters" : ""}.`,
          bars(s.light),
          s.tracked,
          "head runs",
        ),
        chart(
          "Head tracking: speed",
          `How many times a second the face tracker checked the face (more is quicker to react). Average ${s.trackerFps} a second, ${s.trackerMs} ms per check. ${slow}% of head runs were slow${slow > 20 ? ": those devices may need a lighter tracker" : ""}.`,
          bars(s.tracker),
          s.tracked,
          "head runs",
        ),
        chart(
          "Head tracking: by device",
          `The face went out of view ${s.lostPerMin} times a minute on average (each time the game pauses). High numbers mean the camera angle or light is a problem on that device.`,
          `<table><tr><th>Device</th><th>Head runs</th><th>Checks a second</th><th>ms per check</th><th>Face lost a minute</th></tr>${s.headByDevice
            .map((d) => `<tr><td>${d.dev === "desktop" ? "Laptop / desktop" : d.dev === "phone" ? "Phone" : "Tablet"}</td><td>${d.runs}</td><td>${d.tfps}</td><td>${d.tms}</td><td>${d.lostPerMin}</td></tr>`)
            .join("")}</table>`,
          s.tracked,
          "head runs",
        ),
      );
    }
    if (s.quality.length)
      parts.push(
        chart(
          "Graphics level",
          "The game lowers its graphics by itself when a device is slow (phones start at medium). Lots of low means many devices struggle.",
          bars(s.quality),
          sum(s.quality),
        ),
      );
    if (s.tutorialN)
      parts.push(
        chart(
          "First-run tutorial",
          `${Math.round(s.tutorialQuit * 100)}% of tutorial runs ended with the player leaving the page.`,
          "",
          s.tutorialN,
        ),
      );
    parts.push(
      chart(
        "Play again",
        `After a crash, ${againPct}% of players pressed play again (give or take ${margin(s.againRate, s.againN)} points). Higher is better: it means the game makes people want one more go.`,
        "",
        s.againN,
        "crashes",
      ),
    );
  }
  out.innerHTML = range + tiles + parts.join("");
  wire(pw);
}

function wire(pw: string): void {
  out.querySelectorAll<HTMLButtonElement>("[data-d]").forEach((b) =>
    b.addEventListener("click", () => {
      days = b.dataset.d as typeof days;
      void load(pw);
    }),
  );
  out.querySelector("[data-out]")?.addEventListener("click", () => {
    sessionStorage.removeItem(PW);
    out.hidden = true;
    form.hidden = false;
  });
  const show = (el: HTMLElement, x: number, y: number) => {
    tip.innerHTML = el.dataset.tip!;
    tip.hidden = false;
    tip.style.left = `${Math.min(x + 12, innerWidth - tip.offsetWidth - 8)}px`;
    tip.style.top = `${y - tip.offsetHeight - 10}px`;
  };
  out.querySelectorAll<HTMLElement>("[data-tip]").forEach((el) => {
    el.addEventListener("pointermove", (e) => show(el, e.clientX, e.clientY));
    el.addEventListener("pointerleave", () => (tip.hidden = true));
    el.addEventListener("focus", () => {
      const r = el.getBoundingClientRect();
      show(el, r.left, r.top);
    });
    el.addEventListener("blur", () => (tip.hidden = true));
  });
}
