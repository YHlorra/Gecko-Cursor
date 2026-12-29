import {
  computeSnoutHotspotOffset,
  computeTypingOpacity,
  type CursorIntent,
} from './cursorSemantics';

export type GeckoBehavior =
  | 'idle'
  | 'crawl'
  | 'paw_tap'
  | 'tongue_lick'
  | 'head_tilt'
  | 'crouch'
  | 'climb_up'
  | 'climb_down'
  | 'happy'
  | 'dizzy'
  | 'sleep'
  | 'hover_pointer'
  | 'typing'
  | 'drag_tug'
  | 'tail_chase';

export type CursorMode = 'follow' | 'cursor';

export interface BehaviorMeta {
  id: GeckoBehavior;
  label: string;
  gestureHint: string;
  description: string;
  targetFps: number;
}

export const BEHAVIOR_CATALOG: Record<GeckoBehavior, BehaviorMeta> = {
  idle: {
    id: 'idle',
    label: '待机观察',
    gestureHint: '悬停不动',
    description: '鼻尖贴合热点，眼神温柔注视你，自然眨眼并自动降至 20 Hz 省电。',
    targetFps: 20,
  },
  crawl: {
    id: 'crawl',
    label: 'S型扭动爬行',
    gestureHint: '移动 / 划屏',
    description: '鼻尖 1:1 零延迟跟随手感，脊柱与胡萝卜肥尾带着 3D 弹簧惯性流畅拖尾。',
    targetFps: 60,
  },
  paw_tap: {
    id: 'paw_tap',
    label: '小爪轻拍',
    gestureHint: '左键 / 点按',
    description: '伸出五趾小前爪朝点击处干脆轻拍一下，绝不遮挡点击目标。',
    targetFps: 60,
  },
  tongue_lick: {
    id: 'tongue_lick',
    label: '吐粉舌舔嘴',
    gestureHint: '左键交替',
    description: '微抬头伸出润泽的粉色小舌头弧形舔过鼻尖与眼角，收回时满足轻眨眼。',
    targetFps: 60,
  },
  head_tilt: {
    id: 'head_tilt',
    label: '歪头好奇',
    gestureHint: '右键 / 双击',
    description: '小脑袋弹簧式歪起约 26 度并微微回弹，瞳孔放大好奇地盯着你。',
    targetFps: 60,
  },
  crouch: {
    id: 'crouch',
    label: '趴低抖尾蓄力',
    gestureHint: '中键 / 长按',
    description: '前胸压低贴地、臀部微翘，胡萝卜尾尖端高速蛇形震颤蓄力。',
    targetFps: 60,
  },
  climb_up: {
    id: 'climb_up',
    label: '向上爬玻璃',
    gestureHint: '向上滚轮',
    description: '转身垂直向上，四只小爪子交替蹬踏扒拉，像在爬透明玻璃缸。',
    targetFps: 60,
  },
  climb_down: {
    id: 'climb_down',
    label: '向下爬玻璃',
    gestureHint: '向下滚轮',
    description: '转身垂直向下，顺着滚轮方向灵活扒拉下行。',
    targetFps: 60,
  },
  happy: {
    id: 'happy',
    label: '开心冒爱心',
    gestureHint: '轻晃鼠标',
    description: '眼睛眯成弯弯笑眼，脸颊泛红、摇头晃脑冒出暖珊瑚色小爱心。',
    targetFps: 60,
  },
  dizzy: {
    id: 'dizzy',
    label: '晕乎四脚朝天',
    gestureHint: '快速猛甩',
    description: '平滑翻身露出奶油色小肚皮，四脚乱蹬、眼冒圈圈与旋转金星。',
    targetFps: 60,
  },
  sleep: {
    id: 'sleep',
    label: '卷尾呼呼大睡',
    gestureHint: '静止 6.5 秒',
    description: '四肢摊平、肥尾优雅卷在身侧慢呼吸，自动降至 6 Hz 极低功耗休眠。',
    targetFps: 6,
  },
  hover_pointer: {
    id: 'hover_pointer',
    label: '悬停抬爪锁定',
    gestureHint: '悬停按钮',
    description: '替代系统小手光标：瞳孔放大锁定目标，抬起小前爪跃跃欲试准备轻拍。',
    targetFps: 45,
  },
  typing: {
    id: 'typing',
    label: '打字前爪伴奏',
    gestureHint: '键盘敲字',
    description: '跟随打字节奏交替轻拍小前爪伴奏，连续输入 1.5s 自动半透明避让文字。',
    targetFps: 60,
  },
  drag_tug: {
    id: 'drag_tug',
    label: '咬住拖拽拔河',
    gestureHint: '按住拖拽',
    description: '替代系统抓手光标：低头咬住目标往后发力拖拽，胡萝卜肥尾绷直左右摇晃。',
    targetFps: 60,
  },
  tail_chase: {
    id: 'tail_chase',
    label: '追尾等待加载',
    gestureHint: '悬停加载态',
    description: '替代枯燥的系统转圈等待：原地欢快打转追自己的肥尾巴玩！',
    targetFps: 60,
  },
};

