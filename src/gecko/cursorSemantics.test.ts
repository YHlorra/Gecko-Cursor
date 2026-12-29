import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSnoutHotspotOffset,
  computeTypingOpacity,
  shouldShowPrecisionHotspot,
} from './cursorSemantics';

test('computeSnoutHotspotOffset projects snout ahead of pet center in heading direction', () => {
  const right = computeSnoutHotspotOffset(0, 128);
  assert.ok(right.dx > 40, `expected positive dx when facing right, got ${right.dx}`);

  const left = computeSnoutHotspotOffset(Math.PI, 128);
  assert.ok(left.dx < -40, `expected negative dx when facing left, got ${left.dx}`);

  const front = computeSnoutHotspotOffset(Math.PI / 2, 128);
  assert.ok(Math.abs(front.dx) < 1e-4, `expected ~0 dx when facing camera, got ${front.dx}`);
  assert.ok(front.dy > 5, `expected positive screen-down dy when facing camera, got ${front.dy}`);

  const small = computeSnoutHotspotOffset(0, 96);
  const large = computeSnoutHotspotOffset(0, 168);
  assert.ok(large.dx > small.dx, 'larger pet size should produce proportionally larger snout offset');
});

test('computeTypingOpacity stays crisp normally and fades smoothly to 0.45 after 1.5s sustained typing', () => {
  assert.equal(computeTypingOpacity(0, false), 1.0);
  assert.equal(computeTypingOpacity(0, true), 0.86);
  assert.ok(computeTypingOpacity(0.8, true) > 0.8);
  assert.ok(computeTypingOpacity(2.3, true) <= 0.46);
  assert.ok(computeTypingOpacity(5.0, false) >= 0.44);
});

test('shouldShowPrecisionHotspot emphasizes aim dot on interactive targets in cursor-replacement mode', () => {
  assert.deepEqual(shouldShowPrecisionHotspot(false, 'pointer', false), {
    visible: false,
    emphasized: false,
  });
  assert.deepEqual(shouldShowPrecisionHotspot(true, 'default', false), {
    visible: true,
    emphasized: false,
  });
  assert.deepEqual(shouldShowPrecisionHotspot(true, 'pointer', false), {
    visible: true,
    emphasized: true,
  });
  assert.deepEqual(shouldShowPrecisionHotspot(true, 'default', true), {
    visible: true,
    emphasized: true,
  });
});
