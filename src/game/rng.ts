// Small seeded random number generator, so tests and replays are repeatable.
export class Rng {
  private s: number;
  constructor(seed: number) {
    this.s = (Math.floor(seed) >>> 0) || 1;
  }
  /** 0 <= n < 1 */
  next(): number {
    // mulberry32
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  pick<T>(a: readonly T[]): T {
    return a[Math.floor(this.next() * a.length)]!;
  }
  shuffle<T>(a: readonly T[]): T[] {
    const c = [...a];
    for (let i = c.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [c[i], c[j]] = [c[j]!, c[i]!];
    }
    return c;
  }
}
