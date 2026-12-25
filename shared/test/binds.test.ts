import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeBinds } from '../binds.ts';

const defaults = { jump: 'Space', kick: 'KeyV', interact: 'KeyX', ping: 'KeyQ', wheel: 'Tab' };

test('new actions never steal a key the player already uses', () => {
  const b = mergeBinds(defaults, { jump: 'KeyX', kick: 'Tab' });
  assert.equal(b.jump, 'KeyX');
  assert.equal(b.kick, 'Tab');
  assert.equal(b.ping, 'KeyQ');
  assert.equal(new Set(Object.values(b)).size, 5);
  assert.deepEqual([b.interact, b.wheel], ['KeyY', 'KeyU']);
  // A spare key in use is skipped as well.
  assert.equal(mergeBinds(defaults, { jump: 'KeyX', kick: 'KeyY' }).interact, 'KeyU');
});
test('an action is left unbound when nothing is free, and damaged saves are ignored', () => {
  const many: Record<string, string> = {}, saved: Record<string, unknown> = {};
  ['KeyX', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP', 'KeyK', 'KeyM', 'Digit4', 'Digit5', 'Digit6', 'Mouse3', 'Mouse4', 'CapsLock'].forEach((k, i) => { many[`a${i}`] = k; saved[`a${i}`] = k; });
  assert.equal(mergeBinds({ ...many, interact: 'KeyX' }, saved).interact, '');
  assert.deepEqual(mergeBinds(defaults, { jump: 5, kick: null, junk: 'KeyA' }), defaults);
});
