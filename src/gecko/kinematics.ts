import type { GeckoBehavior, GeckoBrain } from './stateMachine';
import { MOTION_COMFORT_PARAMS, resolveDizzyEyePhase } from './geckoParams';

export interface Vec2 {
  x: number;
  y: number;
}

export interface GeckoPoseInput {
  behavior: GeckoBehavior;
  totalTime: number;
  stateElapsed: number;
  heading: number;
  moveSpeed: number;
  cursorX: number;
  cursorY: number;
  petX: number;
  petY: number;
  blinkPhase: number;
  /** Optional physics signals from GeckoBrain */
  turnRate?: number;
  accelPush?: number;
  travelDist?: number;
  dtSec?: number;
  /** Optional typing accompaniment signals */
  typingPawSide?: number;
  typingPulse?: number;
  backspaceRecoil?: number;
}

export interface GeckoPose {
  spine: Vec2[]; // 5 nodes: neck (0) -> pelvis (4)
  tail: Vec2[]; // 6 nodes: tail base (0) -> tip (5)
  headPos: Vec2;
  headTilt: number;
  headPitch: number;
  headRoll: number;
  /** Foot forward/back swing for [FL, FR, BL, BR] in [-1.4, 1.4] */
  legSwing: [number, number, number, number];
  /** Foot vertical lift [0..1] separating swing phase (lifted) from stance phase (planted) */
  legLift: [number, number, number, number];
  bodyWidthScale: number;
  bodyLengthScale: number;
  /** Organic squash & stretch (-0.25 compressed .. +0.25 stretched) */
  squash: number;
  eyeLook: Vec2;
  tongueOut: number;
  /** Upward-sweeping curl angle of tongue when licking snout/eye */
  tongueCurl: number;
  pawTapReach: number;
  bellyUp: boolean;
  /** Smooth 0..1 belly-up roll blend for continuous 2.5D/3D flip */
  bellyRoll: number;
  sleeping: boolean;
  happyAmount: number;
  dizzyPhase: number;
  blinkClosed: number;
  globalRotation: number;
}

/**
 * Harmonious real-world Leopard Gecko top-down ratios (total length ~86.5u):
 * - Broad heart/triangle head: ~20.0u (23% of total length, cheek width >= torso width)
 * - Sleek fusiform torso (neck to pelvis): 33.0u (38% of total length)
 * - Plump tapered Carrot-Tail: 5 * 6.7 = 33.5u (39% of total length, max width ~76% of torso)
 */
export const SPINE_LENGTH = 33.0;
export const TAIL_SEGMENT_LENGTH = 6.7;

interface SpringChannel {
  x: number;
  v: number;
}

/**
 * Implicit 240Hz substepped second-order damped spring (inspired by brocketdesign/cat-cursor Pose.spring).
 * Guarantees unconditional stability at any frame rate while preserving squishy overshoot on loose parts.
 */
function stepSpring(
  ch: SpringChannel,
  goal: number,
  omega: number,
  zeta: number,
  dtSec: number,
): number {
  const dt = Math.min(0.08, Math.max(0.001, dtSec));
  const steps = Math.max(1, Math.ceil(dt * 240));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    ch.v = (ch.v + omega * omega * h * (goal - ch.x)) / (1 + 2 * zeta * omega * h);
    ch.x += ch.v * h;
  }
  return ch.x;
}

/**
 * Stateful spring-damped motion rig that gives the gecko living inertia:
 * - Every body channel has its own stiffness & damping (feet crisp, head & squash bouncy, tail lagging)
 * - 5-segment weighted inertial Carrot-Tail chain whips naturally on sudden turns & braking!
 */
