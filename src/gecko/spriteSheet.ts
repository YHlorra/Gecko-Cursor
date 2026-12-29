import { solveGeckoPose } from './kinematics';
import { getMorphById, type GeckoMorph } from './morphs';
import { renderTangerineGecko } from './renderer';
import type { GeckoBehavior } from './stateMachine';

export interface SpriteAnimationSpec {
  row: number;
  frames: number;
  fps: number;
}

export interface SpriteSheetManifest {
  frame_width: number;
  frame_height: number;
  animations: Partial<Record<GeckoBehavior, SpriteAnimationSpec>>;
}

export const DEFAULT_SPRITE_MANIFEST: SpriteSheetManifest = {
  frame_width: 128,
  frame_height: 128,
  animations: {
    idle: { row: 0, frames: 4, fps: 5 },
    crawl: { row: 1, frames: 6, fps: 12 },
    paw_tap: { row: 2, frames: 4, fps: 10 },
    tongue_lick: { row: 3, frames: 4, fps: 10 },
    head_tilt: { row: 4, frames: 4, fps: 6 },
    crouch: { row: 5, frames: 4, fps: 12 },
    climb_up: { row: 6, frames: 6, fps: 12 },
    climb_down: { row: 7, frames: 6, fps: 12 },
    happy: { row: 8, frames: 4, fps: 8 },
    dizzy: { row: 9, frames: 4, fps: 10 },
    sleep: { row: 10, frames: 4, fps: 3 },
  },
};

export const SPRITE_ROW_ORDER: GeckoBehavior[] = [
  'idle',
  'crawl',
  'paw_tap',
  'tongue_lick',
  'head_tilt',
  'crouch',
  'climb_up',
  'climb_down',
  'happy',
  'dizzy',
  'sleep',
];

/**
 * Bakes all 11 procedural Leopard Gecko animations onto a transparent PNG sprite sheet
 * matching `sprites/gecko_sheet.example.json` in any selected morph.
 */
export function renderProceduralSpriteSheet(
  canvas: HTMLCanvasElement,
  manifest: SpriteSheetManifest = DEFAULT_SPRITE_MANIFEST,
  showGridOverlay = false,
  morph: GeckoMorph = getMorphById('tangerine'),
): void {
  const maxFrames = Math.max(
    1,
    ...SPRITE_ROW_ORDER.map((k) => manifest.animations[k]?.frames ?? 1),
  );
  const fw = manifest.frame_width;
  const fh = manifest.frame_height;
  canvas.width = maxFrames * fw;
  canvas.height = SPRITE_ROW_ORDER.length * fh;

  // This sheet is baked once and read back for PNG export. Keep its 50+
  // clipped poses off the GPU used by the live preview.
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (const key of SPRITE_ROW_ORDER) {
    const spec = manifest.animations[key];
    if (!spec) continue;
    for (let f = 0; f < spec.frames; f++) {
      const progress = f / spec.frames;
      const elapsed = progress * (key === 'paw_tap' || key === 'tongue_lick' ? 0.72 : 1.0);
      const totalTime = progress * ((Math.PI * 2) / 9.8);
      const pose = solveGeckoPose({
        behavior: key,
        totalTime: key === 'sleep' ? progress * 3.8 : totalTime,
        stateElapsed: elapsed,
        heading: 0,
        moveSpeed: key === 'crawl' ? 280 : 0,
        cursorX: 160,
        cursorY: 0,
        petX: 0,
        petY: 0,
        blinkPhase: key === 'idle' && f === 3 ? 0.5 : 0,
      });

      const cx = f * fw + fw * 0.5;
      const cy = spec.row * fh + fh * 0.5;

      ctx.save();
      ctx.beginPath();
      ctx.rect(f * fw, spec.row * fh, fw, fh);
      ctx.clip();
      renderTangerineGecko(ctx, pose, key, elapsed, cx, cy, fw * 0.94, morph);
      ctx.restore();

      if (showGridOverlay) {
        ctx.strokeStyle = 'rgba(180, 140, 100, 0.28)';
        ctx.lineWidth = 1;
        ctx.strokeRect(f * fw + 0.5, spec.row * fh + 0.5, fw - 1, fh - 1);
      }
    }
  }
}

export function drawSpriteSheetFrame(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  manifest: SpriteSheetManifest,
  behavior: GeckoBehavior,
  elapsed: number,
  rotationRad: number,
  cx: number,
  cy: number,
  sizePx: number,
): boolean {
  const spec = manifest.animations[behavior] ?? manifest.animations.idle;
  if (!spec || spec.frames <= 0) return false;

  const fw = manifest.frame_width;
  const fh = manifest.frame_height;
  const frameIdx = Math.floor(elapsed * Math.max(1, spec.fps)) % spec.frames;
  const sx = frameIdx * fw;
  const sy = spec.row * fh;

  if (sx + fw > image.naturalWidth || sy + fh > image.naturalHeight) {
    return false;
  }

  ctx.save();
  ctx.translate(cx, cy);
  if (behavior !== 'climb_up' && behavior !== 'climb_down' && behavior !== 'sleep' && behavior !== 'dizzy') {
    ctx.rotate(rotationRad);
  }
  ctx.drawImage(image, sx, sy, fw, fh, -sizePx * 0.5, -sizePx * 0.5, sizePx, sizePx);
  ctx.restore();
  return true;
}
