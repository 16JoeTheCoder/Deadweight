// Slice 10 Stage 3: Two-mechanic quick-fire repair jobs & Overclock quiz/battery system.
// Fair RTT timing (elapsed = cmdTick - issuedTick - min(15, rttTicks + queueTicks)),
// perfect (< 1.5 s, shrinking per step) = full step + streak bonus, slow = half step, wrong = spark + 1 s lockout.
// Two mechanics working on the same truck repair at ~1.7x one mechanic (0.85x each, not 2.0x).
import { Stat } from './tally.ts';
import { Broke, Ev, LOW_POWER, Move } from './contracts.ts';
import { Fault } from './fault-kinds.ts';
import { clamp, nextSeed, rand } from './math.ts';
import { PACK, TASK, presentQuestion, type QuestionRow } from './questions.ts';
import { DT, TICK_HZ } from './tuning.ts';
import { T, TRUCK_SCALE, TW, W0, WN } from './truck.ts';
import type { Vehicle } from './fleet.ts';
import type { Player, World } from './world.ts';

export const MAX_RTT_ALLOWANCE_TICKS = 15;
export const BASE_PERFECT_TICKS = Math.round(4.5 * TICK_HZ); // 270 ticks = 4.5 s (approachable under combat pressure)
export const MIN_PERFECT_TICKS = Math.round(2.8 * TICK_HZ); // 168 ticks = 2.8 s
export const WRONG_LOCKOUT_S = 0.6;

export interface MechanicJob {
  playerId: number;
  truckId: number;
  /** 'repair' (part 0..8) or 'overclock' (fills truck ocCharge). */
  kind: 'repair' | 'overclock';
  part: number;
  qIndex: number;
  choiceSeed: number;
  issuedTick: number;
  step: number;
  streak: number;
  lockout: number;
  progress: number;
}

export interface AnswerOutcome {
  ok: boolean;
  perfect: boolean;
  elapsedMs: number;
  applied: number;
  streak: number;
  done: boolean;
}

export class Mechanics {
  readonly w: World;
  readonly jobs = new Map<number, MechanicJob>();
  /** Its own questions, for tests; else the pack both ends hold. */
  private readonly own: readonly QuestionRow[] | null;
  get pack(): readonly QuestionRow[] { return this.own ?? PACK.rows; }
  private seed: number;

  constructor(w: World, seed = 1, pack: readonly QuestionRow[] | null = null) {
    this.w = w;
    this.seed = nextSeed(seed ^ 0x4d454348);
    this.own = pack;
  }

  private nextInt(hi: number): number { this.seed = nextSeed(this.seed); return Math.floor(rand(this.seed) * hi); }

  /** Count mechanics actively working on `truckId`. */
  workersOn(truckId: number): number {
    let n = 0;
    for (const j of this.jobs.values()) if (j.truckId === truckId && j.kind === 'repair') n++;
    return n;
  }

  /** Start a repair or overclock job for player `p` on `v` (max 2 mechanics per truck!). */
  start(p: Player, v: Vehicle, kind: 'repair' | 'overclock', part: number, tick: number): MechanicJob | null {
    if (!p.s.alive || !v.live || v.s[T.DEAD]) return null;
    if (kind === 'repair' && !this.jobs.has(p.id) && this.workersOn(v.id) >= 2) return null;
    const job: MechanicJob = {
      playerId: p.id, truckId: v.id, kind, part,
      qIndex: 0, choiceSeed: nextSeed(this.seed ^ tick ^ (p.id * 97)),
      issuedTick: tick, step: 0, streak: 0, lockout: 0, progress: 0,
    };
    job.qIndex = this.pick(job);
    this.jobs.set(p.id, job);
    // Propping the bonnet up on a stopped truck for engine/radiator/sump repair (Stage 2 item 9).
    if (kind === 'repair' && part <= 2 && Math.hypot(v.s[T.VX], v.s[T.VZ]) <= 1.5 && v.s[T.BONNET] !== 2) {
      v.s[T.BONNET] = 2;
      v.changed = v.touched = this.w.tick;
    }
    return job;
  }

