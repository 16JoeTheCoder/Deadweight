// The page's end of the wire to the worker that runs the game.
import { WIRE, type Control, type FromHost, type MatchOptions, type Report, type ToHost } from '@shared/match';
import type { LegResult } from '@shared/road-types';
import type { Transport } from '@shared/net';

export class HostLink implements Transport {
  /** Traffic since the match began, and what a server tick costs (median and near-worst, ms). */
  down = 0; up = 0; tickMs = 0; tickWorst = 0;
  private readonly worker = new Worker(new URL('./host.worker.ts', import.meta.url), { type: 'module' });
  private gen = 0;
  private readonly waiting: { data: ArrayBuffer; n: number }[] = [];
  private readonly spare: ArrayBuffer[] = [];
  /** A leg of the road trip is over. */
  onResult: ((r: LegResult) => void) | null = null;
  /** Slice 14 Stage 4: Host Mode relay messages emitted by the local host worker. */
  onHostEvent: ((m: Extract<FromHost, { t: 'seat-snap' | 'seat-who' | 'seat-checkpoint' | 'seat-over' }>) => void) | null = null;
  private last: ArrayBuffer | null = null;
  private asked = 0;
  private readonly replies = new Map<number, (r: Report) => void>();

  constructor() {
    this.worker.onmessage = (e: MessageEvent<FromHost>) => {
      const m = e.data;
      if (m.t === 'snap') {
        this.spare.push(...m.back);
        if (m.gen !== this.gen) { this.spare.push(m.data); return; }
        this.down += m.n;
        this.waiting.push(m);
        // A tab in the background reads nothing: keep only the latest second.
        if (this.waiting.length > 40) this.spare.push(this.waiting.shift()!.data);
      } else if (m.t === 'perf') { this.tickMs = m.ms; this.tickWorst = m.worst; }
      else if (m.t === 'result') { if (m.gen === this.gen) this.onResult?.(m.result); }
      else if (m.t === 'seat-snap' || m.t === 'seat-who' || m.t === 'seat-checkpoint' || m.t === 'seat-over') { this.onHostEvent?.(m); }
      else { this.replies.get(m.id)?.(m.report); this.replies.delete(m.id); }
    };
    this.worker.onerror = (e) => console.error('host worker', e.message);
  }
  private post(m: ToHost, transfer: ArrayBuffer[] = []): void { this.worker.postMessage(m, transfer); }
  start(options: MatchOptions, seats?: number[]): void {
    this.down = this.up = 0;
    while (this.waiting.length) this.spare.push(this.waiting.pop()!.data);
    this.post({ t: 'start', gen: ++this.gen, options, ...(seats ? { seats } : {}) });
  }
  /** Forward Host Mode multi-seat commands to the worker. */
  hostStart(gen: number, options: MatchOptions, seats: number[]): void { this.gen = gen; this.post({ t: 'start', gen, options, seats }); }
  hostJoin(gen: number, seat: number, fresh: boolean): void { this.post({ t: 'seat-join', gen, seat, fresh }); }
  hostGone(gen: number, seat: number): void { this.post({ t: 'seat-gone', gen, seat }); }
  hostCmd(gen: number, seat: number, data: Uint8Array): void {
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    this.post({ t: 'seat-cmd', gen, seat, data: copy.buffer, n: copy.byteLength }, [copy.buffer]);
  }
  control(m: Control): void { this.post({ t: 'control', m }); }
  pause(on: boolean): void { this.post({ t: 'pause', on }); }
  private ask(t: 'step' | 'report'): Promise<Report> { return new Promise((done) => { this.replies.set(++this.asked, done); this.post({ t, id: this.asked }); }); }
  /** Run one server tick by hand; its snapshot has arrived when this resolves. */
  step(): Promise<Report> { return this.ask('step'); }
  report(): Promise<Report> { return this.ask('report'); }

  get pending(): boolean { return this.waiting.length > 0; }

  // Transport
  send(d: Uint8Array): void {
    const data = this.spare.pop() ?? new ArrayBuffer(WIRE);
    new Uint8Array(data).set(d);
    this.up += d.length;
    this.post({ t: 'cmd', gen: this.gen, data, n: d.length, back: [] }, [data]);
  }
  receive(): Uint8Array | null {
    if (this.last) { this.spare.push(this.last); this.last = null; }
    const m = this.waiting.shift();
    if (!m) return null;
    this.last = m.data;
    return new Uint8Array(m.data, 0, m.n);
  }
}