export function getTargetFps(behavior: GeckoBehavior, hidden: boolean): number {
  if (hidden) return 0;
  return BEHAVIOR_CATALOG[behavior].targetFps;
}

interface MotionSample {
  timeMs: number;
  dx: number;
  speed: number;
}

export class GeckoBrain {
  behavior: GeckoBehavior = 'idle';
  stateElapsed = 0;
  totalTime = 0;
  idleSeconds = 0;

  /** 'cursor' = snout locks 1:1 onto cursor hotspot (Cursor IS Gecko); 'follow' = companion chase */
  cursorMode: CursorMode = 'follow';
  petSizePx = 128;
  cursorIntent: CursorIntent = 'default';

  cursorX: number;
  cursorY: number;
  petX: number;
  petY: number;
  heading = 0.62;
  moveSpeed = 0;
  /** Angular turning velocity (rad/s) for natural spinal turn-arc & tail whip */
  turnRate = 0;
  /** Normalized acceleration (+1 sprint stretch) / braking (-1 squash) impulse */
  accelPush = 0;
  /** Integrated distance walked (px) so quadruped foot cycle never moonwalks */
  travelDist = 0;

  /** Typing accompaniment & unobtrusive auto-transparency state */
  typingPawSide = 0;
  typingPulse = 0;
  backspaceRecoil = 0;
  continuousTypingSec = 0;
  typingOpacity = 1.0;

  blinkPhase = 0;
  private nextBlinkIn = 3.2;

  private prevSpeed = 0;
  private prevCursorX: number;
  private prevCursorY: number;
  private leftClickToggle = false;
  private middleHeld = false;
  private reactionLockRemaining = 0;
  private timeSinceKeySec = 99;
  private samples: MotionSample[] = [];
  private lastMoveTimeMs = 0;
  private lastKeyTimeMs = 0;
  private sleepTimeoutSec: number;

  constructor(initialX = 320, initialY = 220, sleepTimeoutSec = 6.5) {
    this.cursorX = initialX;
    this.cursorY = initialY;
    this.prevCursorX = initialX;
    this.prevCursorY = initialY;
    this.petX = initialX + 52;
    this.petY = initialY + 42;
    this.sleepTimeoutSec = sleepTimeoutSec;
  }

  /** Immediately aligns pet body so snout tip sits right at (cursorX, cursorY) in cursor mode */
  snapToCursorHotspot(): void {
    if (this.cursorMode !== 'cursor') return;
    const off = computeSnoutHotspotOffset(this.heading, this.petSizePx);
    this.petX = this.cursorX - off.dx;
    this.petY = this.cursorY - off.dy;
    this.prevCursorX = this.cursorX;
    this.prevCursorY = this.cursorY;
  }

  setCursorIntent(intent: CursorIntent): void {
    if (this.cursorIntent === intent) return;
    this.cursorIntent = intent;
    if (intent === 'grab') {
      this.idleSeconds = 0;
      this.setBehavior('drag_tug', 0);
    } else if (this.behavior === 'drag_tug') {
      this.behavior = 'idle';
      this.stateElapsed = 0;
    } else if (intent === 'wait' && this.reactionLockRemaining <= 0) {
      this.idleSeconds = 0;
      this.setBehavior('tail_chase', 0);
    } else if (this.behavior === 'tail_chase') {
      this.behavior = 'idle';
      this.stateElapsed = 0;
    }
  }

