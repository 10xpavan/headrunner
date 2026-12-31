import { test, expect } from "bun:test";
import { detectTempo } from "../../src/game/bpm";

/** A drum-like test signal: a short decaying thump on every beat, with quieter off-beat ticks and noise. */
function beats(bpm: number, offset: number, seconds = 30, rate = 22050): Float32Array {
  const out = new Float32Array(seconds * rate);
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < out.length; i++) out[i] = rnd() * 0.02;
  const beat = 60 / bpm;
  for (let t = offset, n = 0; t < seconds; t += beat / 2, n++) {
    const start = Math.floor(t * rate);
    const amp = n % 2 === 0 ? 0.9 : 0.25;
    for (let i = 0; i < rate * 0.08 && start + i < out.length; i++)
      out[start + i]! += Math.sin((i / rate) * 2 * Math.PI * 60) * amp * Math.exp(-i / (rate * 0.02));
  }
  return out;
}

for (const [bpm, offset] of [[100, 0.2], [120, 0.35], [128, 0.1], [95, 0.5]] as const) {
  test(`finds ${bpm} BPM and the beat offset`, () => {
    const g = detectTempo(beats(bpm, offset), 22050);
    expect(Math.abs(g.bpm - bpm)).toBeLessThan(1.5);
    const beat = 60 / bpm;
    const err = Math.abs(((g.offset - offset) % beat + beat * 1.5) % beat - beat / 2);
    expect(err).toBeLessThan(0.04);
  });
}

test("with a known tempo it still finds where the beats fall", () => {
  const g = detectTempo(beats(124, 0.27), 22050, 85, 124);
  expect(Math.abs(g.bpm - 124)).toBeLessThan(0.6);
  const beat = 60 / 124;
  const err = Math.abs(((g.offset - 0.27) % beat + beat * 1.5) % beat - beat / 2);
  expect(err).toBeLessThan(0.04);
});
