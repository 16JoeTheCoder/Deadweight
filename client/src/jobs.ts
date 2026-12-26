// The repair and overclock panel: one question, four answers on the keys 1 to 4. Two of the tasks are drawn, not read: match the wire, set the valve.
// Plain DOM; written only when something changed. The page can mark an answer at once, since it holds the same questions as the server.
import { icon, type Icon } from './icons';
import type { Input } from './input';
import { loadPack } from './pack';
import { keyName, settings } from './settings';
import { Op } from '@shared/contracts';
import { BASE_PERFECT_TICKS, MIN_PERFECT_TICKS } from '@shared/mechanics';
import type { JobView } from '@shared/net';
import { PACK, presentQuestion, type ShuffledQuestion } from '@shared/questions';

/** By part, as the truck counts them: see `Broke`. */
const PART_ICONS: readonly Icon[] = ['engine', 'radiator', 'oil', 'clutch', 'fuel', 'tyre', 'tyre', 'tyre', 'tyre'];
/** Seconds after which an answer the server said nothing to may be given again (it was lost, or could not be paid for). */
const UNHEARD = 1.5;
const INK: Record<string, string> = { red: '#e5432c', blue: '#3f86e8', green: '#4fb35f', yellow: '#f7d33e', white: '#f7f2e6', orange: '#f58a1f' };

/** Drawn round a point `@`: nothing, dot, slash, cross, bar, two bars. */
const MARK: Record<string, string> = { red: '', blue: 'M@m-2 0h4M@m0 -2v4', green: 'M@m-4 4l8 -8', yellow: 'M@m-4 -4l8 8M@m-4 4l8 -8', white: 'M@m0 -6v12', orange: 'M@m-3 -6v12M@m3 -6v12' };

/** A wire or the plug that takes it: the first stripe over the second. */
function stripes(pair: string, plug: boolean): string {
  const [a, b] = pair.split('/').map((c) => INK[c]), w = plug ? 44 : 170;
  // Each colour has a mark of its own too, for eyes that do not tell them apart.
  const marks = (c: string, y: number): string => { let d = ''; for (let x = 11; x < w; x += 22) d += (MARK[c] ?? '').replace(/@/g, `${x} ${y}`); return d; }, [m, n] = pair.split('/');
  return `<svg viewBox="0 0 ${plug ? 64 : 200} 30" class="${plug ? 'plug' : 'wire'}"><path fill="${a}" d="M0 3h${w}v12H0z"/><path fill="${b}" d="M0 15h${w}v12H0z"/><path fill="none" stroke="#17110b" stroke-width="2" d="${marks(m, 9)}${marks(n, 21)}"/>${plug ? '<path fill="#8d8172" d="M44 0h9v30h-9zM53 6h11v5H53zM53 19h11v5H53z"/>' : '<path stroke="#c9a15c" stroke-width="3" d="M170 7l24-5M170 15h28M170 23l24 5"/>'}</svg>`;
}
/** A dial of eight steps over three quarters of a turn: with a needle, or with the mark it is to reach. */
function gauge(n: number, mark: boolean): string {
  const at = (step: number, r: number): string => { const a = ((-135 + step * 33.75) * Math.PI) / 180; return `${(Math.sin(a) * r).toFixed(1)} ${(-Math.cos(a) * r).toFixed(1)}`; };
  let ticks = '';
  for (let i = 0; i <= 8; i++) ticks += `M${at(i, 19)}L${at(i, 24)}`;
  return `<svg viewBox="-28 -28 56 ${mark ? 56 : 50}" class="gauge8"><circle r="27" fill="#0d0906" stroke="#8d8172" stroke-width="2"/><path stroke="#c7b596" stroke-width="2" d="${ticks}"/>${mark ? `<path fill="#ffd894" d="M0 0L${at(n - 0.45, 25)}L${at(n + 0.45, 25)}z"/>` : `<path stroke="#ff7a4d" stroke-width="4" d="M0 0L${at(n, 22)}"/>`}<circle r="4" fill="#f4ead8"/></svg>`;
}

export class JobPanel {
  private readonly el = Object.assign(document.createElement('div'), { className: 'job', hidden: true });
  private readonly head: HTMLElement; private readonly bar: HTMLElement; private readonly time: HTMLElement; private readonly streak: HTMLElement; private readonly quit: HTMLElement; private readonly ask: HTMLElement;
  private readonly answers: HTMLElement[];
  private input: Input | null = null;
  private q: ShuffledQuestion | null = null;
  private key = ''; private was = '';
  /** When our answer to this question went out (0: none yet). */
  private sent = 0;
  private locked = false;
  private right = false; private broke = false;

