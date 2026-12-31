// The music: original tropical-house and future-bass tracks, played by a synth written in code (no song
// files, no licences needed). Everything runs on one beat clock, so wall-pass hits land on the beat and
// Mix mode crossfades are beat-matched. The player's own songs (Mix mode only) are decoded and played
// on the device and never uploaded.

import { detectTempo } from "../game/bpm";

/** Mix mode: clean passes between track changes. Change this number to change how often it mixes. */
export const MIX_EVERY = 8;
/** How long a crossfade lasts, in bars. */
const MIX_BARS = 2;

type Style = "tropical" | "future";

interface SynthTrack {
  kind: "synth";
  name: string;
  style: Style;
  bpm: number;
  root: number; // MIDI note
  chords: number[][]; // one per bar, semitones above the root
  lead: (number | null)[]; // 32 sixteenths (2 bars), semitones above root + 12
}

export interface SongTrack {
  kind: "song";
  name: string;
  buffer: AudioBuffer;
  bpm: number;
  offset: number; // seconds to the first beat
}

type Track = SynthTrack | SongTrack;

const _ = null;
export const TRACKS: SynthTrack[] = [
  {
    kind: "synth", name: "Island Hop", style: "tropical", bpm: 102, root: 65,
    chords: [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]],
    lead: [12, _, 9, _, 7, _, 9, 12, _, 14, _, 12, 9, _, 7, _, 9, _, 7, _, 4, _, 7, 9, _, 12, _, 9, 7, _, _, _],
  },
  {
    kind: "synth", name: "Sunset Drive", style: "future", bpm: 104, root: 61,
    chords: [[9, 12, 16, 19], [5, 9, 12, 16], [0, 4, 7, 11], [7, 11, 14, 17]],
    lead: [16, _, _, 14, _, _, 12, _, 11, _, 12, _, 14, _, _, _, 16, _, _, 19, _, _, 16, _, 14, _, 12, _, 11, _, 9, _],
  },
  {
    kind: "synth", name: "Lagoon Lights", style: "tropical", bpm: 100, root: 63,
    chords: [[5, 9, 12], [0, 4, 7], [7, 11, 14], [9, 12, 16]],
    lead: [7, _, 9, _, 12, _, _, 9, _, 7, _, 4, _, _, 2, _, 4, _, 7, _, 9, _, _, 12, _, 14, _, 12, _, 9, _, _],
  },
  {
    kind: "synth", name: "Skyline Bloom", style: "future", bpm: 106, root: 66,
    chords: [[5, 9, 12, 16], [7, 11, 14, 17], [4, 7, 11, 14], [9, 12, 16, 19]],
    lead: [19, _, 17, _, 16, _, _, _, 14, _, 16, _, 17, _, 19, _, 21, _, _, 19, _, 17, 16, _, 14, _, _, 12, _, 14, _, _],
  },
];

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

/** One track playing through its own filters and volume, so two can blend. */
interface Deck {
  track: Track;
  input: GainNode; // drums, bass
  pumped: GainNode; // chords and lead, ducked on every beat ("sidechain" pump)
  tone: BiquadFilterNode; // opens up with speed
  lp: BiquadFilterNode; // transition sweep (outgoing)
  hp: BiquadFilterNode; // transition sweep (incoming)
  gain: GainNode;
  source?: AudioBufferSourceNode; // the player's own song
}

export class Music {
  /** 0 = start speed, 1 = top speed. */
  energy = 0;
  mixMode = false;
  songs: SongTrack[] = [];
  playing = false;
  private bus: GainNode;
  private decks: Deck[] = [];
  private step = 0; // sixteenth-note counter
  private nextStepAt = 0;
  private bpm = 102;
  private cleanPasses = 0;
  private pendingMix = false;
  private trackIndex = 0;
  private timer: ReturnType<typeof setInterval>;
  /** Called when a new track starts blending in. */
  onTrack: (name: string) => void = () => {};
  /** How many crossfades have started (for tests). */
  mixes = 0;

  constructor(
    private ctx: AudioContext,
    out: AudioNode,
    private noise: AudioBuffer,
  ) {
    this.bus = ctx.createGain();
    this.bus.gain.value = 0.42;
    this.bus.connect(out);
    this.timer = setInterval(() => this.schedule(), 40);
  }

