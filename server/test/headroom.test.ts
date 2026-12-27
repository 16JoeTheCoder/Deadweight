import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Headroom } from '../src/headroom.ts';
import { Rooms } from '../src/room.ts';

test('a new room needs headroom: processor, memory of the machine and of our own share', () => {
  const files: Record<string, string> = { '/proc/self/cgroup': '0::/system.slice/deadweight.service\n', '/proc/meminfo': 'MemTotal: 2000000 kB\nMemAvailable: 900000 kB\n', '/proc/stat': 'cpu  100 0 100 800 0 0 0 0 0 0\ncpu0 1 1 1 1\n' };
  const own = '/sys/fs/cgroup/system.slice/deadweight.service', h = new Headroom((p) => files[p] ?? null);
  h.look(0); assert.ok(h.enough); assert.equal(Math.round(h.now.freeMb), 879);
  files['/proc/stat'] = 'cpu  180 0 100 820 0 0 0 0 0 0\n';
  assert.equal(h.look(5000).cpu, 0.8); assert.equal(h.enough, false, 'a busy machine');
  files['/proc/stat'] = 'cpu  190 0 100 910 0 0 0 0 0 0\n'; h.look(10_000); assert.ok(h.enough);
  Object.assign(files, { [`${own}/memory.max`]: '1000000000\n', [`${own}/memory.current`]: '900000000\n', [`${own}/memory.stat`]: 'anon 1\ninactive_file 100000000\n' });
  assert.equal(Math.round(h.look(15_000).freeMb), 191); assert.equal(h.enough, false, 'our share is used up, files kept in memory do not count');
  files[`${own}/memory.current`] = '300000000\n'; h.look(20_000); assert.ok(h.enough);
  Object.assign(files, { [`${own}/cpu.max`]: '150000 100000\n', [`${own}/cpu.stat`]: 'usage_usec 1000000\n' }); h.look(25_000);
  files[`${own}/cpu.stat`] = 'usage_usec 7000000\n';
  assert.equal(+h.look(30_000).cpu.toFixed(2), 0.8); assert.equal(h.enough, false, 'our quota is used up');
  const made = new Rooms((() => { throw new Error(); }) as never, 4, () => h.enough);
  assert.equal(made.make('a'), null);
});
