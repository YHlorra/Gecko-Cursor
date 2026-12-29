import { renderGeckoSdfSnapshot } from './geckoSdfRenderer';
import { solveGeckoPose, type GeckoPose } from './kinematics';
import { rgb01ToCss, type GeckoMorph } from './morphs';
import { drawExpressionOverlays, renderTangerineGecko } from './renderer';
import { BEHAVIOR_CATALOG, type GeckoBehavior } from './stateMachine';

export interface StickerExportOptions {
  pose: GeckoPose;
  behavior: GeckoBehavior;
  morph: GeckoMorph;
  time: number;
  geneSeed?: number;
}

/**
 * Generates a crystal-clear 512x512 transparent-background WeChat / Telegram die-cut vinyl sticker PNG
 * using our 2.5D Smooth-Minimum SDF WebGL2 engine (gracefully falling back to crisp 2D vector if needed).
 */
export function renderStickerDataUrl(opts: StickerExportOptions): string {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.clearRect(0, 0, size, size);

  const portraitPose: GeckoPose = {
    ...opts.pose,
    globalRotation:
      opts.behavior === 'climb_up' || opts.behavior === 'climb_down'
        ? opts.pose.globalRotation
        : 0.78,
  };

  const sdfShot = renderGeckoSdfSnapshot(
    size,
    portraitPose,
    opts.behavior,
    opts.time,
    opts.morph,
    opts.geneSeed ?? 1024,
    0.72,
  );

  if (sdfShot) {
    ctx.drawImage(sdfShot, 0, 0, size, size);
    drawExpressionOverlays(ctx, opts.behavior, opts.time, size * 0.5, size * 0.52, 3.6);
  } else {
    renderTangerineGecko(
      ctx,
      portraitPose,
      opts.behavior,
      opts.time,
      size * 0.5,
      size * 0.53,
      size * 0.84,
      opts.morph,
    );
  }

  return canvas.toDataURL('image/png');
}

export interface AdoptionCardOptions {
  petName: string;
  morph: GeckoMorph;
  geneSeed: number;
  behavior: GeckoBehavior;
  pose?: GeckoPose;
  time?: number;
}

/**
 * Generates a 900x1200 (3:4 Xiaohongshu vertical ratio) archival Electronic Leopard Gecko
 * Adoption Certificate poster PNG, 100% offline with zero external fonts or images, featuring
 * the live 2.5D SDF vinyl-die-cut gecko portrait!
 */