export class GeckoMotionRig {
  private readonly headTiltCh: SpringChannel = { x: 0, v: 0 };
  private readonly headRollCh: SpringChannel = { x: 0, v: 0 };
  private readonly headPitchCh: SpringChannel = { x: 0.04, v: 0 };
  private readonly squashCh: SpringChannel = { x: 0, v: 0 };
  private readonly widthCh: SpringChannel = { x: 1, v: 0 };
  private readonly lengthCh: SpringChannel = { x: 1, v: 0 };
  private readonly turnBendCh: SpringChannel = { x: 0, v: 0 };
  private readonly waveAmpCh: SpringChannel = { x: 0.65, v: 0 };
  private readonly idleWeightCh: SpringChannel = { x: 1, v: 0 };
  private readonly bellyRollCh: SpringChannel = { x: 0, v: 0 };
  private readonly sleepCurlCh: SpringChannel = { x: 0, v: 0 };
  private readonly pawCh: SpringChannel = { x: 0, v: 0 };
  private readonly tongueCh: SpringChannel = { x: 0, v: 0 };
  private readonly legSwingCh: [SpringChannel, SpringChannel, SpringChannel, SpringChannel] = [
    { x: 0, v: 0 },
    { x: 0, v: 0 },
    { x: 0, v: 0 },
    { x: 0, v: 0 },
  ];
  private readonly legLiftCh: [SpringChannel, SpringChannel, SpringChannel, SpringChannel] = [
    { x: 0, v: 0 },
    { x: 0, v: 0 },
    { x: 0, v: 0 },
    { x: 0, v: 0 },
  ];
  /** 5 relative joint angles (radians) for the weighted inertial Carrot-Tail chain */
  private readonly tailAngles: SpringChannel[] = Array.from({ length: 5 }, () => ({ x: 0, v: 0 }));
  private gaitPhase = 0;

