// The squad behind the start menu, side by side with their names over them: you in front, friends and machines beside you.
import { FULL_BODY_MASK } from '@shared/contracts';
import { newView, type View } from '@shared/net';
import { lookFor } from '@shared/looks';
import type { Game } from './game';
import { icon, safe } from './icons';
import { Soldier } from './soldier';

export interface Member { name: string; you?: boolean; bot?: boolean; ready?: boolean; mask?: number; weapon?: number; look?: number }
/** Sideways and back, in the order the places fill up. */
const PLACES = [[0, 0.75], [-1.02, 0.15], [1.02, 0.15], [-1.95, -0.45], [1.95, -0.45], [0.52, -0.9]];

export class Lineup {
  private readonly root = document.createElement('div');
  private readonly bodies: { body: Soldier; view: View; tag: HTMLElement; key: string }[] = [];
  private readonly game: Game;
  private list: Member[] = [];
  private t = 0;
  on = false;
  at = { x: 0, y: 0, z: 0, yaw: 0 };
  constructor(game: Game) { this.game = game; this.root.className = 'lineup'; this.root.hidden = true; document.body.append(this.root); }

  show(list: Member[]): void { this.list = list; this.on = true; this.root.hidden = false; }
  hide(): void {
    this.on = false; this.root.hidden = true;
    for (const b of this.bodies) this.drop(b);
    this.bodies.length = 0;
  }
  private drop(b: { body: Soldier; tag: HTMLElement }): void { this.game.stopCasting(b.body); b.body.dispose(); b.tag.remove(); }

  update(dt: number): void {
    const { at } = this;
    this.t += dt;
    while (this.bodies.length > this.list.length) this.drop(this.bodies.pop()!);
    this.list.forEach((m, i) => {
      const b = this.bodies[i] ??= (() => { const tag = document.createElement('div'); this.root.append(tag); return { body: new Soldier(this.game.models, 220 + i, 0), view: newView(220 + i), tag, key: '' }; })();
      const [side, on] = PLACES[i], { view: v } = b, s = Math.sin(at.yaw), c = Math.cos(at.yaw);
      v.x = at.x + c * side + s * on; v.y = at.y; v.z = at.z - s * side + c * on;
      // Turned a little inwards, guns low, nobody quite in step.
      v.yaw = at.yaw + 0.42 - side * 0.1; v.pitch = 0.5 + Math.sin(this.t * 0.7 + i * 1.9) * 0.02; v.sprintT = 1; v.mask = m.mask ?? FULL_BODY_MASK; v.weapon = m.weapon ?? 0;
      b.body.skin.wear(m.look ?? lookFor(m.name || 'Tin'));
      b.body.update(v, dt * (0.9 + i * 0.05));
      const key = `${m.name}|${m.you}|${m.bot}|${m.ready}`;
      if (key !== b.key) { b.key = key; b.tag.className = m.you ? 'you' : m.bot ? 'bot' : ''; b.tag.innerHTML = `${m.bot ? '' : icon('people')}<b>${safe(m.name || 'You')}</b>${m.ready ? icon('ready', 'ok') : ''}`; }
      const p = this.game.project({ x: v.x, y: v.y + 1.98, z: v.z }) ? this.game.onScreen : null;
      b.tag.hidden = !p;
      if (p) b.tag.style.transform = `translate(-50%,-100%) translate(${p.x.toFixed(0)}px,${p.y.toFixed(0)}px)`;
    });
  }
}
