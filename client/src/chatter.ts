// What the robots say aloud: pings, what they see first, and what happens to them. Words and voices are in assets/voice; here is only who says what, and when.
import { Broke, Ev, Move, Note, allied, machine, type GameEvent } from '@shared/contracts';
import { SPEAKER } from '@shared/junk';
import { ZKind, isAbom } from '@shared/horde';
import type { ClientSession, View } from '@shared/net';
import { RoadPhase } from '@shared/road-types';
import type { Sound } from './audio';
import { Voices } from './voice';

const KIND: Record<number, string> = { [ZKind.RUNNER]: 'runner', [ZKind.LEAPER]: 'leaper', [ZKind.YOKE]: 'yoke', [ZKind.TRAWLER]: 'trawler', [ZKind.LANDSLIDE]: 'landslide' };
/** Seconds between looks round, before the same kind is called out again, how far off it is noticed (m), and how many runners are a horde. */
const LOOK = 0.5, QUIET = 28, SEEN = 110, HORDE = 16;

export class Chatter {
  readonly voices: Voices;
  private readonly sound: Sound;
  private readonly ear = { x: 0, y: 0, z: 0, yaw: 0 };
  /** When each thing was last about, so that only news is called out. */
  private readonly last = new Map<string, number>();
  private t = 0; private next = 0; private phase = 0; private low = false; private fire = false; private heads = false;
  on = true;
  constructor(sound: Sound) { this.sound = sound; this.voices = new Voices(() => sound.context, () => sound.talk); }
  clear(): void { this.last.clear(); this.phase = 0; this.low = this.fire = this.heads = false; }

  /** One robot speaks; with a junk voice box it can only honk. */
  say(s: ClientSession, v: View | undefined, keys: string[], volume = 1): void {
    if (!this.on || !v || !machine(v.team)) return;
    const mine = v === s.self;
    if (v.junk & SPEAKER) { this.sound.play('horn', 0.5, 1.3 + (v.id % 5) * 0.12, mine ? undefined : v, 40); return; }
    this.voices.say(v.id % 6, keys, mine ? undefined : v, mine ? undefined : this.ear, mine ? volume * 0.75 : volume);
  }
  /** Left or right as seen from where the listener is going. */
  private way(s: ClientSession, x: number, z: number): string {
    const t = s.truck, yaw = t ? Math.atan2(t.axes[6], t.axes[8]) : this.ear.yaw, a = Math.atan2(x - this.ear.x, z - this.ear.z) - yaw, d = Math.atan2(Math.sin(a), Math.cos(a));
    return Math.abs(d) < 0.55 ? 'ahead' : Math.abs(d) > 2.4 ? 'behind' : d > 0 ? 'right' : 'left';
  }
  /** What stands where somebody pointed. */
  private at(s: ClientSession, x: number, y: number, z: number): string {
    let best = 3, what = 'here';
    for (const q of s.zombies) if (q.present && Math.abs(q.y - y) < 4) { const d = Math.hypot(q.x - x, q.z - z) - (isAbom(q.kind) ? 1.5 : 0); if (d < best) { best = d; what = KIND[q.kind]; } }
    if (what === 'here') for (const t of s.trucks) if (t.present && Math.hypot(t.now[0] - x, t.now[2] - z) < 3.2) what = this.foe(s, t.id) ? 'raider' : 'truck';
    return what;
  }
  private foe(s: ClientSession, truck: number): boolean {
    for (const r of s.remotes.values()) if (r.view.present && r.view.seat && (r.view.seat - 1) >> 4 === truck) return !allied(r.view.team, s.team);
    return false;
  }
  /** One of the crew close by: the nearest first, now and then another. */
  private mate(s: ClientSession): View {
    let best: View = s.self, d = 40;
    for (const r of s.remotes.values()) { const v = r.view; if (!v.present || !v.alive || !allied(v.team, s.team) || !machine(v.team)) continue; const l = Math.hypot(v.x - this.ear.x, v.z - this.ear.z) + Math.random() * 6; if (l < d) { d = l; best = v; } }
    return best;
  }