  dispose(): void {
    clearInterval(this.timer);
  }

  private get playlist(): Track[] {
    // In Mix mode with songs loaded, mix the player's songs; otherwise the built-in tracks.
    return this.mixMode && this.songs.length ? this.songs : TRACKS;
  }

  private get current(): Deck | undefined {
    return this.decks[this.decks.length - 1];
  }

  start(): void {
    if (this.playing) return;
    this.playing = true;
    const t = this.ctx.currentTime + 0.08;
    this.step = 0;
    this.nextStepAt = t;
    this.cleanPasses = 0;
    this.pendingMix = false;
    const list = this.playlist;
    if (!this.mixMode) this.trackIndex = 0;
    const track = list[this.trackIndex % list.length]!;
    this.bpm = this.naturalBpm(track);
    const d = this.makeDeck(track, t, 1);
    this.decks = [d];
    this.bus.gain.cancelScheduledValues(t);
    this.bus.gain.setTargetAtTime(0.42, t, 0.05);
  }

  stop(): void {
    if (!this.playing) return;
    this.playing = false;
    const t = this.ctx.currentTime;
    for (const d of this.decks) {
      d.gain.gain.setTargetAtTime(0, t, 0.08);
      d.source?.stop(t + 0.5);
      setTimeout(() => d.gain.disconnect(), 800);
    }
    this.decks = [];
  }

  /** The mix mode setting changed: restart cleanly with the right playlist. */
  setMixMode(on: boolean): void {
    if (this.mixMode === on) return;
    this.mixMode = on;
    this.trackIndex = 0;
    if (this.playing) {
      this.stop();
      this.start();
    }
  }

  /** Decode the player's own songs on the device and find their tempo. Never uploaded. */
  async addSongs(files: FileList | File[]): Promise<number> {
    let added = 0;
    for (const f of Array.from(files)) {
      try {
        const buffer = await this.ctx.decodeAudioData(await f.arrayBuffer());
        const mono = buffer.getChannelData(0).subarray(0, Math.min(buffer.length, buffer.sampleRate * 90));
        const g = detectTempo(mono, buffer.sampleRate);
        this.songs.push({ kind: "song", name: f.name.replace(/\.[^.]+$/, ""), buffer, bpm: g.bpm, offset: g.offset });
        added++;
      } catch (e) {
        console.warn(`Could not play "${f.name}"`, e);
      }
    }
    return added;
  }

  clearSongs(): void {
    this.songs = [];
  }

  /** A clean wall pass: play a musical hit on the next eighth note. In Mix mode, count towards the next track. */
  cleanPass(combo: number): void {
    if (!this.playing) return;
    const stepLen = 60 / this.bpm / 4;
    // Next eighth note (every 2 sixteenths).
    let s = this.step;
    let t = this.nextStepAt;
    if (s % 2 === 1) {
      s++;
      t += stepLen;
    }
    this.hitAt(t, s, combo);
    this.cleanPasses++;
    if (this.mixMode && this.cleanPasses % MIX_EVERY === 0 && this.playlist.length > 1) this.pendingMix = true;
  }

  private naturalBpm(t: Track): number {
    let b = t.bpm;
    // Keep songs in a runnable range (a 150 BPM song is mixed at 75 or so, felt as double time).
    while (b > 135) b /= 2;
    while (b < 80) b *= 2;
    return b;
  }

  // ---- decks

  private makeDeck(track: Track, t: number, level: number): Deck {
    const c = this.ctx;
    const input = c.createGain();
    const pumped = c.createGain();
    const tone = c.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = 3000;
    tone.Q.value = 0.7;
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 20000;
    const hp = c.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 10;
    const gain = c.createGain();
    gain.gain.setValueAtTime(level, t);
    pumped.connect(tone);
    input.connect(tone);
    tone.connect(lp).connect(hp).connect(gain).connect(this.bus);
    const d: Deck = { track, input, pumped, tone, lp, hp, gain };
    if (track.kind === "song") {
      const src = c.createBufferSource();
      src.buffer = track.buffer;
      const barLen = (60 / track.bpm) * 4;
      src.loop = true;
      src.loopStart = track.offset;
      const bars = Math.max(1, Math.floor((track.buffer.duration - track.offset) / barLen));
      src.loopEnd = track.offset + bars * barLen;
      src.playbackRate.value = this.bpm / track.bpm;
      src.connect(input);
      src.start(t, track.offset);
      d.source = src;
      tone.frequency.value = 20000;
    }
    return d;
  }

