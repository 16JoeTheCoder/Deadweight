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
  const row: QuestionRow = index >= 0 && index < pack.length ? pack[index] : mathQuestion(choiceSeed ^ (index * 7919));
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
