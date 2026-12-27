// The first drive (Slice 19, Stage 4): the first 4 km of somebody's first road, a tip at a time, each when it is of use. Pure, so it can be tested; drawn by the client.
/** What the coach can see of the drive. */
export interface Drive1 {
  /** Metres down the road. */
  at: number; dead: boolean;
  /** 0 the driver, 1 the passenger, 2 the gun, 3 and up the bed; -1 on foot. */
  seat: number; speed: number; gear: number; autoGears: boolean;
  /** The seat wheel is up. */
  wheel: boolean;
  flares: number; night: boolean;
  /** What the truck carries. */
  lights: boolean; lit: boolean; thumper: boolean;
  /** Something is about to break, or has; the bonnet stands up; hanging on the tow rope. */
  warn: boolean; fault: boolean; bonnet: boolean; towed: boolean;
  /** Metres to a closed road ahead, or -1. */
  block: number;
}
export type TipKey = 'interact' | 'grapple' | 'up' | 'down' | '';
export interface Tip { id: string; keys: readonly TipKey[]; text: string }
interface Lesson extends Tip {
  /** Now is the time for it; it has been done (or no longer matters). */
  when: (d: Drive1, was: Drive1) => boolean; done?: (d: Drive1, was: Drive1) => boolean;
  /** Seconds at most; trouble comes before everything else and needs no pause before it. */
  secs?: number; now?: boolean;
}
/** Metres: the leg ends here, though a roadblock may still come a little later. Seconds of peace between two tips, and the least each stays. */
export const LEG = { end: 4000, last: 6500, start: 400, gap: 6, least: 3 };

export const LESSONS: readonly Lesson[] = [
  { id: 'block', keys: [], text: 'Road closed: ram it, or stop beside it to search', now: true, secs: 14, when: (d) => d.block > 0 && d.block < 330, done: (d) => d.block < 0 },
  { id: 'warn', keys: [], text: 'Hear that? Something is about to break', now: true, secs: 6, when: (d) => d.seat >= 0 && d.warn, done: (d) => !d.warn },
  { id: 'bonnet', keys: ['interact'], text: 'Bonnet up: slam it shut', now: true, secs: 12, when: (d) => d.seat >= 0 && d.bonnet, done: (d) => !d.bonnet },
  { id: 'fault', keys: ['interact'], text: 'Broken: hit it until it works', now: true, secs: 12, when: (d) => d.seat >= 0 && d.fault && !d.warn && !d.bonnet, done: (d) => !d.fault },
  { id: 'gears', keys: ['up', 'down'], text: 'Gear up, gear down', secs: 14, when: (d) => d.seat === 0 && !d.autoGears && d.speed > 2, done: (d, was) => d.gear >= was.gear + 2 },
  { id: 'wheel', keys: ['interact'], text: 'Hold: seats and truck tools', when: (d) => d.seat >= 0 && d.at > 250, done: (d) => d.wheel },
  { id: 'flare', keys: ['interact'], text: 'Hold, then Flare: it draws them away', when: (d) => d.seat >= 0 && d.dead && d.flares > 0 && d.at > 700, done: (d, was) => d.flares < was.flares },
  { id: 'light', keys: ['interact'], text: 'Hold, then Searchlight: aim it by looking', when: (d) => d.seat === 1 && d.lights && !d.lit && d.at > 900, done: (d) => d.lit },
  { id: 'lightSeat', keys: [], text: 'Whoever rides in front aims the searchlight', secs: 6, when: (d) => d.seat !== 1 && d.seat >= 0 && d.lights && !d.lit && d.night && d.at > 1200, done: (d) => d.lit },
  { id: 'tow', keys: ['grapple'], text: 'On foot: hook the ring behind the truck, and be towed', secs: 9, when: (d) => d.at > 1800, done: (d) => d.towed },
  { id: 'thumper', keys: [], text: 'The Thumper on the bed loads whatever you carry to it', secs: 8, when: (d) => d.thumper && d.seat >= 0 && d.at > 2300 },
];

export class FirstDrive {
  /** What has been told already, by name. */
  readonly told = new Set<string>();
  tip: Lesson | null = null;
  over = false;
  private shown = 0; private rest = 2; private began = false; private was: Drive1 | null = null;
  /** Its few seconds: null for nothing to say. */
  step(d: Drive1, dt: number): Tip | null {
    if (this.over) return null;
    // Only from the start of a road: whoever comes in half-way has a crew to ask.
    if (!this.began) { if (d.at > LEG.start) { this.over = true; return null; } this.began = true; }
    if (this.tip) {
      this.shown += dt;
      if ((this.shown >= LEG.least && this.tip.done?.(d, this.was!)) || this.shown >= (this.tip.secs ?? 10)) { this.tip = null; this.rest = LEG.gap; }
      else if (!this.tip.now) { const q = this.next(d, true); if (q) { this.told.delete(this.tip.id); this.open(q, d); } }
    } else {
      this.rest -= dt;
      const q = this.next(d, this.rest > 0 || d.at > LEG.end);
      if (q) this.open(q, d);
      else if (d.at > LEG.last || (d.at > LEG.end && this.told.has('block'))) this.over = true;
    }
    return this.tip;
  }
  private open(q: Lesson, d: Drive1): void { this.tip = q; this.told.add(q.id); this.shown = 0; this.was = { ...d }; }
  private next(d: Drive1, urgent: boolean): Lesson | null {
    for (const q of LESSONS) if ((q.now || !urgent) && !this.told.has(q.id) && q.when(d, d)) return q;
    return null;
  }
}