  solve(input: GeckoPoseInput): GeckoPose {
    const dt = Math.min(0.08, Math.max(0.001, input.dtSec ?? 1 / 60));
    const { behavior: b, totalTime: t, stateElapsed: st } = input;
    const turnRate = input.turnRate ?? 0;
    const accelPush = input.accelPush ?? 0;

    let globalRotation = input.heading;
    if (b === 'climb_up') globalRotation = -Math.PI / 2;
    else if (b === 'climb_down') globalRotation = Math.PI / 2;
    else if (b === 'sleep') globalRotation = 0.76;
    else if (b === 'dizzy') globalRotation = 0.72 + Math.sin(st * 6.5) * 0.22;
    else if (b === 'tail_chase') globalRotation = input.heading + st * 4.5;

    // Advance gait phase smoothly with actual movement speed (zero foot sliding!)
    if (b === 'crawl') {
      const speedFactor = Math.max(0.5, Math.min(1.65, input.moveSpeed / 225));
      this.gaitPhase += dt * MOTION_COMFORT_PARAMS.crawlGaitRate * speedFactor;
    } else if (b === 'climb_up') {
      this.gaitPhase += dt * 11.5;
    } else if (b === 'climb_down') {
      this.gaitPhase -= dt * 11.5;
    } else if (b === 'happy') {
      this.gaitPhase += dt * 9.0;
    } else if (b === 'tail_chase') {
      this.gaitPhase += dt * 14.0;
    } else if (b === 'drag_tug') {
      this.gaitPhase += dt * 7.5;
    } else {
      this.gaitPhase += dt * 1.4;
    }
    const phase = this.gaitPhase;

    // 1. Calm living breathing + gentle acceleration stretch / braking squash
    const breath =
      b === 'sleep'
        ? Math.sin(t * 1.35) * 0.044
        : Math.sin(t * MOTION_COMFORT_PARAMS.idleBreathRate) * MOTION_COMFORT_PARAMS.idleBreathAmp;
    let targetSquash = accelPush * 0.1;
    let targetW = 1 + breath;
    let targetL = 1;

    if (b === 'crouch') {
      targetSquash = -0.15;
      targetW = 1.14 + breath;
      targetL = 0.9;
    } else if (b === 'hover_pointer') {
      // Attentive pointer lock: subtle eager crouch ready to tap!
      targetSquash = -0.06;
      targetW = 1.04 + breath;
      targetL = 0.97;
    } else if (b === 'drag_tug') {
      // Biting & pulling backward in playful tug-of-war tension!
      targetSquash = 0.13 + Math.sin(t * 11) * 0.03;
      targetW = 0.93 + breath;
      targetL = 1.1;
    } else if (b === 'typing') {
      const pulse = input.typingPulse ?? 0;
      const recoil = input.backspaceRecoil ?? 0;
      targetSquash = -pulse * 0.07 - recoil * 0.13;
      targetW = 1.02 + pulse * 0.035 + breath;
      targetL = 0.98 - recoil * 0.055;
    } else if (b === 'sleep') {
      targetSquash = -0.1;
      targetW = 1.1 + breath;
      targetL = 0.94;
    } else if (b === 'dizzy') {
      targetSquash = Math.sin(st * 10) * 0.055;
      targetW = 1.06;
      targetL = 0.96;
    } else if (b === 'paw_tap') {
      targetSquash = Math.sin((Math.min(0.72, st) / 0.72) * Math.PI) * 0.11;
    } else if (b === 'tongue_lick') {
      targetSquash = Math.sin((Math.min(0.88, st) / 0.88) * Math.PI) * 0.075;
    }

    const squash = stepSpring(this.squashCh, targetSquash, 13.5, 0.62, dt);
    const bodyWidthScale = stepSpring(this.widthCh, targetW - squash * 0.22, 12.5, 0.74, dt);
    const bodyLengthScale = stepSpring(this.lengthCh, targetL + squash * 0.24, 12.5, 0.74, dt);

    // 2. Spinal turn-arc curvature driven by live turnRate (bends gracefully into corners!)
    const targetTurnBend =
      b === 'tail_chase' ? 0.92 : Math.max(-0.85, Math.min(0.85, -turnRate * 0.13));
    const turnBend = stepSpring(this.turnBendCh, targetTurnBend, 11.0, 0.72, dt);
    const sleepCurl = stepSpring(this.sleepCurlCh, b === 'sleep' ? 1 : 0, 7.5, 0.76, dt);
    const bellyRoll = stepSpring(this.bellyRollCh, b === 'dizzy' ? 1 : 0, 11.0, 0.62, dt);

    // 3. Calmer wave parameters (~35% less crawl wiggle to eliminate peripheral eye strain!)
    let targetWaveAmp = 0.35;
    if (b === 'crawl') {
      const speedNorm = Math.max(0.5, Math.min(1.25, input.moveSpeed / 250));
      targetWaveAmp = MOTION_COMFORT_PARAMS.crawlWaveAmp * speedNorm;
    } else if (b === 'climb_up' || b === 'climb_down') {
      targetWaveAmp = 4.0;
    } else if (b === 'tail_chase') {
      targetWaveAmp = 3.8;
    } else if (b === 'drag_tug') {
      targetWaveAmp = 1.8;
    } else if (b === 'crouch' || b === 'hover_pointer') {
      targetWaveAmp = 0.45;
    } else if (b === 'happy') {
      targetWaveAmp = 2.4;
    } else if (b === 'sleep') {
      targetWaveAmp = 0.15;
    }
    const waveAmp = stepSpring(this.waveAmpCh, targetWaveAmp, 10.5, 0.82, dt);
    const idleWeight = stepSpring(this.idleWeightCh, b === 'idle' ? 1 : 0, 9.5, 0.8, dt);

    const spine: Vec2[] = [];
    const halfSpine = SPINE_LENGTH * 0.5;
    for (let i = 0; i < 5; i++) {
      const u = i / 4;
      const baseX = (halfSpine - u * SPINE_LENGTH) * bodyLengthScale;
      const turnArc = Math.sin(u * Math.PI) * turnBend * 6.4;
      const idleGrace = Math.sin(u * Math.PI * 1.15) * 1.35 * idleWeight;
      const crawlWave = Math.sin(phase - u * 3.35) * waveAmp * (0.36 + 0.64 * u);
      const sleepArc = Math.sin(u * 1.65) * 4.0;
      const dizzyWobble = Math.sin(st * 10.0 + u * 2.2) * 2.4 * bellyRoll;

      const awakeLateral = idleGrace + crawlWave + turnArc + dizzyWobble;
      const lateral = awakeLateral * (1 - sleepCurl) + sleepArc * sleepCurl;
      spine.push({ x: baseX, y: lateral });
    }

    // 4. Weighted 5-Segment Inertial Plump Carrot-Tail Chain
    // Each segment's spring gets progressively looser toward the tip for genuine fleshy whip & follow-through!
    const tail: Vec2[] = [spine[4]];
    const pelvisSlope = Math.atan2(spine[4].y - spine[3].y, spine[4].x - spine[3].x);
    let absAngle = pelvisSlope;

    for (let i = 0; i < 5; i++) {
      const u = (i + 1) / 5;
      let targetRel = 0;
      let segOmega = 10.5 - i * 1.05;
      let segZeta = 0.56 - i * 0.045; // Loose fleshy tip swings past!

      if (b === 'sleep') {
        // Neatly coiled carrot-tail hugging the flank
        targetRel = -(0.46 + i * 0.068) + Math.sin(t * 1.55) * 0.015;
        segOmega = 6.2;
        segZeta = 0.78;
      } else if (b === 'tail_chase') {
        // Tight playful spiral curl right in front of its nose as it chases its tail!
        targetRel = -(0.38 + i * 0.06) + Math.sin(t * 12.0 - i * 0.7) * 0.08;
        segOmega = 14.0;
        segZeta = 0.58;
      } else if (b === 'drag_tug') {
        // Braced stiff tail wagging rapidly in tug-of-war effort!
        targetRel = Math.sin(t * 17.5 - i * 0.65) * (0.14 + 0.16 * u);
        segOmega = 18.0;
        segZeta = 0.45;
      } else if (b === 'hover_pointer') {
        // Curious slow tip twitch while locking onto clickable button
        targetRel = -0.10 + Math.sin(t * 7.5 - i * 0.9) * (0.12 * u * u);
        segOmega = 13.0;
        segZeta = 0.52;
      } else if (b === 'crouch') {
        // Signature leopard gecko pre-pounce hunt: rigid base, HIGH-FREQUENCY serpentine tip rattle!
        const tipWeight = Math.pow(u, 1.85);
        targetRel = Math.sin(t * 28.0 - i * 1.15) * (0.48 * tipWeight);
        segOmega = 24.0;
        segZeta = 0.42;
      } else if (b === 'happy') {
        targetRel = Math.sin(t * 10.5 - i * 0.85) * (0.24 + 0.14 * u);
        segOmega = 12.0;
        segZeta = 0.48;
      } else if (b === 'dizzy') {
        targetRel = Math.sin(st * 10.0 - i * 0.9) * 0.22;
      } else {
        // Inertial whip from turnRate + traveling S-wave + relaxed idle curl
        const idleCurve = b === 'idle' ? -0.14 * (0.6 + u * 0.5) + Math.sin(t * 1.8 - i * 0.6) * 0.04 : 0;
        const turnWhip = -turnBend * (0.26 + 0.16 * u);
        const speedNorm = b === 'crawl' ? Math.min(1.5, input.moveSpeed / 200) : b === 'climb_up' || b === 'climb_down' ? 1.1 : 0.18;
        const crawlSway = Math.sin(phase - 2.9 - i * 0.85) * (0.25 * speedNorm * (0.7 + 0.6 * u));
        targetRel = idleCurve + turnWhip + crawlSway;
      }

      const relAngle = stepSpring(this.tailAngles[i], targetRel, segOmega, segZeta, dt);
      if (i === 0) {
        // Start from straight backward (+PI from +X) blended with pelvis direction
        absAngle = Math.PI + Math.max(-0.55, Math.min(0.55, (spine[4].y - spine[3].y) * 0.045)) + relAngle;
      } else {
        absAngle += relAngle;
      }
      const prev = tail[i];
      tail.push({
        x: prev.x + Math.cos(absAngle) * TAIL_SEGMENT_LENGTH,
        y: prev.y + Math.sin(absAngle) * TAIL_SEGMENT_LENGTH,
      });
    }

    // 5. Head position (snug organic neck junction — no stretched giraffe gap!) & bouncy spring head pose
    const neck = spine[0];
    const headPos: Vec2 = {
      x: neck.x + 8.6 * bodyLengthScale,
      y:
        neck.y +
        (b === 'crawl' ? Math.sin(phase + 0.5) * 1.25 : 0) +
        turnBend * 1.9,
    };

    let targetHeadTilt = (spine[0].y - spine[1].y) * 0.045 - turnBend * 0.22;
    let targetHeadRoll = 0;
    let targetHeadPitch = 0.04 + Math.sin(t * 2.2) * 0.022;

    if (b === 'head_tilt') {
      targetHeadTilt = 0.36 + Math.sin(st * 4.2) * 0.05;
      targetHeadRoll = 0.48;
      targetHeadPitch = 0.16;
    } else if (b === 'hover_pointer') {
      targetHeadTilt = 0.12 + Math.sin(t * 4.5) * 0.04;
      targetHeadRoll = 0.16;
      targetHeadPitch = 0.14;
    } else if (b === 'typing') {
      const pulse = input.typingPulse ?? 0;
      const recoil = input.backspaceRecoil ?? 0;
      const sideSign = (input.typingPawSide ?? 0) === 0 ? -1 : 1;
      targetHeadTilt = sideSign * pulse * 0.14;
      targetHeadRoll = sideSign * pulse * 0.12;
      targetHeadPitch = -pulse * 0.12 + recoil * 0.24;
    } else if (b === 'drag_tug') {
      targetHeadTilt = Math.sin(t * 16) * 0.12;
      targetHeadRoll = Math.sin(t * 16) * 0.10;
      targetHeadPitch = -0.18;
    } else if (b === 'tail_chase') {
      targetHeadTilt = -0.45;
      targetHeadRoll = -0.22;
      targetHeadPitch = 0.08;
    } else if (b === 'happy') {
      targetHeadTilt = Math.sin(t * 9.5) * 0.19;
      targetHeadRoll = Math.sin(t * 9.5) * 0.16;
      targetHeadPitch = 0.12;
    } else if (b === 'tongue_lick') {
      const lickArc = Math.sin((Math.min(0.88, st) / 0.88) * Math.PI);
      targetHeadTilt = 0.2 * lickArc;
      targetHeadRoll = 0.18 * lickArc;
      targetHeadPitch = 0.18 * lickArc;
    } else if (b === 'crouch') {
      targetHeadPitch = -0.14;
    } else if (b === 'sleep') {
      targetHeadTilt = 0.22;
      targetHeadPitch = -0.15;
    }

    const headTilt = stepSpring(this.headTiltCh, targetHeadTilt, 13.5, 0.56, dt);
    const headRoll = stepSpring(this.headRollCh, targetHeadRoll, 14.5, 0.5, dt);
    const headPitch = stepSpring(this.headPitchCh, targetHeadPitch, 13.0, 0.58, dt);

    // 6. Authentic Quadruped Stepping Gait (fast lifted forward swing + planted backward push!)
    const targetSwings: [number, number, number, number] = [0, 0, 0, 0];
    const targetLifts: [number, number, number, number] = [0, 0, 0, 0];

    if (b === 'crawl' || b === 'climb_up' || b === 'climb_down' || b === 'tail_chase') {
      const amp = b === 'crawl' ? Math.min(1.15, 0.72 + input.moveSpeed / 360) : 1.32;
      // Diagonal couplets: FL(0) & BR(3) in phase; FR(1) & BL(2) half-cycle opposite
      const legOffsets = [0, Math.PI, Math.PI, 0];
      for (let i = 0; i < 4; i++) {
        const p = phase + legOffsets[i];
        // Asymmetric stride: brisk swing forward, smooth planted stance push backward
        const s = Math.sin(p) + 0.22 * Math.sin(2 * p);
        const swingVel = Math.cos(p);
        targetSwings[i] = s * amp;
        targetLifts[i] = swingVel > 0 ? Math.pow(swingVel, 1.3) : 0;
      }
    } else if (b === 'hover_pointer') {
      // Hovering a button: front-left paw hovers eagerly raised above target!
      targetSwings[0] = 0.78;
      targetLifts[0] = 0.68 + Math.sin(t * 7.5) * 0.12;
      targetSwings[1] = 0.15;
      targetSwings[2] = -0.18;
      targetSwings[3] = -0.18;
    } else if (b === 'typing') {
      // Bongo-Cat alternating tiny front paw desk taps synced to keystrokes!
      const pulse = input.typingPulse ?? Math.abs(Math.sin(t * 14));
      const alt = (input.typingPawSide ?? (Math.floor(t * 6) % 2)) === 0;
      targetSwings[0] = alt ? 0.65 * pulse : 0.15;
      targetSwings[1] = !alt ? 0.65 * pulse : 0.15;
      targetLifts[0] = alt ? 0.85 * pulse : 0.08;
      targetLifts[1] = !alt ? 0.85 * pulse : 0.08;
    } else if (b === 'drag_tug') {
      // Front paws gripping forward, hind legs braced backward in tug-of-war!
      const tug = Math.sin(t * 14) * 0.22;
      targetSwings[0] = 0.85 + tug;
      targetSwings[1] = 0.85 - tug;
      targetSwings[2] = -0.82;
      targetSwings[3] = -0.82;
      targetLifts[0] = 0.25;
      targetLifts[1] = 0.25;
    } else if (b === 'dizzy') {
      const k1 = Math.sin(st * 16.5);
      const k2 = Math.sin(st * 16.5 + 1.9);
      targetSwings[0] = k1;
      targetSwings[1] = -k2;
      targetSwings[2] = k2;
      targetSwings[3] = -k1;
      targetLifts[0] = 0.7;
      targetLifts[1] = 0.7;
      targetLifts[2] = 0.7;
      targetLifts[3] = 0.7;
    } else if (b === 'sleep') {
      targetSwings[0] = -0.44;
      targetSwings[1] = -0.44;
      targetSwings[2] = 0.56;
      targetSwings[3] = 0.56;
    } else if (b === 'crouch') {
      targetSwings[0] = 0.34;
      targetSwings[1] = 0.34;
      targetSwings[2] = -0.4;
      targetSwings[3] = -0.4;
    }

    const legSwing: [number, number, number, number] = [0, 0, 0, 0];
    const legLift: [number, number, number, number] = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      // Feet have higher stiffness & crisp damping so they plant cleanly
      legSwing[i] = stepSpring(this.legSwingCh[i], targetSwings[i], 22.0, 0.85, dt);
      legLift[i] = Math.max(0, stepSpring(this.legLiftCh[i], targetLifts[i], 24.0, 0.9, dt));
    }