  handleKeyPress(isBackspace = false, nowMs?: number): void {
    this.idleSeconds = 0;
    this.timeSinceKeySec = 0;
    this.typingPawSide = this.typingPawSide === 0 ? 1 : 0;
    this.typingPulse = 1.0;
    if (isBackspace) {
      this.backspaceRecoil = 1.0;
    }
    if (typeof nowMs === 'number' && nowMs > 0) {
      if (this.lastKeyTimeMs > 0) {
        const wallDt = (nowMs - this.lastKeyTimeMs) / 1000;
        if (wallDt > 0 && wallDt < 1.15) {
          this.continuousTypingSec += Math.min(0.45, wallDt);
        } else if (wallDt >= 1.15) {
          this.continuousTypingSec = 0;
        }
      }
      this.lastKeyTimeMs = nowMs;
    }
    // Intentional keyboard typing preempts brief click reactions immediately (except dizzy/grab/crouch)
    if (!this.middleHeld && this.cursorIntent !== 'grab' && this.behavior !== 'dizzy') {
      this.reactionLockRemaining = 0;
      if (this.behavior !== 'typing') {
        this.behavior = 'typing';
        this.stateElapsed = 0;
      }
    }
  }

  handleMove(x: number, y: number, nowMs: number): void {
    this.idleSeconds = 0;
    const rawDt = this.lastMoveTimeMs > 0 ? (nowMs - this.lastMoveTimeMs) / 1000 : 0.016;
    const dt = Math.min(0.25, Math.max(0.004, rawDt));
    const dx = x - this.cursorX;
    const dy = y - this.cursorY;
    const dist = Math.hypot(dx, dy);
    const speed = dist / dt;

    this.cursorX = x;
    this.cursorY = y;
    this.lastMoveTimeMs = nowMs;

    // Moving the mouse purposefully restores crisp 100% visibility immediately
    if (dist > 4) {
      this.continuousTypingSec = 0;
      this.lastKeyTimeMs = 0;
    }

    if (dist > 0.5) {
      this.samples.push({ timeMs: nowMs, dx, speed });
      this.detectWiggleOrShake(nowMs);
    }

    if (this.cursorIntent === 'grab') {
      this.setBehavior('drag_tug', 0);
      return;
    }

    if (
      this.reactionLockRemaining <= 0 &&
      !this.middleHeld &&
      dist > 1.5 &&
      this.behavior !== 'happy' &&
      this.behavior !== 'dizzy' &&
      this.behavior !== 'tail_chase'
    ) {
      this.setBehavior('crawl', 0);
    }
  }

  handleLeftClick(): GeckoBehavior {
    this.idleSeconds = 0;
    this.continuousTypingSec = 0;
    this.leftClickToggle = !this.leftClickToggle;
    const next: GeckoBehavior = this.leftClickToggle ? 'paw_tap' : 'tongue_lick';
    this.setBehavior(next, next === 'tongue_lick' ? 0.88 : 0.72);
    return next;
  }

  handleRightClick(): void {
    this.idleSeconds = 0;
    this.continuousTypingSec = 0;
    this.setBehavior('head_tilt', 1.25);
  }

  handleMiddleDown(): void {
    this.idleSeconds = 0;
    this.middleHeld = true;
    this.setBehavior('crouch', 0.95);
  }

  handleMiddleUp(): void {
    this.middleHeld = false;
    if (this.behavior === 'crouch') {
      this.reactionLockRemaining = Math.min(this.reactionLockRemaining, 0.2);
    }
  }

  handleScroll(deltaY: number): void {
    if (Math.abs(deltaY) < 0.01) return;
    this.idleSeconds = 0;
    const next: GeckoBehavior = deltaY < 0 ? 'climb_up' : 'climb_down';
    this.setBehavior(next, 0.65);
  }