  event(e: GameEvent, s: ClientSession, v: View | undefined): void {
    if (!this.on || !v || !allied(v.team, s.team)) return;
    switch (e.type) {
      case Ev.MARK: if (e.bits) break; { const what = this.at(s, e.x, e.y, e.z); this.last.set(what, this.t); this.say(s, v, [e.other < 255 ? 'raider' : what, this.way(s, e.x, e.z)]); } break;
      case Ev.NOTE: if (e.bits === Note.GO) this.say(s, this.mate(s), ['checkpoint']); else if (e.bits === Note.HOLD) this.say(s, this.mate(s), ['stop']); break;
      case Ev.DOWN: this.say(s, v, ['down']); break;
      case Ev.POP: if (e.pitch > 0) this.say(s, v, ['pod']); break;
      case Ev.CARRY: if (e.bits === 3) this.say(s, v, ['caught']); break;
      case Ev.SPAWN: if (e.bits) this.say(s, v, [e.value >= 1 ? 'rebuilt' : 'junkbody']); break;
      case Ev.WAKE: case Ev.LEND: this.say(s, v, ['thanks'], 0.9); break;
      case Ev.RELOAD: if (v !== s.self && Math.random() < 0.12) this.say(s, v, ['reload'], 0.7); break;
      case Ev.BROKE: if (!(e.bits & Broke.MENDED) && s.truck?.id === e.other && e.value >= 1) { const what = e.bits & 15; if (what === Broke.ENGINE) this.say(s, this.mate(s), ['engine']); else if (what >= Broke.TYRE && what < Broke.WRECK) this.say(s, this.mate(s), ['tyre']); } break;
    }
  }

  update(dt: number, s: ClientSession, cam: { x: number; y: number; z: number; yaw: number }): void {
    this.ear.x = cam.x; this.ear.y = cam.y; this.ear.z = cam.z; this.ear.yaw = cam.yaw;
    this.voices.tick();
    this.t += dt;
    if (!this.on || this.t < this.next) return;
    this.next = this.t + LOOK;
    this.look(s);
    const { truck, road } = s;
    if (truck) {
      if (truck.fuel < 0.15 && !this.low) this.say(s, this.mate(s), ['fuel']);
      if (truck.fire && !this.fire) this.say(s, this.mate(s), ['fire']);
      this.low = truck.fuel < 0.18; this.fire = truck.fire;
    }
    const over = road?.phase ?? 0;
    if (over !== this.phase) { if (over === RoadPhase.WON) this.say(s, this.mate(s), ['win']); else if (over === RoadPhase.LOST) this.say(s, this.mate(s), ['lose']); this.phase = over; }
    let crew = 0, up = 0;
    const one = (v: View): void => { if (v.present && v.alive && allied(v.team, s.team)) { crew++; if (v.move !== Move.HEAD && v.move !== Move.CARRIED && v.mask > 1) up++; } };
    one(s.self); for (const r of s.remotes.values()) one(r.view);
    const heads = crew > 1 && !up;
    if (heads && !this.heads) this.say(s, s.self, ['allheads']);
    this.heads = heads;
  }
  private look(s: ClientSession): void {
    let runners = 0, rx = 0, rz = 0;
    for (const q of s.zombies) {
      if (!q.present) continue;
      const d = Math.hypot(q.x - this.ear.x, q.z - this.ear.z);
      if (q.kind === ZKind.RUNNER) { if (d < 60) { runners++; rx += q.x; rz += q.z; } } else if (d < SEEN) this.spot(s, KIND[q.kind], q.x, q.z);
    }
    if (runners >= HORDE) this.spot(s, 'horde', rx / runners, rz / runners);
    for (const t of s.trucks) if (t.present && !t.dead && t !== s.truck && this.foe(s, t.id)) this.spot(s, 'raider', t.now[0], t.now[2]);
  }
  private spot(s: ClientSession, what: string, x: number, z: number): void {
    const was = this.last.get(what);
    this.last.set(what, this.t);
    if (was === undefined || this.t - was > QUIET) this.say(s, this.mate(s), [what, this.way(s, x, z)]);
  }
}