    // 7. Signature Expressive Reactions: Paw Tap & Curved Snout/Eye-Lick Tongue!
    const rawPaw =
      b === 'paw_tap'
        ? Math.max(0, Math.sin((Math.min(0.72, st) / 0.72) * Math.PI))
        : b === 'hover_pointer'
          ? 0.52 + Math.sin(t * 7.5) * 0.08
          : 0;
    const pawTapReach = Math.max(0, stepSpring(this.pawCh, rawPaw, 22.0, 0.55, dt));

    const lickProgress = b === 'tongue_lick' ? Math.min(1, st / 0.86) : 0;
    const rawTongue = b === 'tongue_lick' ? Math.sin(lickProgress * Math.PI) : 0;
    const tongueOut = Math.max(0, stepSpring(this.tongueCh, rawTongue, 24.0, 0.52, dt));
    // Sweeps upward & sideways toward snout/eye corner like a real leopard gecko!
    const tongueCurl = b === 'tongue_lick' ? Math.sin(lickProgress * Math.PI * 1.35) : 0;

    // Eye gaze tracks cursor
    const toCursorX = input.cursorX - input.petX;
    const toCursorY = input.cursorY - input.petY;
    const cosR = Math.cos(-globalRotation);
    const sinR = Math.sin(-globalRotation);
    const localCx = toCursorX * cosR - toCursorY * sinR;
    const localCy = toCursorX * sinR + toCursorY * cosR;
    const cLen = Math.max(1, Math.hypot(localCx, localCy));
    const eyeLook: Vec2 = {
      x: (localCx / cLen) * 1.2,
      y: (localCy / cLen) * 1.2,
    };

