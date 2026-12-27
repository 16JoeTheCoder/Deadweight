// Is there room for one more? Asks the machine, not a number somebody guessed: other games live on the same box.
import { readFileSync } from 'node:fs';

/** Busier than this, or with less memory free than this, no new room or fight is opened. */
export const LIMIT = { cpu: 0.7, freeMb: 300 };
export interface Load { /** 0 to 1, of what we may use. */ cpu: number; freeMb: number }
/** Reads a file of the kernel's; null where there is none (not Linux, or no limit set). */
export type Read = (path: string) => string | null;
const disk: Read = (path) => { try { return readFileSync(path, 'utf8'); } catch { return null; } };
const row = (text: string | null, name: string): number => Number(new RegExp(`^${name}:?\\s+(\\d+)`, 'm').exec(text ?? '')?.[1] ?? NaN);

export class Headroom {
  now: Load = { cpu: 0, freeMb: Infinity };
  private busy = NaN; private total = NaN; private used = NaN; private at = 0;
  private readonly own: string;
  private readonly read: Read;
  constructor(read: Read = disk) {
    this.read = read;
    const path = /^0::(.*)$/m.exec(read('/proc/self/cgroup') ?? '')?.[1] ?? '/';
    this.own = `/sys/fs/cgroup${path === '/' ? '' : path}`;
  }
  /** Every few seconds: the load since the last look. */
  look(ms = Date.now()): Load {
    const { read, own } = this, group = (f: string): string | null => read(`${own}/${f}`);
    // Memory: what the whole machine can still give, and what is left of our own share. Files kept in memory give way, so they do not count.
    let free = row(read('/proc/meminfo'), 'MemAvailable') / 1024;
    const most = Number(group('memory.max') ?? NaN), held = Number(group('memory.current') ?? NaN) - (row(group('memory.stat'), 'inactive_file') || 0);
    if (Number.isFinite(most) && Number.isFinite(held)) free = Math.min(Number.isNaN(free) ? Infinity : free, (most - held) / 1048576);
    // Processor: the whole machine, and our own share when a quota is set.
    const t = /^cpu\s+(.*)$/m.exec(read('/proc/stat') ?? '')?.[1].trim().split(/\s+/).map(Number) ?? [];
    const total = t.slice(0, 8).reduce((a, b) => a + b, 0), busy = total - (t[3] ?? 0) - (t[4] ?? 0);
    let cpu = total > this.total ? (busy - this.busy) / (total - this.total) : this.now.cpu;
    const used = row(group('cpu.stat'), 'usage_usec'), [quota, period] = (group('cpu.max') ?? 'max 1').trim().split(' ').map(Number);
    if (Number.isFinite(quota) && ms > this.at && Number.isFinite(this.used)) cpu = Math.max(cpu, (used - this.used) / 1000 / (ms - this.at) / (quota / period));
    this.busy = busy; this.total = total; this.used = used; this.at = ms;
    return this.now = { cpu: Number.isFinite(cpu) ? cpu : 0, freeMb: Number.isNaN(free) ? Infinity : free };
  }
  get enough(): boolean { return this.now.cpu < LIMIT.cpu && this.now.freeMb >= LIMIT.freeMb; }
}
