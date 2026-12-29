import { HOTSPOT_CURSOR_PARAMS, MOTION_COMFORT_PARAMS } from './geckoParams';

export type CursorIntent = 'default' | 'pointer' | 'text' | 'grab' | 'wait';

export interface SnoutHotspotOffset {
  dx: number;
  dy: number;
}

/**
 * Computes the exact 3D-projected pixel offset from the gecko's center (`uPetCenter`)
 * to its cute snout tip in our elevated front-3/4 camera (`camPos=(0,44.5,106)`, `target=(0,5.4,0)`).
 * Placing `petCenter = cursor - offset` locks the gecko's snout tip 1:1 onto the exact click hotspot!
 */
export function computeSnoutHotspotOffset(
  headingRad: number,
  sizePx: number,
  noseGapPx = HOTSPOT_CURSOR_PARAMS.snoutGapPx,
): SnoutHotspotOffset {
  const baseScale = Math.max(0.4, sizePx / 92);
  const snoutDist = HOTSPOT_CURSOR_PARAMS.snoutDistUnits;
  const dyWorld = HOTSPOT_CURSOR_PARAMS.snoutElevUnits;
  const cosH = Math.cos(headingRad);
  const sinH = Math.sin(headingRad);

  const rawDx = ((snoutDist * cosH) / 0.9) * baseScale;
  const rawDy = -((dyWorld * 0.938 - snoutDist * sinH * 0.346) / 0.9) * baseScale;

  // Keep a tiny crisp breathing gap (3.5px) right behind the exact click pixel so the snout points AT the pixel without covering tiny UI icons
  const len = Math.hypot(rawDx, rawDy);
  if (len < 1e-3) {
    return { dx: 0, dy: 0 };
  }
  const scaleBack = (len + noseGapPx) / len;
  return {
    dx: rawDx * scaleBack,
    dy: rawDy * scaleBack,
  };
}

/**
 * Resolves the semantic cursor intent of whatever UI element lies under the gecko cursor,
 * so the gecko dynamically transforms to replace `pointer`, `text`, `grabbing`, and `wait` cursors.
 */
export function detectCursorIntentFromElement(
  el: Element | null,
  isDragging: boolean,
): CursorIntent {
  if (isDragging) return 'grab';
  if (!el) return 'default';

  const explicit = el.closest('[data-cursor-intent]')?.getAttribute('data-cursor-intent');
  if (
    explicit === 'wait' ||
    explicit === 'grab' ||
    explicit === 'text' ||
    explicit === 'pointer' ||
    explicit === 'default'
  ) {
    return explicit;
  }

  if (
    el.closest(
      'textarea, [contenteditable="true"], input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"])',
    )
  ) {
    return 'text';
  }

  if (
    el.closest(
      'button, a[href], [role="button"], [role="radio"], [role="menuitem"], input[type="checkbox"], input[type="radio"], label, [draggable="true"]',
    )
  ) {
    return 'pointer';
  }

  return 'default';
}

/**
 * Computes unobtrusive gecko opacity while the user is continuously typing:
 * stays 100% crisp during normal use, gently eases down to 0.45 after 1.5s of sustained typing
 * so it never obscures text around the caret.
 */
export function computeTypingOpacity(
  continuousTypingSec: number,
  isHoveringText: boolean,
): number {
  const { typingFadeDelaySec, typingFadeDurationSec, typingMinOpacity, textHoverOpacity } =
    MOTION_COMFORT_PARAMS;
  if (continuousTypingSec >= typingFadeDelaySec) {
    const t = Math.min(1, (continuousTypingSec - typingFadeDelaySec) / typingFadeDurationSec);
    return 1 - t * (1 - typingMinOpacity);
  }
  if (continuousTypingSec > 0.15) {
    return 0.88;
  }
  return isHoveringText ? textHoverOpacity : 1.0;
}

/**
 * Determines whether the subtle 2px precision amber aim dot should glow at the exact click pixel.
 */
export function shouldShowPrecisionHotspot(
  cursorReplaceMode: boolean,
  intent: CursorIntent,
  isTyping: boolean,
): { visible: boolean; emphasized: boolean } {
  if (!cursorReplaceMode) {
    return { visible: false, emphasized: false };
  }
  const emphasized = intent === 'pointer' || intent === 'text' || intent === 'grab' || isTyping;
  return { visible: true, emphasized };
}
