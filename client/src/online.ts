// The line to the room server. Carries the game like the worker does, plus what the room says. A broken line mends itself.
import { WIRE } from '@shared/match';
import type { FromRoom, RoomState, Start, ToRoom } from '@shared/lobby';
import type { Transport } from '@shared/net';
import { loadProfile } from './profile';

declare const __BUILD__: string;
const build = __BUILD__;
const SEAT = 'deadweight.seat', TRY = 60_000;
const base = (import.meta.env.VITE_SERVER as string | undefined) || (location.origin);
const kept = (): { code: string; key: string } | null => { try { const s = JSON.parse(sessionStorage.getItem(SEAT) ?? 'null'); return typeof s?.code === 'string' && typeof s?.key === 'string' ? s : null; } catch { return null; } };
const keep = (s: { code: string; key: string } | null): void => { try { if (s) sessionStorage.setItem(SEAT, JSON.stringify(s)); else sessionStorage.removeItem(SEAT); } catch { /* private window */ } };

export class Online implements Transport {
  /** Is there a server at all? Without one, nothing about friends is shown. */
  there = false;
  room: RoomState | null = null;
  seat = -1;
  /** Which body each seat drives. */
  bodies: number[] = [];
  /** The line broke and is being mended. */
  lost = false;
  down = 0; up = 0;
  /** There and back, ms. */
  ping = 0;
  onRoom: () => void = () => {};
  onStart: (s: Start) => void = () => {};
  onSay: (seat: number, text: string) => void = () => {};
  onOver: (m: Extract<FromRoom, { t: 'over' }>) => void = () => {};
  onNo: (why: string) => void = () => {};
  onGone: () => void = () => {};
  /** The server goes down in so many seconds, and comes back. */
  onRestart: (seconds: number) => void = () => {};
  /** The server runs another build. The seat is kept, for the page that comes after this one. */
  onOld: (code: string) => void = () => {};
  /** Signed save envelope from the server, and whether a loaded save verified. */
  onSave: (envelope: Record<string, unknown> | null, weekly?: boolean, unverified?: boolean) => void = () => {};
  onSaveStatus: (verified: boolean, kid: string | null) => void = () => {};
  /** Slice 14 Stage 4: Host Mode relay hooks (when room server delegates simulation to host browser worker). */
  onHostControl: (m: Extract<FromRoom, { t: 'host-start' | 'host-join' | 'host-gone' | 'host-stop' }>) => void = () => {};
  onHostBinary: (gen: number, seat: number, payload: Uint8Array) => void = () => {};
  /** Corrections so far in this fight, for the server's totals. */
  fixes: () => number = () => 0;
  private fixed = 0;
  private ws: WebSocket | null = null;
  /** Pings since anything was heard: a line can die without a word. */
  private quiet = 0;
  private wanted = ''; private code = ''; private key = ''; private name = '';
  private gen = -1; private since = 0;
  private readonly box: Uint8Array[] = [];
  private readonly out = new Uint8Array(WIRE);

  constructor() { setInterval(() => { if (this.ws?.readyState === 1) { if (++this.quiet > 3) this.broke(this.ws); else { const n = this.fixes(); this.say({ t: 'ping', at: performance.now(), fixes: Math.max(0, n - this.fixed) }); this.fixed = n; } } }, 3000); }
  async look(): Promise<boolean> {
    try { const h = await (await fetch(`${base}/health`, { signal: AbortSignal.timeout(4000) })).json(); this.there = typeof h.rooms === 'number'; } catch { this.there = false; }
    return this.there;
  }
  /** The seat this tab had before it was reloaded. */
  get old(): string { return kept()?.code ?? ''; }
  get first(): boolean { return this.room?.host === this.seat; }

