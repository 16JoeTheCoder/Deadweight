// Slice 14 Stage 2: Compact Weekly Road leaderboard & fallen-crew wrecks store.
// Persisted atomically in `$STATE_DIRECTORY/weekly.json`, keyed by ISO week, capped at 50 scores & 24 wrecks.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanName } from '../../shared/lobby.ts';
import { weeklyInfo, type FallenWreck, type WeeklyScore } from '../../shared/conditions.ts';

interface WeeklyDisk {
  v: 1;
  weekKey: string;
  scores: WeeklyScore[];
  wrecks: FallenWreck[];
}

const MAX_SCORES = 50;
const MAX_WRECKS = 24;

export class WeeklyBoard {
  private readonly path: string;
  private data: WeeklyDisk;

  constructor(dir: string, nowMs = Date.now()) {
    mkdirSync(dir, { recursive: true });
    this.path = join(dir, 'weekly.json');
    const cur = weeklyInfo(nowMs).weekKey;
    this.data = this.load(cur);
  }

  private load(weekKey: string): WeeklyDisk {
    try {
      if (existsSync(this.path)) {
        const parsed = JSON.parse(readFileSync(this.path, 'utf8')) as Partial<WeeklyDisk>;
        if (parsed?.v === 1 && parsed.weekKey === weekKey && Array.isArray(parsed.scores) && Array.isArray(parsed.wrecks)) {
          return { v: 1, weekKey, scores: parsed.scores.slice(0, MAX_SCORES), wrecks: parsed.wrecks.slice(0, MAX_WRECKS) };
        }
      }
    } catch { /* start fresh for this week */ }
    return { v: 1, weekKey, scores: [], wrecks: [] };
  }

  private ensureWeek(nowMs = Date.now()): void {
    const cur = weeklyInfo(nowMs).weekKey;
    if (this.data.weekKey !== cur) {
      this.data = { v: 1, weekKey: cur, scores: [], wrecks: [] };
      this.save();
    }
  }

  private save(): void {
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data));
    renameSync(tmp, this.path);
  }

  /** Record a completed or fallen Weekly Road run (best score by crew + optional fallen wreck to spawn for other crews). */
  record(crew: string, distanceM: number, score: number, wreck?: { paint: number; part: number }, nowMs = Date.now()): void {
    this.ensureWeek(nowMs);
    const name = cleanName(crew);
    const dist = Math.max(0, Math.round(distanceM));
    const sc = Math.max(dist, Math.round(score));
    const prev = this.data.scores.find((s) => s.crew === name);
    if (!prev) this.data.scores.push({ crew: name, distanceM: dist, score: sc, at: nowMs });
    else if (sc > prev.score || dist > prev.distanceM) { prev.distanceM = Math.max(prev.distanceM, dist); prev.score = Math.max(prev.score, sc); prev.at = nowMs; }
    this.data.scores.sort((a, b) => b.score - a.score || b.distanceM - a.distanceM);
    if (this.data.scores.length > MAX_SCORES) this.data.scores.length = MAX_SCORES;

    if (wreck && dist >= 400 && wreck.part > 0) {
      this.data.wrecks.unshift({ crew: name, distanceM: dist, paint: wreck.paint & 15, part: wreck.part & 255, at: nowMs });
      if (this.data.wrecks.length > MAX_WRECKS) this.data.wrecks.length = MAX_WRECKS;
    }
    this.save();
  }

  snapshot(nowMs = Date.now()): { weekKey: string; scores: readonly WeeklyScore[]; wrecks: readonly FallenWreck[] } {
    this.ensureWeek(nowMs);
    return { weekKey: this.data.weekKey, scores: this.data.scores, wrecks: this.data.wrecks };
  }
}
