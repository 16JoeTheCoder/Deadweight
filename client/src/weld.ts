// Welding a friend together: a head, five places, and which of them get the sound parts the scrap buys. Up while the key is held.
import { Op } from '@shared/contracts';
import { CHOOSING } from '@shared/pods';
import { icon, type Icon } from './icons';
import type { Input } from './input';

/** As they lie on the panel: limb index (see junk.ts), its picture. The left arm of the robot is on the right, as one looks at it. */
const PLACES: readonly (readonly [number, Icon])[] = [[3, 'arm'], [0, 'head'], [2, 'arm'], [5, 'leg'], [1, 'chassis'], [4, 'leg']];
/** The key for each limb index, in the order sound parts go on if nobody picks. */
const KEYS = [1, 3, 4, 5, 2];

export class WeldPanel {
  private readonly el = Object.assign(document.createElement('div'), { className: 'welder', hidden: true });
  private readonly slots: HTMLElement[]; private readonly bar: HTMLElement;
  private want: number[] = []; private most = 0; private input: Input | null = null; private was = '';
  constructor(root: HTMLElement) {
    this.el.innerHTML = `<div class="slots">${PLACES.map(([i, k]) => `<span class="${i ? '' : 'head'}">${icon(k)}${i ? `<kbd>${KEYS.indexOf(i) + 1}</kbd>` : ''}</span>`).join('')}</div><div class="weld"><div></div></div>`;
    this.slots = [...this.el.querySelectorAll<HTMLElement>('span')]; this.bar = this.el.querySelector('.weld div')!;
    root.append(this.el);
  }
  private readonly press = (n: number): void => {
    const i = KEYS[n];
    if (i === undefined || !this.most) return;
    // Picking one more than there are lets go of the one picked first.
    if (this.want.includes(i)) this.want = this.want.filter((k) => k !== i); else { this.want.push(i); if (this.want.length > this.most) this.want.shift(); }
    this.input!.op(Op.REBUILD, this.want.reduce((m, k) => m | (1 << k), CHOOSING));
  };
  /** `sound`: how many parts the scrap buys. */
  update(on: boolean, sound: number, u: number, input: Input): void {
    this.input = input; this.most = sound;
    if (this.el.hidden === on) { this.el.hidden = !on; this.want = KEYS.slice(0, sound); }
    // (The job panel, called just before, has let go of the number keys.)
    if (!on) return;
    input.answer = this.press;
    const state = `${this.want.join()}/${u.toFixed(2)}`;
    if (state === this.was) return;
    this.was = state;
    this.slots.forEach((s, k) => s.classList.toggle('sound', this.want.includes(PLACES[k][0])));
    this.bar.style.transform = `scaleX(${u.toFixed(2)})`;
  }
}