  make(name: string): void { this.name = name; this.open({ t: 'make', name, build }); }
  join(name: string, code: string): void { this.name = name; const k = kept(); this.open({ t: 'join', name, code, key: k?.code === code ? k.key : undefined, build }); }
  say(m: ToRoom): void { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  leave(): void { this.say({ t: 'leave' }); this.end(); }
  private end(seat = false): void { const { ws } = this; this.ws = null; ws?.close(); this.room = null; this.seat = -1; this.code = this.key = ''; this.lost = false; this.gen = -1; this.box.length = 0; if (!seat) keep(null); }

  private open(hello: ToRoom): void {
    this.wanted = hello.t === 'join' ? hello.code : '';
    const old = this.ws; this.ws = null; old?.close();
    const ws = this.ws = new WebSocket(`${base.replace(/^http/, 'ws')}/ws`);
    ws.binaryType = 'arraybuffer'; this.quiet = 0;
    ws.onopen = () => ws.send(JSON.stringify(hello));
    ws.onmessage = (e) => { if (this.ws === ws) { this.quiet = 0; if (typeof e.data === 'string') this.hear(JSON.parse(e.data) as FromRoom); else this.take(new Uint8Array(e.data as ArrayBuffer)); } };
    ws.onclose = (e) => this.broke(ws, e.code);
  }
  private broke(ws: WebSocket, code = 0): void {
    if (this.ws !== ws) return;
    this.ws = null; ws.close();
    // Another tab took the seat, or there never was one.
    if (!this.key || code === 4000) { const had = !!this.key; this.end(); if (had) this.onGone(); else this.onNo('line'); return; }
    if (!this.lost) { this.lost = true; this.since = performance.now(); this.onRoom(); }
    if (performance.now() - this.since > TRY) { this.end(); this.onGone(); return; }
    setTimeout(() => { if (!this.ws && this.key) this.open({ t: 'join', name: this.name, code: this.code, key: this.key, build }); }, 1500);
  }
  private hear(m: FromRoom): void {
    switch (m.t) {
      case 'seat': this.seat = m.seat; this.key = m.key; this.code = m.code; this.lost = false; keep({ code: m.code, key: m.key }); this.say({ t: 'blueprints', bits: loadProfile().blueprints }); break;
      case 'room': this.room = m.room; this.onRoom(); break;
      case 'start': this.gen = m.start.gen & 255; this.box.length = 0; this.down = this.up = 0; this.bodies = []; this.onStart(m.start); break;
      case 'who': this.bodies = m.bodies; this.onRoom(); break;
      case 'say': this.onSay(m.seat, m.text); break;
      case 'over': this.gen = -1; this.onOver(m); break;
      case 'save': this.onSave(m.envelope as unknown as Record<string, unknown> | null, m.weekly, m.unverified); break;
      case 'save-status': this.onSaveStatus(m.verified, m.kid); break;
      case 'host-start':
      case 'host-join':
      case 'host-gone':
      case 'host-stop':
        this.onHostControl(m);
        break;
      case 'no': {
        if (m.why === 'old') { this.end(true); this.onOld(this.wanted); break; }
        const had = this.lost; this.end(); if (had) this.onGone(); else this.onNo(m.why); break; }
      case 'restart': this.onRestart(m.seconds); break;
      case 'pong': this.ping = Math.round(performance.now() - m.at); break;
    }
  }
  private take(d: Uint8Array): void {
    this.down += d.length;
    if (d.length >= 4 && d[0] === 0xff) {
      this.onHostBinary(d[1], d[2] & 15, d.subarray(3));
      return;
    }
    if (d[0] !== this.gen) return;
    this.box.push(d.subarray(1));
    // A tab in the background reads nothing: keep only the latest second.
    if (this.box.length > 40) this.box.shift();
  }
  /** Send a multiplexed snapshot frame from host worker back to room server for a guest seat. */
  sendHostBinary(gen: number, seat: number, payload: Uint8Array): void {
    if (this.ws?.readyState !== 1 || this.ws.bufferedAmount > 16_000) return;
    const out = new Uint8Array(payload.byteLength + 3);
    out[0] = 0xff; out[1] = gen & 255; out[2] = seat & 15;
    out.set(payload, 3);
    this.up += out.byteLength;
    this.ws.send(out);
  }

  // Transport
  get pending(): boolean { return this.box.length > 0; }
  send(d: Uint8Array): void {
    // Nothing is queued on a stuck line; commands are repeated anyway.
    if (this.ws?.readyState !== 1 || this.gen < 0 || this.ws.bufferedAmount > 8000) return;
    this.out[0] = this.gen; this.out.set(d, 1); this.up += d.length + 1;
    this.ws.send(this.out.slice(0, d.length + 1));
  }
  receive(): Uint8Array | null { return this.box.shift() ?? null; }
}
