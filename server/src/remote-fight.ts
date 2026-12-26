// Slice 14 Stage 4: Host Mode — when the room server's admission refuses a new fight, the room host runs the simulation
// locally in their browser worker and the room server relays seat inputs/snapshots through this `RemoteFight` adapter.
// Implements the exact same `Fight` interface (`join`, `gone`, `input`, `stop`) as a server-side worker fight!
import type { MatchOptions } from '../../shared/match.ts';
import type { LegResult, OpenCheckpoint } from '../../shared/road-types.ts';
import type { Fight, FightEvents } from './room.ts';

/** Wire messages between server `RemoteFight` and the host browser's worker relay. */
export type ToHostRelay =
  | { t: 'host-start'; gen: number; options: MatchOptions; seats: number[] }
  | { t: 'host-join'; gen: number; seat: number; fresh: boolean }
  | { t: 'host-gone'; gen: number; seat: number }
  | { t: 'host-stop'; gen: number };

export type FromHostRelay =
  | { t: 'host-who'; gen: number; bodies: number[] }
  | { t: 'host-checkpoint'; gen: number; cp: OpenCheckpoint }
  | { t: 'host-over'; gen: number; result: LegResult | null; won: boolean; wave: number; progress: number };

/** Binary framing marker for host-mode multiplexed packets: `[0xff, gen & 255, seat & 15, ...payload]`. */
export const HOST_BIN_TAG = 0xff;

export function packHostFrame(gen: number, seat: number, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(payload.byteLength + 3);
  out[0] = HOST_BIN_TAG;
  out[1] = gen & 255;
  out[2] = seat & 15;
  out.set(payload, 3);
  return out;
}

export function unpackHostFrame(frame: Uint8Array): { gen: number; seat: number; payload: Uint8Array } | null {
  if (frame.byteLength < 4 || frame[0] !== HOST_BIN_TAG) return null;
  return { gen: frame[1], seat: frame[2] & 15, payload: frame.subarray(3) };
}

export interface HostSocket {
  sendControl(m: ToHostRelay): void;
  sendBinary(frame: Uint8Array): void;
}

/**
 * Server-side `Fight` adapter that delegates simulation to the host player's browser worker.
 * - Switching to host mode is only permitted at a truck/lobby/checkpoint (never mid-fight).
 * - If the host drops, `hostDropped()` cleanly aborts the fight so the room resumes at the last checkpoint.
 * - Saves produced by a host-mode fight are marked unverified (`verified: false`).
 */
export class RemoteFight implements Fight {
  readonly gen: number;
  readonly hostSeat: number;
  readonly hostMode = true;
  private readonly socket: HostSocket;
  private readonly on: FightEvents;
  private stopped = false;

  constructor(hostSeat: number, socket: HostSocket, options: MatchOptions, gen: number, seats: number[], on: FightEvents) {
    this.hostSeat = hostSeat;
    this.socket = socket;
    this.gen = gen;
    this.on = on;
    this.socket.sendControl({ t: 'host-start', gen, options, seats });
  }

  join(seat: number, fresh: boolean): void {
    if (this.stopped) return;
    this.socket.sendControl({ t: 'host-join', gen: this.gen, seat, fresh });
  }

  gone(seat: number): void {
    if (this.stopped) return;
    if (seat === this.hostSeat) {
      // Host dropped mid-run -> abort cleanly so the room resumes at its last saved checkpoint.
      this.stopped = true;
      this.on.crash();
      return;
    }
    this.socket.sendControl({ t: 'host-gone', gen: this.gen, seat });
  }

  input(seat: number, data: Uint8Array): void {
    if (this.stopped) return;
    this.socket.sendBinary(packHostFrame(this.gen, seat, data));
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.socket.sendControl({ t: 'host-stop', gen: this.gen });
  }

  /** Deliver a multiplexed snapshot frame coming back from the host browser to a guest seat. */
  receiveBinary(frame: Uint8Array): boolean {
    if (this.stopped) return false;
    const u = unpackHostFrame(frame);
    if (!u || u.gen !== (this.gen & 255)) return false;
    // Prepend normal gen byte expected by `Line.game(data)`.
    const out = new Uint8Array(u.payload.byteLength + 1);
    out[0] = this.gen & 255;
    out.set(u.payload, 1);
    this.on.out(u.seat, out);
    return true;
  }

  /** Deliver control reports (bodies, checkpoint, over) from the host browser. */
  receiveControl(m: FromHostRelay): void {
    if (this.stopped || m.gen !== this.gen) return;
    if (m.t === 'host-who') this.on.who(m.bodies);
    else if (m.t === 'host-checkpoint') this.on.checkpoint?.(m.cp);
    else if (m.t === 'host-over') { this.stopped = true; this.on.over(m.result, m.won, m.wave, m.progress); }
  }
}
