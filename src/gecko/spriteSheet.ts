import { solveGeckoPose } from './kinematics';
import { type GeckoMorph } from './morphs';
import type { GeckoSdfEngine } from './geckoSdfRenderer';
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
export async function renderProceduralSpriteSheet(
  canvas: HTMLCanvasElement, engine: GeckoSdfEngine, morph: GeckoMorph, seed: number,
  cancelled: () => boolean,
): Promise<void> {
  const manifest = DEFAULT_SPRITE_MANIFEST;
  const maxFrames = Math.max(
    1,
    ...SPRITE_ROW_ORDER.map((k) => manifest.animations[k]?.frames ?? 1),
  );
  const fw = manifest.frame_width;
  const fh = manifest.frame_height;
  canvas.width = maxFrames * fw;
  canvas.height = SPRITE_ROW_ORDER.length * fh;

  // WebGL draws each pet. This canvas only assembles the finished RGBA frames.
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) throw new Error('精灵图画布不可用');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (const key of SPRITE_ROW_ORDER) {
    const spec = manifest.animations[key];
    if (!spec) continue;
    for (let f = 0; f < spec.frames; f++) {
      if (cancelled()) return;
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

      const shot = engine.portrait(fw, pose, key, totalTime, morph, seed, 0.91);
      if (!shot) throw new Error('3D 暂不可用');
      ctx.drawImage(shot, f * fw, spec.row * fh, fw, fh);
      if (f % 2 === 1) await new Promise(requestAnimationFrame);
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
