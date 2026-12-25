import type { GameModeConfig } from '@shared/GameModeConfig';

const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;
const ASPECT = 16 / 9;

interface FieldBinding {
  key: string;
  input: HTMLInputElement;
  readout: HTMLSpanElement;
  sync: () => void;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function deepClone<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => deepClone(v)) as T;
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = deepClone(v);
    return out as T;
  }
  return value;
}

function assignInPlace(target: Record<string, unknown>, source: Record<string, unknown>): void {
  for (const [k, v] of Object.entries(source)) {
    if (isPlainObject(v) && isPlainObject(target[k])) {
      assignInPlace(target[k] as Record<string, unknown>, v);
    } else if (typeof v === 'number') {
      target[k] = v;
    }
  }
}

function niceStep(def: number): number {
  const abs = Math.abs(def);
  if (abs === 0) return 0.01;
  if (abs < 0.01) return Number((abs / 20).toPrecision(1));
  if (abs < 0.5) return 0.01;
  if (abs < 2) return 0.02;
  if (abs < 10) return 0.1;
  if (abs < 30) return 0.5;
  return 1;
}

function sliderRange(key: string, def: number): { min: number; max: number; step: number } {
  if (key === 'camera.fov') return { min: 40, max: 110, step: 0.5 };
  if (key === 'camera.surgeMaxDeg') return { min: 0, max: 12, step: 0.25 };
  const abs = Math.abs(def);
  if (abs === 0) return { min: 0, max: 1, step: 0.01 };
  const step = niceStep(def);
  const min = def < 0 ? Number((def * 2.5).toFixed(4)) : 0;
  const max = def < 0 ? 0 : Math.ceil((abs * 3) / step) * step;
  return { min, max: Math.max(max, step * 10), step };
}

function formatNumber(val: number, step: number): string {
  if (step >= 1) return val.toFixed(0);
  if (step >= 0.1) return val.toFixed(1);
  if (step >= 0.01) return val.toFixed(2);
  if (step >= 0.001) return val.toFixed(3);
  return val.toFixed(4);
}

function hfovDeg(vfovRad: number): number {
  return 2 * Math.atan(Math.tan(vfovRad / 2) * ASPECT) * RAD_TO_DEG;
}

async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea copy.
    }
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  ta.style.top = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } finally {
    ta.remove();
  }
  return ok;
}

function makeButton(label: string): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = label;
  btn.style.cssText = [
    'background:#1e2636',
    'color:#e6edf7',
    'border:1px solid #3a4760',
    'border-radius:4px',
    'padding:4px 8px',
    'font:12px/1.2 ui-monospace,SFMono-Regular,Menlo,monospace',
    'cursor:pointer',
  ].join(';');
  return btn;
}

