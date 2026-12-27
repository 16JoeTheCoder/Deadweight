// The old folded paper map for Open Road (M key): generated purely from the seed & Highway/RoadNetwork.
// Shows main highway, secondary forks (including out-of-date blocked routes STILL drawn as open!), towns, fuel stations,
// traders, wrecks, roadblocks, landmarks, Home Gate, scale bar, and compass rose. Deliberately NO GPS line or live player dot.
import type { Highway } from '@shared/gen/highway';
import { networkOf, type RoadNetwork, type RoadStop, type TripLength } from '@shared/gen/network';
import { makeRng } from '@shared/gen/kit';

const W = 760, H = 560;

export class RoadMap {
  private readonly wrap = document.createElement('div');
  private readonly canvas = document.createElement('canvas');
  private renderedKey = '';
  open = false;

  constructor(parent: HTMLElement) {
    this.wrap.className = 'roadmap';
    this.wrap.hidden = true;
    this.canvas.width = W;
    this.canvas.height = H;
    this.wrap.append(this.canvas);
    parent.append(this.wrap);
  }

  hide(): void { this.open = false; this.wrap.hidden = true; }

  toggle(road: Highway | null, length: TripLength): void {
    if (!road) { this.hide(); return; }
    this.open = !this.open;
    this.wrap.hidden = !this.open;
    if (!this.open) return;
    const key = `${road.seed}:${length}`;
    if (this.renderedKey !== key) {
      this.renderedKey = key;
      this.draw(road, networkOf(road, length));
    }
  }

  private draw(road: Highway, net: RoadNetwork): void {
    const g = this.canvas.getContext('2d')!;
    const r = makeRng((road.seed ^ 0x70617065) >>> 0);

    // 1. Aged desert parchment paper background.
    const bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#e5d4b1');
    bg.addColorStop(0.5, '#dcc69c');
    bg.addColorStop(1, '#cdb384');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);

    // Subtle paper grain & oil stains.
    for (let i = 0; i < 180; i++) {
      g.fillStyle = i % 3 === 0 ? 'rgba(90,66,36,0.035)' : 'rgba(255,248,230,0.04)';
      g.beginPath();
      g.arc(r.cm(0, W), r.cm(0, H), r.cm(2, 26), 0, Math.PI * 2);
      g.fill();
    }
    // Coffee/oil ring stain.
    g.strokeStyle = 'rgba(112,74,38,0.12)';
    g.lineWidth = 4;
    g.beginPath();
    g.arc(W * 0.82, H * 0.78, 36, 0, Math.PI * 2);
    g.stroke();

    // Map bounds: highway runs south (bottom) to north (top) so +Z goes up the map!
    const padX = 76, padY = 58;
    const zMin = 0, zMax = net.totalM;
    let xMin = -350, xMax = 350;
    const steps = 160;
    for (let i = 0; i <= steps; i++) {
      const z = (i / steps) * zMax;
      const hx = road.x(z);
      if (hx - 240 < xMin) xMin = hx - 240;
      if (hx + 240 > xMax) xMax = hx + 240;
    }
    const spanX = Math.max(1200, xMax - xMin);
    const midX = (xMin + xMax) * 0.5;
    // Project world (x, z) -> canvas (px, py) with North (+Z) UP and East (+X) RIGHT.
    const mapW = W - padX * 2, mapH = H - padY * 2;
    const toX = (wx: number): number => padX + mapW * 0.5 + ((wx - midX) / spanX) * mapW * 0.9;
    const toY = (wz: number): number => H - padY - ((wz - zMin) / (zMax - zMin)) * mapH;

    // 2. Faint topographic contour bands & survey grid.
    g.strokeStyle = 'rgba(110,85,52,0.12)';
    g.lineWidth = 1;
    for (let gx = padX; gx <= W - padX; gx += 64) { g.beginPath(); g.moveTo(gx, padY - 12); g.lineTo(gx, H - padY + 12); g.stroke(); }
    for (let gy = padY; gy <= H - padY; gy += 64) { g.beginPath(); g.moveTo(padX - 12, gy); g.lineTo(W - padX + 12, gy); g.stroke(); }