  /** Shared timing for the webpage and desktop tray. */
  quickAction(behavior: GeckoBehavior): void {
    this.triggerBehavior(behavior, behavior === 'dizzy' ? 2.6 : 2.1);
  }

  /** Programmatic trigger used by quick-demo controls & tests */
  triggerBehavior(behavior: GeckoBehavior, lockSecs = 2.0): void {
    this.middleHeld = false;
    if (behavior === 'sleep') {
      this.idleSeconds = this.sleepTimeoutSec + 0.5;
      this.reactionLockRemaining = 0;
      this.behavior = 'sleep';
      this.stateElapsed = 0;
      return;
    }
    this.idleSeconds = 0;
    if (behavior === 'typing') {
      this.timeSinceKeySec = 0;
      this.typingPulse = 1.0;
    }
    this.setBehavior(behavior, behavior === 'idle' || behavior === 'crawl' ? 0 : lockSecs);
  }

  private setBehavior(next: GeckoBehavior, lockSecs: number): void {
    if (this.behavior !== next) {
      this.behavior = next;
      this.stateElapsed = 0;
    } else if (lockSecs > 0) {
      this.stateElapsed = 0;
    }
    if (lockSecs > this.reactionLockRemaining) {
      this.reactionLockRemaining = lockSecs;
    }
  }

  private detectWiggleOrShake(nowMs: number): void {
    this.samples = this.samples.filter((s) => nowMs - s.timeMs <= 680);
    if (this.samples.length < 6) return;

    let reversals = 0;
    let prevSign = 0;
    let totalSpeed = 0;
    let peakSpeed = 0;

    for (const s of this.samples) {
      totalSpeed += s.speed;
      if (s.speed > peakSpeed) peakSpeed = s.speed;
      const sign = s.dx > 3 ? 1 : s.dx < -3 ? -1 : 0;
      if (sign !== 0 && prevSign !== 0 && sign !== prevSign) {
        reversals += 1;
      }
      if (sign !== 0) prevSign = sign;
    }

    const avgSpeed = totalSpeed / this.samples.length;

    if (reversals >= 4 && (peakSpeed > 2400 || avgSpeed > 1650)) {
      this.setBehavior('dizzy', 2.4);
      this.samples = [];
    } else if (
      reversals >= 3 &&
      avgSpeed >= 240 &&
      avgSpeed <= 1500 &&
      this.behavior !== 'dizzy'
    ) {
      this.setBehavior('happy', 1.75);
      this.samples = [];
    }
  }

