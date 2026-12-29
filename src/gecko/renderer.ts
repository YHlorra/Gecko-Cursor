import {buildSdfRigFrame, jointHeightY} from './geckoSdfMath';
import type { GeckoPose, Vec2 } from './kinematics';
import { getMorphById, rgb01ToCss, type GeckoMorph } from './morphs';
import type { GeckoBehavior } from './stateMachine';

type RGB = GeckoMorph['headRgb'];
type Ctx = CanvasRenderingContext2D;

function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

// Project the same spine, tail and limbs used by the WebGL model into the
// studio camera. This path also runs during early interaction and exports.
function camera(pose: GeckoPose, behavior: GeckoBehavior) {
  const cos = Math.cos(pose.globalRotation), sin = Math.sin(pose.globalRotation);
  // During a climb the gecko is on the glass, parallel to the screen.
  // Projecting it along the floor here would hide the body behind its face.
  if (behavior === 'climb_up' || behavior === 'climb_down') {
    return (p: Vec2, height: number) => ({x: -p.y * sin, y: (p.x + 6) * sin * .9, z: height});
  }
  const roll = Math.cos(pose.bellyRoll * Math.PI), tilt = Math.sin(pose.bellyRoll * Math.PI);
  const pivot = 5.8 + tilt * 1.4;
  return (p: Vec2, height: number) => {
    const side = p.y * roll - (height - pivot) * tilt;
    const x = (p.x + 6) * cos - side * sin;
    const z = (p.x + 6) * sin + side * cos - 106;
    const y = pivot + (height - pivot) * roll + p.y * tilt - 44.5;
    const distance = .90 - (.345976 * y + .938243 * z) * .0022;
    return {x: x / distance, y: (.345976 * z - .938243 * y) / distance, z};
  };
}

// Join the outer tangent points with a single rounded contour. Individual
// skeleton joints must never appear as disks, even when the tail is curled.
function silhouette(points: Vec2[], radii: number[]) {
  const outline = new Path2D();
  const last = points.length - 1;
  const angles = points.map((_,i) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(last, i + 1)];
    return Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2;
  });
  for (const sign of [1, -1]) {
    const edge = points.map((p,i) => ({
      x: p.x + Math.cos(angles[i]) * radii[i] * sign,
      y: p.y + Math.sin(angles[i]) * radii[i] * sign,
    }));
    if (sign < 0) edge.reverse();
    else outline.moveTo(edge[0].x,edge[0].y);
    for (let i = 1; i < last; i++) {
      const a = edge[i], b = edge[i+1];
      outline.quadraticCurveTo(a.x,a.y,(a.x+b.x)/2,(a.y+b.y)/2);
    }
    const end = sign > 0 ? last : 0;
    const angle = angles[end] + (sign < 0 ? Math.PI : 0);
    outline.arc(points[end].x,points[end].y,radii[end],angle,angle - Math.PI,true);
  }
  outline.closePath();
  return outline;
}