  /** Beat-matched crossfade over MIX_BARS bars: the old track sweeps down through a filter, the new one rises in. */
  private beginMix(t: number): void {
    const list = this.playlist;
    this.trackIndex = (this.trackIndex + 1) % list.length;
    const next = list[this.trackIndex]!;
    const from = this.current;
    this.mixes++;
    this.onTrack(next.name);
    const dur = (60 / this.bpm) * 4 * MIX_BARS;
    const to = this.makeDeck(next, t, 0);
    this.decks.push(to);
    // Incoming: fade up while a high-pass sweeps down (bass arrives last).
    to.gain.gain.setValueAtTime(0, t);
    to.gain.gain.linearRampToValueAtTime(1, t + dur);
    to.hp.frequency.setValueAtTime(900, t);
    to.hp.frequency.exponentialRampToValueAtTime(10, t + dur);
    if (from) {
      from.gain.gain.setValueAtTime(1, t);
      from.gain.gain.linearRampToValueAtTime(0, t + dur);
      from.lp.frequency.setValueAtTime(20000, t);
      from.lp.frequency.exponentialRampToValueAtTime(250, t + dur);
      from.source?.stop(t + dur + 0.1);
      setTimeout(() => {
        from.gain.disconnect();
        this.decks = this.decks.filter((x) => x !== from);
      }, (t + dur - this.ctx.currentTime) * 1000 + 300);
    }
    // A rising noise sweep glues the change together.
    this.noiseSweep(t, dur);
  }

  // ---- the scheduler: looks a little ahead so timing stays steady

  private schedule(): void {
    if (!this.playing) return;
    const c = this.ctx;
    while (this.nextStepAt < c.currentTime + 0.12) {
      const t = this.nextStepAt;
      const s = this.step;
      // Change track on a bar line once the passes are reached.
      if (s % 16 === 0 && this.pendingMix) {
        this.pendingMix = false;
        this.beginMix(t);
      }
      // Tempo follows the current track, nudged up with speed (energy).
      const cur = this.current;
      if (cur) {
        const target = this.naturalBpm(cur.track) * (1 + this.energy * 0.08);
        this.bpm += (target - this.bpm) * 0.05;
      }
      for (const d of this.decks) this.playDeck(d, s, t);
      this.step++;
      this.nextStepAt += 60 / this.bpm / 4;
    }
  }

  private playDeck(d: Deck, s: number, t: number): void {
    const e = this.energy;
    const beat = 60 / this.bpm;
    // Brighter and fuller as you speed up.
    if (d.track.kind === "synth") d.tone.frequency.setTargetAtTime(2200 + e * 9000, t, 0.4);
    if (d.source) d.source.playbackRate.setTargetAtTime(this.bpm / d.track.bpm, t, 0.2);
    if (s % 4 === 0) {
      // Pump: duck chords and lead on every beat, then swell back.
      d.pumped.gain.cancelScheduledValues(t);
      d.pumped.gain.setValueAtTime(0.25, t);
      d.pumped.gain.linearRampToValueAtTime(1, t + beat * 0.55);
    }
    if (d.track.kind !== "synth") return;
    const tr = d.track;
    const bar = Math.floor(s / 16) % tr.chords.length;
    const chord = tr.chords[bar]!;
    const pos = s % 16;
    const root = tr.root;
    const step16 = beat / 4;
    // Drums (on the deck input, so they blend with the deck).
    if (pos % 4 === 0) this.kick(t, d.input, 0.9);
    const clapOn = tr.style === "tropical" ? pos === 4 || pos === 12 : pos === 8;
    if (clapOn && e > 0.05) this.clap(t, d.input, 0.35);
    if (pos % 4 === 2) this.hat(t, d.input, 0.12, 0.09); // open hat on the off-beat
    if (e > 0.35 && pos % 2 === 1) this.hat(t, d.input, 0.04, 0.03); // shaker
    // Bass.
    if (tr.style === "tropical") {
      if (pos % 4 === 2 || pos === 0) this.tone(hz(root - 24 + chord[0]!), t, step16 * 1.8, "triangle", 0.45, d.input);
    } else if (pos % 8 === 0) {
      this.tone(hz(root - 24 + chord[0]!), t, beat * 1.9, "sine", 0.5, d.input);
    }
    // Chords.
    if (tr.style === "tropical") {
      if (pos % 4 === 2) for (const n of chord) this.pluck(hz(root + n), t, step16 * 2.2, 0.07, d.pumped);
    } else {
      // Future bass: wide detuned chords; at high energy they get chopped into rhythmic stabs.
      const chop = e > 0.5;
      if ((!chop && pos % 8 === 0) || (chop && [0, 3, 6, 8, 10, 14].includes(pos)))
        for (const n of chord) this.supersaw(hz(root + n), t, chop ? step16 * 1.6 : beat * 1.9, 0.035, d.pumped);
    }
    // Lead comes in with a bit of speed.
    if (e > 0.2) {
      const n = tr.lead[s % tr.lead.length];
      if (n !== null && n !== undefined) {
        if (tr.style === "tropical") this.marimba(hz(root + 12 + n), t, 0.09 + e * 0.04, d.pumped);
        else this.tone(hz(root + 12 + n), t, step16 * 2.5, "square", 0.045 + e * 0.02, d.pumped, undefined, 0.012);
      }
    }
  }

