// The music. Plays free tracks (src/game3d/tracks.ts) or, if the player has added any, only their own songs
// (kept on this device, never uploaded). One beat clock drives everything, so each clean wall pass lands a hit
// on the beat and Mashup crossfades are beat-matched. Default: one track on a smooth loop (it crossfades into
// its own start). Mashup mode: every MIX_EVERY clean passes it blends into the next track.
// A small synth track (made in code) plays only while the first file is still loading.

import { detectTempo } from "../game/bpm";
import { songStore } from "./songstore";
import { FREE_TRACKS } from "./tracks";

/** Mashup: clean passes between track changes. Change this number to change how often it mixes. */
export const MIX_EVERY = 8;
/** How long a crossfade lasts, in bars. */
const MIX_BARS = 2;
/** Tempos closer than this ratio are beat-matched by nudging speed; further apart, each keeps its own tempo. */
const MATCH_RANGE = 0.07;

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

/** A track from an audio file: a built-in free track or one of the player's own songs. */
export interface FileTrack {
  kind: "song";
  name: string;
  credit?: string;
  own: boolean;
  bpm?: number; // known or found on load
  offset?: number; // seconds to the first beat, found on load
  buffer?: AudioBuffer; // decoded only while needed (decoded audio is large)
  load: () => Promise<ArrayBuffer>;
  loading?: Promise<boolean>;
  failed?: boolean;
}

type Track = SynthTrack | FileTrack;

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


/** Plays only while the first track file is still loading. */
const FALLBACK: SynthTrack = TRACKS[0]!;

/** One track playing through its own filters and volume, so two can blend. */
interface Deck {
  track: Track;
  input: GainNode; // drums, bass
  pumped: GainNode; // chords and lead, ducked on every beat ("sidechain" pump)
  tone: BiquadFilterNode; // opens up with speed
  lp: BiquadFilterNode; // transition sweep (outgoing)
  hp: BiquadFilterNode; // transition sweep (incoming)
  gain: GainNode;
  source?: AudioBufferSourceNode;
  t0: number; // when its first beat plays
  endAt: number; // when its file runs out (Infinity for synth)
  free: boolean; // plays at its own speed (tempo too far to match)
}

export class Music {
  /** 0 = start speed, 1 = top speed. */
  energy = 0;
  mixMode = false;
  playing = false;
  /** The player's own songs (if any, only these are played). */
  own: FileTrack[] = [];
  readonly free: FileTrack[];
  private bus: GainNode;
  private decks: Deck[] = [];
  private step = 0; // sixteenth-note counter
  private nextStepAt = 0;
  private bpm = 120;
  private cleanPasses = 0;
  private pendingMix = false;
  private trackIndex = 0;
  private fadeEnd = 0;
  private timer: ReturnType<typeof setInterval>;
  /** Called when a track starts blending in. */
  onTrack: (t: { name: string; credit?: string; own: boolean }) => void = () => {};
  /** Called when the list of own songs changes. */
  onSongsChanged: () => void = () => {};
  /** How many crossfades have started (for tests). */
  mixes = 0;