  update(dtSec: number, stageBounds?: { width: number; height: number; pad?: number }): void {
    const dt = Math.min(0.25, Math.max(0.001, dtSec));
    this.totalTime += dt;
    this.stateElapsed += dt;
    this.idleSeconds += dt;
    this.timeSinceKeySec += dt;

    // Decay typing pulse & recoil smoothly; track continuous typing duration for unobtrusive auto-fade
    this.typingPulse = Math.max(0, this.typingPulse - dt * 5.2);
    this.backspaceRecoil = Math.max(0, this.backspaceRecoil - dt * 6.5);
    if (this.timeSinceKeySec < 1.15) {
      if (this.lastKeyTimeMs === 0) {
        this.continuousTypingSec += dt;
      }
    } else {
      this.continuousTypingSec = Math.max(0, this.continuousTypingSec - dt * 2.5);
      this.lastKeyTimeMs = 0;
    }
    const targetOpacity = computeTypingOpacity(
      this.continuousTypingSec,
      this.cursorIntent === 'text',
    );
    this.typingOpacity += (targetOpacity - this.typingOpacity) * (1 - Math.exp(-10.5 * dt));

    let dist = 0;
    let rawSpeed = 0;
    let measuredTurnRate = 0;

    if (this.cursorMode === 'cursor') {
      // DIRECT CURSOR = GECKO MODE:
      // Snout tip locks 1:1 with ZERO latency onto (cursorX, cursorY); heading & tail flow organically behind!
      const cdx = this.cursorX - this.prevCursorX;
      const cdy = this.cursorY - this.prevCursorY;
      this.prevCursorX = this.cursorX;
      this.prevCursorY = this.cursorY;

      const cursorStep = Math.hypot(cdx, cdy);
      this.travelDist += cursorStep;
      rawSpeed = Math.min(950, cursorStep / dt);

      if (
        cursorStep > 1.8 &&
        this.behavior !== 'climb_up' &&
        this.behavior !== 'climb_down' &&
        this.behavior !== 'dizzy' &&
        this.behavior !== 'sleep' &&
        this.behavior !== 'tail_chase'
      ) {
        // When dragging in tug-of-war, orient body pulling BACKWARD against drag direction!
        const targetHeading =
          this.behavior === 'drag_tug' ? Math.atan2(-cdy, -cdx) : Math.atan2(cdy, cdx);
        let diff = targetHeading - this.heading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const stepRot = diff * (1 - Math.exp(-13.0 * dt));
        this.heading += stepRot;
        measuredTurnRate = Math.max(-9, Math.min(9, stepRot / dt));
      } else if (this.behavior === 'head_tilt' || this.behavior === 'happy') {
        const facingRight = Math.cos(this.heading) >= 0;
        const preferredFront = facingRight ? 0.92 : Math.PI - 0.92;
        let diff = preferredFront - this.heading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.heading += diff * (1 - Math.exp(-3.0 * dt));
      }

      const off = computeSnoutHotspotOffset(this.heading, this.petSizePx);
      // Slight gentle side-step while actively typing so caret stays unobstructed
      const typeStepX =
        this.behavior === 'typing' || this.cursorIntent === 'text'
          ? (Math.cos(this.heading) >= 0 ? -10 : 10)
          : 0;
      const desiredX = this.cursorX - off.dx + typeStepX;
      const desiredY = this.cursorY - off.dy;

      // Ultra-tight 1:1 tracking (snout never lags behind user's hand!)
      const lockAlpha = 1 - Math.exp(-42 * dt);
      this.petX += (desiredX - this.petX) * lockAlpha;
      this.petY += (desiredY - this.petY) * lockAlpha;
      dist = cursorStep;
    } else {
      // CLASSIC COMPANION FOLLOW MODE
      let targetX = this.cursorX + 56;
      let targetY = this.cursorY + 44;

      if (stageBounds) {
        const pad = stageBounds.pad ?? 56;
        if (targetX > stageBounds.width - pad) targetX = this.cursorX - 56;
        if (targetY > stageBounds.height - pad) targetY = this.cursorY - 44;
        targetX = Math.max(pad, Math.min(stageBounds.width - pad, targetX));
        targetY = Math.max(pad, Math.min(stageBounds.height - pad, targetY));
      }

      const dx = targetX - this.petX;
      const dy = targetY - this.petY;
      dist = Math.hypot(dx, dy);

      const stiffness = this.behavior === 'dizzy' ? 5.2 : this.behavior === 'sleep' ? 1.8 : 8.6;
      const alpha = 1 - Math.exp(-stiffness * dt);
      const stepX = dx * alpha;
      const stepY = dy * alpha;
      this.petX += stepX;
      this.petY += stepY;

      const movedStep = Math.hypot(stepX, stepY);
      this.travelDist += movedStep;
      rawSpeed = Math.min(900, dist * stiffness);

      if (
        dist > 2.4 &&
        this.behavior !== 'climb_up' &&
        this.behavior !== 'climb_down' &&
        this.behavior !== 'dizzy' &&
        this.behavior !== 'sleep' &&
        this.behavior !== 'tail_chase'
      ) {
        const targetHeading = Math.atan2(dy, dx);
        let diff = targetHeading - this.heading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const stepRot = diff * (1 - Math.exp(-11.5 * dt));
        this.heading += stepRot;
        measuredTurnRate = Math.max(-9, Math.min(9, stepRot / dt));
      } else if (
        this.behavior === 'idle' ||
        this.behavior === 'hover_pointer' ||
        this.behavior === 'head_tilt' ||
        this.behavior === 'happy' ||
        this.behavior === 'tongue_lick' ||
        this.behavior === 'paw_tap'
      ) {
        const facingRight = Math.cos(this.heading) >= 0;
        const preferredFront =
          this.behavior === 'head_tilt' || this.behavior === 'happy'
            ? facingRight
              ? 1.05
              : Math.PI - 1.05
            : facingRight
              ? 0.72
              : Math.PI - 0.72;
        let diff = preferredFront - this.heading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.heading += diff * (1 - Math.exp(-3.4 * dt));
      }
    }

    const accel = (rawSpeed - this.prevSpeed) / dt;
    this.prevSpeed = rawSpeed;
    this.moveSpeed = rawSpeed;

    // Smooth acceleration/braking squash-and-stretch impulse
    const targetPush = Math.max(-1, Math.min(1, accel / 950));
    this.accelPush += (targetPush - this.accelPush) * (1 - Math.exp(-14 * dt));
    this.turnRate += (measuredTurnRate - this.turnRate) * (1 - Math.exp(-16 * dt));

    // Resolve state transitions & semantic cursor intents
    if (this.reactionLockRemaining > 0 && !this.middleHeld) {
      this.reactionLockRemaining -= dt;
      if (this.reactionLockRemaining <= 0) {
        this.reactionLockRemaining = 0;
        this.behavior = this.resolveRestingBehavior(dist);
        this.stateElapsed = 0;
      }
    } else if (this.cursorIntent === 'grab') {
      if (this.behavior !== 'drag_tug') {
        this.behavior = 'drag_tug';
        this.stateElapsed = 0;
      }
    } else if (this.cursorIntent === 'wait' && !this.middleHeld) {
      if (this.behavior !== 'tail_chase') {
        this.behavior = 'tail_chase';
        this.stateElapsed = 0;
      }
    } else if (this.behavior === 'typing' && this.timeSinceKeySec > 0.65) {
      this.behavior = this.resolveRestingBehavior(dist);
      this.stateElapsed = 0;
    } else if (
      this.behavior === 'crawl' &&
      ((this.cursorMode === 'cursor' &&
        dist < 2.5 &&
        (this.idleSeconds > 0.08 || (this.cursorIntent === 'pointer' && rawSpeed < 45))) ||
        (this.cursorMode === 'follow' && dist < 3.5 && this.idleSeconds > 0.22))
    ) {
      this.behavior = this.resolveRestingBehavior(dist);
      this.stateElapsed = 0;
    } else if (
      this.behavior === 'idle' &&
      this.cursorIntent === 'pointer' &&
      this.idleSeconds < this.sleepTimeoutSec
    ) {
      this.behavior = 'hover_pointer';
      this.stateElapsed = 0;
    } else if (this.behavior === 'hover_pointer' && this.cursorIntent !== 'pointer') {
      this.behavior = 'idle';
      this.stateElapsed = 0;
    }

    if (
      this.idleSeconds >= this.sleepTimeoutSec &&
      !this.middleHeld &&
      this.reactionLockRemaining <= 0 &&
      this.cursorIntent !== 'grab' &&
      this.cursorIntent !== 'wait' &&
      this.behavior !== 'sleep'
    ) {
      this.behavior = 'sleep';
      this.stateElapsed = 0;
    }

    if (
      this.behavior === 'idle' ||
      this.behavior === 'crawl' ||
      this.behavior === 'hover_pointer' ||
      this.behavior === 'typing'
    ) {
      this.nextBlinkIn -= dt;
      if (this.nextBlinkIn <= 0) {
        this.blinkPhase += dt * 7.2;
        if (this.blinkPhase >= 1) {
          this.blinkPhase = 0;
          this.nextBlinkIn = 2.7 + Math.abs(Math.sin(this.totalTime * 1.7)) * 2.5;
        }
      }
    } else {
      this.blinkPhase = 0;
    }
  }

  private resolveRestingBehavior(dist: number): GeckoBehavior {
    if (this.cursorIntent === 'grab') return 'drag_tug';
    if (this.cursorIntent === 'wait') return 'tail_chase';
    if (this.timeSinceKeySec < 0.55) return 'typing';
    if (this.cursorMode === 'follow' && dist > 6) return 'crawl';
    if (this.cursorIntent === 'pointer') return 'hover_pointer';
    return 'idle';
  }
}