  /** The beat-timed hit for a clean pass: a bright chord stab that climbs with the combo. */
  private hitAt(t: number, s: number, combo: number): void {
    const d = this.current;
    if (!d) return;
    if (d.track.kind === "synth") {
      const chord = d.track.chords[Math.floor(s / 16) % d.track.chords.length]!;
      const lift = [0, 12, 24][Math.min(2, Math.floor(combo / 8))]!;
      const top = chord[combo % chord.length]!;
      for (const n of chord.slice(0, 3)) this.pluck(hz(d.track.root + 12 + n + lift), t, 0.25, 0.09, this.bus);
      this.marimba(hz(d.track.root + 24 + top + lift), t, 0.14, this.bus);
    } else {
      // The player's own song: no key known, so a clap and a sparkle instead of notes.
      this.clap(t, this.bus, 0.5);
      this.hat(t, this.bus, 0.25, 0.15);
    }
  }

  // ---- instruments

  private tone(f: number, t: number, dur: number, wave: OscillatorType, vol: number, out: AudioNode, slideTo?: number, attack = 0.006): void {
    const c = this.ctx;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = wave;
    o.frequency.setValueAtTime(f, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  private pluck(f: number, t: number, dur: number, vol: number, out: AudioNode): void {
    this.tone(f, t, dur, "triangle", vol, out);
    this.tone(f * 2, t, dur * 0.5, "sine", vol * 0.5, out);
  }

  private marimba(f: number, t: number, vol: number, out: AudioNode): void {
    this.tone(f, t, 0.35, "sine", vol, out);
    this.tone(f * 4, t, 0.06, "sine", vol * 0.35, out);
  }

  private supersaw(f: number, t: number, dur: number, vol: number, out: AudioNode): void {
    for (const det of [-0.01, 0.01]) this.tone(f * (1 + det), t, dur, "sawtooth", vol * 1.3, out, undefined, 0.02);
  }

  private kick(t: number, out: AudioNode, vol: number): void {
    this.tone(140, t, 0.16, "sine", vol, out, 42, 0.002);
  }

  private noiseHit(t: number, dur: number, vol: number, type: BiquadFilterType, freq: number, out: AudioNode): void {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random() * 0.3);
    src.stop(t + dur + 0.02);
  }

  private clap(t: number, out: AudioNode, vol: number): void {
    this.noiseHit(t, 0.14, vol, "bandpass", 1500, out);
    this.noiseHit(t + 0.012, 0.1, vol * 0.6, "bandpass", 2200, out);
  }

  private hat(t: number, out: AudioNode, dur: number, vol: number): void {
    this.noiseHit(t, dur, vol, "highpass", 7500, out);
  }

  private noiseSweep(t: number, dur: number): void {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = 3;
    f.frequency.setValueAtTime(400, t);
    f.frequency.exponentialRampToValueAtTime(6000, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + dur * 0.8);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.bus);
    src.start(t);
    src.stop(t + dur + 0.05);
  }
}
