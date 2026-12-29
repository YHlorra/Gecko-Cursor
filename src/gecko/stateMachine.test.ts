import test from 'node:test';
import assert from 'node:assert/strict';
import { GeckoBrain, getTargetFps } from './stateMachine';

test('moving cursor transitions Idle -> Crawl at 60 Hz', () => {
  const brain = new GeckoBrain(100, 100);
  assert.equal(brain.behavior, 'idle');
  assert.equal(getTargetFps(brain.behavior, false), 20);

  brain.handleMove(140, 130, 100);
  assert.equal(brain.behavior, 'crawl');
  assert.equal(getTargetFps(brain.behavior, false), 60);
});

test('left, right, middle click and wheel scroll trigger distinct gecko reactions', () => {
  const brain = new GeckoBrain(200, 200);

  const firstLeft = brain.handleLeftClick();
  assert.equal(firstLeft, 'paw_tap');
  assert.equal(brain.behavior, 'paw_tap');

  const secondLeft = brain.handleLeftClick();
  assert.equal(secondLeft, 'tongue_lick');
  assert.equal(brain.behavior, 'tongue_lick');

  brain.handleRightClick();
  assert.equal(brain.behavior, 'head_tilt');

  brain.handleMiddleDown();
  assert.equal(brain.behavior, 'crouch');
  brain.handleMiddleUp();

  brain.handleScroll(-120);
  assert.equal(brain.behavior, 'climb_up');

  brain.handleScroll(120);
  assert.equal(brain.behavior, 'climb_down');
});

test('gentle cursor wiggle triggers happy hearts and violent shake triggers dizzy belly-up', () => {
  const gentle = new GeckoBrain(300, 300);
  let t = 1000;
  // Gentle oscillation: ~24px every 45ms -> ~530 px/s with 4 reversals
  const gentleOffsets = [0, 24, 0, -24, 0, 24, 0, -24, 0, 24];
  for (const dx of gentleOffsets) {
    gentle.handleMove(300 + dx, 300, t);
    t += 45;
  }
  assert.equal(gentle.behavior, 'happy');

  const violent = new GeckoBrain(300, 300);
  t = 2000;
  // Violent shake: ~90px every 25ms -> ~3600 px/s with 5 reversals
  const violentOffsets = [0, 90, -90, 90, -90, 90, -90, 90];
  for (const dx of violentOffsets) {
    violent.handleMove(300 + dx, 300, t);
    t += 25;
  }
  assert.equal(violent.behavior, 'dizzy');
});

test('inactivity puts gecko to sleep at 6 Hz and hiding drops target FPS to 0', () => {
  const brain = new GeckoBrain(250, 250, 6.0);
  for (let i = 0; i < 65; i++) {
    brain.update(0.1);
  }
  assert.equal(brain.behavior, 'sleep');
  assert.equal(getTargetFps(brain.behavior, false), 6);
  assert.equal(getTargetFps(brain.behavior, true), 0);
});

test('direct cursor mode locks snout to hotspot and morphs across pointer, typing, drag, and wait intents', () => {
  const brain = new GeckoBrain(300, 220, 6.5);
  brain.cursorMode = 'cursor';
  brain.petSizePx = 128;
  brain.snapToCursorHotspot();

  // Hovering a button -> hover_pointer
  brain.setCursorIntent('pointer');
  brain.update(0.05);
  assert.equal(brain.behavior, 'hover_pointer');

  // Dragging an item -> drag_tug
  brain.setCursorIntent('grab');
  brain.update(0.05);
  assert.equal(brain.behavior, 'drag_tug');

  // Hovering loading spinner -> tail_chase
  brain.setCursorIntent('wait');
  brain.update(0.05);
  assert.equal(brain.behavior, 'tail_chase');

  // Typing alternates paws and fades opacity smoothly after 1.5s sustained typing
  brain.setCursorIntent('text');
  brain.handleKeyPress(false);
  assert.equal(brain.behavior, 'typing');
  const firstSide = brain.typingPawSide;
  brain.handleKeyPress(false);
  assert.notEqual(brain.typingPawSide, firstSide);
  for (let i = 0; i < 30; i++) {
    brain.handleKeyPress(false);
    brain.update(0.08);
  }
  assert.ok(
    brain.typingOpacity < 0.65,
    `expected unobtrusive typing fade below 0.65, got ${brain.typingOpacity}`,
  );

  // Moving cursor restores crisp opacity immediately
  brain.handleMove(420, 260, 5000);
  for (let i = 0; i < 15; i++) {
    brain.update(0.05);
  }
  assert.ok(brain.typingOpacity > 0.85, `expected opacity recovery, got ${brain.typingOpacity}`);
});

