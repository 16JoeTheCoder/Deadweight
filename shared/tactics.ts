// A small evolved network that nudges tactical choices: how far to fight, how long to lean out, when to hide, which play to run.
// It never touches aim, reactions or senses, and every nudge is bounded. An empty network changes nothing.
// Trained offline by shared/train/neat.ts; the game only ever reads the frozen result.
import { BRAINS } from './brains.ts';

export const In = { BIAS: 0, HURT: 1, PINNED: 2, GUNS: 3, FOES: 4, FRIENDS: 5, FAR: 6, STALE: 7, COVER: 8, AMMO: 9, ODDS: 10,
  /** The ground itself, so the same habits work on maps nobody trained on: how far one sees from here, cover near me and near them, and who stands higher. */
  OPEN: 11, CLUTTER: 12, THEIRS: 13, ABOVE: 14, COUNT: 15 } as const;
export const Out = {
  RANGE: 0, REACH: 1, PEEK: 2, TUCK: 3, SHY: 4, BOLD: 5, LOW: 6, FOCUS: 7, STAY: 8, STALK: 9,
  /** One per play in `Play` (PIN to RUSH), read from the leader's network. */
  PLAY: 10, COUNT: 16,
} as const;

/** Connections [from, to, weight]: inputs first, then outputs, then hidden nodes in an order that can be worked out left to right. */
export interface Brain { hidden: number[]; links: [number, number, number][] }

export class Tactics {
  readonly out = new Float64Array(Out.COUNT);
  readonly in = new Float64Array(In.COUNT);
  private readonly value: Float64Array;
  private readonly order: Int32Array;
  private readonly from: Int32Array; private readonly weight: Float64Array; private readonly start: Int32Array;

  constructor(b: Brain) {
    const ids = [...b.hidden, ...Array.from({ length: Out.COUNT }, (_, i) => In.COUNT + i)];
    this.value = new Float64Array(Math.max(In.COUNT + Out.COUNT, ...b.hidden.map((h) => h + 1)));
    this.order = Int32Array.from(ids);
    const from: number[] = [], weight: number[] = [], start = [0];
    for (const id of ids) { for (const [f, t, w] of b.links) if (t === id) { from.push(f); weight.push(w); } start.push(from.length); }
    this.from = Int32Array.from(from); this.weight = Float64Array.from(weight); this.start = Int32Array.from(start);
  }
  think(): void {
    const { value, order, from, weight, start } = this;
    for (let i = 0; i < In.COUNT; i++) value[i] = this.in[i];
    for (let n = 0; n < order.length; n++) {
      let sum = 0;
      for (let k = start[n]; k < start[n + 1]; k++) sum += value[from[k]] * weight[k];
      value[order[n]] = Math.tanh(sum);
    }
    for (let i = 0; i < Out.COUNT; i++) this.out[i] = value[In.COUNT + i];
  }
  /** A factor between 1/most and most; 1 when the network has nothing to say. */
  times(o: number, most: number): number { return Math.exp(this.out[o] * Math.log(most)); }
}
export const NOTHING: Brain = { hidden: [], links: [] };
export const brainFor = (robot: boolean): Brain => (robot ? BRAINS.robot : BRAINS.human);
