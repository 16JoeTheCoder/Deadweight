// The Slice 1 greybox course, kept only so movement can be compared with recorded Slice 1 traces.
import { box, type Brush } from '../collide.ts';
const a = (20 * Math.PI) / 180, len = 2 / Math.sin(a);
export const SLICE1: Brush[] = [
  box('concrete', 0, -0.5, 0, 60, 1, 60),
  ...([[0, 30, 60, 1], [0, -30, 60, 1], [30, 0, 1, 60], [-30, 0, 1, 60]] as const).map(([x, z, w, d]) => box('concrete', x, 2, z, w, 4, d)),
  box('concrete', -17.5, 1.775, -11.4, 4.5, 0.65, 3.2),
  box('concrete', -19.975, 1.2, -11.4, 0.45, 2.4, 3.2),
  box('concrete', -15.025, 1.2, -11.4, 0.45, 2.4, 3.2),
  box('concrete', -17.5, 0.5, -5.2, 4.4, 1, 3.6),
  box('concrete', -17.5, 0.5, 2.3, 4.4, 1, 3.8),
  box('concrete', -17.5, 0.95, 8.4, 4.4, 1.9, 4),
  box('concrete', -17.5, 1.4, 14.6, 4.4, 2.8, 4),
  box('concrete', -20.9, 1.4, 21.4, 12.2, 2.8, 5.2),
  box('concrete', -24.5, 2.8 - 0.2 * Math.cos(a) - (len / 2) * Math.sin(a), 18.8 + 0.2 * Math.sin(a) - (len / 2) * Math.cos(a), 4.4, 0.4, len, { pitch: -a }),
  box('concrete', -26.8, 3, 2.5, 0.6, 6, 16),
  box('concrete', -22.2, 3, 2.5, 0.6, 6, 16),
  box('concrete', -24.5, 1, -11, 4.4, 2, 5),
];
