// Lightweight Garage overlay UI opened ONLY when stopped at a garage stop (never in a fight).
// Lets the player move/swap/sell parts across the 12 mounts and customize the 6 Look categories.
import { HABITS, LOOKS, LOOK_MOST, Look, MOUNTS, UP, canMove, costOf, habit, heldBy, kgOf, tierAt, upAt, weight } from '@shared/upgrades';
import { SLING } from './settings';
import { LOOK_NAMES, MOUNT_NAMES, groupHex, lookSvg, mountSvg, upSvg } from './rig-icons';
import { BODY_NAMES, DECAL_NAMES, HORN_NAMES, PAINT_SWATCHES, TOY_NAMES, TROPHY_NAMES } from './rig-parts';
import type { ModulePreview, Stage4ModuleId } from './truck-modules';

export interface GarageDials {
  fuel: number;
  heat: number;
  hull: number;
}

export interface GarageCallbacks {
  onMove?: (from: number, to: number) => void;
  onLook?: (kind: number, val: number) => void;
  onPreview?: (preview: ModulePreview | null) => void;
  onClose?: () => void;
}

const STYLE_ID = 'dw-garage-style';
const CSS = `
.dw-garage{position:fixed;inset:0;z-index:40;display:flex;align-items:center;justify-content:center;background:rgba(8,10,12,0.72);backdrop-filter:blur(4px);font-family:system-ui,-apple-system,sans-serif;color:#ebe6d8}
.dw-garage[hidden]{display:none}
.dw-g-panel{width:min(94vw,760px);max-height:min(88vh,680px);display:flex;flex-direction:column;background:rgba(16,19,22,0.96);border:1px solid rgba(212,188,140,0.28);border-radius:10px;box-shadow:0 20px 60px rgba(0,0,0,0.6);overflow:hidden}
.dw-g-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border-bottom:1px solid rgba(255,255,255,0.1);background:rgba(24,28,32,0.9)}
.dw-g-title{font-size:16px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#f5d58e}
.dw-g-meta{display:flex;align-items:center;gap:14px;font-size:12px;color:#cbd5e1}
.dw-g-scrap{color:#fbbf24;font-weight:700}
.dw-g-tabs{display:flex;gap:6px;padding:8px 16px;border-bottom:1px solid rgba(255,255,255,0.08);background:rgba(14,17,20,0.9)}
.dw-g-tab{padding:6px 14px;border:1px solid rgba(255,255,255,0.14);border-radius:6px;background:transparent;color:#cbd5e1;font-size:12px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;cursor:pointer}
.dw-g-tab.active{background:#f59e0b;border-color:#f59e0b;color:#111315}
.dw-g-btn{padding:6px 12px;border:1px solid rgba(255,255,255,0.18);border-radius:6px;background:rgba(255,255,255,0.06);color:#f1ece1;font-size:12px;font-weight:600;cursor:pointer}
.dw-g-btn:hover{background:rgba(255,255,255,0.14)}
.dw-g-btn.danger{border-color:rgba(239,68,68,0.5);color:#fca5a5}
.dw-g-btn.danger:hover{background:rgba(239,68,68,0.2)}
.dw-g-body{flex:1;overflow-y:auto;padding:12px 16px}
.dw-g-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(215px,1fr));gap:8px}
.dw-g-card{display:flex;flex-direction:column;gap:6px;padding:8px 10px;border:1px solid rgba(255,255,255,0.1);border-radius:7px;background:rgba(26,30,35,0.85);cursor:pointer;transition:border-color .12s,background .12s}
.dw-g-card:hover{border-color:rgba(255,255,255,0.28)}
.dw-g-card.sel{border-color:#f59e0b;background:rgba(245,158,11,0.12)}
.dw-g-card.target{border-color:#38bdf8;background:rgba(56,189,248,0.12)}
.dw-g-row{display:flex;align-items:center;gap:8px}
.dw-g-name{font-size:12px;font-weight:700;color:#f3efe6}
.dw-g-sub{font-size:11px;color:#94a3b8}
.dw-g-act{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 16px;border-top:1px solid rgba(255,255,255,0.08);background:rgba(20,24,28,0.95);font-size:12px}
.dw-g-dials{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.dw-g-dial{display:flex;align-items:center;gap:5px;font-size:11px;color:#cbd5e1}
.dw-g-bar{width:54px;height:6px;border-radius:99px;background:rgba(255,255,255,0.12);overflow:hidden}
.dw-g-bar>i{display:block;height:100%;border-radius:99px}
.dw-g-look{display:flex;flex-direction:column;gap:12px}
.dw-g-lrow{display:flex;flex-direction:column;gap:6px;padding:8px 10px;border:1px solid rgba(255,255,255,0.08);border-radius:7px;background:rgba(24,28,32,0.8)}
.dw-g-opts{display:flex;flex-wrap:wrap;gap:6px}
.dw-g-swatch{width:24px;height:24px;border-radius:5px;border:2px solid rgba(255,255,255,0.2);cursor:pointer}
.dw-g-swatch.on{border-color:#fbbf24;box-shadow:0 0 0 2px rgba(251,191,36,0.35)}
.dw-g-opt{padding:4px 9px;border:1px solid rgba(255,255,255,0.15);border-radius:5px;background:rgba(255,255,255,0.04);color:#e2e8f0;font-size:11px;cursor:pointer}
.dw-g-opt.on{border-color:#f59e0b;background:rgba(245,158,11,0.22);color:#fef3c7}
.dw-g-badge{padding:2px 6px;border-radius:4px;background:rgba(255,255,255,0.08);font-size:10px;color:#fbbf24;text-transform:uppercase;letter-spacing:0.04em}
.dw-g-prev{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:10px;padding:8px 10px;border:1px solid rgba(245,158,11,0.22);border-radius:7px;background:rgba(24,28,32,0.82)}
.dw-g-prev-lbl{font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#f5d58e;margin-right:4px}
`;