    // Natural blink + happy contented half-blink right as tongue retracts!
    let blinkClosed = input.blinkPhase > 0 ? Math.sin(input.blinkPhase * Math.PI) : 0;
    if (b === 'tongue_lick' && lickProgress > 0.62 && lickProgress < 0.95) {
      blinkClosed = Math.max(blinkClosed, Math.sin(((lickProgress - 0.62) / 0.33) * Math.PI) * 0.75);
    }

    if (b === 'head_tilt') {
      globalRotation += 0.08 * Math.max(0, Math.sin(st * 4.0));
    }

    return {
      spine,
      tail,
      headPos,
      headTilt,
      headPitch,
      headRoll,
      legSwing,
      legLift,
      bodyWidthScale,
      bodyLengthScale,
      squash,
      eyeLook,
      tongueOut,
      tongueCurl,
      pawTapReach,
      bellyUp: b === 'dizzy',
      bellyRoll,
      sleeping: b === 'sleep',
      happyAmount: b === 'happy' ? 1 : 0,
      dizzyPhase: resolveDizzyEyePhase(b, st),
      blinkClosed,
      globalRotation,
    };
  }
}

/**
 * Stateless convenience entry point (used by Sprite Sheet baker and deterministic unit tests).
 * When a persistent `GeckoMotionRig` is supplied, full 240Hz spring inertia & tail whip engage.
 */
