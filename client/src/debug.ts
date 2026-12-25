// Test hooks: window.__DW__ for scripts, F-keys for people, and a slider panel (`) in development.
import { FULL_BODY_MASK, LIMB_NAMES, LimbBit, MOVE_NAMES, isPlate, type Cmd, type LimbName } from '@shared/contracts';
import { TUNING } from '@shared/tuning';
import type { Game } from './game';

export function installDebug(game: Game): void {
  // The world and session change with the level, so always read them from the game.
  const { input } = game;
  const sever = (name: LimbName, id = game.session.id) => { const p = game.world.byId(id); if (p) game.world.sever(p, LimbBit[name]); };
  const nextPlate = () => { const n = LIMB_NAMES.find((k) => isPlate(LimbBit[k]) && game.player.s.mask & LimbBit[k]); if (n) sever(n); };
  const reset = () => { for (const p of game.world.players) game.world.respawn(p); };
  const keys: Record<string, () => void> = {
    F1: () => sever('ARM_L'), F2: () => sever('ARM_R'), F3: () => sever('LEG_L'), F4: () => sever('LEG_R'), F6: nextPlate, F8: reset,
    F9: () => { game.hud.showInfo = !game.hud.showInfo; },
    F7: () => game.world.damage(game.player, game.session.id, LimbBit.TORSO, 10, game.player.s.x, game.player.s.y + 1.3, game.player.s.z, 0, 0, -1, 0),
  };
  if (import.meta.env.DEV) keys.Backquote = togglePanel;
  input.onKey = (code) => { const f = keys[code]; f?.(); return !!f; };

  const round = (n: number) => +n.toFixed(3);
  const api = {
    game,
    /** Replace the keyboard: any of mx, mz, yaw, pitch, buttons, slot. Pass null to give control back. */
    input: (c: Partial<Cmd> | null) => { input.script = c; },
    /** Stop the clock; then step(n) runs n ticks and draws one frame. */
    pause: (on = true) => { game.paused = on; },
    step: (ticks = 1) => { for (let i = 0; i < ticks; i++) { game.tick(); if (i < ticks - 1) game.settle(); } game.frame(1 / 60); },
    teleport: (x: number, y: number, z: number, yaw = 0, pitch = 0) => {
      const s = game.player.s;
      Object.assign(s, { x, y, z, vx: 0, vy: 0, vz: 0, move: 0, grounded: 0, rope: 0 });
      input.yaw = yaw; input.pitch = pitch;
    },
    look: (yaw: number, pitch = 0) => { input.yaw = yaw; input.pitch = pitch; },
    third: (on: boolean) => { game.third = on; },
    /** Watch the player from outside; null to stop. */
    orbit: (yaw: number | null, pitch = 0.15, distance = 3.2) => { game.orbit = yaw === null ? null : [yaw, pitch, distance]; },
    sever, reset,
    net: (rttMs: number, lossPct = 0) => { game.link.latency = rttMs / 2000; game.link.loss = lossPct / 100; },
    state: () => {
      const { world, session } = game, s = session.s;
      return {
        move: MOVE_NAMES[s.move], pos: [s.x, s.y, s.z].map(round), vel: [s.vx, s.vy, s.vz].map(round), speed: round(Math.hypot(s.vx, s.vz)),
        yaw: round(s.yaw), pitch: round(s.pitch), grounded: !!s.grounded, crouched: !!s.crouched, rope: s.rope, health: round(s.health), alive: !!s.alive,
        weapon: s.weapon, ammo: [s.ammo0, s.ammo1, s.ammo2], reloading: round(s.reloadT), ads: round(s.ads), charge: round(s.charge),
        missing: LIMB_NAMES.filter((n) => !(s.mask & LimbBit[n])), whole: s.mask === FULL_BODY_MASK, corrections: session.corrections,
        others: world.players.slice(1).map((p) => ({ id: p.id, pos: [p.s.x, p.s.y, p.s.z].map(round), health: round(p.s.health), alive: !!p.s.alive, missing: LIMB_NAMES.filter((n) => !(p.s.mask & LimbBit[n])) })),
      };
    },
    perf: () => ({
      fps: Math.round(game.stage.engine.getFps()), cpuFrameMs: round(game.frameMs), simMs: round(game.simMs), draws: game.draws(),
      renderer: game.stage.engine.getGlInfo().renderer, downBytes: game.link.down.bytes, upBytes: game.link.up.bytes, simSeconds: round(game.now),
    }),
  };
  (window as unknown as { __DW__: typeof api }).__DW__ = api;
}

let panel: HTMLElement | null = null;
/** Sliders over every number in shared/tuning.ts. The local server shares them, so changes apply at once. */
function togglePanel(): void {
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
      r.oninput = () => { values[key] = Number(r.value); out.textContent = Number(r.value).toFixed(3); };
      row.append(key, r, out);
      panel.append(row);
    }
  }
  document.body.append(panel);
}