  stop(playerId: number): void { this.jobs.delete(playerId); }
  /** Repairs & overclock mix visual hand tasks, clean quick maths, and approachable pack questions (difficulty <= 1). */
  private pick(job: MechanicJob): number {
    if (job.step % 2 === 0 && (job.kind === 'repair' || job.kind === 'overclock')) {
      return job.kind === 'repair' ? -(TASK + this.nextInt(100_000)) : -(1 + this.nextInt(100_000));
    }
    if (this.pack.length > 0) {
      for (let tries = 0; tries < 8; tries++) {
        const idx = this.nextInt(this.pack.length);
        if (this.pack[idx][1] <= 1) return idx;
      }
      return this.nextInt(this.pack.length);
    }
    return -(1 + this.nextInt(100_000));
  }
  /** How much is still to do, 0 to 1. */
  left(job: MechanicJob): number {
    const v = this.w.fleet.list[job.truckId];
    return !v ? 0 : clamp(job.kind === 'repair' ? this.partWear(v, job.part) : 1 - v.s[T.OC], 0, 1);
  }

  /** Score a mechanic's answer with fair RTT & command-queue allowance (capped at 15 ticks). */
  answer(p: Player, choice: number, cmdTick: number, rttTicks = 0, queueTicks = 0): AnswerOutcome | null {
    const job = this.jobs.get(p.id);
    if (!job || job.lockout > 0) return null;
    const v = this.w.fleet.list[job.truckId];
    if (!v || !v.live) { this.jobs.delete(p.id); return null; }

    const q = presentQuestion(this.pack, job.qIndex, job.choiceSeed);
    const allowance = Math.min(MAX_RTT_ALLOWANCE_TICKS, Math.max(0, Math.round(rttTicks + queueTicks)));
    const elapsedTicks = Math.max(1, cmdTick - job.issuedTick - allowance);
    const elapsedMs = (elapsedTicks / TICK_HZ) * 1000;
    const limitTicks = Math.max(MIN_PERFECT_TICKS, BASE_PERFECT_TICKS - job.step * 4);

    if (choice !== q.answer) {
      // Wrong answer: brief 0.6 s spark lockout without damaging the mechanic's arm.
      job.streak = 0;
      this.w.tally?.add(p.id, Stat.WRONG);
      job.lockout = WRONG_LOCKOUT_S;
      this.nextQuestion(job, cmdTick);
      return { ok: false, perfect: false, elapsedMs, applied: 0, streak: 0, done: false };
    }

    const perfect = elapsedTicks <= limitTicks;
    job.streak = perfect ? job.streak + 1 : 0;
    this.w.tally?.add(p.id, Stat.RIGHT); if (perfect) this.w.tally?.add(p.id, Stat.PERFECT);
    const streakBonus = job.streak >= 3 ? 1.15 : 1.0;
    // Two mechanics together repair at ~1.7x one mechanic (0.85x per mechanic)!
    const coopScale = job.kind === 'repair' && this.workersOn(v.id) >= 2 ? 0.85 : 1.0;
    const baseStep = perfect ? 0.32 : 0.22;
    const applied = baseStep * streakBonus * coopScale;

    let done = false;
    if (job.kind === 'repair') {
      if (!this.w.fleet.pay(p)) return { ok: true, perfect, elapsedMs, applied: 0, streak: job.streak, done: false };
      this.applyRepair(v, job.part, applied);
      // Engine work is loud and draws the dead!
      if (job.part === 0) this.w.noise(v.s[T.X], v.s[T.Y], v.s[T.Z], 65, p.id);
      done = this.partWear(v, job.part) <= 0.001;
    } else {
      // Overclock question adds a generous charge burst to `v.s[T.OC]`!
      v.s[T.OC] = clamp(v.s[T.OC] + applied * 1.65, 0, 1);
      v.touched = this.w.tick;
      done = v.s[T.OC] >= 0.99;
    }

    job.step++;
    job.progress = clamp(job.progress + applied, 0, 1);
    if (done) {
      this.jobs.delete(p.id);
      if (job.kind === 'repair') {
        if (job.part === 3 && v.s[T.FAULT] === Fault.GEARBOX) { v.s[T.FAULT] = v.s[T.LEFT] = 0; v.changed = v.touched = this.w.tick; }
        this.w.event(Ev.BROKE, p.id, v.id, Broke.MENDED | job.part, 0, p.s.x, p.s.y + 1, p.s.z, 0, 0);
      }
    }
    else this.nextQuestion(job, cmdTick);
    return { ok: true, perfect, elapsedMs, applied, streak: job.streak, done };
  }

