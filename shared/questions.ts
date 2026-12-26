// Slice 10 Stage 3: Question pack index, deterministic choice shuffling, pack hash check,
// and unlimited seeded runtime maths generator (no network transfer of question text — only { qIdx, seed }).
import { nextSeed, rand } from './math.ts';

export type QuestionRow = [string, number, string, [string, string, string, string], number];
export interface ShuffledQuestion {
  index: number;
  subject: string;
  difficulty: number;
  prompt: string;
  choices: [string, string, string, string];
  /** Index 0..3 of the correct answer after deterministic shuffling with `seed`. */
  answer: number;
}

/** The pack both ends hold; empty until it is read, and then sums do. Only a question's number and a seed ever travel. */
export const PACK: { rows: readonly QuestionRow[] } = { rows: [] };

/** Tasks for the hands, told apart by number: which plug the wire runs to, which valve is past its mark. The page draws them from the prompt. */
export const TASK = 1_000_000;
export const isTask = (index: number): boolean => index <= -TASK;
const COLOURS = ['red', 'blue', 'green', 'yellow', 'white', 'orange'];
function task(index: number, seed: number): QuestionRow {
  let s = nextSeed(seed ^ 0x5441534b);
  const pick = (n: number): number => { s = nextSeed(s); return Math.floor(rand(s) * n); };
  if (index % 2 === 0) {
    // Two stripes on the wire, and four plugs of which one wears the same two.
    const a = pick(6), b = (a + 1 + pick(5)) % 6, set = [[a, b], [b, a], [a, (b + 1) % 6 === a ? (b + 2) % 6 : (b + 1) % 6], [(a + 1) % 6 === b ? (a + 2) % 6 : (a + 1) % 6, b]];
    const name = (p: number[]): string => `${COLOURS[p[0]]}/${COLOURS[p[1]]}`;
    return ['wires', 1, name(set[0]), set.map(name) as [string, string, string, string], 0];
  }
  // Four needles in eighths of a dial; the mark is what they should show.
  const at = 1 + pick(7), others = [1, 2, 3, 4, 5, 6, 7].filter((n) => n !== at);
  const wrong = [0, 1, 2].map(() => String(others.splice(pick(others.length), 1)[0]));
  return ['valve', 1, String(at), [String(at), wrong[0], wrong[1], wrong[2]], 0];
}

/** Deterministic FNV-1a hash of the question pack (joins version check between client and server). */
export function hashPack(questions: readonly QuestionRow[]): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i][2];
    for (let k = 0; k < q.length; k++) h = Math.imul(h ^ q.charCodeAt(k), 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Unlimited seeded runtime 5th-grade maths fallback/extension when `index < 0` or beyond static pack. */
export function mathQuestion(seed: number): QuestionRow {
  let s = nextSeed(seed ^ 0x4d415448);
  const pick = (lo: number, hi: number): number => { s = nextSeed(s); return lo + Math.floor(rand(s) * (hi - lo + 1)); };
  const op = pick(0, 3);
  let prompt = '', ans = 0, step = 1;
  if (op === 0) { const a = pick(12, 85), b = pick(7, 45); ans = a + b; prompt = `${a} + ${b} = ?`; step = 10; }
  else if (op === 1) { const a = pick(30, 95), b = pick(7, 29); ans = a - b; prompt = `${a} - ${b} = ?`; step = 10; }
  else if (op === 2) { const a = pick(3, 14), b = pick(3, 14); ans = a * b; prompt = `${a} × ${b} = ?`; step = a; }
  else { const b = pick(2, 12), q = pick(3, 16); ans = q; prompt = `${b * q} ÷ ${b} = ?`; step = 2; }
  const set = new Set<number>([ans]);
  for (const d of [1, -1, step, -step, 2, -2, 3]) { const v = ans + d; if (v >= 0 && v !== ans && !set.has(v)) set.add(v); if (set.size === 4) break; }
  let extra = 4;
  while (set.size < 4) set.add(ans + extra++);
  const arr = [...set].map(String) as [string, string, string, string];
  return ['maths', 1, prompt, arr, 0];
}

/** Deterministically shuffle the 4 choices of a question from `choiceSeed` identically on client and server. */
export function presentQuestion(pack: readonly QuestionRow[], index: number, choiceSeed: number): ShuffledQuestion {
  const row: QuestionRow = isTask(index) ? task(index, choiceSeed) : index >= 0 && index < pack.length ? pack[index] : mathQuestion(choiceSeed ^ (index * 7919));
  const order = [0, 1, 2, 3];
  let s = nextSeed(choiceSeed ^ 0x53485546);
  for (let i = 3; i > 0; i--) {
    s = nextSeed(s);
    const j = Math.floor(rand(s) * (i + 1));
    const tmp = order[i]; order[i] = order[j]; order[j] = tmp;
  }
  const choices = order.map((k) => row[3][k]) as [string, string, string, string];
  const answer = order.indexOf(row[4]);
  return { index, subject: row[0], difficulty: row[1], prompt: row[2], choices, answer };
}
