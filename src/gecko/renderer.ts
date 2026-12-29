import type { GeckoPose, Vec2 } from './kinematics';
import { getMorphById, rgb01ToCss, type GeckoMorph } from './morphs';
import type { GeckoBehavior } from './stateMachine';

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
): [number, number, number] {
  const k = Math.max(0, Math.min(1, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/**
 * Renders the slender Leopard Gecko on Canvas 2D for any of the 8 morphs.
 * Used as:
 * 1. Crisp 2D vector mode & non-WebGL fallback
 * 2. Sprite Sheet template baker
 * 3. High-res transparent sticker & Xiaohongshu adoption card renderer
 */
export function renderTangerineGecko(
  ctx: CanvasRenderingContext2D,
  pose: GeckoPose,
  behavior: GeckoBehavior,
  time: number,
  centerX: number,
  centerY: number,
  sizePx: number,
  morph: GeckoMorph = getMorphById('tangerine'),
): void {
  const unit = sizePx / 120;

  ctx.save();
  ctx.translate(centerX, centerY);
  ctx.scale(unit, unit);
  ctx.rotate(pose.globalRotation);

  // 1. Soft grounding shadow underneath
  drawSoftShadow(ctx, pose);

  // 1b. Crisp die-cut white vinyl sticker outline (brocketdesign/cat-cursor readability!)
  drawStickerRim(ctx, pose);

  // 2. Four splayed 5-toed limbs
  drawLimbs(ctx, pose, morph);

  // 3. Signature elongated plump Carrot-Tail
  drawPlumpTail(ctx, pose, morph);

  // 4. Slender torso
  drawTorso(ctx, pose, morph);

  // 5. Sculpted spearhead head, soulful eyes, curved pink tongue
  drawHeadAndFace(ctx, pose, behavior, morph);

  ctx.restore();

  // 6. World-upright expression overlays (hearts, dizzy stars, curious ?, zZz)
  drawExpressionOverlays(ctx, behavior, time, centerX, centerY, unit);
}

/**
 * Renders ONLY the world-upright expression badges (hearts, stars, ?, zZz) on top of the 2.5D SDF WebGL layer.
 */
export function drawExpressionOverlays(
  ctx: CanvasRenderingContext2D,
  behavior: GeckoBehavior,
  time: number,
  centerX: number,
  centerY: number,
  unit: number,
): void {
  ctx.save();
  ctx.translate(centerX, centerY);
  ctx.scale(unit, unit);

  if (behavior === 'happy') {
    for (let i = 0; i < 3; i++) {
      const phase = (time * 1.55 + i * 0.34) % 1;
      const hx = -16 + i * 16 + Math.sin(phase * 6) * 3;
      const hy = -22 - phase * 24;
      const alpha = (1 - phase) * 0.95;
      drawHeart(ctx, hx, hy, 3.6 + Math.sin(phase * Math.PI) * 1.1, `rgba(255, 86, 114, ${alpha})`);
    }
  } else if (behavior === 'dizzy') {
    for (let i = 0; i < 3; i++) {
      const ang = time * 5.2 + i * ((Math.PI * 2) / 3);
      const sx = Math.cos(ang) * 17;
      const sy = -28 + Math.sin(ang) * 5.5;
      drawStar(ctx, sx, sy, 3.6, 'rgba(255, 206, 42, 0.96)');
    }
  } else if (behavior === 'head_tilt') {
    const bob = Math.sin(time * 6.5) * 1.8;
    ctx.fillStyle = 'rgba(208, 86, 18, 0.92)';
    ctx.font = '700 13px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('?', 19, -22 + bob);
  } else if (behavior === 'sleep') {
    for (let i = 0; i < 3; i++) {
      const phase = (time * 0.45 + i * 0.33) % 1;
      const zx = 15 + phase * 16;
      const zy = -16 - phase * 22;
      const alpha = (1 - phase) * 0.85;
      ctx.fillStyle = `rgba(176, 108, 36, ${alpha})`;
      ctx.font = `700 ${7 + phase * 5}px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('z', zx, zy);
    }
  } else if (behavior === 'typing') {
    const pulse = Math.abs(Math.sin(time * 12));
    ctx.fillStyle = `rgba(224, 100, 20, ${0.42 + pulse * 0.38})`;
    ctx.font = '700 10px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('♪', 18, -20 - pulse * 5);
  } else if (behavior === 'drag_tug') {
    ctx.strokeStyle = 'rgba(224, 100, 20, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    const wag = Math.sin(time * 18) * 2;
    ctx.beginPath();
    ctx.moveTo(14, -22 + wag);
    ctx.lineTo(19, -26 + wag);
    ctx.moveTo(20, -18 - wag);
    ctx.lineTo(25, -21 - wag);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draws the crisp, ultra-minimal 2.5px precision amber hotspot dot right at the exact click pixel
 * when Cursor = Gecko mode hides the system pointer — guarantees surgical accuracy on small checkboxes & text.
 */
export function drawPrecisionHotspot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  emphasized: boolean,
  isText: boolean,
  time: number,
): void {
  ctx.save();
  if (isText) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y - 7);
    ctx.lineTo(x, y + 7);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(224, 100, 20, 0.92)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x, y - 6.5);
    ctx.lineTo(x, y + 6.5);
    ctx.stroke();
    ctx.restore();
    return;
  }

  const pulse = emphasized ? 1 + Math.sin(time * 8) * 0.16 : 1;
  const r = (emphasized ? 3.1 : 2.1) * pulse;

  if (emphasized) {
    ctx.beginPath();
    ctx.arc(x, y, r + 3.2, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(224, 100, 20, 0.34)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(x, y, r + 1.1, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = emphasized ? '#E06414' : 'rgba(224, 100, 20, 0.85)';
  ctx.fill();
  ctx.restore();
}

function drawSoftShadow(ctx: CanvasRenderingContext2D, pose: GeckoPose): void {
  ctx.save();
  ctx.fillStyle = 'rgba(132, 58, 16, 0.14)';
  const spineR = [4.7, 7.3, 8.0, 6.9, 5.0];
  pose.spine.forEach((p, i) => {
    ctx.beginPath();
    ctx.arc(p.x, p.y + 3.0, spineR[i] * pose.bodyWidthScale, 0, Math.PI * 2);
    ctx.fill();
  });
  const tailR = [4.9, 5.65, 6.3, 5.8, 4.3, 2.25];
  pose.tail.forEach((p, i) => {
    ctx.beginPath();
    ctx.arc(p.x, p.y + 3.0, tailR[i], 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.restore();
}

function drawStickerRim(ctx: CanvasRenderingContext2D, pose: GeckoPose): void {
  ctx.save();
  ctx.fillStyle = '#FFFDF9';
  const spineR = [4.65, 7.25, 7.95, 6.85, 4.95];
  pose.spine.forEach((p, i) => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, spineR[i] * pose.bodyWidthScale + 2.4, 0, Math.PI * 2);
    ctx.fill();
  });
  const tailR = [4.9, 5.65, 6.3, 5.8, 4.3, 2.25];
  pose.tail.forEach((p, i) => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, tailR[i] + 2.3, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.save();
  ctx.translate(pose.headPos.x, pose.headPos.y);
  ctx.rotate(pose.headTilt);
  ctx.beginPath();
  ctx.ellipse(-0.6, 0, 11.2, 11.0, 0, 0, Math.PI * 2);
  ctx.ellipse(5.4, 0, 8.6, 7.0, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.restore();
}

function drawLimbs(ctx: CanvasRenderingContext2D, pose: GeckoPose, morph: GeckoMorph): void {
  const anchors: Array<{ anchor: Vec2; side: number; swing: number; lift: number; isFront: boolean; isTap: boolean }> = [
    { anchor: pose.spine[1], side: -1, swing: pose.legSwing[0], lift: pose.legLift[0], isFront: true, isTap: true },
    { anchor: pose.spine[1], side: 1, swing: pose.legSwing[1], lift: pose.legLift[1], isFront: true, isTap: false },
    { anchor: pose.spine[3], side: -1, swing: pose.legSwing[2], lift: pose.legLift[2], isFront: false, isTap: false },
    { anchor: pose.spine[3], side: 1, swing: pose.legSwing[3], lift: pose.legLift[3], isFront: false, isTap: false },
  ];

  const limbFill = rgb01ToCss(mixRgb(morph.limbRgb, morph.bellyRgb, pose.bellyRoll * 0.65));
  const toeFill = rgb01ToCss(mixRgb(morph.limbRgb, morph.bellyRgb, 0.45));
  const outline = rgb01ToCss(morph.outlineRgb, 0.85);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const cfg of anchors) {
    const reach = cfg.isTap ? pose.pawTapReach * 10.2 : 0;
    const bellySplay = pose.bellyRoll * 2.1;

    const shoulder: Vec2 = cfg.isFront
      ? { x: cfg.anchor.x + 1.0, y: cfg.anchor.y + cfg.side * 5.0 * pose.bodyWidthScale }
      : { x: cfg.anchor.x - 1.0, y: cfg.anchor.y + cfg.side * 4.9 * pose.bodyWidthScale };
    const elbow: Vec2 = cfg.isFront
      ? {
          x: shoulder.x - 1.5 + cfg.swing * 3.1 + reach * 0.38,
          y: shoulder.y + cfg.side * (4.3 + bellySplay + cfg.lift * 0.65),
        }
      : {
          x: shoulder.x + 1.6 + cfg.swing * 2.9,
          y: shoulder.y + cfg.side * (4.6 + bellySplay + cfg.lift * 0.65),
        };
    const foot: Vec2 = cfg.isFront
      ? {
          x: elbow.x + 5.7 + cfg.swing * 3.5 + reach * 0.68,
          y: elbow.y + cfg.side * (2.5 - reach * 0.15 + bellySplay * 0.48),
        }
      : {
          x: elbow.x - 4.9 + cfg.swing * 3.4,
          y: elbow.y + cfg.side * (2.7 + bellySplay * 0.48),
        };

    ctx.beginPath();
    ctx.moveTo(shoulder.x, shoulder.y);
    ctx.lineTo(elbow.x, elbow.y);
    ctx.lineTo(foot.x, foot.y);
    ctx.strokeStyle = outline;
    ctx.lineWidth = 4.9;
    ctx.stroke();

    ctx.strokeStyle = limbFill;
    ctx.lineWidth = 3.7;
    ctx.stroke();

    // 5 crisp distinct rounded gecko toes
    const baseAng = Math.atan2(foot.y - elbow.y, foot.x - elbow.x);
    ctx.strokeStyle = toeFill;
    ctx.lineWidth = 1.45;
    for (let t = -2; t <= 2; t++) {
      const ang = baseAng + t * 0.42;
      const len = t === 0 ? 2.72 : Math.abs(t) === 1 ? 2.42 : 1.92;
      ctx.beginPath();
      ctx.moveTo(foot.x, foot.y);
      ctx.lineTo(foot.x + Math.cos(ang) * len, foot.y + Math.sin(ang) * len);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawPlumpTail(ctx: CanvasRenderingContext2D, pose: GeckoPose, morph: GeckoMorph): void {
  const radii = [4.9, 5.65, 6.3, 5.8, 4.3, 2.25];
  const outline = rgb01ToCss(morph.outlineRgb, 0.85);

  ctx.save();
  ctx.fillStyle = outline;
  pose.tail.forEach((p, i) => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, radii[i] + 0.85, 0, Math.PI * 2);
    ctx.fill();
  });

  const tailPalette = [
    mixRgb(morph.torsoEndRgb, morph.tailBaseRgb, 0.6),
    morph.tailBaseRgb,
    morph.tailMidRgb,
    mixRgb(morph.tailMidRgb, morph.tailTipRgb, morph.carrotCoverage > 0.5 ? 0.35 : 0.65),
    mixRgb(morph.tailMidRgb, morph.tailTipRgb, 0.82),
    morph.tailTipRgb,
  ];

  pose.tail.forEach((p, i) => {
    const col = mixRgb(tailPalette[i], morph.bellyRgb, pose.bellyRoll * 0.9);
    ctx.fillStyle = rgb01ToCss(col);
    ctx.beginPath();
    ctx.arc(p.x, p.y, radii[i], 0, Math.PI * 2);
    ctx.fill();
  });

  if (pose.bellyRoll < 0.5) {
    ctx.fillStyle = rgb01ToCss(morph.outlineRgb, 0.24);
    for (let i = 1; i < 5; i++) {
      const p = pose.tail[i];
      const prev = pose.tail[i - 1];
      const ang = Math.atan2(p.y - prev.y, p.x - prev.x);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.ellipse(0, 0, 0.9, radii[i] * 0.66, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (morph.spotDensity > 0.1) {
      ctx.fillStyle = rgb01ToCss(morph.spotRgb, 0.78);
      const pts = [
        { x: pose.tail[3].x + 1.1, y: pose.tail[3].y - 2.0, r: 1.05 },
        { x: pose.tail[4].x - 0.5, y: pose.tail[4].y + 1.4, r: 0.95 },
        { x: pose.tail[4].x + 1.2, y: pose.tail[4].y - 1.0, r: 0.8 },
      ];
      for (const s of pts) {
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

function drawTorso(ctx: CanvasRenderingContext2D, pose: GeckoPose, morph: GeckoMorph): void {
  const radii = [4.65, 7.25, 7.95, 6.85, 4.95];
  const outline = rgb01ToCss(morph.outlineRgb, 0.85);

  ctx.save();
  ctx.fillStyle = outline;
  pose.spine.forEach((p, i) => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, radii[i] * pose.bodyWidthScale + 0.85, 0, Math.PI * 2);
    ctx.fill();
  });

  pose.spine.forEach((p, i) => {
    const dorsal = mixRgb(morph.torsoStartRgb, morph.torsoEndRgb, i / 4);
    const col = mixRgb(dorsal, morph.bellyRgb, pose.bellyRoll * 0.92);
    ctx.fillStyle = rgb01ToCss(col);
    ctx.beginPath();
    ctx.arc(p.x, p.y, radii[i] * pose.bodyWidthScale, 0, Math.PI * 2);
    ctx.fill();
  });

  if (pose.bellyRoll < 0.5) {
    // Soft dorsal highlight sheen
    ctx.fillStyle = 'rgba(255, 245, 220, 0.24)';
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.ellipse(pose.spine[i].x, pose.spine[i].y, 4.2, 3.0 * pose.bodyWidthScale, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    if (morph.spotDensity > 0.1) {
      ctx.fillStyle = rgb01ToCss(morph.spotRgb, 0.76);
      const count = morph.spotDensity > 0.65 ? 9 : 3;
      const spotOffsets = [
        [0, -1.0, -3.2, 1.05],
        [0, 0.8, 3.0, 0.95],
        [3, -1.4, -4.1, 1.1],
        [1, -2.0, -3.5, 1.2],
        [1, 1.5, 3.6, 1.15],
        [2, -0.5, -4.4, 1.25],
        [2, 0.8, 2.2, 1.1],
        [2, -2.4, 3.8, 1.15],
        [3, 1.2, 3.4, 1.1],
      ];
      for (let k = 0; k < count; k++) {
        const [si, ox, oy, r] = spotOffsets[k];
        ctx.beginPath();
        ctx.arc(pose.spine[si].x + ox, pose.spine[si].y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    ctx.fillStyle = rgb01ToCss(morph.outlineRgb, 0.22);
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.ellipse(pose.spine[i].x, pose.spine[i].y, 1.0, 5.1, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawHeadAndFace(
  ctx: CanvasRenderingContext2D,
  pose: GeckoPose,
  behavior: GeckoBehavior,
  morph: GeckoMorph,
): void {
  ctx.save();
  ctx.translate(pose.headPos.x, pose.headPos.y);
  ctx.rotate(pose.headTilt);

  const outline = rgb01ToCss(morph.outlineRgb, 0.85);
  const headBase = mixRgb(morph.headRgb, morph.bellyRgb, pose.bellyRoll * 0.88);
  const snoutBase = mixRgb(headBase, morph.bellyRgb, 0.14);

  // Sculpted triangular leopard gecko head
  ctx.fillStyle = outline;
  ctx.beginPath();
  ctx.ellipse(-1.2, 0, 8.6, 8.2, 0, 0, Math.PI * 2);
  ctx.ellipse(5.1, 0, 6.7, 4.9, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = rgb01ToCss(headBase);
  ctx.beginPath();
  ctx.ellipse(-1.2, 0, 7.9, 7.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = rgb01ToCss(snoutBase);
  ctx.beginPath();
  ctx.ellipse(5.1, 0, 6.0, 4.3, 0, 0, Math.PI * 2);
  ctx.fill();

  // Curved fleshy pink tongue licking nose/eye
  if (pose.tongueOut > 0.04) {
    const len = 7.8 * pose.tongueOut;
    const curl = pose.tongueCurl * 4.0;
    ctx.save();
    ctx.strokeStyle = '#DF5870';
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(9.4, 0.3);
    ctx.quadraticCurveTo(9.4 + len * 0.6, 0.8 + curl * 0.4, 9.4 + len, 1.0 + curl);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 224, 232, 0.78)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(10.0, 0.2);
    ctx.quadraticCurveTo(9.8 + len * 0.55, 0.5 + curl * 0.35, 9.2 + len * 0.92, 0.6 + curl * 0.9);
    ctx.stroke();
    ctx.restore();
  }

  // Occiput speckles
  if (pose.bellyRoll < 0.5 && morph.spotDensity > 0.2) {
    ctx.fillStyle = rgb01ToCss(morph.spotRgb, morph.spotDensity > 0.55 ? 0.72 : 0.38);
    ctx.beginPath();
    ctx.arc(-3.6, -2.5, 0.95, 0, Math.PI * 2);
    ctx.arc(-4.8, 1.6, 1.0, 0, Math.PI * 2);
    ctx.arc(-1.8, 3.6, 0.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle warm flush ONLY when happy (no permanent cartoon cheek blush)
  if (pose.happyAmount > 0.15) {
    ctx.fillStyle = rgb01ToCss(morph.blushRgb, Math.min(0.32, pose.happyAmount * 0.32));
    ctx.beginPath();
    ctx.ellipse(0.8, -5.2, 1.9, 1.15, 0, 0, Math.PI * 2);
    ctx.ellipse(0.8, 5.2, 1.9, 1.15, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Recessed external ear openings behind jaw corners
  ctx.fillStyle = 'rgba(30, 16, 10, 0.72)';
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(-4.4, side * 5.05);
    ctx.rotate(side * 0.55);
    ctx.beginPath();
    ctx.ellipse(0, 0, 0.9, 0.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Natural anatomical nostrils near snout tip
  ctx.fillStyle = 'rgba(38, 20, 12, 0.72)';
  ctx.beginPath();
  ctx.arc(8.65, -1.48, 0.36, 0, Math.PI * 2);
  ctx.arc(8.65, 1.48, 0.36, 0, Math.PI * 2);
  ctx.fill();

  // Authentic angled Leopard Gecko eyes with dynamic vertical slit pupil
  const irisLuma =
    morph.irisRgb[0] * 0.299 + morph.irisRgb[1] * 0.587 + morph.irisRgb[2] * 0.114;
  const isSolidEclipse = irisLuma < 0.16;

  for (const side of [-1, 1]) {
    const ex = 2.35;
    const ey = side * 4.55;
    const eyeTilt = side * 0.4;

    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(eyeTilt);

    if (pose.sleeping) {
      ctx.strokeStyle = '#3A1E10';
      ctx.lineWidth = 1.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-2.1, -side * 0.25);
      ctx.quadraticCurveTo(0, side * 0.95, 2.1, -side * 0.25);
      ctx.stroke();
    } else if (pose.happyAmount > 0.2) {
      ctx.strokeStyle = '#381C0E';
      ctx.lineWidth = 1.35;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-2.1, side * 0.6);
      ctx.quadraticCurveTo(0.2, -side * 1.4, 2.1, side * 0.6);
      ctx.stroke();
    } else if (pose.bellyRoll > 0.52) {
      ctx.fillStyle = '#F2EDE2';
      ctx.beginPath();
      ctx.arc(0, 0, 2.35, 0, Math.PI * 2);
      ctx.fill();
      const spin = pose.dizzyPhase * 12 * side;
      ctx.fillStyle = '#261610';
      ctx.beginPath();
      ctx.arc(Math.cos(spin) * 0.9, Math.sin(spin) * 0.9, 1.05, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const rx = behavior === 'head_tilt' ? 3.0 : 2.82;
      const ry = behavior === 'head_tilt' ? 2.18 : 2.0;

      // Textured eyelid rim
      ctx.fillStyle = 'rgba(42, 24, 14, 0.78)';
      ctx.beginPath();
      ctx.ellipse(0, 0, rx + 0.34, ry + 0.32, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = rgb01ToCss(morph.irisRgb);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      const px = pose.eyeLook.x * 0.42;
      const py = pose.eyeLook.y * 0.42;
      if (!isSolidEclipse) {
        // Vertical nocturnal slit pupil (dilates wider when crouching or head-tilting)
        const slitW =
          behavior === 'crouch' ? 1.15 : behavior === 'head_tilt' ? 0.92 : 0.52;
        ctx.fillStyle = rgb01ToCss(morph.pupilRgb);
        ctx.beginPath();
        ctx.ellipse(px, py, slitW, ry * 0.84, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Single crisp wet cornea catchlight
      ctx.fillStyle = 'rgba(255, 253, 248, 0.92)';
      ctx.beginPath();
      ctx.ellipse(px - 0.65, py - 0.5, 0.55, 0.38, -0.3, 0, Math.PI * 2);
      ctx.fill();

      if (pose.blinkClosed > 0.08) {
        ctx.fillStyle = rgb01ToCss(headBase);
        ctx.beginPath();
        ctx.ellipse(0, 0, rx + 0.4, (ry + 0.4) * pose.blinkClosed, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  ctx.restore();
}

function drawHeart(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, r * 0.9);
  ctx.bezierCurveTo(-r * 1.4, -r * 0.2, -r * 0.9, -r * 1.2, 0, -r * 0.35);
  ctx.bezierCurveTo(r * 0.9, -r * 1.2, r * 1.4, -r * 0.2, 0, r * 0.9);
  ctx.fill();
  ctx.restore();
}

function drawStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.45;
    const ang = (i * Math.PI) / 5 - Math.PI / 2;
    const sx = Math.cos(ang) * rad;
    const sy = Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