export function renderTangerineGecko(
  ctx: Ctx, pose: GeckoPose, behavior: GeckoBehavior, time: number,
  centerX: number, centerY: number, sizePx: number,
  morph: GeckoMorph = getMorphById('tangerine'), seed = 1024,
): void {
  const frame = buildSdfRigFrame(pose);
  const project = camera(pose,behavior);
  const low = behavior === 'crouch' || behavior === 'drag_tug';
  const stand = pose.sleeping ? .12 : low ? .48 : 1;
  const pitch = pose.sleeping ? -.14 : .24 + pose.headPitch * .28;
  const points = frame.joints.map((p,i) => project(p,
    jointHeightY(i,stand,pose.happyAmount*2,low ? 1.4 : 0, Math.max(0,pitch)*2.4)));
  const body = silhouette(points,frame.radii.map(r => r*.86));
  const head = project(pose.headPos, 4.4 + 5.2*stand - (low ? 1.1 : 0) + pitch*3);
  const flip = pose.bellyRoll;
  const skin = (color: RGB) => rgb01ToCss(mix(color,morph.bellyRgb,flip * .91));

  ctx.save();
  ctx.translate(centerX,centerY);
  ctx.scale(sizePx/92,sizePx/92);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.save();
  ctx.translate(0, 2 + 2*stand);
  ctx.fillStyle = 'rgba(76,43,21,.13)';
  ctx.fill(body);
  ctx.restore();

  const limbs = frame.limbs.map((limb,i) => {
    const boost = i === 0 ? limb.lift*2.2 : 0;
    const shoulder = project(limb.shoulder,3.1 + 2*stand);
    const elbow = project(limb.elbow,2.2 + 1.4*stand + limb.lift*2.2 + boost*.45);
    const foot = project(limb.foot,1.4 + limb.lift*3.4 + boost);
    const path = new Path2D();
    path.moveTo(shoulder.x,shoulder.y);
    path.lineTo(elbow.x,elbow.y);
    path.lineTo(foot.x,foot.y);
    const toes = new Path2D();
    const angle = Math.atan2(foot.y-elbow.y,foot.x-elbow.x);
    for (let t = -2; t <= 2; t++) {
      const a = angle + t*.48, len = 2.7 - Math.abs(t)*.28;
      toes.moveTo(foot.x,foot.y);
      toes.lineTo(foot.x + Math.cos(a)*len,foot.y + Math.sin(a)*len);
    }
    return {path,toes,near:foot.z > shoulder.z};
  });
  function paws(pass: 'rim' | 'back' | 'front') {
    for (const {path,toes,near} of limbs) {
      if (pass !== 'rim' && near !== (pass === 'front')) continue;
      ctx.lineWidth = pass === 'rim' ? 5.9 : 3.4;
      ctx.strokeStyle = pass === 'rim' ? '#fffaf3' : skin(morph.limbRgb);
      ctx.stroke(path);
      ctx.lineWidth = pass === 'rim' ? 3.4 : 1.15;
      ctx.stroke(toes);
    }
  }
  paws('rim');
  ctx.strokeStyle = '#fffaf3';
  ctx.lineWidth = 2.8;
  ctx.stroke(body);
  ctx.beginPath();
  ctx.ellipse(head.x,head.y,9.1,6.95,pose.headRoll*.64,0,Math.PI*2);
  ctx.stroke();
  paws('back');
  const tip = points[points.length-1];
  const grad = ctx.createLinearGradient(points[0].x,points[0].y,tip.x,tip.y);
  grad.addColorStop(0,skin(morph.torsoStartRgb));
  grad.addColorStop(.43,skin(morph.torsoEndRgb));
  grad.addColorStop(.59,skin(morph.tailBaseRgb));
  grad.addColorStop(.70 + .2 * morph.carrotCoverage,skin(morph.tailMidRgb));
  grad.addColorStop(1,skin(morph.tailTipRgb));
  ctx.fillStyle = grad;
  ctx.fill(body);
  ctx.save();
  ctx.clip(body);
  ctx.translate(0, -1.6);
  ctx.strokeStyle = rgb01ToCss(morph.bellyRgb,.65);
  ctx.lineWidth = 3.2;
  ctx.stroke(body);
  ctx.translate(0, 1.6);
  ctx.fillStyle = rgb01ToCss(morph.spotRgb,.65 * (1-flip));
  for (let i = 0; i < Math.floor(morph.spotDensity*24); i++) {
    const index = 1 + i % 8;
    const p = points[index];
    const angle = seed*.13 + index*2.4 + Math.floor(i/8)*2.09;
    const r = .4 + .19 * (i % 3);
    ctx.beginPath();
    ctx.arc(p.x + Math.sin(angle)*1.7,p.y + Math.cos(angle)*2.8,r,0,Math.PI*2);
    ctx.fill();
  }
  ctx.restore();
  paws('front');
  ctx.translate(head.x,head.y);
  ctx.rotate(pose.headRoll*.64);
  const facing = Math.cos(pose.globalRotation);
  ctx.scale(facing < 0 ? -1 : 1,1);
  drawFace(ctx,pose,morph,Math.abs(facing));
  ctx.restore();
  drawExpressionOverlays(ctx,behavior,time,centerX,centerY,sizePx/106);
}