const PREVIEW_MODULES: readonly { id: Stage4ModuleId; label: string }[] = [
  { id: 'searchlight', label: 'Searchlight' },
  { id: 'shockcage', label: 'Shock cage' },
  { id: 'plow', label: 'Ram plough' },
  { id: 'harpoon', label: 'Harpoon' },
  { id: 'thumper', label: 'Thumper' },
  { id: 'armsocket', label: 'Arm socket' },
  ...(SLING ? [{ id: 'sling', label: 'Man-sling' } as const] : []),
];

const ROMAN = ['', 'I', 'II', 'III'] as const;
const HABIT_LABELS = ['Overclocked', 'Ram-scarred', 'Downed'] as const;
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const rgbCss = (c: readonly [number, number, number]): string => `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = STYLE_ID;
  s.textContent = CSS;
  document.head.appendChild(s);
}

export class GarageUI {
  private readonly root: HTMLDivElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly metaEl: HTMLDivElement;
  private readonly actEl: HTMLDivElement;
  private readonly tabMounts: HTMLButtonElement;
  private readonly tabLooks: HTMLButtonElement;
  private readonly cbs: GarageCallbacks;

  private tab: 'mounts' | 'looks' = 'mounts';
  private selectedMount = -1;
  private kit = new Uint8Array(MOUNTS);
  private looks = new Uint8Array(LOOKS);
  private habits = new Float32Array(HABITS);
  private scrap = 0;
  private dials: GarageDials = { fuel: 1, heat: 0, hull: 1 };
  private opened = false;
  private dirty = true;
  private previewModules: Partial<Record<Stage4ModuleId, number>> = {};
  private previewDamaged = false;
  private previewFx = false;

  get isOpen(): boolean { return this.opened; }

  constructor(cbs: GarageCallbacks = {}) {
    this.cbs = cbs;
    ensureStyle();

    const root = document.createElement('div');
    root.className = 'dw-garage';
    root.hidden = true;

    const panel = document.createElement('div');
    panel.className = 'dw-g-panel';

    const head = document.createElement('div');
    head.className = 'dw-g-head';
    const title = document.createElement('div');
    title.className = 'dw-g-title';
    title.textContent = 'Garage Rig';
    const meta = document.createElement('div');
    meta.className = 'dw-g-meta';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'dw-g-btn';
    closeBtn.textContent = 'Done';
    closeBtn.onclick = () => this.close();
    head.append(title, meta, closeBtn);

    const tabs = document.createElement('div');
    tabs.className = 'dw-g-tabs';
    const tabMounts = document.createElement('button');
    tabMounts.type = 'button';
    tabMounts.className = 'dw-g-tab active';
    tabMounts.textContent = 'Mounts';
    tabMounts.onclick = () => { this.tab = 'mounts'; this.selectedMount = -1; this.syncTabs(); this.dirty = true; this.render(); };
    const tabLooks = document.createElement('button');
    tabLooks.type = 'button';
    tabLooks.className = 'dw-g-tab';
    tabLooks.textContent = 'Show-Off';
    tabLooks.onclick = () => { this.tab = 'looks'; this.selectedMount = -1; this.syncTabs(); this.dirty = true; this.render(); };
    tabs.append(tabMounts, tabLooks);

    const body = document.createElement('div');
    body.className = 'dw-g-body';
    const act = document.createElement('div');
    act.className = 'dw-g-act';

    panel.append(head, tabs, body, act);
    root.append(panel);
    root.addEventListener('click', (e) => { if (e.target === root) this.close(); });
    document.body.appendChild(root);

    this.root = root;
    this.metaEl = meta;
    this.bodyEl = body;
    this.actEl = act;
    this.tabMounts = tabMounts;
    this.tabLooks = tabLooks;
  }

  private syncTabs(): void {
    this.tabMounts.classList.toggle('active', this.tab === 'mounts');
    this.tabLooks.classList.toggle('active', this.tab === 'looks');
  }

  open(): void {
    if (this.opened) return;
    this.opened = true;
    this.selectedMount = -1;
    this.root.hidden = false;
    this.dirty = true;
    this.render();
  }

  private emitPreview(): void {
    const hasMod = Object.keys(this.previewModules).length > 0;
    if (!hasMod && !this.previewDamaged && !this.previewFx) {
      this.cbs.onPreview?.(null);
      return;
    }
    this.cbs.onPreview?.({
      modules: hasMod ? { ...this.previewModules } : undefined,
      damaged: this.previewDamaged ? true : undefined,
      plowPos: this.previewFx ? 1 : 0,
      searchOn: this.previewFx,
      shockArc: this.previewFx,
    });
  }

  private clearPreview(): void {
    this.previewModules = {};
    this.previewDamaged = false;
    this.previewFx = false;
    this.cbs.onPreview?.(null);
  }

  close(): void {
    if (!this.opened) return;
    this.opened = false;
    this.selectedMount = -1;
    this.root.hidden = true;
    this.clearPreview();
    this.cbs.onClose?.();
  }

  /** Sync displayed state. Re-renders DOM only when values actually changed. */
  update(kit: ArrayLike<number>, looks: ArrayLike<number>, habits: ArrayLike<number>, scrap: number, dials: GarageDials): void {
    let changed = scrap !== this.scrap
      || Math.abs(dials.fuel - this.dials.fuel) > 0.005
      || Math.abs(dials.heat - this.dials.heat) > 0.005
      || Math.abs(dials.hull - this.dials.hull) > 0.005;

    for (let m = 0; m < MOUNTS; m++) {
      const v = kit[m] ?? 0;
      if (v !== this.kit[m]) { this.kit[m] = v; changed = true; }
    }
    for (let k = 0; k < LOOKS; k++) {
      const v = looks[k] ?? 0;
      if (v !== this.looks[k]) { this.looks[k] = v; changed = true; }
    }
    for (let h = 0; h < HABITS; h++) {
      const v = habits[h] ?? 0;
      if (Math.abs(v - this.habits[h]) > 0.01) { this.habits[h] = v; changed = true; }
    }
    this.scrap = scrap;
    this.dials = { fuel: dials.fuel, heat: dials.heat, hull: dials.hull };

    if (changed) {
      this.dirty = true;
      if (this.opened) this.render();
    }
  }

  private canSwap(from: number, to: number): boolean {
    return from >= 0 && to >= 0 && canMove(this.kit, from, to);
  }

  private render(): void {
    if (!this.dirty) return;
    this.dirty = false;

    const totalKg = Math.round(weight(this.kit));
    const habitBadges: string[] = [];
    for (let h = 0; h < HABITS; h++) {
      const lv = habit(this.habits, h);
      if (lv > 0) habitBadges.push(`<span class="dw-g-badge">${HABIT_LABELS[h]} ${ROMAN[lv]}</span>`);
    }
    this.metaEl.innerHTML =
      `<span class="dw-g-scrap">${this.scrap} scrap</span>` +
      `<span>+${totalKg} kg</span>` +
      habitBadges.join('');

    if (this.tab === 'mounts') this.renderMounts();
    else this.renderLooks();

    this.renderFooter();
  }

  private renderMounts(): void {
    const prev = document.createElement('div');
    prev.className = 'dw-g-prev';
    const lbl = document.createElement('span');
    lbl.className = 'dw-g-prev-lbl';
    lbl.textContent = '3D Module Preview';
    prev.append(lbl);

    const tierLabel = (v: number | undefined): string => (v === undefined ? 'Live' : v === 0 ? 'Off' : `T${v}`);
    const nextTier = (v: number | undefined): number | undefined => (v === undefined ? 1 : v === 1 ? 2 : v === 2 ? 0 : undefined);

    for (const pm of PREVIEW_MODULES) {
      const cur = this.previewModules[pm.id];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `dw-g-opt${cur !== undefined && cur > 0 ? ' on' : ''}`;
      b.textContent = `${pm.label}: ${tierLabel(cur)}`;
      b.onclick = () => {
        const nxt = nextTier(this.previewModules[pm.id]);
        if (nxt === undefined) delete this.previewModules[pm.id];
        else this.previewModules[pm.id] = nxt;
        this.emitPreview();
        this.dirty = true;
        this.render();
      };
      prev.append(b);
    }

    const dmgBtn = document.createElement('button');
    dmgBtn.type = 'button';
    dmgBtn.className = `dw-g-opt${this.previewDamaged ? ' on' : ''}`;
    dmgBtn.textContent = `Damaged: ${this.previewDamaged ? 'On' : 'Live'}`;
    dmgBtn.onclick = () => {
      this.previewDamaged = !this.previewDamaged;
      this.emitPreview();
      this.dirty = true;
      this.render();
    };
    prev.append(dmgBtn);

    const fxBtn = document.createElement('button');
    fxBtn.type = 'button';
    fxBtn.className = `dw-g-opt${this.previewFx ? ' on' : ''}`;
    fxBtn.textContent = `Action/FX: ${this.previewFx ? 'On' : 'Off'}`;
    fxBtn.onclick = () => {
      this.previewFx = !this.previewFx;
      this.emitPreview();
      this.dirty = true;
      this.render();
    };
    prev.append(fxBtn);

    if (Object.keys(this.previewModules).length > 0 || this.previewDamaged || this.previewFx) {
      const rst = document.createElement('button');
      rst.type = 'button';
      rst.className = 'dw-g-opt';
      rst.textContent = 'Reset';
      rst.onclick = () => { this.clearPreview(); this.dirty = true; this.render(); };
      prev.append(rst);
    }

    const grid = document.createElement('div');
    grid.className = 'dw-g-grid';
    const sel = this.selectedMount;

    for (let m = 0; m < MOUNTS; m++) {
      const up = upAt(this.kit, m);
      const tier = tierAt(this.kit, m);
      // A wide part shows, faded, on every mount it takes.
      const over = up ? -1 : heldBy(this.kit, m), wide = over >= 0 ? upAt(this.kit, over) : 0;
      const isSel = sel === m;
      const isTarget = sel >= 0 && this.canSwap(sel, m);

      const card = document.createElement('div');
      card.className = `dw-g-card${isSel ? ' sel' : isTarget ? ' target' : ''}`;

      const row = document.createElement('div');
      row.className = 'dw-g-row';
      const iconBox = document.createElement('div');
      iconBox.innerHTML = up ? upSvg(up, 28, tier) : wide ? upSvg(wide, 28) : mountSvg(m, 28);
      if (wide) card.style.opacity = '0.55';
      const info = document.createElement('div');
      const mName = document.createElement('div');
      mName.className = 'dw-g-sub';
      mName.textContent = MOUNT_NAMES[m];
      const uName = document.createElement('div');
      uName.className = 'dw-g-name';
      if (up) {
        uName.textContent = `${UP[up].name} ${ROMAN[tier]}`;
        uName.style.color = groupHex(UP[up].group);
      } else {
        uName.textContent = isTarget ? 'Move here' : wide ? UP[wide].name : 'Empty';
        uName.style.color = isTarget ? '#38bdf8' : '#64748b';
      }
      info.append(mName, uName);
      row.append(iconBox, info);
      card.append(row);

      if (up) {
        const stats = document.createElement('div');
        stats.className = 'dw-g-sub';
        const kg = Math.round(kgOf(this.kit[m]));
        const val = costOf(up, tier);
        stats.textContent = `${kg} kg · ${val} scrap (${Math.round(val * 0.5)} sell)`;
        card.append(stats);
      }

      card.onclick = () => {
        if (sel === m) {
          this.selectedMount = -1;
        } else if (sel >= 0 && this.canSwap(sel, m)) {
          this.cbs.onMove?.(sel, m);
          this.selectedMount = -1;
        } else if (up) {
          this.selectedMount = m;
        } else {
          this.selectedMount = -1;
        }
        this.dirty = true;
        this.render();
      };

      grid.append(card);
    }

    this.bodyEl.replaceChildren(prev, grid);
  }

  private renderLooks(): void {
    const wrap = document.createElement('div');
    wrap.className = 'dw-g-look';

    const lists: readonly (readonly string[])[] = [
      [], DECAL_NAMES, BODY_NAMES, HORN_NAMES, TOY_NAMES, TROPHY_NAMES,
    ];

    for (let k = 0; k < LOOKS; k++) {
      const row = document.createElement('div');
      row.className = 'dw-g-lrow';
      const head = document.createElement('div');
      head.className = 'dw-g-row';
      head.innerHTML = `${lookSvg(k, 20)}<span class="dw-g-name">${LOOK_NAMES[k]}</span>`;
      const opts = document.createElement('div');
      opts.className = 'dw-g-opts';
      const cur = this.looks[k] ?? 0;

      if (k === Look.PAINT) {
        for (let i = 0; i < PAINT_SWATCHES.length; i++) {
          const sw = document.createElement('button');
          sw.type = 'button';
          sw.className = `dw-g-swatch${cur === i ? ' on' : ''}`;
          sw.style.background = rgbCss(PAINT_SWATCHES[i]);
          sw.title = `Paint ${i + 1}`;
          sw.onclick = () => { this.looks[k] = i; this.cbs.onLook?.(k, i); this.dirty = true; this.render(); };
          opts.append(sw);
        }
      } else {
        const names = lists[k];
        const count = Math.min(LOOK_MOST[k], names.length);
        for (let i = 0; i < count; i++) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `dw-g-opt${cur === i ? ' on' : ''}`;
          b.textContent = names[i];
          b.onclick = () => { this.looks[k] = i; this.cbs.onLook?.(k, i); this.dirty = true; this.render(); };
          opts.append(b);
        }
      }

      row.append(head, opts);
      wrap.append(row);
    }

    this.bodyEl.replaceChildren(wrap);
  }

  private renderFooter(): void {
    const dialsBox = document.createElement('div');
    dialsBox.className = 'dw-g-dials';
    const addDial = (label: string, val: number, color: string): void => {
      const pct = Math.round(clamp01(val) * 100);
      const d = document.createElement('div');
      d.className = 'dw-g-dial';
      d.innerHTML = `<span>${label}</span><span class="dw-g-bar"><i style="width:${pct}%;background:${color}"></i></span><span>${pct}%</span>`;
      dialsBox.append(d);
    };
    const f = this.dials.fuel, h = this.dials.heat, u = this.dials.hull;
    addDial('Fuel', f, f < 0.2 ? '#ef4444' : '#eab308');
    addDial('Heat', h, h > 0.78 ? '#ef4444' : '#f97316');
    addDial('Hull', u, u < 0.35 ? '#ef4444' : '#22c55e');

    const right = document.createElement('div');
    right.className = 'dw-g-row';
    if (this.tab === 'mounts' && this.selectedMount >= 0) {
      const m = this.selectedMount;
      const up = upAt(this.kit, m);
      const tier = tierAt(this.kit, m);
      if (up) {
        const refund = Math.round(costOf(up, tier) * 0.5);
        const sell = document.createElement('button');
        sell.type = 'button';
        sell.className = 'dw-g-btn danger';
        sell.textContent = `Sell ${UP[up].name} (+${refund})`;
        sell.onclick = () => {
          this.cbs.onMove?.(m, 15);
          this.selectedMount = -1;
          this.dirty = true;
          this.render();
        };
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'dw-g-btn';
        cancel.textContent = 'Cancel';
        cancel.onclick = () => { this.selectedMount = -1; this.dirty = true; this.render(); };
        right.append(sell, cancel);
      }
    } else if (this.tab === 'mounts') {
      const hint = document.createElement('span');
      hint.className = 'dw-g-sub';
      hint.textContent = 'Select a fitted part to move, swap, or sell.';
      right.append(hint);
    }

    this.actEl.replaceChildren(dialsBox, right);
  }

  dispose(): void {
    this.root.remove();
  }
}
