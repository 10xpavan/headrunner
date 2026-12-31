// Synthwave music and sound effects, synthesised in the browser (original, no audio files to download).
// Music speeds up with the run; a heartbeat fades in at high speed.

const STORE_MUTED = "nodrunner.muted";

type Wave = OscillatorType;

// A cheerful original progression (C, A minor, F, G), one chord per bar of 8 steps.
const CHORDS = [
  [48, 52, 55, 60],
  [45, 48, 52, 57],
  [41, 45, 48, 53],
  [43, 47, 50, 55],
];
const ARP = [0, 1, 2, 3, 2, 1, 2, 3];
const LEAD = [72, -1, 76, 79, 77, -1, 76, 74, 72, -1, 69, 72, 74, -1, 71, 67];

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

export class Audio {
  muted = localStorage.getItem(STORE_MUTED) === "1";
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicGain!: GainNode;
  private filter: BiquadFilterNode | null = null;
  private sfxGain!: GainNode;
  private noise!: AudioBuffer;
  private playing = false;
  private step = 0;
  private nextStepAt = 0;
  private nextBeatAt = 0;
  /** 0 = start speed, 1 = top speed. */
  intensity = 0;

  /** Browsers only allow sound after the player presses something, so call this from an input event. */
  unlock(): void {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.5;
        this.master.connect(this.ctx.destination);
        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = 0.3;
        // Synthwave warmth: the music runs through a filter that opens up as you go faster.
        this.filter = this.ctx.createBiquadFilter();
        this.filter.type = "lowpass";
        this.filter.frequency.value = 1400;
        this.filter.Q.value = 2;
        this.musicGain.connect(this.filter).connect(this.master);
        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.value = 0.7;
        this.sfxGain.connect(this.master);
        const len = this.ctx.sampleRate * 0.5;
        this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        setInterval(() => this.schedule(), 50);
      }
      if (this.ctx.state === "suspended") void this.ctx.resume();
    } catch (e) {
      console.warn("Sound is not available:", e);
      this.ctx = null;
    }
  }

  setMuted(m: boolean): void {
    this.muted = m;
    localStorage.setItem(STORE_MUTED, m ? "1" : "0");
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.05);
  }

  startMusic(): void {
    if (!this.ctx) return;
    this.playing = true;
    this.step = 0;
    this.nextStepAt = this.ctx.currentTime + 0.05;
    this.nextBeatAt = this.ctx.currentTime + 0.5;
  }

  stopMusic(): void {
    this.playing = false;
  }

  // ---- music scheduler (looks a little ahead so timing stays steady)

  private schedule(): void {
    const c = this.ctx;
    if (!c || !this.playing || this.muted) return;
    const bpm = 112 + this.intensity * 44; // rises with speed
    if (this.filter) this.filter.frequency.setTargetAtTime(1400 + this.intensity * 4200, c.currentTime, 0.3);
    const stepLen = 60 / bpm / 2; // eighth notes
    while (this.nextStepAt < c.currentTime + 0.15) {
      this.playStep(this.step, this.nextStepAt, stepLen);
      this.step++;
      this.nextStepAt += stepLen;
    }
    // Heartbeat: fades in above 60% speed, beating faster as you go faster.
    if (this.intensity > 0.6) {
      while (this.nextBeatAt < c.currentTime + 0.15) {
        const level = (this.intensity - 0.6) / 0.4;
        this.heartbeat(this.nextBeatAt, 0.25 + level * 0.45);
        this.nextBeatAt += 60 / (80 + level * 50);
      }
    } else this.nextBeatAt = c.currentTime + 0.2;
  }

  private playStep(i: number, t: number, len: number): void {
    const bar = Math.floor(i / 8) % CHORDS.length;
    const chord = CHORDS[bar]!;
    const s = i % 8;
    // Bass on the beat.
    this.tone(hz(chord[0]! - 12), t, len * 0.9, "sawtooth", 0.22, this.musicGain);
    // Arpeggio.
    this.tone(hz(chord[ARP[s]!]! + 12), t, len * 0.9, "square", 0.07, this.musicGain);
    // Lead melody comes in as the run gets faster.
    if (this.intensity > 0.25) {
      const n = LEAD[i % LEAD.length]!;
      if (n > 0) this.tone(hz(n), t, len * 2, "sine", 0.07 + this.intensity * 0.05, this.musicGain);
    }
    // Hi-hat at higher speed, kick on beats.
    if (this.intensity > 0.45 && s % 2 === 1) this.hit(t, 0.03, 0.04, 8000, this.musicGain);
    if (s % 4 === 0) this.kick(t, 0.55);
    if (s % 8 === 4) this.hit(t, 0.12, 0.12, 1800, this.musicGain, 900); // snare
  }

  // ---- building blocks

  private tone(f: number, t: number, dur: number, wave: Wave, vol: number, out: AudioNode, slideTo?: number): void {
    const c = this.ctx!;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = wave;
    o.frequency.setValueAtTime(f, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private hit(t: number, dur: number, vol: number, cutoff: number, out: AudioNode, sweepTo?: number): void {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = sweepTo ? "bandpass" : "highpass";
    f.frequency.setValueAtTime(cutoff, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  private kick(t: number, vol: number): void {
    this.tone(150, t, 0.12, "sine", vol, this.musicGain, 45);
  }

  private heartbeat(t: number, vol: number): void {
    this.tone(70, t, 0.14, "sine", vol, this.sfxGain, 40);
    this.tone(62, t + 0.17, 0.12, "sine", vol * 0.7, this.sfxGain, 38);
  }

  private now(): number | null {
    return this.ctx && !this.muted ? this.ctx.currentTime : null;
  }

  // ---- sound effects

  /** Clean pass through an opening: a bright rising chime, higher with bigger combos. */
  pass(combo: number): void {
    const t = this.now();
    if (t === null) return;
    const base = 72 + Math.min(combo, 12);
    [0, 7, 12].forEach((d, i) => this.tone(hz(base + d), t + i * 0.05, 0.35, "sine", 0.18, this.sfxGain));
    this.tone(hz(base + 19), t + 0.12, 0.5, "triangle", 0.07, this.sfxGain);
  }

  coin(): void {
    const t = this.now();
    if (t === null) return;
    this.tone(hz(88), t, 0.08, "sine", 0.1, this.sfxGain);
    this.tone(hz(95), t + 0.05, 0.14, "sine", 0.08, this.sfxGain);
  }

  jump(): void {
    const t = this.now();
    if (t !== null) this.tone(300, t, 0.18, "sine", 0.14, this.sfxGain, 650);
  }

  slide(): void {
    const t = this.now();
    if (t !== null) this.hit(t, 0.22, 0.25, 2500, this.sfxGain, 500);
  }

  lane(): void {
    const t = this.now();
    if (t !== null) this.hit(t, 0.08, 0.12, 4000, this.sfxGain, 1500);
  }

  /** Near miss: a quick whoosh and a low thump. */
  nearMiss(): void {
    const t = this.now();
    if (t === null) return;
    this.hit(t, 0.3, 0.35, 600, this.sfxGain, 5000);
    this.tone(110, t, 0.15, "sine", 0.35, this.sfxGain, 55);
  }

  powerup(): void {
    const t = this.now();
    if (t === null) return;
    [60, 64, 67, 72, 76].forEach((n, i) => this.tone(hz(n + 12), t + i * 0.05, 0.12, "triangle", 0.18, this.sfxGain));
  }

  shieldUsed(): void {
    const t = this.now();
    if (t === null) return;
    this.tone(600, t, 0.35, "triangle", 0.25, this.sfxGain, 150);
  }

  crash(): void {
    const t = this.now();
    if (t === null) return;
    this.hit(t, 0.6, 0.6, 3000, this.sfxGain, 80);
    this.tone(160, t, 0.5, "triangle", 0.2, this.sfxGain, 40);
  }

  /** Countdown beep; a higher one for GO. */
  tick(go: boolean): void {
    const t = this.now();
    if (t !== null) this.tone(go ? 1320 : 660, t, go ? 0.3 : 0.12, "square", 0.12, this.sfxGain);
  }

  zone(): void {
    const t = this.now();
    if (t === null) return;
    [60, 67, 72, 79].forEach((n, i) => this.tone(hz(n), t + i * 0.09, 0.3, "triangle", 0.18, this.sfxGain));
  }
}
