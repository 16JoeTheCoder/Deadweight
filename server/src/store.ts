// Rooms on disk, one small JSON file each, so that a restart does not end anybody's evening. No addresses, nothing about connections.
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Room, Rooms, Saved } from './room.ts';

const NAME = /^[A-Z2-9]{6}\.json$/;
export class Store {
  private readonly dir: string;
  /** What each file holds now, so nothing is written twice. */
  private readonly held = new Map<string, string>();
  private readonly due = new Set<Room>();
  private timer: NodeJS.Timeout | null = null;
  constructor(dir: string) { this.dir = dir; mkdirSync(dir, { recursive: true, mode: 0o700 }); }

  /** Soon: a truck full of people clicks many times a second. */
  soon(r: Room): void { this.due.add(r); this.timer ??= setTimeout(() => this.flush(), 400); }
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    for (const r of this.due) this.write(r);
    this.due.clear();
  }
  private write(r: Room): void {
    const text = JSON.stringify(r.saved), file = join(this.dir, `${r.code}.json`);
    if (this.held.get(r.code) === text) return;
    // Written beside it and then moved over: never half a file.
    try { writeFileSync(`${file}.new`, text, { mode: 0o600 }); renameSync(`${file}.new`, file); this.held.set(r.code, text); } catch (e) { console.error('a room could not be saved', e); }
  }
  drop(r: Room): void { this.due.delete(r); this.held.delete(r.code); try { rmSync(join(this.dir, `${r.code}.json`), { force: true }); } catch (e) { console.error('a room could not be removed', e); } }

  /** Everything that was going on. A damaged file is left out and removed. */
  restore(rooms: Rooms): number {
    let n = 0;
    for (const f of readdirSync(this.dir)) {
      if (!NAME.test(f)) continue;
      const code = f.slice(0, 6);
      let ok = false;
      try { const text = readFileSync(join(this.dir, f), 'utf8'); if (text.length < 60_000 && rooms.restore(code, JSON.parse(text) as Saved)) { this.held.set(code, text); ok = true; } } catch { /* not ours */ }
      if (ok) n++; else rmSync(join(this.dir, f), { force: true });
    }
    return n;
  }
}
