// Finds a song's tempo (beats per minute) and where its first beat falls, so the player's own songs can be
// beat-matched in Mix mode. Pure maths on the decoded samples; nothing leaves the device.

export interface TempoGuess {
  bpm: number;
  /** Seconds from the start of the audio to a beat. */
  offset: number;
  /** 0..1, how clear the beat was. */
  confidence: number;
}

const HOP = 512;

/**
 * @param samples mono samples (only the first ~90 s are needed)
 * @param rate sample rate
 * @param min lowest tempo to consider; tempos are folded into [min, 2*min)
 */
export function detectTempo(samples: Float32Array, rate: number, min = 85, known?: number): TempoGuess {
  // 1. Onset strength: how much the loudness jumps from one short frame to the next.
  const frames = Math.floor(samples.length / HOP);
  const energy = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let e = 0;
    const o = f * HOP;
    for (let i = 0; i < HOP; i++) {
      const v = samples[o + i]!;
      e += v * v;
    }
    energy[f] = Math.log(1e-9 + e);
  }
  const onset = new Float32Array(frames);
  for (let f = 1; f < frames; f++) onset[f] = Math.max(0, energy[f]! - energy[f - 1]!);
  // Remove the slow average so steady loud parts don't count as beats.
  let mean = 0;
  for (let f = 0; f < frames; f++) mean += onset[f]!;
  mean /= Math.max(1, frames);
  for (let f = 0; f < frames; f++) onset[f] = Math.max(0, onset[f]! - mean);

  // 2. Autocorrelation over the tempo range: which beat spacing repeats most.
  const fps = rate / HOP;
  const lagMin = Math.floor((60 / (2 * min)) * fps);
  const lagMax = Math.ceil((60 / min) * fps);
  let bestLag = lagMin;
  let best = -1;
  let total = 0;
  const scores: number[] = [];
  for (let lag = lagMin; lag <= lagMax; lag++) {
    let sum = 0;
    for (let f = lag; f < frames; f++) sum += onset[f]! * onset[f - lag]!;
    // Gently prefer tempos near 120 BPM (most dance music), which settles 4/3 and 3/4 mix-ups.
    const b = (60 * fps) / lag;
    sum *= Math.exp(-0.5 * (Math.log2(b / 120) / 0.5) ** 2);
    scores.push(sum);
    total += sum;
    if (sum > best) {
      best = sum;
      bestLag = lag;
    }
  }
  // Refine to a fraction of a frame with a parabola through the peak and its neighbours.
  const i = bestLag - lagMin;
  const a = scores[i - 1] ?? best;
  const c = scores[i + 1] ?? best;
  const denom = a - 2 * best + c;
  const frac = denom !== 0 ? (0.5 * (a - c)) / denom : 0;
  const period = bestLag + Math.max(-0.5, Math.min(0.5, frac)); // frames per beat
  let bpm = known ?? (60 * fps) / period;
  if (!known) {
    while (bpm < min) bpm *= 2;
    while (bpm >= 2 * min) bpm /= 2;
  }

  // 3. Fine-tune the tempo and find the phase together: the beat grid that lines up with the most onsets
  //    across the whole song (a tiny tempo error would otherwise drift by the end).
  const comb = (b: number) => {
    const beatFrames = (60 / b) * fps;
    let bestP = 0;
    let bestS = -1;
    for (let p = 0; p < beatFrames; p += 0.5) {
      let sum = 0;
      for (let t = p; t < frames - 1; t += beatFrames) {
        const k = Math.floor(t);
        const w = t - k;
        sum += onset[k]! * (1 - w) + onset[k + 1]! * w;
      }
      if (sum > bestS) {
        bestS = sum;
        bestP = p;
      }
    }
    return { score: bestS, phase: bestP };
  };
  let fine = { bpm, ...comb(bpm) };
  const range = known ? 0.004 : 0.02; // a known tempo only needs a tiny correction
  for (let b = bpm * (1 - range); b <= bpm * (1 + range); b += 0.05) {
    const r = comb(b);
    if (r.score > fine.score) fine = { bpm: b, ...r };
  }
  bpm = fine.bpm;
  const bestPhase = fine.phase;
  const avg = total / Math.max(1, scores.length);
  return { bpm, offset: (bestPhase * HOP) / rate, confidence: avg > 0 ? Math.min(1, (best / avg - 1) / 3) : 0 };
}