/** Dev-only live tuning panel for config.movement and config.camera. */
export function mountTunePanel(config: GameModeConfig): void {
  const defaults = {
    movement: deepClone(config.movement),
    camera: deepClone(config.camera),
  };

  const root = document.createElement('div');
  root.id = 'dw-tune-root';
  root.style.cssText = [
    'position:fixed',
    'top:10px',
    'right:10px',
    'z-index:9999',
    'font:11px/1.35 ui-monospace,SFMono-Regular,Menlo,monospace',
    'color:#e6edf7',
    'display:flex',
    'flex-direction:column',
    'align-items:flex-end',
    'gap:6px',
    'pointer-events:none',
  ].join(';');

  const toggleBtn = makeButton('Tune [`]');
  toggleBtn.id = 'dw-tune-toggle';
  toggleBtn.style.pointerEvents = 'auto';

  const panel = document.createElement('div');
  panel.id = 'dw-tune-panel';
  panel.style.cssText = [
    'display:none',
    'width:300px',
    'max-height:calc(100vh - 54px)',
    'overflow-y:auto',
    'background:rgba(14,18,27,0.92)',
    'border:1px solid #334059',
    'border-radius:6px',
    'padding:10px',
    'box-shadow:0 8px 24px rgba(0,0,0,0.45)',
    'pointer-events:auto',
    'backdrop-filter:blur(4px)',
  ].join(';');

  const header = document.createElement('div');
  header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px;padding-bottom:6px;border-bottom:1px solid #2a3448';

  const title = document.createElement('strong');
  title.textContent = 'Movement & Camera';
  title.style.fontSize = '12px';

  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;gap:4px';
  const copyBtn = makeButton('Copy JSON');
  const resetBtn = makeButton('Reset');
  actions.append(copyBtn, resetBtn);
  header.append(title, actions);
  panel.appendChild(header);

  const list = document.createElement('div');
  list.style.cssText = 'display:flex;flex-direction:column;gap:6px';
  panel.appendChild(list);

  const bindings: FieldBinding[] = [];

  const collect = (section: string, obj: Record<string, unknown>, prefix: string) => {
    for (const [k, v] of Object.entries(obj)) {
      const key = `${prefix}.${k}`;
      if (isPlainObject(v)) {
        collect(section, v, key);
        continue;
      }
      if (typeof v !== 'number') continue;

      const isFov = key === 'camera.fov';
      const { min, max, step } = sliderRange(key, v);

      const row = document.createElement('label');
      row.style.cssText = 'display:flex;flex-direction:column;gap:2px';

      const top = document.createElement('div');
      top.style.cssText = 'display:flex;justify-content:space-between;gap:8px';

      const nameEl = document.createElement('span');
      nameEl.textContent = key;
      nameEl.style.color = section === 'camera' ? '#9bc2ff' : '#c6d2e6';

      const readout = document.createElement('span');
      readout.style.cssText = 'color:#f5d07a;white-space:nowrap';
      top.append(nameEl, readout);

      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.dataset.key = key;
      input.style.cssText = 'width:100%;margin:0;accent-color:#5fa8ff;cursor:pointer';

      const sync = () => {
        const cur = obj[k] as number;
        if (isFov) {
          const vDeg = cur * RAD_TO_DEG;
          input.value = String(vDeg);
          readout.textContent = `${vDeg.toFixed(1)}°v (${hfovDeg(cur).toFixed(1)}°h)`;
        } else {
          input.value = String(cur);
          readout.textContent = formatNumber(cur, step);
        }
      };

      input.addEventListener('input', () => {
        const raw = Number(input.value);
        if (!Number.isFinite(raw)) return;
        obj[k] = isFov ? raw * DEG_TO_RAD : raw;
        sync();
      });

      sync();
      row.append(top, input);
      list.appendChild(row);
      bindings.push({ key, input, readout, sync });
    }
  };

  const addHeading = (text: string) => {
    const h = document.createElement('div');
    h.textContent = text;
    h.style.cssText = 'font-weight:700;font-size:10px;text-transform:uppercase;letter-spacing:0.08em;color:#7f93b3;margin-top:4px';
    list.appendChild(h);
  };

  addHeading('movement');
  collect('movement', config.movement as unknown as Record<string, unknown>, 'movement');
  addHeading('camera');
  collect('camera', config.camera as unknown as Record<string, unknown>, 'camera');

  let open = false;
  const setOpen = (next: boolean) => {
    open = next;
    panel.style.display = open ? 'block' : 'none';
    toggleBtn.textContent = open ? 'Close [`]' : 'Tune [`]';
    if (open && document.pointerLockElement) document.exitPointerLock();
  };

  toggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setOpen(!open);
  });

  copyBtn.addEventListener('click', async () => {
    const payload = JSON.stringify({ movement: config.movement, camera: config.camera }, null, 2);
    const ok = await copyText(payload);
    copyBtn.textContent = ok ? 'Copied!' : 'Copy failed';
    window.setTimeout(() => { copyBtn.textContent = 'Copy JSON'; }, 1200);
  });

  resetBtn.addEventListener('click', () => {
    assignInPlace(config.movement as unknown as Record<string, unknown>, defaults.movement as unknown as Record<string, unknown>);
    assignInPlace(config.camera as unknown as Record<string, unknown>, defaults.camera as unknown as Record<string, unknown>);
    for (const b of bindings) b.sync();
  });

  // Stop mouse/pointer events on the panel UI from reaching the canvas.
  const stopMouse = (e: Event) => e.stopPropagation();
  for (const evt of ['mousedown', 'mouseup', 'mousemove', 'click', 'dblclick', 'wheel', 'pointerdown', 'pointerup', 'pointermove']) {
    root.addEventListener(evt, stopMouse);
  }

  // Stop key events from leaking to the game while focus is inside the panel.
  const stopKey = (e: KeyboardEvent) => {
    if (e.code === 'Backquote') {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat && e.type === 'keydown') setOpen(!open);
      return;
    }
    e.stopPropagation();
  };
  for (const evt of ['keydown', 'keyup', 'keypress'] as const) {
    root.addEventListener(evt, stopKey);
  }

  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Backquote') return;
    e.preventDefault();
    if (!e.repeat) setOpen(!open);
  });

  root.append(toggleBtn, panel);
  document.body.appendChild(root);
}