export function solveGeckoPose(input: GeckoPoseInput, rig?: GeckoMotionRig): GeckoPose {
  if (rig) {
    return rig.solve(input);
  }
  const tempRig = new GeckoMotionRig();
  // Settle temp rig cleanly to target pose for deterministic static frame baking
  let pose = tempRig.solve({ ...input, dtSec: 0.05 });
  for (let i = 0; i < 6; i++) {
    pose = tempRig.solve({ ...input, dtSec: 0.05 });
  }
  return pose;
}

/** The stage and native window advance exactly the same spring channels. */
export function poseFromBrain(brain: GeckoBrain, rig: GeckoMotionRig, dtSec: number) {
  return solveGeckoPose(
    {
      behavior: brain.behavior,
      totalTime: brain.totalTime,
      stateElapsed: brain.stateElapsed,
      heading: brain.heading,
      moveSpeed: brain.moveSpeed,
      cursorX: brain.cursorX,
      cursorY: brain.cursorY,
      petX: brain.petX,
      petY: brain.petY,
      blinkPhase: brain.blinkPhase,
      turnRate: brain.turnRate,
      accelPush: brain.accelPush,
      travelDist: brain.travelDist,
      typingPawSide: brain.typingPawSide,
      typingPulse: brain.typingPulse,
      backspaceRecoil: brain.backspaceRecoil,
      dtSec,
    },
    rig,
  );
}
