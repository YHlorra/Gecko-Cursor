import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GeckoMotionRig,
  solveGeckoPose,
  TAIL_SEGMENT_LENGTH,
  type GeckoPoseInput,
} from './kinematics';

function baseInput(overrides: Partial<GeckoPoseInput> = {}): GeckoPoseInput {
  return {
    behavior: 'idle',
    totalTime: 1.0,
    stateElapsed: 0.4,
    heading: 0,
    moveSpeed: 0,
    cursorX: 200,
    cursorY: 120,
    petX: 120,
    petY: 120,
    blinkPhase: 0,
    dtSec: 1 / 60,
    ...overrides,
  };
}

test('tail segments preserve exact anatomical chain length across behaviors', () => {
  for (const behavior of ['idle', 'crawl', 'crouch', 'sleep', 'dizzy', 'happy'] as const) {
    const pose = solveGeckoPose(baseInput({ behavior, moveSpeed: behavior === 'crawl' ? 320 : 0 }));
    assert.equal(pose.spine.length, 5);
    assert.equal(pose.tail.length, 6);

    for (let i = 1; i < pose.tail.length; i++) {
      const len = Math.hypot(pose.tail[i].x - pose.tail[i - 1].x, pose.tail[i].y - pose.tail[i - 1].y);
      assert.ok(
        Math.abs(len - TAIL_SEGMENT_LENGTH) < 0.25,
        `tail segment ${i} in ${behavior} drifted to ${len}`,
      );
    }
  }
});

test('spring-damped motion rig transitions smoothly without teleporting and whips tail on turns', () => {
  const rig = new GeckoMotionRig();
  const poseA = rig.solve(baseInput({ behavior: 'idle', totalTime: 0.5, turnRate: 0 }));
  // Abrupt transition to sharp left turn + crawl
  const poseB = rig.solve(
    baseInput({ behavior: 'crawl', totalTime: 0.516, moveSpeed: 420, turnRate: 6.5, accelPush: 0.8 }),
  );

  // Smooth spring: spine and tail must not jump discontinuously in a single 16ms frame
  const tailTipJump = Math.hypot(poseB.tail[5].x - poseA.tail[5].x, poseB.tail[5].y - poseA.tail[5].y);
  assert.ok(tailTipJump < 6.5, `expected smooth spring step, got jump ${tailTipJump}`);

  // After sustained turn, spine bends smoothly and tail whips
  let turned = poseB;
  for (let i = 0; i < 20; i++) {
    turned = rig.solve(
      baseInput({
        behavior: 'crawl',
        totalTime: 0.53 + i * 0.016,
        moveSpeed: 420,
        turnRate: 6.5,
        accelPush: 0.7,
      }),
    );
  }
  assert.ok(Math.abs(turned.tail[5].y) > 4.0, 'expected sustained turn to visibly whip plump tail');
  assert.ok(turned.legLift.some((l) => l > 0.1), 'expected stepping gait to lift swing-phase feet');
});

test('sleep curls tail forward, dizzy flips belly up smoothly, and crouch rattles tail tip', () => {
  const sleepPose = solveGeckoPose(baseInput({ behavior: 'sleep' }));
  assert.equal(sleepPose.sleeping, true);
  assert.ok(sleepPose.tail[5].x > sleepPose.tail[2].x, 'sleeping tail should curl back around flank');

  const dizzyPose = solveGeckoPose(baseInput({ behavior: 'dizzy', stateElapsed: 0.8 }));
  assert.equal(dizzyPose.bellyUp, true);
  assert.ok(dizzyPose.bellyRoll > 0.7, 'dizzy should roll smoothly toward belly-up');

  const rig = new GeckoMotionRig();
  let maxTipY = 0;
  for (let i = 0; i < 25; i++) {
    const p = rig.solve(baseInput({ behavior: 'crouch', totalTime: i * 0.016, stateElapsed: i * 0.016 }));
    maxTipY = Math.max(maxTipY, Math.abs(p.tail[5].y));
  }
  assert.ok(maxTipY > 3.0, 'crouch should rattle the carrot-tail tip');
});
