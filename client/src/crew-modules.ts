// How the modules that a crew works by hand move: the Thumper with its rack, breech and recoil, the arm socket's gun, the man-sling's arm.
// Pure numbers into a ModuleSolver, so that truck-modules.ts only has to call it.
import type { ModuleSolver } from './module-links';

/** What the truck's state and the last events say about them. Angles are the truck's own: to the right, and down. */
export interface CrewModuleParams {
  gunYaw: number; gunPitch: number; shells: number; breech: number; armed: boolean;
  /** Seconds since the Thumper went off, and since the loader's last beat. */
  shot: number; beat: number;
  sockYaw: number; sockPitch: number; sockArm: boolean; sockShot: number; /** The owner's own arm is drawn there. */ sockOwn: boolean;
  /** Seconds since the latch of the man-sling was pulled. */
  flung: number;
}
export const newCrewParams = (): CrewModuleParams => ({ gunYaw: 0, gunPitch: -0.12, shells: 4, breech: 0, armed: false, shot: 99, beat: 99, sockYaw: Math.PI, sockPitch: 0.05, sockArm: false, sockShot: 99, sockOwn: false, flung: 99 });

const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const smooth = (v: number): number => { v = clamp(v, 0, 1); return v * v * (3 - 2 * v); };
const yawOf = (q: ArrayLike<number>): number => 2 * Math.atan2(q[1], q[3]);

export class CrewPose {
  private readonly s: ModuleSolver; private readonly id: string;
  private readonly at: Record<string, number> = {};
  private readonly restYaw: number;
  private key = NaN; private lever = 1.3; private recoil = 0; private arm = 0;
  constructor(id: string, s: ModuleSolver) {
    this.id = id; this.s = s;
    for (const n of ['yaw', 'pitch', 'barrel', 'breech', 'shell0', 'shell1', 'shell2', 'shell3', 'gun', 'arm', 'latch', 'cables', 'fx_arm']) this.at[n] = s.indexByName.get(n) ?? -1;
    this.restYaw = this.at.yaw >= 0 ? yawOf(s.nodes[this.at.yaw].rotation) : 0;
  }
  /** Lets the moving parts go on; true when the skeleton has to be solved again. */
  step(p: CrewModuleParams, dt: number, turned: number): boolean {
    let key: number;
    if (this.id === 'thumper') {
      const open = p.breech > 0 && p.breech < 2 || (!p.breech && !p.armed) ? 1.3 : 0;
      this.lever += (open - this.lever) * (1 - Math.exp(-dt * (open ? 9 : 26)));
      // Back at once, forward slowly.
      this.recoil = p.shot < 0.05 ? p.shot / 0.05 : 1 - smooth((p.shot - 0.05) / 0.7);
      key = p.gunYaw * 7919 + p.gunPitch * 104.7 + this.lever * 11.3 + this.recoil * 3.1 + p.shells * 1000 + p.breech * 77 + (p.breech === 1 ? Math.min(p.beat, 0.4) : 0);
    } else if (this.id === 'armsocket') {
      this.recoil = p.sockShot < 0.12 ? 1 - p.sockShot / 0.12 : 0;
      key = p.sockYaw * 7919 + p.sockPitch * 104.7 + this.recoil * 3 + Number(p.sockArm) * 50 + Number(p.sockOwn) * 90 + turned;
    } else {
      // Over it goes in an eighth of a second; the winch brings it down again.
      this.arm = p.flung < 0.12 ? p.flung / 0.12 : 1 - smooth((p.flung - 0.5) / 1.6);
      key = this.arm * 97;
    }
    if (Math.abs(key - this.key) < 1e-4) return false;
    this.key = key;
    return true;
  }
  /** Writes the pose; call after `resetPose`, before `updateLinks`. */
  write(p: CrewModuleParams, turned: number): void {
    const { s, at } = this, rot = (n: string, axis: number, v: number): void => { if (at[n] >= 0) s.deltaRot[at[n] * 3 + axis] = v; };
    if (this.id === 'thumper') {
      rot('yaw', 1, p.gunYaw); rot('pitch', 0, p.gunPitch);
      s.deltaPos[at.barrel * 3 + 2] = -0.3 * this.recoil;
      rot('breech', 0, this.lever);
      for (let i = 0; i < 4; i++) {
        const k = at[`shell${i}`];
        // The one the loader has taken lies behind the open breech, then it is in.
        const taken = i === p.shells && p.breech === 1;
        s.visible[k] = Number(i < p.shells || taken);
        if (!taken) continue;
        const u = smooth(p.beat / 0.35), sin = Math.sin(p.gunYaw), cos = Math.cos(p.gunYaw), n = s.nodes[k].translation, back = -0.98;
        s.deltaPos[k * 3] = (sin * back - n[0]) * u; s.deltaPos[k * 3 + 1] = (1.22 - n[1]) * u + Math.sin(u * Math.PI) * 0.12; s.deltaPos[k * 3 + 2] = (cos * back + 0.02 - n[2]) * u;
        s.deltaRot[k * 3] = (Math.PI / 2 + p.gunPitch) * u; s.deltaRot[k * 3 + 1] = p.gunYaw * u;
      }
    } else if (this.id === 'armsocket') {
      rot('yaw', 1, p.sockYaw - this.restYaw - turned); rot('gun', 0, p.sockPitch - 0.05 * this.recoil);
      s.deltaPos[at.gun * 3 + 2] = -0.05 * this.recoil;
      // The arm itself is drawn apart, in its owner's paint (socket-view.ts); the model's own stands in until that is there.
      if (at.fx_arm >= 0) s.visible[at.fx_arm] = Number(p.sockArm && !p.sockOwn);
      if (at.cables >= 0) s.visible[at.cables] = 1;
    } else { rot('arm', 0, -1.25 * this.arm); rot('latch', 2, -0.9 * this.arm); }
  }
}
