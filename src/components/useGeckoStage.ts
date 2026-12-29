import React, { useEffect, useRef, useState } from 'react';
import {
  GeckoBrain,
  getTargetFps,
  type CursorMode,
  type GeckoBehavior,
} from '../gecko/stateMachine';
import { GeckoMotionRig, solveGeckoPose, type GeckoPose } from '../gecko/kinematics';
import {
  drawExpressionOverlays,
  renderTangerineGecko,
} from '../gecko/renderer';
import type { GeckoSdfEngine, RimStyle } from '../gecko/geckoSdfRenderer';
import { HOTSPOT_CURSOR_PARAMS } from '../gecko/geckoParams';
import {
  detectCursorIntentFromElement,
  shouldShowPrecisionHotspot,
} from '../gecko/cursorSemantics';
import { GeckoSoundEngine } from '../gecko/soundEngine';
import {
  DEFAULT_MORPH_ID,
  getMorphById,
  type GeckoMorph,
  type MorphId,
} from '../gecko/morphs';
import {
  drawSpriteSheetFrame,
  type SpriteSheetManifest,
} from '../gecko/spriteSheet';
import { capturePose } from '../gecko/cardExporter';

export interface CustomSpriteAsset {
  image: HTMLImageElement;
  manifest: SpriteSheetManifest;
  fileName: string;
}

type RenderMode = 'sdf' | '2d';

const OVERLAY_BEHAVIORS = new Set<GeckoBehavior>([
  'happy',
  'dizzy',
  'sleep',
  'head_tilt',
  'crouch',
  'typing',
  'drag_tug',
]);

function habitatSize(width: number, height: number) {
  return Math.min(408, width * .82, height * 1.05);
}

export interface StageOptions {
  petSize: number;
  petVisible: boolean;
  morphId: MorphId;
  petName: string;
  geneSeed: number;
  useSpriteSheet?: boolean;
  customSprite?: CustomSpriteAsset | null;
  obsMode?: boolean;
  habitat?: boolean;
  paused?: boolean;
}

