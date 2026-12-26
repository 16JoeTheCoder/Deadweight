// One award for each at the end of a run, as a card to keep. The rules are in shared/tally.ts; here are only the words and the drawing.
import { AWARDS } from '@shared/tally';
import { icon, type Icon } from './icons';

const s = (n: number): string => (n >= 60 ? `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}` : `${Math.round(n)} s`), km = (n: number): string => `${(n / 1000).toFixed(1)} km`, x = (what: string) => (n: number): string => `${Math.round(n)} ${what}`;
/** By number, as in `AWARDS`. */
const WORDS: readonly [string, Icon, (n: number) => string][] = [
  ['Did Nothing', 'low', (n) => `${s(n)} of it`], ['Horn Abuser', 'radio', x('honks')], ['Most Rebuilt', 'repair', x('bodies')], ['Pod Pilot', 'head', x('flights')], ['Worst Driver', 'lost', (n) => `${(n / 1000).toFixed(1)} MJ of dents`],
  ['Bait', 'foe', (n) => `${s(n)} in their arms`], ['Hoarder', 'scrap', x('scrap')], ['Overclock Addict', 'heat', (n) => `${s(n)} overclocked`], ['Falling Apart', 'arm', x('limbs lost')], ['Leg Day', 'leg', x('jumps')],
  ['Click, Click', 'guns', x('empty pulls')], ['Reload Addict', 'range', x('reloads')], ['Chatterbox', 'radio', x('pings')], ['Passenger', 'road', (n) => `${s(n)} of scenery`], ['Confidently Wrong', 'computer', x('wrong answers')],
  ['Talking Head', 'head', (n) => `${s(n)} without a body`], ['Pedestrian', 'move', (n) => `${km(n)} on foot`], ['Junkyard Chic', 'part', (n) => `${s(n)} in junk parts`], ['Friend Thrower', 'hand', x('friends thrown')], ['Karate', 'leg', x('kicks')],
  ['Saviour', 'shield', x('friends saved')], ['Question Genius', 'computer', x('perfect answers')], ['Best Driver', 'road', km], ['Pile Breaker', 'swarm', x('hits on piles')], ['Giant Slayer', 'titan', x('giants')],
  ['Sharpshooter', 'optics', (n) => `${Math.round(n)}% hit`], ['Headhunter', 'eye', x('heads')], ['Reaper', 'foe', x('beaten')], ['Mechanic', 'engine', x('mended')], ['Top Gunner', 'turret', x('from the turret')],
  ['Organ Donor', 'arm', x('limbs lent')], ['Big Guns', 'orbital', x('ultimates')], ['Lead Foot', 'finale', (n) => `${Math.round(n)} km/h`], ['Safe Hands', 'hand', x('heads caught')], ['Spider', 'chain', x('ropes')],
];
export interface Award { name: string; award: number; n: number; mine: boolean }
const safe = (t: string): string => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const W = 640, H = 360;

/** The cards in a row; ours is first and has the picture. */
export function awardCards(list: readonly Award[], picture: Blob | null): HTMLElement {
  const box = Object.assign(document.createElement('div'), { className: 'awards' });
  for (const a of [...list].sort((p, q) => Number(q.mine) - Number(p.mine))) {
    const [title, sign, line] = WORDS[a.award] ?? WORDS[0], card = Object.assign(document.createElement('div'), { className: `award${AWARDS[a.award]?.proud ? ' proud' : ''}${a.mine ? ' mine' : ''}` });
    card.innerHTML = `${icon(sign)}<b>${title}</b><span>${safe(a.name)}</span><small>${line(a.n)}</small>`;
    if (a.mine) {
      const b = document.createElement('button');
      b.innerHTML = `${icon('copy')}Save card`; b.onclick = () => { void save(a, title, sign, line(a.n), picture); };
      card.append(b);
    }
    box.append(card);
  }
  return box;
}

/** The card as a picture file. */
async function save(a: Award, title: string, sign: Icon, line: string, picture: Blob | null): Promise<void> {
  const c = Object.assign(document.createElement('canvas'), { width: W * 2, height: H * 2 }), g = c.getContext('2d')!;
  g.scale(2, 2); g.fillStyle = '#17110b'; g.fillRect(0, 0, W, H);
  if (picture) { const p = await createImageBitmap(picture); g.drawImage(p, 0, 0, W, H); p.close(); }
  const shade = g.createLinearGradient(0, 0, W * 0.75, 0);
  shade.addColorStop(0, '#17110bf2'); shade.addColorStop(0.6, '#17110ba0'); shade.addColorStop(1, '#17110b00');
  g.fillStyle = shade; g.fillRect(0, 0, W, H);
  const colour = AWARDS[a.award]?.proud ? '#f6b73c' : '#e8694a', svg = icon(sign).replace(/<svg/, '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"').replace(/currentColor/g, colour), i = new Image();
  try { i.src = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`; await i.decode(); g.drawImage(i, 30, 48, 84, 84); } catch { /* a card without its sign */ }
  g.textBaseline = 'alphabetic';
  g.fillStyle = colour; g.font = '800 44px system-ui, sans-serif'; g.fillText(title, 30, 190, W - 60);
  g.fillStyle = '#f7f2e6'; g.font = '700 26px system-ui, sans-serif'; g.fillText(a.name, 30, 228, W - 60);
  g.fillStyle = '#c7b596'; g.font = '500 20px system-ui, sans-serif'; g.fillText(line, 30, 260, W - 60);
  g.font = '800 15px system-ui, sans-serif'; g.fillText('DEADWEIGHT', 30, H - 26);
  c.toBlob((b) => {
    if (!b) return;
    const u = URL.createObjectURL(b), l = Object.assign(document.createElement('a'), { href: u, download: `deadweight-${title.toLowerCase().replace(/[^a-z]+/g, '-')}.png` });
    l.click(); setTimeout(() => URL.revokeObjectURL(u), 4000);
  }, 'image/png');
}