    // Decorative elevation contours around landmarks.
    g.strokeStyle = 'rgba(130,96,58,0.22)';
    g.lineWidth = 1;
    for (const lm of net.landmarks) {
      const lx = toX(lm.x), ly = toY(lm.z);
      for (const rad of [11, 20, 29]) {
        g.beginPath();
        g.ellipse(lx, ly, rad * 1.3, rad * 0.72, (lm.z % 7) * 0.25, 0, Math.PI * 2);
        g.stroke();
      }
      g.fillStyle = 'rgba(92,68,40,0.72)';
      g.font = 'italic 10px Georgia, serif';
      g.textAlign = 'center';
      g.fillText(lm.name, lx, ly + 4);
    }

    // 3. Secondary forks & out-of-date routes — STILL DRAWN AS OPEN ROADS on the old paper map!
    g.save();
    g.strokeStyle = '#6c4f31';
    g.lineWidth = 2.2;
    g.setLineDash([7, 5]);
    for (const f of net.forks) {
      g.beginPath();
      const fn = 40;
      for (let i = 0; i <= fn; i++) {
        const u = i / fn;
        const z = f.fromZ + (f.toZ - f.fromZ) * u;
        const s = 4 * u * (1 - u);
        const bell = s * s * (3 - 2 * s);
        const x = road.x(z) + f.side * f.swing * bell;
        const px = toX(x), py = toY(z);
        if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.stroke();
      // Label fork near its widest curve.
      const mz = (f.fromZ + f.toZ) * 0.5;
      const mx = toX(road.x(mz) + f.side * f.swing);
      const my = toY(mz);
      g.fillStyle = 'rgba(84,56,28,0.78)';
      g.font = 'italic 10px Georgia, serif';
      g.textAlign = f.side > 0 ? 'left' : 'right';
      g.fillText(f.name, mx + f.side * 6, my + 3);
    }
    g.restore();

    // 4. Main highway (casing + red-ochre ink line).
    const traceHighway = (): void => {
      g.beginPath();
      for (let i = 0; i <= steps; i++) {
        const z = (i / steps) * zMax;
        const px = toX(road.x(z)), py = toY(z);
        if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
    };
    g.strokeStyle = 'rgba(72,44,24,0.42)';
    g.lineWidth = 6.5;
    traceHighway();
    g.stroke();
    g.strokeStyle = '#9f3322';
    g.lineWidth = 3.2;
    traceHighway();
    g.stroke();

    // 5. Stops along the road (towns, fuel stations, traders, roadblocks, wrecks, camps, Home Gate).
    const startX = toX(road.x(40)), startY = toY(40);
    g.fillStyle = '#2d2418';
    g.beginPath(); g.arc(startX, startY, 4.5, 0, Math.PI * 2); g.fill();
    g.font = 'bold 11px Georgia, serif';
    g.textAlign = 'left';
    g.fillText('START', startX + 9, startY + 4);

    for (let i = 0; i < net.stops.length; i++) {
      const st = net.stops[i];
      const sx = toX(st.x + st.side * 18), sy = toY(st.z);
      this.drawStop(g, st, sx, sy, i % 2 === 0 ? 1 : -1);
    }

    // 6. Paper border, title cartouche, scale bar & compass rose.
    g.strokeStyle = '#4a3520';
    g.lineWidth = 2;
    g.strokeRect(14, 14, W - 28, H - 28);
    g.lineWidth = 0.8;
    g.strokeRect(19, 19, W - 38, H - 38);

    // Title block (top-left).
    g.fillStyle = 'rgba(232,216,184,0.88)';
    g.fillRect(28, 26, 206, 62);
    g.strokeStyle = '#5a4126';
    g.lineWidth = 1;
    g.strokeRect(28, 26, 206, 62);
    g.fillStyle = '#332214';
    g.font = 'bold 15px Georgia, serif';
    g.textAlign = 'left';
    g.fillText('HIGHWAY SURVEY', 38, 46);
    g.font = '11px Georgia, serif';
    g.fillStyle = '#5c4228';
    g.fillText(`${net.length === 'long' ? 'LONG HAUL  ~30 KM' : 'SHORT ROUTE  ~15 KM'}  •  OLD EDITION`, 38, 63);
    g.font = 'italic 10px Georgia, serif';
    g.fillText('Warning: secondary tracks unverified', 38, 79);

    // Compass rose (top-right).
    const cx = W - 66, cy = 66;
    g.save();
    g.translate(cx, cy);
    g.strokeStyle = '#432e1a';
    g.lineWidth = 1.2;
    g.beginPath(); g.arc(0, 0, 22, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(0, -26); g.lineTo(5, -6); g.lineTo(0, 0); g.closePath(); g.fillStyle = '#8b2b1d'; g.fill();
    g.beginPath(); g.moveTo(0, -26); g.lineTo(-5, -6); g.lineTo(0, 0); g.closePath(); g.fillStyle = '#332214'; g.fill();
    g.beginPath(); g.moveTo(0, 24); g.lineTo(0, -24); g.moveTo(-22, 0); g.lineTo(22, 0); g.stroke();
    g.fillStyle = '#332214'; g.font = 'bold 11px Georgia, serif'; g.textAlign = 'center';
    g.fillText('N', 0, -29);
    g.restore();

    // Scale bar & compact legend (bottom-left).
    const kmPx = (5000 / zMax) * mapH;
    g.fillStyle = '#3d2a18';
    g.fillRect(32, H - 36, kmPx, 4);
    g.font = '10px Georgia, serif';
    g.textAlign = 'left';
    g.fillText('0', 32, H - 41);
    g.fillText('5 km', 32 + kmPx - 12, H - 41);
    g.fillStyle = '#5c4228';
    g.fillText('■ Town   ● Fuel   ◆ Trader   ▲ Roadblock   ★ Home Gate   (M to fold)', 155, H - 32);

    // 7. Fold creases over the whole paper map.
    g.strokeStyle = 'rgba(70,48,26,0.16)';
    g.lineWidth = 1.5;
    for (const fx of [W / 3, (W * 2) / 3]) { g.beginPath(); g.moveTo(fx, 0); g.lineTo(fx, H); g.stroke(); }
    g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke();
  }

  private drawStop(g: CanvasRenderingContext2D, st: RoadStop, x: number, y: number, side: number): void {
    g.save();
    g.lineWidth = 1.5;
    if (st.kind === 'home') {
      // Home Gate star
      g.fillStyle = '#8b2b1d';
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = (i * Math.PI) / 5 - Math.PI / 2;
        const rad = i % 2 === 0 ? 10 : 4.5;
        if (i === 0) g.moveTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
        else g.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
      }
      g.closePath();
      g.fill();
      g.fillStyle = '#2d1c10';
      g.font = 'bold 12px Georgia, serif';
      g.textAlign = 'left';
      g.fillText('HOME GATE', x + 14, y + 4);
      g.restore();
      return;
    }

    if (st.kind === 'town') {
      g.fillStyle = '#47301c';
      g.fillRect(x - 6, y - 6, 12, 12);
      g.strokeStyle = '#e5d4b1';
      g.strokeRect(x - 3, y - 3, 6, 6);
      // A power station: a bolt beside it.
      if (st.power) { g.fillStyle = '#c8791a'; g.beginPath(); g.moveTo(x + 14, y - 9); g.lineTo(x + 8, y + 1); g.lineTo(x + 12, y + 1); g.lineTo(x + 10, y + 9); g.lineTo(x + 17, y - 2); g.lineTo(x + 13, y - 2); g.closePath(); g.fill(); }
    } else if (st.kind === 'fuel') {
      g.fillStyle = '#9f3322';
      g.beginPath(); g.arc(x, y, 5.5, 0, Math.PI * 2); g.fill();
    } else if (st.kind === 'trader') {
      g.fillStyle = '#2e5d45';
      g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 6, y); g.lineTo(x, y + 6); g.lineTo(x - 6, y); g.closePath(); g.fill();
    } else if (st.kind === 'checkpoint') {
      g.fillStyle = '#5c3b1e';
      g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 6, y + 5); g.lineTo(x - 6, y + 5); g.closePath(); g.fill();
    } else {
      g.strokeStyle = '#5a432a';
      g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.stroke();
    }

    const dir = st.side !== 0 ? st.side : side;
    g.fillStyle = st.kind === 'town' ? '#2c1c0f' : '#4a331d';
    g.font = st.kind === 'town' ? 'bold 11px Georgia, serif' : '10px Georgia, serif';
    g.textAlign = dir > 0 ? 'left' : 'right';
    g.fillText(st.name, x + dir * 10, y + 4);
    g.restore();
  }
}
