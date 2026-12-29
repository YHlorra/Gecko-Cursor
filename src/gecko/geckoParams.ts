import type { RimStyle } from './geckoSdfRenderer';
import type { GeckoBehavior } from './stateMachine';

/**
 * Centralized, locked component parameter registry.
 * Rule: Each subsystem reads ONLY its own section below so future optimizations
 * to one component never drift or silently alter unrelated visual/interaction parameters.
 */

export const HOTSPOT_CURSOR_PARAMS = {
  /** Tiny pinpoint amber cursor dot diameter (CSS px) */
  dotSizePx: 3,
  /** Slightly emphasized diameter when hovering interactive targets (CSS px) */
  activeDotSizePx: 4,
  /** Crisp warm ivory halo border around the pinpoint dot (CSS px) */
  haloWidthPx: 1,
  /** Delicate vertical caret dimensions when hovering text inputs (CSS px) */
  caretWidthPx: 1.5,
  caretHeightPx: 13,
  colorHex: '#D95B0E',
  haloHex: '#FCFBF8',
  /** Snout-to-hotspot projection constants (camera camPos=(0,44.5,106), target=(0,5.4,0)) */
  snoutGapPx: 3.5,
  snoutDistUnits: 34.5,
  snoutElevUnits: 3.8,
} as const;

export const EYE_EXPRESSION_PARAMS = {
  eyeRadius: 3.08,
  dilateBoost: 0.22,
  irisEdgeRad: 0.8,
  pupilEdgeRad: 0.62,
  pupilDilateRad: 0.07,
  /** Spiral dizzy eyes may ONLY activate when behavior === 'dizzy' */
  spiralOnlyOnDizzy: true,
} as const;

export const RIM_STYLE_PRESETS: Readonly<
  Record<RimStyle, { width: number; rgb: readonly [number, number, number] }>
> = {
  none: { width: 0.0, rgb: [0.0, 0.0, 0.0] },
  soft: { width: 1.42, rgb: [0.985, 0.968, 0.945] },
  sticker: { width: 2.25, rgb: [1.0, 1.0, 1.0] },
} as const;

export const RENDER_PERF_PARAMS = {
  localSpriteQuantizePx: 16,
  minBoxCss: 160,
  maxBoxCss: 480,
  scaleToBoxFactor: 142,
  roamingDprCap: 1.5,
  closeupDprCap: 1.75,
} as const;

export const MOTION_COMFORT_PARAMS = {
  crawlWaveAmp: 3.75,
  crawlGaitRate: 7.8,
  idleBreathRate: 1.85,
  idleBreathAmp: 0.016,
  typingFadeDelaySec: 1.5,
  typingFadeDurationSec: 0.65,
  typingMinOpacity: 0.45,
  textHoverOpacity: 0.86,
} as const;

/**
 * Pure guard guaranteeing spiral dizzy eyes (`dizzyPhase > 0`) NEVER leak into
 * normal awake behaviors (`idle`, `crawl`, `hover_pointer`, `typing`, etc.).
 */
export function resolveDizzyEyePhase(behavior: GeckoBehavior, stateElapsed: number): number {
  if (EYE_EXPRESSION_PARAMS.spiralOnlyOnDizzy && behavior !== 'dizzy') {
    return 0;
  }
  return Math.max(0, stateElapsed);
}