  constructor(root: HTMLElement) {
    this.el.innerHTML = `<div class="jobhead"><span class="jobicon"></span><i class="jobbar"><div></div></i><b class="streak"></b><span class="quit"></span></div><i class="jobtime"><div></div></i><div class="jobq"></div><div class="jobans">${[1, 2, 3, 4].map((n) => `<span><kbd>${n}</kbd><b></b></span>`).join('')}</div>`;
    root.append(this.el);
    const get = (c: string): HTMLElement => this.el.querySelector(`.${c}`)!;
    this.head = get('jobicon'); this.bar = get('jobbar').firstElementChild as HTMLElement; this.time = get('jobtime'); this.streak = get('streak'); this.quit = get('quit'); this.ask = get('jobq');
    this.answers = [...this.el.querySelectorAll<HTMLElement>('.jobans span')];
    void loadPack();
  }

  /** Key 1 to 4 while a job is up: one answer to each question. */
  private readonly press = (n: number): void => {
    if (n > 3 || !this.q || this.sent || this.locked) return;
    this.sent = performance.now(); this.right = n === this.q.answer; this.broke = false;
    this.input!.op(Op.REPAIR_ANSWER, n);
    this.answers[n].className = n === this.q.answer ? 'right' : 'wrong';
  };

  update(job: JobView | null, tick: number, input: Input): void {
    this.input = input;
    input.answer = job ? this.press : null;
    // A question from the pack waits for the pack.
    const on = !!job && (job.qIndex < 0 || PACK.rows.length > 0);
    if (this.el.hidden === on) { this.el.hidden = !on; if (!on) { this.q = null; this.key = this.was = ''; this.locked = false; this.el.classList.remove('locked'); } }
    if (!job || !on) return;
    const key = `${job.qIndex}:${job.choiceSeed}`;
    if (key !== this.key) { this.key = key; this.show(presentQuestion(PACK.rows, job.qIndex, job.choiceSeed)); }
    // Right, and yet nothing came of it: there was no scrap left to pay with.
    else if (this.sent && performance.now() - this.sent > UNHEARD * 1000) { this.broke = this.right && job.repair; this.clearPick(); }
    const locked = job.lockout > 0;
    if (locked !== this.locked) { this.locked = locked; this.el.classList.toggle('locked', locked); }
    const span = Math.max(MIN_PERFECT_TICKS, BASE_PERFECT_TICKS - job.step * 6), left = locked ? 1 : Math.max(0, 1 - (tick - job.issued) / span);
    const part = job.repair ? PART_ICONS[job.part] ?? 'repair' : 'power';
    const state = `${part}/${(1 - job.left).toFixed(2)}/${left.toFixed(2)}/${job.streak}/${this.broke}/${keyName(settings.binds.interact)}`;
    if (state === this.was) return;
    this.was = state;
    if (this.head.dataset.icon !== part) { this.head.dataset.icon = part; this.head.innerHTML = icon(part); }
    this.bar.style.transform = `scaleX(${(1 - job.left).toFixed(2)})`;
    this.time.classList.toggle('late', left <= 0);
    (this.time.firstElementChild as HTMLElement).style.transform = `scaleX(${left.toFixed(2)})`;
    this.streak.innerHTML = this.broke ? `${icon('scrap')}0` : job.streak >= 3 ? `${icon('heat')}${job.streak}` : '';
    this.quit.innerHTML = `<kbd>${keyName(settings.binds.interact)}</kbd>${icon('lost')}`;
  }

  private clearPick(): void { this.sent = 0; for (const a of this.answers) a.className = ''; }
  private show(q: ShuffledQuestion): void {
    this.q = q; this.clearPick();
    const wires = q.subject === 'wires', valve = q.subject === 'valve';
    if (wires) this.ask.innerHTML = stripes(q.prompt, false); else if (valve) this.ask.innerHTML = gauge(Number(q.prompt), true); else this.ask.textContent = q.prompt;
    this.el.classList.toggle('hands', wires || valve);
    this.answers.forEach((a, i) => {
      const b = a.lastElementChild as HTMLElement, c = q.choices[i];
      if (wires) b.innerHTML = stripes(c, true); else if (valve) b.innerHTML = gauge(Number(c), false); else b.textContent = c;
    });
  }
}
