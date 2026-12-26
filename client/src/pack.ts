// The question pack, for the page and for the worker that runs the game: both must hold the same one.
import { PACK, type QuestionRow } from '@shared/questions';

export async function loadPack(): Promise<void> {
  try { PACK.rows = ((await (await fetch(new URL(`${import.meta.env.BASE_URL}data/questions.json`, self.location.origin))).json()) as { questions: QuestionRow[] }).questions; } catch { /* sums instead */ }
}
