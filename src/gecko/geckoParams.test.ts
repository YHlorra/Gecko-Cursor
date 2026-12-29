import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HOTSPOT_CURSOR_PARAMS,
  RIM_STYLE_PRESETS,
  resolveDizzyEyePhase,
} from './geckoParams';
import { solveGeckoPose } from './kinematics';
import { BEHAVIOR_CATALOG, type GeckoBehavior } from './stateMachine';

test('spiral dizzy eye phase is strictly 0 for every non-dizzy behavior and active only in dizzy', () => {
  const allBehaviors = Object.keys(BEHAVIOR_CATALOG) as GeckoBehavior[];
  for (const b of allBehaviors) {
    const phase = resolveDizzyEyePhase(b, 2.5);
    const pose = solveGeckoPose({
      behavior: b,
      totalTime: 4.0,
      stateElapsed: 2.5,
      heading: 0.2,
      moveSpeed: b === 'crawl' ? 180 : 0,
      cursorX: 300,
      cursorY: 240,
      petX: 250,
      petY: 220,
      blinkPhase: 0,
    });
    if (b === 'dizzy') {
      assert.ok(phase > 0, 'dizzy must have positive dizzyPhase');
      assert.ok(pose.dizzyPhase > 0, 'solved dizzy pose must have positive dizzyPhase');
    } else {
      assert.equal(phase, 0, `non-dizzy behavior "${b}" must not trigger dizzy spiral eyes`);
      assert.equal(pose.dizzyPhase, 0, `solved "${b}" pose must have dizzyPhase === 0`);
    }
  }
});

test('precision hotspot cursor parameters stay compact and rim presets remain locked', () => {
  assert.ok(HOTSPOT_CURSOR_PARAMS.dotSizePx >= 2 && HOTSPOT_CURSOR_PARAMS.dotSizePx <= 4);
  assert.ok(HOTSPOT_CURSOR_PARAMS.activeDotSizePx <= 5);
  assert.equal(RIM_STYLE_PRESETS.none.width, 0);
  assert.ok(RIM_STYLE_PRESETS.soft.width > 0 && RIM_STYLE_PRESETS.soft.width < RIM_STYLE_PRESETS.sticker.width);
});