export function renderAdoptionCardDataUrl(opts: AdoptionCardOptions): string {
  const W = 900;
  const H = 1200;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const { morph, petName, geneSeed, behavior } = opts;
  const time = opts.time ?? 1.2;

  // 1. Warm archival sunlit paper background
  const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
  bgGrad.addColorStop(0, '#FDFBF7');
  bgGrad.addColorStop(1, '#F5EFE4');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle botanical dot grid inside poster
  ctx.fillStyle = 'rgba(180, 162, 138, 0.28)';
  for (let y = 56; y < H - 56; y += 28) {
    for (let x = 56; x < W - 56; x += 28) {
      ctx.beginPath();
      ctx.arc(x, y, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Outer editorial frame
  ctx.strokeStyle = '#DDD3C4';
  ctx.lineWidth = 2;
  roundRect(ctx, 36, 36, W - 72, H - 72, 32);
  ctx.stroke();

  // Header metadata row (clean editorial typography, zero candy pills)
  ctx.fillStyle = '#8C7A68';
  ctx.font = '600 22px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('电子爬宠领养证  ·  GECKO CURSOR', 76, 102);

  ctx.textAlign = 'right';
  ctx.font = '600 22px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = '#C9520B';
  ctx.fillText(`NO.${String(geneSeed).padStart(4, '0')}`, W - 76, 102);

  // Divider hairline
  ctx.strokeStyle = '#E6DDD0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(76, 128);
  ctx.lineTo(W - 76, 128);
  ctx.stroke();

  // Portrait stage frame with warm studio backdrop so white vinyl sticker rim pops for EVERY morph
  const stageX = 76;
  const stageY = 160;
  const stageW = W - 152;
  const stageH = 540;

  ctx.save();
  roundRect(ctx, stageX, stageY, stageW, stageH, 28);
  const stageGrad = ctx.createLinearGradient(stageX, stageY, stageX, stageY + stageH);
  stageGrad.addColorStop(0, '#FBF4E9');
  stageGrad.addColorStop(1, '#F1E5D4');
  ctx.fillStyle = stageGrad;
  ctx.fill();
  ctx.strokeStyle = '#E4D8C7';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.clip();

  // Fine studio mat dots inside polaroid frame
  ctx.fillStyle = 'rgba(168, 146, 120, 0.22)';
  for (let y = stageY + 24; y < stageY + stageH - 16; y += 22) {
    for (let x = stageX + 24; x < stageX + stageW - 16; x += 22) {
      ctx.beginPath();
      ctx.arc(x, y, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Soft warm ambient halo behind gecko
  const glow = ctx.createRadialGradient(
    W * 0.5,
    stageY + stageH * 0.52,
    40,
    W * 0.5,
    stageY + stageH * 0.52,
    330,
  );
  glow.addColorStop(0, rgb01ToCss(morph.torsoStartRgb, 0.22));
  glow.addColorStop(0.6, 'rgba(255, 248, 236, 0.28)');
  glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(stageX, stageY, stageW, stageH);

  // Draw crisp high-resolution 2.5D SDF gecko portrait (with 2D fallback)
  const pose =
    opts.pose ??
    solveGeckoPose({
      behavior,
      totalTime: time,
      stateElapsed: 0.45,
      heading: 0.78,
      moveSpeed: 0,
      cursorX: 520,
      cursorY: 360,
      petX: 450,
      petY: 420,
      blinkPhase: 0,
    });

  const portraitPose: GeckoPose = {
    ...pose,
    globalRotation: 0.78,
  };

  const sdfSize = 580;
  const sdfShot = renderGeckoSdfSnapshot(
    sdfSize,
    portraitPose,
    behavior,
    time,
    morph,
    geneSeed,
    0.72,
  );

  if (sdfShot) {
    ctx.drawImage(
      sdfShot,
      W * 0.5 - sdfSize * 0.5,
      stageY + stageH * 0.52 - sdfSize * 0.5,
      sdfSize,
      sdfSize,
    );
    drawExpressionOverlays(ctx, behavior, time, W * 0.5, stageY + stageH * 0.52, 4.0);
  } else {
    renderTangerineGecko(
      ctx,
      portraitPose,
      behavior,
      time,
      W * 0.5,
      stageY + stageH * 0.54,
      540,
      morph,
    );
    drawExpressionOverlays(ctx, behavior, time, W * 0.5, stageY + stageH * 0.54, 4.2);
  }
  ctx.restore();

  // Name & Morph headline block
  ctx.textAlign = 'left';
  ctx.fillStyle = '#1C1917';
  ctx.font = '700 56px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText(petName || '小蜜橘', 76, 782);

  ctx.fillStyle = '#C9520B';
  ctx.font = '600 28px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText(`${morph.name}  ·  ${morph.englishName}`, 76, 832);

  // Personality quote
  ctx.fillStyle = '#57534E';
  ctx.font = '500 26px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText(`「${morph.trait}」`, 76, 886);

  // 3-column gene telemetry strip
  const statsY = 934;
  const colW = (W - 152 - 32) / 3;
  const carrotStat = morph.carrotPct > 0 ? `${morph.carrotPct}%` : '纯色无橘';
  const stats = [
    { label: '稀有度等级', value: morph.rarity },
    { label: '胡萝卜尾占比', value: carrotStat },
    { label: '当前招牌动作', value: BEHAVIOR_CATALOG[behavior].label },
  ];

  stats.forEach((st, idx) => {
    const bx = 76 + idx * (colW + 16);
    ctx.fillStyle = '#FAF7F1';
    roundRect(ctx, bx, statsY, colW, 114, 18);
    ctx.fill();
    ctx.strokeStyle = '#E6DDD0';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#78716C';
    ctx.font = '500 20px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillText(st.label, bx + 22, statsY + 42);

    ctx.fillStyle = '#1C1917';
    ctx.font = '700 28px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillText(st.value, bx + 22, statsY + 86);
  });

  // Footer attribution strip
  ctx.strokeStyle = '#E6DDD0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(76, 1084);
  ctx.lineTo(W - 76, 1084);
  ctx.stroke();

  ctx.fillStyle = '#78716C';
  ctx.font = '500 21px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('小红书小工具 · 开源 Rust 桌面光标小宠物', 76, 1130);

  // Color swatch dots representing the morph gene
  const swatches = [
    rgb01ToCss(morph.headRgb),
    rgb01ToCss(morph.torsoEndRgb),
    rgb01ToCss(morph.tailBaseRgb),
    rgb01ToCss(morph.irisRgb),
  ];
  swatches.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(W - 76 - (3 - i) * 30, 1122, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#DDD3C4';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  });

  return canvas.toDataURL('image/png');
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
