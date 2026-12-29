import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildShareQuery,
  GECKO_MORPHS,
  getMorphById,
  parseShareStateFromSearch,
  rollBlindboxGene,
} from './morphs';

test('morph catalog exposes 8 distinct authentic leopard gecko morphs', () => {
  assert.equal(GECKO_MORPHS.length, 8);
  const ids = new Set(GECKO_MORPHS.map((m) => m.id));
  assert.equal(ids.size, 8);
  assert.equal(getMorphById('unknown').id, 'tangerine');
  assert.equal(getMorphById('black_night').name, '黑夜守宫');
});

test('URL share query round-trips morph, pet name, seed, size, and OBS mode', () => {
  const query = buildShareQuery(
    { morphId: 'diablo_blanco', petName: '糯米团', seed: 4242, petSize: 168 },
    true,
  );
  const parsed = parseShareStateFromSearch(query);
  assert.equal(parsed.morphId, 'diablo_blanco');
  assert.equal(parsed.petName, '糯米团');
  assert.equal(parsed.seed, 4242);
  assert.equal(parsed.petSize, 168);
  assert.equal(parsed.obsMode, true);
});

test('blindbox gene roller is deterministic and always returns a valid morph', () => {
  const a = rollBlindboxGene(123);
  const b = rollBlindboxGene(123);
  assert.deepEqual(a, b);
  assert.ok(GECKO_MORPHS.some((m) => m.id === a.morphId));
});