function drawFace(ctx: Ctx, pose: GeckoPose, morph: GeckoMorph, side: number) {
  const base = mix(morph.headRgb, morph.bellyRgb, pose.bellyRoll*.88);
  const nose = 4.7*side + pose.headTilt;
  const chin = new Path2D();
  chin.ellipse(0,0,9.1,6.95,0,0,Math.PI*2);
  const shade = ctx.createLinearGradient(0,-7,0,6);
  shade.addColorStop(0,rgb01ToCss(mix(base,[1,1,1],.20)));
  shade.addColorStop(.55,rgb01ToCss(base));
  shade.addColorStop(.77,rgb01ToCss(morph.bellyRgb));
  shade.addColorStop(1,rgb01ToCss(mix(morph.bellyRgb,morph.outlineRgb,.16)));
  ctx.fillStyle = shade;
  ctx.fill(chin);

  for (const sign of [-1,1]) {
    const near = sign < 0;
    const x = nose*.42 + sign*5.25, y = -.4 - side*sign*.8;
    const radius = near ? 2.5 : 2.5 - side*1.2;
    ctx.fillStyle = rgb01ToCss(morph.blushRgb,.36 + pose.happyAmount*.36);
    ctx.beginPath();
    ctx.ellipse(x-.2,y+2.2,radius*.8,.75,0,0,2*Math.PI);
    ctx.fill();
    ctx.strokeStyle = '#4d2c1c';
    ctx.lineWidth = .65;
    if (pose.sleeping || pose.happyAmount > .25 || pose.blinkClosed > .7) {
      ctx.beginPath();
      ctx.moveTo(x-radius*.8,y);
      ctx.quadraticCurveTo(x,y+(pose.happyAmount ? -1.65 : 1.2),x+radius*.8,y);
      ctx.stroke();
    } else {
      ctx.save();
      ctx.translate(x,y);
      ctx.scale(1,1-pose.blinkClosed);
      ctx.fillStyle = rgb01ToCss(mix(morph.irisRgb,morph.pupilRgb,.55));
      ctx.beginPath();
      ctx.arc(0,0,radius,0,Math.PI*2);
      ctx.fill();
      ctx.fillStyle = rgb01ToCss(morph.pupilRgb);
      ctx.beginPath();
      const spin = pose.dizzyPhase*12*sign;
      ctx.arc(pose.eyeLook.x*.18 + (pose.bellyUp ? Math.cos(spin)*.5 : 0),
        pose.eyeLook.y*.14 + (pose.bellyUp ? Math.sin(spin)*.5 : 0),radius*.82,0,Math.PI*2);
      ctx.fill();
      ctx.fillStyle = '#fffdf6';
      ctx.beginPath();
      ctx.arc(-radius*.26,-radius*.32,radius*.27,0,Math.PI*2);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = rgb01ToCss(morph.outlineRgb,.82);
    ctx.beginPath();
    ctx.arc(nose+sign*.87,1.5,.22,0,Math.PI*2);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.moveTo(nose-2.9,2.7);
  ctx.quadraticCurveTo(nose,4.35,nose+2.95,2.55);
  ctx.strokeStyle = '#7e4826';
  ctx.lineWidth = .49;
  ctx.stroke();
  if (pose.tongueOut > .04) {
    ctx.beginPath();
    ctx.moveTo(nose+.3,3.4);
    ctx.quadraticCurveTo(nose+3.7,4.6,nose+4.4*pose.tongueOut,3.4-5.6*pose.tongueCurl);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ef8190';
    ctx.stroke();
  }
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
