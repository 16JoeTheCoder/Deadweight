// Test hooks: window.__DW__ for scripts, F-keys for people, and a slider panel (`) in development.
import { FULL_BODY_MASK, LIMB_NAMES, LimbBit, MOVE_NAMES, isPlate, type Cmd, type LimbName } from '@shared/contracts';
import { TUNING } from '@shared/tuning';
import type { Control } from '@shared/match';
import type { Game } from './game';
import { movingLights } from './moving-lights';

export function installDebug(game: Game): void {
  // The session changes with the level, so always read it from the game. The world itself lives in the worker.
  const { input, link } = game;
  const sever = (name: LimbName, id = -1) => link.control({ k: 'sever', id, bit: LimbBit[name] });
  const nextPlate = () => { const n = LIMB_NAMES.find((k) => isPlate(LimbBit[k]) && game.session.s.mask & LimbBit[k]); if (n) sever(n); };
  const reset = () => link.control({ k: 'reset' });
  const keys: Record<string, () => void> = {
    F1: () => sever('ARM_L'), F2: () => sever('ARM_R'), F3: () => sever('LEG_L'), F4: () => sever('LEG_R'), F6: nextPlate, F8: reset,
    F9: () => { game.navShown = !game.navShown; },
    F10: () => { game.hud.showInfo = !game.hud.showInfo; },
    F7: () => link.control({ k: 'hurt', bit: LimbBit.TORSO, amount: 10 }),
  };
  if (import.meta.env.DEV) keys.Backquote = () => togglePanel(game);
  input.onKey = (code) => { const f = keys[code]; f?.(); return !!f; };

  const round = (n: number) => +n.toFixed(3);
  const api = {
    game,
    /** Replace the keyboard: any of mx, mz, yaw, pitch, buttons, slot. Pass null to give control back. */
    input: (c: Partial<Cmd> | null) => { input.script = c; },
    /** Stop the clock; then step(n) runs n ticks and draws one frame. */
    pause: (on = true) => { game.paused = on; game.hold(); },
    step: async (ticks = 1) => { for (let i = 0; i < ticks; i++) { game.tick(); await link.step(); if (i < ticks - 1) game.settle(); } game.frame(1 / 60); },
    teleport: (x: number, y: number, z: number, yaw = 0, pitch = 0, all = false) => {
      link.control({ k: 'teleport', x, y, z, all });
      input.yaw = yaw; input.pitch = pitch;
    },
    look: (yaw: number, pitch = 0) => { input.yaw = yaw; input.pitch = pitch; },
    third: (on: boolean) => { game.third = on; },
    /** Watch the player from outside; null to stop. */
    orbit: (yaw: number | null, pitch = 0.15, distance = 3.2) => { game.orbit = yaw === null ? null : [yaw, pitch, distance]; },
    sever, reset, op: (op: number, arg = 0) => input.op(op, arg),
    hurt: (name: LimbName, amount: number) => link.control({ k: 'hurt', bit: LimbBit[name], amount }),
    shoot: (on: boolean) => link.control({ k: 'rules', rules: { shoot: on } }),
    /** An ultimate, a core, a broken truck part, some of the dead: see `Control` in match.ts. */
    give: (what: Omit<Extract<Control, { k: 'give' }>, 'k'>) => link.control({ k: 'give', ...what }),
    net: (rttMs: number, lossPct = 0) => { link.control({ k: 'net', rttMs, lossPct }); },
    /** Our own predicted state, and the worker's truth about everyone else. */
    state: async () => {
      const { session } = game, s = session.s, truth = await link.report();
      return {
        move: MOVE_NAMES[s.move], pos: [s.x, s.y, s.z].map(round), vel: [s.vx, s.vy, s.vz].map(round), speed: round(Math.hypot(s.vx, s.vz)),
        yaw: round(s.yaw), pitch: round(s.pitch), grounded: !!s.grounded, crouched: !!s.crouched, rope: s.rope, fluid: round(s.fluid), parts: s.parts, cover: s.cover, peek: round(s.peek), lean: round(s.lean), alive: !!s.alive,
        weapon: s.weapon, ammo: [s.ammo0, s.ammo1, s.ammo2], reloading: round(s.reloadT), ads: round(s.ads), charge: round(s.charge),
        missing: LIMB_NAMES.filter((n) => !(s.mask & LimbBit[n])), whole: s.mask === FULL_BODY_MASK, corrections: session.corrections,
others: truth.bodies.filter((p) => p.id !== session.id), self: truth.bodies.find((p) => p.id === session.id), tick: truth.tick,
      };
    },
    perf: () => ({
      fps: Math.round(game.stage.engine.getFps()), cpuFrameMs: round(game.frameMs), gpuMs: round(game.stage.gpuMs()), predictMs: round(game.simMs), simMs: round(link.tickMs), simWorstMs: round(link.tickWorst), draws: game.draws(),
      mlCount: movingLights.count, mlFlares: movingLights.flareCount,
      renderer: game.stage.engine.getGlInfo().renderer, downBytes: link.down, upBytes: link.up, simSeconds: round(game.now),
    }),
  };
  (window as unknown as { __DW__: typeof api }).__DW__ = api;
}

let panel: HTMLElement | null = null;
/** Sliders over every number in shared/tuning.ts. Changes go to the worker too, so they apply at once. */
function togglePanel(game: Game): void {
  if (panel) { panel.remove(); panel = null; return; }
  panel = document.createElement('div');
  panel.className = 'tune';
  document.exitPointerLock();
  for (const [group, values] of Object.entries(TUNING) as [string, Record<string, unknown>][]) {
    panel.append(Object.assign(document.createElement('div'), { textContent: group }));
    for (const [key, v] of Object.entries(values)) {
      if (typeof v !== 'number') continue;
      const row = document.createElement('label'), out = document.createElement('span'), r = document.createElement('input');
      const m = Math.max(Math.abs(v) * 3, 0.1);
      Object.assign(r, { type: 'range', min: String(v < 0 ? -m : 0), max: String(v < 0 ? 0 : m), step: String(m / 300) });
      r.value = String(v);
      out.textContent = String(v);
      r.oninput = () => { game.tune(group, key, Number(r.value)); out.textContent = Number(r.value).toFixed(3); };
      row.append(key, r, out);
      panel.append(row);
    }
  }
  document.body.append(panel);
}