  /** Drain seated riders' batteries evenly into truck `ocCharge`, NEVER below `LOW_POWER` (20)! */
  drainRidersToOverclock(v: Vehicle, dt = DT): number {
    if (!v.live || v.s[T.DEAD] || v.s[T.OC] >= 1) return 0;
    const donors: Player[] = [];
    for (const pid of v.seats) {
      if (pid < 0) continue;
      const p = this.w.byId(pid);
      if (p && p.s.alive && p.s.move === Move.SEAT && p.s.power > LOW_POWER) donors.push(p);
    }
    if (!donors.length) return 0;
    const perDonor = 8 * dt;
    let total = 0;
    for (const p of donors) {
      const give = Math.min(perDonor, p.s.power - LOW_POWER);
      if (give > 0) { p.s.power -= give; total += give; }
    }
    if (total > 0) {
      v.s[T.OC] = clamp(v.s[T.OC] + total * 0.012, 0, 1);
      v.touched = this.w.tick;
    }
    return total;
  }

  tick(): void {
    for (const job of this.jobs.values()) {
      if (job.lockout > 0) { job.lockout = Math.max(0, job.lockout - DT); if (!job.lockout) job.issuedTick = this.w.tick; }
      const p = this.w.byId(job.playerId), v = this.w.fleet.list[job.truckId];
      // Walked off, thrown off, or taken: the job is over.
      if (!p || !p.s.alive || !v?.live || p.s.pinned > 0 || (p.s.seat ? this.w.fleet.of(p) !== v : Math.hypot(v.s[T.X] - p.s.x, v.s[T.Z] - p.s.z) > 5.2 * TRUCK_SCALE || Math.hypot(v.s[T.VX], v.s[T.VZ]) > 1)) { this.jobs.delete(job.playerId); continue; }
      if (job.kind === 'overclock') this.drainRidersToOverclock(v);
      if (this.left(job) <= 0.001) this.jobs.delete(job.playerId);
    }
  }

  private nextQuestion(job: MechanicJob, tick: number): void {
    job.qIndex = this.pick(job);
    job.choiceSeed = nextSeed(this.seed ^ tick ^ (job.step * 131));
    job.issuedTick = tick;
  }

  private partWear(v: Vehicle, part: number): number {
    if (part >= 5 && part <= 8) return v.s[W0 + (part - 5) * WN + TW.FLAT];
    const map = [T.ENGINE, T.RADIATOR, T.SUMP, T.CLUTCH, T.TANK];
    return v.s[map[part] ?? T.ENGINE];
  }

  private applyRepair(v: Vehicle, part: number, amount: number): void {
    if (part >= 5 && part <= 8) {
      const o = W0 + (part - 5) * WN;
      v.s[o + TW.FLAT] = Math.max(0, v.s[o + TW.FLAT] - amount);
      v.s[o + TW.SPRUNG] = Math.max(0, v.s[o + TW.SPRUNG] - amount);
    } else {
      const map = [T.ENGINE, T.RADIATOR, T.SUMP, T.CLUTCH, T.TANK];
      const idx = map[part] ?? T.ENGINE;
      v.s[idx] = Math.max(0, v.s[idx] - amount);
      if (part === 2) v.s[T.OIL] = Math.min(1, v.s[T.OIL] + amount);
    }
    v.hull = Math.min(1, v.hull + amount * 0.25);
    v.changed = v.touched = this.w.tick;
  }
}