export function useGeckoStage({
  petSize, petVisible, morphId, petName, geneSeed, useSpriteSheet = false,
  customSprite = null, obsMode = false, habitat = false, paused = false,
}: StageOptions) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const stageSizeRef = useRef<{ width: number; height: number }>({ width: 820, height: 540 });
  const canvas2dRef = useRef<HTMLCanvasElement | null>(null);
  const canvas2dDirtyRef = useRef<boolean>(false);
  const hotspotElRef = useRef<HTMLDivElement | null>(null);
  const sdfMountRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLImageElement | null>(null);
  const [brainRef] = useState(() => ({ current: new GeckoBrain(360, 325, 6.5) }));
  const [rigRef] = useState(() => ({ current: new GeckoMotionRig() }));
  const [soundRef] = useState(() => ({ current: new GeckoSoundEngine() }));
  const engineRef = useRef<GeckoSdfEngine | null>(null);
  const wake = useRef<() => void>(() => {});
  const [displayMode, setDisplayMode] = useState<RenderMode | 'preview'>(
    habitat && morphId === DEFAULT_MORPH_ID ? 'preview' : '2d',
  );
  const latestPoseRef = useRef<GeckoPose | null>(null);
  const longPressTimerRef = useRef<number>(0);
  const lastTap = useRef<{ time: number; x: number; y: number } | null>(null);
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);
  const isDraggingRef = useRef<boolean>(false);
  const pointerInsideRef = useRef<boolean>(false);

  const [renderMode, setRenderMode] = useState<RenderMode>('sdf');
  const [rimStyle, setRimStyle] = useState<RimStyle>('soft');
  const [cursorMode, setCursorMode] = useState<CursorMode>('cursor');
  const [soundEnabled, setSoundEnabled] = useState(!habitat);
  const [closeupMode, setCloseupMode] = useState<boolean>(false);
  const [webglAvailable, setWebglAvailable] = useState<boolean>(true);
  const [activeBehavior, setActiveBehavior] = useState<GeckoBehavior>('idle');
  const [scrollOffset, setScrollOffset] = useState(0);
  const [dragChipOffset, setDragChipOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragOriginRef = useRef<{ startX: number; startY: number; baseX: number; baseY: number } | null>(null);

  const activeMorph: GeckoMorph = getMorphById(morphId);

  const propsRef = useRef({
    petSize,
    petVisible,
    useSpriteSheet,
    customSprite,
    renderMode,
    rimStyle,
    cursorMode,
    closeupMode,
    activeMorph,
    geneSeed,
    obsMode, paused,
  });
  propsRef.current = {
    petSize,
    petVisible,
    useSpriteSheet,
    customSprite,
    renderMode,
    rimStyle,
    cursorMode,
    closeupMode,
    activeMorph,
    geneSeed,
    obsMode, paused,
  };

  // Keep Web Audio synthesizer muted/unmuted in sync with UI toggle
  useEffect(() => {
    soundRef.current.setEnabled(soundEnabled);
  }, [soundEnabled]);

  // Global keyboard shortcuts: Shift+G toggles Cursor=Gecko mode, typing drives Bongo-Cat paw taps!
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (propsRef.current.paused || !propsRef.current.petVisible) return;
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        setCursorMode((m) => (m === 'cursor' ? 'follow' : 'cursor'));
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Shift' || e.key === 'CapsLock' || e.key === 'Tab' || e.key === 'Escape') return;
      const isBackspace = e.key === 'Backspace' || e.key === 'Delete';
      wake.current();
      brainRef.current.handleKeyPress(isBackspace, performance.now());
      soundRef.current.playKeyTap(brainRef.current.typingPawSide === 1, isBackspace);
      setActiveBehavior(brainRef.current.behavior);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    wake.current();
  }, [petVisible, petSize, renderMode, rimStyle, closeupMode, cursorMode,
      morphId, geneSeed, customSprite, useSpriteSheet, paused]);

  // The demo, mobile adoption view and OBS overlay share one animation loop.
  useEffect(() => {
    const stageEl = stageRef.current;
    brainRef.current.cursorMode = propsRef.current.cursorMode;
    brainRef.current.petSizePx = propsRef.current.petSize;

    const centerPet = (width: number, height: number) => {
      const brain = brainRef.current;
      if (habitat) {
        brain.petSizePx = habitatSize(width, height);
        brain.heading = 0.66;
      }
      brain.cursorX = width * .5 + (habitat ? brain.petSizePx * .39 : 42);
      brain.cursorY = habitat ? height * .54 + brain.petSizePx * .05 :
        height * (width < 520 ? .56 : .66) + 6;
      brain.snapToCursorHotspot();
      // The GPU draws into a centered square with sizePx equal to 85% of its width.
      const preview = previewRef.current;
      if (preview) {
        preview.style.width = brain.petSizePx / .85 + 'px';
        preview.style.left = brain.petX + 'px';
        preview.style.top = brain.petY + 'px';
      }
    };
    const updateCachedStageSize = () => {
      if (!stageEl) return;
      const r = stageEl.getBoundingClientRect();
      if (r.width > 40 && r.height > 40) {
        stageSizeRef.current = { width: r.width, height: r.height };
        centerPet(r.width, r.height);
      }
    };
    updateCachedStageSize();

    let resizeObserver: ResizeObserver | null = null;
    if (stageEl && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        const { width, height } = entry.contentRect;
        if (width > 40 && height > 40) {
          if (width === stageSizeRef.current.width && height === stageSizeRef.current.height) return;
          stageSizeRef.current = { width, height };
          if (habitat && !pointerInsideRef.current) {
            centerPet(width, height);
          }
          wake.current();
        }
      });
      resizeObserver.observe(stageEl);
    }

    const mountEl = sdfMountRef.current;
    let engine: GeckoSdfEngine | null = null;
    const onResize = () => { updateCachedStageSize(); wake.current(); };
    if (!resizeObserver) window.addEventListener('resize', onResize);
    let start3d = 0;
    let drewSdf = false;
    let cleared = false;
    let attempted3d = false;
    const canStart3d = () => !disposed && !document.hidden && propsRef.current.petVisible &&
      !propsRef.current.paused && propsRef.current.renderMode === 'sdf' &&
      !(propsRef.current.useSpriteSheet && propsRef.current.customSprite);
    const init3d = async () => {
      if (!mountEl || !canStart3d()) return;
      attempted3d = true;
      try {
        // Both offline builds inline this module. The site fetches it on demand.
        const { GeckoSdfEngine } = await import('../gecko/geckoSdfRenderer');
        if (!canStart3d()) {
          attempted3d = false;
          return;
        }
        engine = new GeckoSdfEngine(mountEl, status => {
          if (disposed) return;
          if (status === 'lost') cancel();
          if (status === 'error') {
            setWebglAvailable(false);
            setRenderMode('2d');
          }
          wake.current();
        });
        engineRef.current = engine;
      } catch {
        if (disposed) return;
        setWebglAvailable(false);
        setRenderMode('2d');
      }
    };
    let disposed = false;
    let rafId = 0;
    let timerId = 0;
    let pendingAfterDraw: { cancel: () => void } | null = null;
    let lastTickMs = performance.now();
    let lastRenderMs = 0;
    let lastReportedBehavior: GeckoBehavior = 'idle';

    const cancel = () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      pendingAfterDraw?.cancel();
      pendingAfterDraw = null;
      timerId = rafId = 0;
    };
    const scheduleNext = (afterDraw: boolean, interval: number) => {
      if (disposed || document.hidden || propsRef.current.paused) return;
      if (afterDraw && engine) {
        pendingAfterDraw = engine.scheduleAfterDraw(() => {
          pendingAfterDraw = null;
          step();
        }, Math.max(45, interval));
      } else if (interval >= 40) {
        timerId = window.setTimeout(() => {
          timerId = 0;
          rafId = requestAnimationFrame(step);
        }, Math.max(0, interval - 10 - (performance.now() - lastRenderMs)));
      } else {
        rafId = requestAnimationFrame(step);
      }
    };

    const step = () => {
      rafId = 0;
      if (disposed || document.hidden || propsRef.current.paused) return;

      const nowMs = performance.now();
      const {
        petSize: requestedSize,
        petVisible: visible,
        useSpriteSheet: spriteOn,
        customSprite: sprite,
        renderMode: mode,
        rimStyle: rim,
        cursorMode: cMode,
        closeupMode: closeup,
        activeMorph: morph,
        geneSeed: seed,
        obsMode: isObs,
      } = propsRef.current;

      const brain = brainRef.current;
      const rig = rigRef.current;
      const stage = stageRef.current;
      const canvas2d = canvas2dRef.current;
      if (!stage || !canvas2d) {
        scheduleNext(false, 16);
        return;
      }

      const { width: stageW, height: stageH } = stageSizeRef.current;
      const size = habitat ? habitatSize(stageW, stageH) : requestedSize;
      brain.cursorMode = cMode;
      brain.petSizePx = size;

      const targetFps = getTargetFps(brain.behavior, !visible);
      if (targetFps === 0) {
        if (canvas2dDirtyRef.current) {
          const ctx2d = canvas2d.getContext('2d');
          if (ctx2d) ctx2d.clearRect(0, 0, canvas2d.width, canvas2d.height);
          canvas2dDirtyRef.current = false;
        }
        if (drewSdf) engine?.clear();
        drewSdf = false;
        if (hotspotElRef.current) hotspotElRef.current.style.opacity = '0';
        cleared = true;
        return;
      }

      if (cleared) {
        lastTickMs = nowMs - 16;
        cleared = false;
      }
      if (!attempted3d && !start3d && canStart3d()) {
        // Leave the first paint to the browser before requesting a GPU context.
        start3d = window.setTimeout(() => { start3d = 0; init3d(); }, 0);
      }
      // The still uses the real model. Idle startup needs no 2D redraw loop.
      // A gesture or a different morph must remain interactive during compilation.
      if (previewRef.current && mode === 'sdf' && !engine?.ready &&
          morph.id === DEFAULT_MORPH_ID && brain.behavior === 'idle' && !pointerInsideRef.current) return;
      const minFrameMs = 1000 / targetFps;
      const wantSdf = mode === 'sdf' && !(spriteOn && sprite) && engine?.ready;

      if (!wantSdf || !engine?.isSoftwareGl) {
        if (nowMs - lastRenderMs < minFrameMs * 0.92) {
          scheduleNext(false, 0);
          return;
        }
      }

      const frameStartMs = performance.now();
      const dtSec = Math.min(0.14, Math.max(0.001, (nowMs - lastTickMs) / 1000));
      lastTickMs = nowMs;
      lastRenderMs = nowMs;

      brain.update(dtSec, {
        width: stageW,
        height: Math.max(100, stageH - (isObs || habitat ? 0 : 44)),
        pad: habitat ? Math.min(stageW, stageH) * 0.2 : Math.max(48, size * 0.45),
      });

      if (habitat) {
        // An enclosure has edges. Keep the tail and snout away from controls
        // without clamping the actual desktop cursor or changing its hit target.
        const mx = Math.min(stageW * .45, size * (.24 + .21 * Math.abs(Math.cos(brain.heading))));
        const my = Math.min(stageH * .35, size * .24);
        brain.petX = Math.max(mx, Math.min(stageW - mx, brain.petX));
        brain.petY = Math.max(my + 25, Math.min(stageH - my - 38, brain.petY));
      }
      if (brain.behavior !== lastReportedBehavior) {
        if (brain.behavior === 'happy') {
          soundRef.current.playHappyChirp();
        }
        lastReportedBehavior = brain.behavior;
        setActiveBehavior(brain.behavior);
      }

      const pose = solveGeckoPose(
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
      latestPoseRef.current = pose;

      const liveOpacity = closeup && !isObs ? 1.0 : brain.typingOpacity;
      stage.dataset.typingOpacity = liveOpacity.toFixed(2);

      // Update lightweight GPU-composited precision hotspot dot (ZERO 2D canvas bandwidth!)
      const hotspotCfg = shouldShowPrecisionHotspot(
        cMode === 'cursor' && !closeup && pointerInsideRef.current,
        brain.cursorIntent,
        brain.behavior === 'typing',
      );
      const hotspotEl = hotspotElRef.current;
      if (hotspotEl) {
        if (hotspotCfg.visible) {
          const isText = brain.cursorIntent === 'text';
          const w = isText
            ? HOTSPOT_CURSOR_PARAMS.caretWidthPx
            : hotspotCfg.emphasized
              ? HOTSPOT_CURSOR_PARAMS.activeDotSizePx
              : HOTSPOT_CURSOR_PARAMS.dotSizePx;
          const h = isText ? HOTSPOT_CURSOR_PARAMS.caretHeightPx : w;
          hotspotEl.style.opacity = '1';
          hotspotEl.style.width = `${w}px`;
          hotspotEl.style.height = `${h}px`;
          hotspotEl.style.borderRadius = isText ? '1px' : '9999px';
          hotspotEl.style.transform = `translate3d(${brain.cursorX - w * 0.5}px, ${brain.cursorY - h * 0.5}px, 0)`;
          hotspotEl.dataset.mode = isText ? 'text' : hotspotCfg.emphasized ? 'active' : 'dot';
        } else {
          hotspotEl.style.opacity = '0';
        }
      }

      if (wantSdf && engine) {
        engine.resize(stageW, stageH);
        engine.renderFrame(
          pose,
          brain.behavior,
          morph,
          seed,
          brain.totalTime,
          brain.petX,
          brain.petY,
          size,
          closeup && !isObs,
          dtSec,
          false,
          liveOpacity,
          rim,
        );
        if (!drewSdf) setDisplayMode('sdf');
        drewSdf = true;

        // On-demand 2D overlay: ONLY paint when expression badges are active (0ms overhead when idle/crawling!)
        const needsOverlay = OVERLAY_BEHAVIORS.has(brain.behavior);
        if (needsOverlay) {
          const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
          const targetW = Math.max(1, Math.round(stageW * dpr));
          const targetH = Math.max(1, Math.round(stageH * dpr));
          if (canvas2d.width !== targetW || canvas2d.height !== targetH) {
            canvas2d.width = targetW;
            canvas2d.height = targetH;
          }
          const ctx2d = canvas2d.getContext('2d');
          if (ctx2d) {
            ctx2d.save();
            ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx2d.clearRect(0, 0, stageW, stageH);
            const zoomBlend = closeup && !isObs ? 1 : 0;
            const badgeX = zoomBlend ? stageW * 0.5 : brain.petX;
            const badgeY = zoomBlend ? stageH * 0.51 : brain.petY;
            const badgeUnit = (size / 106) * (zoomBlend ? 2.1 : 1.0);
            ctx2d.globalAlpha = liveOpacity;
            drawExpressionOverlays(ctx2d, brain.behavior, brain.totalTime, badgeX, badgeY, badgeUnit);
            ctx2d.restore();
            canvas2dDirtyRef.current = true;
          }
        } else if (canvas2dDirtyRef.current) {
          const ctx2d = canvas2d.getContext('2d');
          if (ctx2d) ctx2d.clearRect(0, 0, canvas2d.width, canvas2d.height);
          canvas2dDirtyRef.current = false;
        }

        stage.dataset.frameMs = (performance.now() - frameStartMs).toFixed(2);
        scheduleNext(engine.isSoftwareGl, minFrameMs);
      } else {
        if (drewSdf) engine?.clear();
        if (drewSdf || previewRef.current) setDisplayMode('2d');
        drewSdf = false;
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        const targetW = Math.max(1, Math.round(stageW * dpr));
        const targetH = Math.max(1, Math.round(stageH * dpr));
        if (canvas2d.width !== targetW || canvas2d.height !== targetH) {
          canvas2d.width = targetW;
          canvas2d.height = targetH;
        }
        const ctx2d = canvas2d.getContext('2d');
        if (ctx2d) {
          ctx2d.save();
          ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx2d.clearRect(0, 0, stageW, stageH);
          ctx2d.globalAlpha = liveOpacity;

          let drewSprite = false;
          if (spriteOn && sprite) {
            drewSprite = drawSpriteSheetFrame(
              ctx2d,
              sprite.image,
              sprite.manifest,
              brain.behavior,
              brain.stateElapsed,
              pose.globalRotation,
              brain.petX,
              brain.petY,
              size,
            );
          }

          if (!drewSprite) {
            renderTangerineGecko(
              ctx2d,
              pose,
              brain.behavior,
              brain.totalTime,
              brain.petX,
              brain.petY,
              size,
              morph,
              seed,
            );
          }
          ctx2d.restore();
          canvas2dDirtyRef.current = true;
        }

        stage.dataset.frameMs = (performance.now() - frameStartMs).toFixed(2);
        scheduleNext(false, minFrameMs);
      }
    };

    wake.current = () => {
      if (disposed) return;
      if (document.hidden || propsRef.current.paused) {
        cancel();
        return;
      }
      if (rafId || (pendingAfterDraw && propsRef.current.petVisible)) return;
      cancel();
      lastRenderMs = 0;
      rafId = requestAnimationFrame(step);
    };
    const visibility = () => {
      if (document.hidden) handlePointerLeave();
      lastTickMs = performance.now();
      wake.current();
    };
    document.addEventListener('visibilitychange', visibility);
    wake.current();
    return () => {
      disposed = true;
      wake.current = () => {};
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('resize', onResize);
      resizeObserver?.disconnect();
      window.clearTimeout(start3d);
      window.clearTimeout(longPressTimerRef.current);
      cancel();
      engineRef.current = null;
      engine?.dispose();
      soundRef.current.dispose();
    };
  }, []);

  // Unified Pointer Events: desktop mouse + Xiaohongshu mobile touch gestures + semantic cursor detection
  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.isPrimary === false) return;
    wake.current();
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    pointerInsideRef.current = true;
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;

    // Update draggable chip position when user is playing tug-of-war drag!
    if (dragOriginRef.current) {
      const nextX = Math.max(-72, Math.min(72, dragOriginRef.current.baseX + (e.clientX - dragOriginRef.current.startX)));
      const nextY = Math.max(-24, Math.min(32, dragOriginRef.current.baseY + (e.clientY - dragOriginRef.current.startY)));
      setDragChipOffset({ x: nextX, y: nextY });
    }

    // Detect drag-selection or interactive element intent under cursor
    const activeDrag =
      isDraggingRef.current ||
      (e.buttons === 1 &&
        pointerDownPosRef.current !== null &&
        Math.hypot(lx - pointerDownPosRef.current.x, ly - pointerDownPosRef.current.y) > 9);
    if (activeDrag && !isDraggingRef.current) {
      isDraggingRef.current = true;
      soundRef.current.playGrabTug();
    }

    const intent = detectCursorIntentFromElement(e.target as Element | null, activeDrag);
    brainRef.current.setCursorIntent(intent);

    if (pointerDownPosRef.current && e.pointerType === 'touch') {
      const moved = Math.hypot(lx - pointerDownPosRef.current.x, ly - pointerDownPosRef.current.y);
      if (moved > 10) {
        lastTap.current = null;
        window.clearTimeout(longPressTimerRef.current);
      }
    }
    brainRef.current.handleMove(lx, ly, performance.now());
  };

  const handlePointerLeave = () => {
    window.clearTimeout(longPressTimerRef.current);
    pointerDownPosRef.current = null;
    brainRef.current.handleMiddleUp();
    pointerInsideRef.current = false;
    isDraggingRef.current = false;
    dragOriginRef.current = null;
    setDragChipOffset({ x: 0, y: 0 });
    brainRef.current.setCursorIntent('default');
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.isPrimary === false) return;
    wake.current();
    const rect = stageRef.current?.getBoundingClientRect();
    pointerInsideRef.current = true;
    if (rect) {
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;
      brainRef.current.cursorX = lx;
      brainRef.current.cursorY = ly;
      pointerDownPosRef.current = { x: lx, y: ly };
    }

    if (e.pointerType === 'touch') {
      const now = performance.now();
      const previous = lastTap.current;
      if (previous && now - previous.time < 310 &&
          Math.hypot(e.clientX - previous.x, e.clientY - previous.y) <= 24) {
        brainRef.current.handleRightClick();
        soundRef.current.playHeadTilt();
        setActiveBehavior('head_tilt');
        lastTap.current = null;
      } else {
        lastTap.current = {time: now, x: e.clientX, y: e.clientY};
        const next = brainRef.current.handleLeftClick();
        if (next === 'tongue_lick') soundRef.current.playTongueLick();
        else soundRef.current.playPawTap();
        setActiveBehavior(next);
      }
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = window.setTimeout(() => {
        lastTap.current = null;
        brainRef.current.handleMiddleDown();
        setActiveBehavior('crouch');
      }, 360);
      return;
    }

    if (e.button === 0) {
      // Do not interrupt if clicking inside text input to focus — still give a crisp light paw tap!
      const next = brainRef.current.handleLeftClick();
      if (next === 'tongue_lick') soundRef.current.playTongueLick();
      else soundRef.current.playPawTap();
      setActiveBehavior(next);
    } else if (e.button === 1) {
      e.preventDefault();
      brainRef.current.handleMiddleDown();
      setActiveBehavior('crouch');
    } else if (e.button === 2) {
      brainRef.current.handleRightClick();
      soundRef.current.playHeadTilt();
      setActiveBehavior('head_tilt');
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    window.clearTimeout(longPressTimerRef.current);
    pointerDownPosRef.current = null;
    isDraggingRef.current = false;
    dragOriginRef.current = null;
    setDragChipOffset({ x: 0, y: 0 });
    const intent = detectCursorIntentFromElement(e.target as Element | null, false);
    brainRef.current.setCursorIntent(intent);
    if (e.pointerType === 'touch' || e.button === 1) {
      brainRef.current.handleMiddleUp();
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    wake.current();
    brainRef.current.handleScroll(e.deltaY);
    setActiveBehavior(e.deltaY < 0 ? 'climb_up' : 'climb_down');
    setScrollOffset((prev) => Math.max(0, Math.min(240, prev + Math.round(e.deltaY * 0.25))));
  };

  const handleQuickTrigger = (behavior: GeckoBehavior) => {
    const brain = brainRef.current;
    wake.current();
    if (habitat) {
      const {width, height} = stageSizeRef.current;
      brain.cursorX = width * .5 + brain.petSizePx * .39;
      brain.cursorY = height * .54 + brain.petSizePx * .05;
      brain.heading = .66;
      brain.snapToCursorHotspot();
    }
    if (behavior === 'crawl') {
      const rect = stageRef.current?.getBoundingClientRect();
      const targetX = rect ? (brain.petX > rect.width * 0.55 ? 140 : rect.width - 160) : 340;
      const targetY = rect ? (brain.petY > rect.height * 0.5 ? 160 : rect.height - 130) : 260;
      brain.cursorX = targetX;
      brain.cursorY = targetY;
      brain.triggerBehavior('crawl', 1.6);
    } else {
      brain.triggerBehavior(behavior, behavior === 'dizzy' ? 2.6 : 2.1);
    }
    setActiveBehavior(behavior);
  };

  const startDrag = (e: React.PointerEvent) => {
    wake.current();
    isDraggingRef.current = true;
    dragOriginRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      baseX: dragChipOffset.x,
      baseY: dragChipOffset.y,
    };
    brainRef.current.setCursorIntent('grab');
    soundRef.current.playGrabTug();
    setActiveBehavior('drag_tug');
  };

  const capture = () => {
    const brain = brainRef.current;
    const pose = latestPoseRef.current ?? solveGeckoPose({
      behavior: brain.behavior, totalTime: brain.totalTime, stateElapsed: brain.stateElapsed,
      heading: -0.35, moveSpeed: 0, cursorX: brain.cursorX, cursorY: brain.cursorY,
      petX: brain.petX, petY: brain.petY, blinkPhase: 0,
    });
    return capturePose({
      pose, morph: activeMorph, petName, geneSeed, behavior: brain.behavior, time: brain.totalTime,
      engine: renderMode === 'sdf' ? engineRef.current : null,
    });
  };
  return {
    stageRef, sdfMountRef, canvas2dRef, hotspotElRef, soundEnabled, setSoundEnabled,
    renderMode, setRenderMode, webglAvailable, rimStyle, setRimStyle, setCursorMode,
    cursorMode, closeupMode, setCloseupMode, activeBehavior, activeMorph, handleQuickTrigger,
    handlePointerMove, handlePointerDown, handlePointerUp, handlePointerLeave, handleWheel,
    startDrag, dragChipOffset, scrollOffset, capture, previewRef, displayMode, ready3d: displayMode === 'sdf',
  };
}