  constructor(
    private ctx: AudioContext,
    out: AudioNode,
    private noise: AudioBuffer,
    base = "",
  ) {
    this.bus = ctx.createGain();
    this.bus.gain.value = 0.42;
    this.bus.connect(out);
    this.free = FREE_TRACKS.map((f) => ({
      kind: "song" as const,
      name: f.name,
      credit: f.credit,
      own: false,
      bpm: f.bpm,
      load: () => fetch(`${base}music/${f.file}`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${r.status}`)))),
    }));
    this.timer = setInterval(() => this.schedule(), 40);
    void this.prepare(this.free[0]!);
    void songStore.all().then((saved) => {
      for (const s of saved) this.own.push(this.ownTrack(s.name, s.data));
      if (saved.length) {
        void this.prepare(this.own[0]!);
        this.onSongsChanged();
        if (this.playing) this.switchPlaylist();
      }
    });
  }

  dispose(): void {
    clearInterval(this.timer);
  }

  private ownTrack(name: string, data: ArrayBuffer): FileTrack {
    return { kind: "song", name, own: true, load: () => Promise.resolve(data.slice(0)) };
  }

  /** The player's songs if they added any, otherwise the free tracks. */
  get playlist(): FileTrack[] {
    return this.own.length ? this.own : this.free;
  }

  private get current(): Deck | undefined {
    return this.decks[this.decks.length - 1];
  }

  /** Decode a track and find its beat. Returns false if it can't be played. */
  prepare(t: FileTrack): Promise<boolean> {
    if (t.buffer) return Promise.resolve(true);
    if (t.failed) return Promise.resolve(false);
    t.loading ??= t
      .load()
      .then((data) => this.ctx.decodeAudioData(data))
      .then((buffer) => {
        const mono = buffer.getChannelData(0).subarray(0, Math.min(buffer.length, buffer.sampleRate * 60));
        const g = detectTempo(mono, buffer.sampleRate, 85, t.bpm);
        t.bpm = g.bpm;
        t.offset = g.offset;
        t.buffer = buffer;
        return true;
      })
      .catch((e) => {
        console.warn(`Could not play "${t.name}"`, e);
        t.failed = true;
        return false;
      })
      .finally(() => (t.loading = undefined));
    return t.loading;
  }

  start(): void {
    if (this.playing) return;
    this.playing = true;
    const t = this.ctx.currentTime + 0.08;
    this.step = 0;
    this.nextStepAt = t;
    this.cleanPasses = 0;
    this.pendingMix = false;
    this.fadeEnd = 0;
    const list = this.playlist;
    if (!this.mixMode) this.trackIndex = 0;
    this.trackIndex %= list.length;
    const track = list[this.trackIndex]!;
    // The file is usually ready; if not, the synth plays until it is, then blends into it.
    const first: Track = track.buffer ? track : FALLBACK;
    this.bpm = this.naturalBpm(first);
    this.decks = [this.makeDeck(first, t, 1)];
    if (first === track) this.onTrack(track);
    else void this.prepare(track);
    this.bus.gain.cancelScheduledValues(t);
    this.bus.gain.setTargetAtTime(0.42, t, 0.05);
    if (this.mixMode) this.prepareNext();
  }

  stop(): void {
    if (!this.playing) return;
    this.playing = false;
    const t = this.ctx.currentTime;
    for (const d of this.decks) {
      d.gain.gain.cancelScheduledValues(t);
      d.gain.gain.setTargetAtTime(0, t, 0.08);
      d.source?.stop(t + 0.5);
      setTimeout(() => d.gain.disconnect(), 800);
    }
    this.decks = [];
  }

  setMixMode(on: boolean): void {
    if (this.mixMode === on) return;
    this.mixMode = on;
    this.cleanPasses = 0;
    this.pendingMix = false;
    if (on) this.prepareNext();
  }

  /** Save the player's own songs on this device and play only those from now on. Never uploaded. */
  async addSongs(files: FileList | File[]): Promise<number> {
    let added = 0;
    for (const f of Array.from(files)) {
      try {
        const data = await f.arrayBuffer();
        // Check it plays before keeping it.
        await this.ctx.decodeAudioData(data.slice(0));
        const name = f.name.replace(/\.[^.]+$/, "");
        try {
          await songStore.add(name, data);
        } catch (e) {
          console.warn("Couldn't save the song for next time (storage full?)", e);
        }
        this.own.push(this.ownTrack(name, data));
        added++;
      } catch (e) {
        console.warn(`Could not play "${f.name}"`, e);
      }
    }
    if (added) {
      if (this.own.length === added) this.switchPlaylist();
      this.onSongsChanged();
    }
    return added;
  }

  async clearSongs(): Promise<void> {
    this.own = [];
    await songStore.clear().catch(() => {});
    this.switchPlaylist();
    this.onSongsChanged();
  }

  /** The playlist changed (own songs added or removed): blend into its first track at the next bar. */
  private switchPlaylist(): void {
    this.trackIndex = 0;
    this.wanted = this.playlist[0];
    if (this.wanted) void this.prepare(this.wanted);
  }

  private wanted: FileTrack | undefined;

  private prepareNext(): void {
    const list = this.playlist;
    if (list.length > 1) void this.prepare(list[(this.trackIndex + 1) % list.length]!);
  }

  /** A clean wall pass: play a musical hit on the next eighth note. In Mashup mode, count towards the next track. */
  cleanPass(combo: number): void {
    if (!this.playing) return;
    const stepLen = 60 / this.bpm / 4;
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
    let b = t.bpm ?? 120;
    // Keep tempos in a runnable range (a 150 BPM song is counted at 75, felt as double time).
    while (b > 135) b /= 2;
    while (b < 80) b *= 2;
    return b;
  }

  // ---- decks

  private makeDeck(track: Track, t: number, level: number, free = false): Deck {
    const c = this.ctx;
    const input = c.createGain();
    const pumped = c.createGain();
    const tone = c.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = track.kind === "synth" ? 3000 : 8000;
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
    const d: Deck = { track, input, pumped, tone, lp, hp, gain, t0: t, endAt: Infinity, free };
    if (track.kind === "song" && track.buffer) {
      const src = c.createBufferSource();
      const off = track.offset ?? 0;
      src.buffer = track.buffer;
      src.loop = true; // safety net; normally it crossfades before the end
      src.loopStart = off;
      src.loopEnd = track.buffer.duration;
      const rate = free ? 1 : this.bpm / this.naturalBpm(track);
      src.playbackRate.value = rate;
      src.connect(input);
      src.start(t, off);
      d.source = src;
      d.endAt = t + (track.buffer.duration - off) / rate;
    }
    return d;
  }

  /** Crossfade over MIX_BARS bars on a bar line: the old track sweeps down through a filter, the new one rises in. */
  private beginMix(next: FileTrack, t: number): void {
    const from = this.current;
    const dur = (60 / this.bpm) * 4 * MIX_BARS;
    const ratio = this.bpm / this.naturalBpm(next);
    const free = Math.abs(ratio - 1) > MATCH_RANGE;
    const to = this.makeDeck(next, t, 0, free);
    this.decks.push(to);
    this.mixes++;
    this.onTrack(next);
    this.fadeEnd = t + dur;
    to.gain.gain.setValueAtTime(0.0001, t);
    to.gain.gain.linearRampToValueAtTime(1, t + dur);
    to.hp.frequency.setValueAtTime(900, t);
    to.hp.frequency.exponentialRampToValueAtTime(10, t + dur);
    if (from) {
      from.gain.gain.cancelScheduledValues(t);
      from.gain.gain.setValueAtTime(1, t);
      from.gain.gain.linearRampToValueAtTime(0, t + dur);
      from.lp.frequency.setValueAtTime(20000, t);
      from.lp.frequency.exponentialRampToValueAtTime(250, t + dur);
      from.source?.stop(t + dur + 0.1);
      setTimeout(
        () => {
          from.gain.disconnect();
          this.decks = this.decks.filter((x) => x !== from);
          // Decoded audio is big: let it go unless it is still playing or next up.
          const ft = from.track;
          if (ft.kind === "song" && !this.decks.some((x) => x.track === ft) && ft !== this.playlist[(this.trackIndex + 1) % this.playlist.length])
            ft.buffer = undefined;
        },
        (t + dur - this.ctx.currentTime) * 1000 + 300,
      );
    }
    this.noiseSweep(t, dur);
    if (this.mixMode) this.prepareNext();
  }

  // ---- the scheduler: looks a little ahead so timing stays steady

  private schedule(): void {
    if (!this.playing) return;
    const c = this.ctx;
    while (this.nextStepAt < c.currentTime + 0.12) {
      const t = this.nextStepAt;
      const s = this.step;
      const cur = this.current;
      // After a crossfade into a track with a different tempo, follow the new track's own beat.
      if (this.fadeEnd && t >= this.fadeEnd && cur) {
        this.fadeEnd = 0;
        if (cur.free) {
          this.bpm = this.naturalBpm(cur.track);
          const six = 60 / this.bpm / 4;
          const k = Math.ceil((t - cur.t0) / six);
          this.nextStepAt = cur.t0 + k * six;
          this.step = k;
          cur.free = false;
          continue;
        }
      }
      if (s % 16 === 0 && !this.fadeEnd && cur) this.barLine(cur, t);
      // Tempo follows the current track; synth tracks also speed up a little with energy.
      if (cur && !this.fadeEnd) {
        const target = this.naturalBpm(cur.track) * (cur.track.kind === "synth" ? 1 + this.energy * 0.08 : 1);
        this.bpm += (target - this.bpm) * 0.05;
      }
      for (const d of this.decks) this.playDeck(d, s, t);
      this.step++;
      this.nextStepAt += 60 / this.bpm / 4;
    }
  }

  /** On each bar line: decide whether to start a crossfade. */
  private barLine(cur: Deck, t: number): void {
    const list = this.playlist;
    const ready = (x: FileTrack | undefined) => !!x?.buffer;
    // 1. The playlist changed, or the synth stand-in is playing and the real track has loaded.
    const want = this.wanted ?? (cur.track.kind === "synth" ? list[this.trackIndex % list.length] : undefined);
    if (want) {
      if (ready(want)) {
        this.wanted = undefined;
        this.trackIndex = list.indexOf(want);
        this.beginMix(want, t);
      } else void this.prepare(want);
      return;
    }
    // 2. Mashup: enough clean passes, or the song is about to end.
    const bar = (60 / this.bpm) * 4;
    const ending = cur.endAt - t < bar * (MIX_BARS + 1);
    if (this.mixMode && (this.pendingMix || ending) && list.length > 1) {
      const next = list[(this.trackIndex + 1) % list.length]!;
      if (ready(next)) {
        this.pendingMix = false;
        this.trackIndex = (this.trackIndex + 1) % list.length;
        this.beginMix(next, t);
        return;
      }
      void this.prepare(next);
      if (!ending) return;
    }
    // 3. Default: a smooth loop, blending the end of the track into its own start.
    if (ending && cur.track.kind === "song") this.beginMix(cur.track, t);
  }

  private playDeck(d: Deck, s: number, t: number): void {
    const e = this.energy;
    const beat = 60 / this.bpm;
    // Brighter and fuller as you speed up.
    d.tone.frequency.setTargetAtTime(d.track.kind === "synth" ? 2200 + e * 9000 : 5000 + e * 15000, t, 0.4);
    if (d.source && !d.free) d.source.playbackRate.setTargetAtTime(this.bpm / this.naturalBpm(d.track), t, 0.2);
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
