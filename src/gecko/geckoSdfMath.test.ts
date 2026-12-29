import test from 'node:test';
import assert from 'node:assert/strict';
import { solveGeckoPose } from './kinematics';
import { buildSdfRigFrame, computeGeckoSlendernessRatio } from './geckoSdfMath';

test('2.5D SDF rig preserves harmonious real leopard gecko proportions', () => {
  const pose = solveGeckoPose({
    behavior: 'idle',
    totalTime: 0.5,
    stateElapsed: 0.5,
    heading: 0,
    moveSpeed: 0,
    cursorX: 200,
    cursorY: 120,
    petX: 120,
    petY: 120,
    blinkPhase: 0,
  });

  const frame = buildSdfRigFrame(pose);
  assert.equal(frame.joints.length, 10);
  assert.equal(frame.radii.length, 10);
  assert.equal(frame.limbs.length, 4);

  // Pinched neck must be noticeably narrower than mid-torso
  assert.ok(frame.radii[0] < frame.radii[2] * 0.68, 'neck should be distinctly pinched');
  // Plump Carrot-Tail swells smoothly past pelvis but must NEVER be wider than the torso!
  assert.ok(frame.radii[6] > frame.radii[4] * 1.12, 'carrot-tail should visibly swell past pelvis');
  assert.ok(
    frame.radii[6] < frame.radii[2] * 0.84,
    `carrot-tail radius (${frame.radii[6]}) must stay trimmer than torso (${frame.radii[2]})`,
  );

  // Feet must stay tucked naturally close to body (not spider/frog sprawling!)
  for (const limb of frame.limbs) {
    assert.ok(
      Math.abs(limb.foot.y) < 13.5,
      `limb foot y (${limb.foot.y}) should stay tucked naturally close to torso`,
    );
  }

  const ratios = computeGeckoSlendernessRatio(frame);
  assert.ok(ratios.lengthToWidth >= 4.9, `expected harmonious L:W >= 4.9, got ${ratios.lengthToWidth}`);
  assert.ok(
    ratios.tailShare >= 0.36 && ratios.tailShare <= 0.44,
    `expected authentic tail share ~37-43%, got ${ratios.tailShare}`,
  );
});
