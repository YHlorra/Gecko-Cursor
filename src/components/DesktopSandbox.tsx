import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Dice5,
  ExternalLink,
  Eye,
  EyeOff,
  Focus,
  GripHorizontal,
  ImageDown,
  Loader2,
  MousePointer2,
  Share2,
  Sparkles,
  Sticker,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { GitHubReleaseLinks } from '../data/desktopRelease';
import {
  BEHAVIOR_CATALOG,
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
import { GeckoSdfEngine, type RimStyle } from '../gecko/geckoSdfRenderer';
import { HOTSPOT_CURSOR_PARAMS } from '../gecko/geckoParams';
import {
  detectCursorIntentFromElement,
  shouldShowPrecisionHotspot,
} from '../gecko/cursorSemantics';
import { GeckoSoundEngine } from '../gecko/soundEngine';
import {
  GECKO_MORPHS,
  getMorphById,
  type GeckoMorph,
  type MorphId,
} from '../gecko/morphs';
import {
  drawSpriteSheetFrame,
  type SpriteSheetManifest,
} from '../gecko/spriteSheet';
import {
  renderAdoptionCardDataUrl,
  renderStickerDataUrl,
} from '../gecko/cardExporter';
import type { ShareModalMode } from './ShareExportModal';

export interface CustomSpriteAsset {
  image: HTMLImageElement;
  manifest: SpriteSheetManifest;
  fileName: string;
}

type RenderMode = 'sdf' | '2d';

interface DesktopSandboxProps {
  petSize: number;
  onChangeSize: (size: number) => void;
  petVisible: boolean;
  onToggleVisible: () => void;
  useSpriteSheet: boolean;
  onToggleSpriteMode: () => void;
  customSprite: CustomSpriteAsset | null;
  morphId: MorphId;
  onChangeMorph: (id: MorphId) => void;
  petName: string;
  onChangePetName: (name: string) => void;
  geneSeed: number;
  onRollBlindbox: () => void;
  obsMode?: boolean;
  githubLinks: GitHubReleaseLinks;
  onOpenDesktopDownload: () => void;
  onOpenShare: (mode: ShareModalMode, stickerUrl: string, cardUrl: string) => void;
}

const DEMO_TASKS = [
  '精准点选 01',
  '精准点选 02',
  '精准点选 03',
];

const PRIMARY_ACTIONS: Array<{ id: GeckoBehavior; label: string }> = [
  { id: 'hover_pointer', label: '抬爪锁定' },
  { id: 'typing', label: '前爪打字' },
  { id: 'drag_tug', label: '咬住拔河' },
  { id: 'tail_chase', label: '追尾转圈' },
];

const EXTRA_ACTIONS: Array<{ id: GeckoBehavior; label: string }> = [
  { id: 'paw_tap', label: '拍爪' },
  { id: 'tongue_lick', label: '吐粉舌' },
  { id: 'head_tilt', label: '歪头' },
  { id: 'crouch', label: '抖尾尖' },
  { id: 'climb_up', label: '爬壁' },
  { id: 'happy', label: '开心' },
  { id: 'dizzy', label: '晕乎' },
  { id: 'sleep', label: '卷尾睡' },
];

const OVERLAY_BEHAVIORS = new Set<GeckoBehavior>([
  'happy',
  'dizzy',
  'sleep',
  'head_tilt',
  'crouch',
  'typing',
  'drag_tug',
]);

export const DesktopSandbox: React.FC<DesktopSandboxProps> = ({
  petSize,
  onChangeSize,
  petVisible,
  onToggleVisible,
  useSpriteSheet,
  onToggleSpriteMode,
  customSprite,
  morphId,
  onChangeMorph,
  petName,
  onChangePetName,
  geneSeed,
  onRollBlindbox,
  obsMode = false,
  githubLinks,
  onOpenDesktopDownload,
  onOpenShare,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const stageSizeRef = useRef<{ width: number; height: number }>({ width: 820, height: 540 });
  const canvas2dRef = useRef<HTMLCanvasElement | null>(null);
  const canvas2dDirtyRef = useRef<boolean>(false);
  const hotspotElRef = useRef<HTMLDivElement | null>(null);
  const sdfMountRef = useRef<HTMLDivElement | null>(null);
  const brainRef = useRef<GeckoBrain>(new GeckoBrain(360, 325, 6.5));
  const rigRef = useRef<GeckoMotionRig>(new GeckoMotionRig());
  const soundRef = useRef<GeckoSoundEngine>(new GeckoSoundEngine());
  const latestPoseRef = useRef<GeckoPose | null>(null);
  const longPressTimerRef = useRef<number>(0);
  const lastTapMsRef = useRef<number>(0);
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);
  const isDraggingRef = useRef<boolean>(false);
  const pointerInsideRef = useRef<boolean>(false);

  const [renderMode, setRenderMode] = useState<RenderMode>('sdf');
  const [rimStyle, setRimStyle] = useState<RimStyle>('soft');
  const [cursorMode, setCursorMode] = useState<CursorMode>('cursor');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [closeupMode, setCloseupMode] = useState<boolean>(false);
  const [showAllActions, setShowAllActions] = useState<boolean>(false);
  const [webglAvailable, setWebglAvailable] = useState<boolean>(true);
  const [activeBehavior, setActiveBehavior] = useState<GeckoBehavior>('idle');
  const [trayOpen, setTrayOpen] = useState(false);
  const [checkedTasks, setCheckedTasks] = useState<boolean[]>([false, false, false]);
  const [clickThroughCount, setClickThroughCount] = useState(0);
  const [scrollOffset, setScrollOffset] = useState(0);
  const [memoText, setMemoText] = useState('');
  const [copiedMobileLink, setCopiedMobileLink] = useState(false);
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
    obsMode,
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
    obsMode,
  };

  // Keep Web Audio synthesizer muted/unmuted in sync with UI toggle
  useEffect(() => {
    soundRef.current.setEnabled(soundEnabled);
  }, [soundEnabled]);

  // Global keyboard shortcuts: Shift+G toggles Cursor=Gecko mode, typing drives Bongo-Cat paw taps!
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        setCursorMode((m) => (m === 'cursor' ? 'follow' : 'cursor'));
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Shift' || e.key === 'CapsLock' || e.key === 'Tab' || e.key === 'Escape') return;
      const isBackspace = e.key === 'Backspace' || e.key === 'Delete';
      brainRef.current.handleKeyPress(isBackspace, performance.now());
      soundRef.current.playKeyTap(brainRef.current.typingPawSide === 1, isBackspace);
      setActiveBehavior(brainRef.current.behavior);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Mount compact local-sprite 3D SDF WebGL2 engine once + ResizeObserver (0 layout thrashing!)
  useEffect(() => {
    const stageEl = stageRef.current;
    brainRef.current.cursorMode = propsRef.current.cursorMode;
    brainRef.current.petSizePx = propsRef.current.petSize;

    const updateCachedStageSize = () => {
      if (!stageEl) return;
      const r = stageEl.getBoundingClientRect();
      if (r.width > 40 && r.height > 40) {
        stageSizeRef.current = { width: r.width, height: r.height };
      }
    };
    updateCachedStageSize();

    if (stageEl) {
      const { width, height } = stageSizeRef.current;
      const cx = width * 0.5;
      const cy = height * (width < 520 ? 0.56 : 0.66);
      brainRef.current.cursorX = cx + 42;
      brainRef.current.cursorY = cy + 6;
      brainRef.current.snapToCursorHotspot();
    }

    let resizeObserver: ResizeObserver | null = null;
    if (stageEl && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        const { width, height } = entry.contentRect;
        if (width > 40 && height > 40) {
          stageSizeRef.current = { width, height };
        }
      });
      resizeObserver.observe(stageEl);
    }

    const mountEl = sdfMountRef.current;
    let engine: GeckoSdfEngine | null = null;
    if (mountEl) {
      try {
        engine = new GeckoSdfEngine(mountEl, { preserveDrawingBuffer: false, fixedCanvas: false });
      } catch {
        engine = null;
        setWebglAvailable(false);
        setRenderMode('2d');
      }
    }

    let disposed = false;
    let rafId = 0;
    let timerId = 0;
    let pendingAfterDraw: { cancel: () => void } | null = null;
    let lastTickMs = performance.now();
    let lastRenderMs = 0;
    let lastReportedBehavior: GeckoBehavior = 'idle';

    const scheduleNext = (useSoftwareAfterDraw: boolean, minDelayMs: number) => {
      if (disposed) return;
      if (useSoftwareAfterDraw && engine) {
        pendingAfterDraw = engine.scheduleAfterDraw(step, minDelayMs);
      } else if (minDelayMs >= 80 && !engine) {
        timerId = window.setTimeout(() => {
          rafId = window.requestAnimationFrame(step);
        }, minDelayMs);
      } else {
        rafId = window.requestAnimationFrame(step);
      }
    };

    const step = () => {
      if (disposed) return;

      const nowMs = performance.now();
      const {
        petSize: size,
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

      brain.cursorMode = cMode;
      brain.petSizePx = size;

      const targetFps = getTargetFps(brain.behavior, !visible);
      if (targetFps === 0) {
        if (canvas2dDirtyRef.current) {
          const ctx2d = canvas2d.getContext('2d');
          if (ctx2d) ctx2d.clearRect(0, 0, canvas2d.width, canvas2d.height);
          canvas2dDirtyRef.current = false;
        }
        if (engine) engine.clear();
        if (hotspotElRef.current) hotspotElRef.current.style.opacity = '0';
        timerId = window.setTimeout(step, 160);
        return;
      }

      const minFrameMs = 1000 / targetFps;
      const wantSdf = mode === 'sdf' && !(spriteOn && sprite) && engine !== null;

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

      const { width: stageW, height: stageH } = stageSizeRef.current;
      brain.update(dtSec, {
        width: stageW,
        height: Math.max(200, stageH - (isObs ? 0 : 44)),
        pad: Math.max(48, size * 0.45),
      });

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
        scheduleNext(engine.isSoftwareGl, engine.isSoftwareGl ? Math.max(45, minFrameMs) : 0);
      } else {
        if (engine) engine.clear();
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
            );
          }
          ctx2d.restore();
          canvas2dDirtyRef.current = true;
        }

        stage.dataset.frameMs = (performance.now() - frameStartMs).toFixed(2);
        scheduleNext(false, 0);
      }
    };

    rafId = window.requestAnimationFrame(step);

    return () => {
      disposed = true;
      resizeObserver?.disconnect();
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      window.clearTimeout(longPressTimerRef.current);
      pendingAfterDraw?.cancel();
      engine?.dispose();
      soundRef.current.dispose();
    };
  }, []);

  // Unified Pointer Events: desktop mouse + Xiaohongshu mobile touch gestures + semantic cursor detection
  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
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
        window.clearTimeout(longPressTimerRef.current);
      }
    }
    brainRef.current.handleMove(lx, ly, performance.now());
  };

  const handlePointerLeave = () => {
    pointerInsideRef.current = false;
    isDraggingRef.current = false;
    dragOriginRef.current = null;
    setDragChipOffset({ x: 0, y: 0 });
    brainRef.current.setCursorIntent('default');
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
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
      if (now - lastTapMsRef.current < 310) {
        brainRef.current.handleRightClick();
        soundRef.current.playHeadTilt();
        setActiveBehavior('head_tilt');
        lastTapMsRef.current = 0;
      } else {
        lastTapMsRef.current = now;
        const next = brainRef.current.handleLeftClick();
        if (next === 'tongue_lick') soundRef.current.playTongueLick();
        else soundRef.current.playPawTap();
        setActiveBehavior(next);
      }
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = window.setTimeout(() => {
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
    brainRef.current.handleScroll(e.deltaY);
    setActiveBehavior(e.deltaY < 0 ? 'climb_up' : 'climb_down');
    setScrollOffset((prev) => Math.max(0, Math.min(240, prev + Math.round(e.deltaY * 0.25))));
  };

  const handleQuickTrigger = (behavior: GeckoBehavior) => {
    const brain = brainRef.current;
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

  const handleOpenExport = (mode: ShareModalMode) => {
    const brain = brainRef.current;
    const pose =
      latestPoseRef.current ??
      solveGeckoPose({
        behavior: brain.behavior,
        totalTime: brain.totalTime,
        stateElapsed: brain.stateElapsed,
        heading: -0.35,
        moveSpeed: 0,
        cursorX: brain.cursorX,
        cursorY: brain.cursorY,
        petX: brain.petX,
        petY: brain.petY,
        blinkPhase: 0,
      });

    const stickerUrl = renderStickerDataUrl({
      pose,
      behavior: brain.behavior,
      morph: activeMorph,
      time: brain.totalTime,
    });
    const cardUrl = renderAdoptionCardDataUrl({
      petName,
      morph: activeMorph,
      geneSeed,
      behavior: brain.behavior,
      pose,
      time: brain.totalTime,
    });
    onOpenShare(mode, stickerUrl, cardUrl);
  };

  const toggleTask = (idx: number) => {
    setCheckedTasks((prev) => prev.map((v, i) => (i === idx ? !v : v)));
    setClickThroughCount((c) => c + 1);
  };

  const currentFps = getTargetFps(activeBehavior, !petVisible);
  const meta = BEHAVIOR_CATALOG[activeBehavior];
  const isShowingSprite = useSpriteSheet && customSprite !== null;
  const effectiveRenderMode = isShowingSprite ? 'sprite' : renderMode;

  // Hide native system arrow when Cursor = Gecko mode is active and pet is visible!
  const hideNativeCursor = cursorMode === 'cursor' && petVisible && !closeupMode;

  // OBS / Screen-recording pure transparent full-viewport mode (?mode=obs)
  if (obsMode) {
    return (
      <div
        ref={stageRef}
        data-testid="obs-overlay-stage"
        data-gecko-behavior={activeBehavior}
        data-gecko-morph={activeMorph.id}
        data-cursor-mode={cursorMode}
        onPointerMove={handlePointerMove}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
        className={`fixed inset-0 w-screen h-screen overflow-hidden select-none touch-none bg-transparent ${
          hideNativeCursor ? 'cursor-none [&_*]:cursor-none' : ''
        }`}
      >
        <div ref={sdfMountRef} className="absolute inset-0 w-full h-full pointer-events-none" />
        <canvas
          ref={canvas2dRef}
          data-testid="gecko-canvas"
          className="absolute inset-0 w-full h-full pointer-events-none"
        />
      </div>
    );
  }

  return (
    <section className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-6 items-stretch">
      {/* Left: Interactive Desktop Playground */}
      <div className="flex flex-col bg-white border border-[#E5E0D8] rounded-2xl overflow-hidden">
        {/* Stage Header Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 px-4 sm:px-5 py-2.5 border-b border-[#EDE9E2] bg-[#FAF9F6]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="sm:hidden text-xs font-semibold text-[#1C1917] whitespace-nowrap">
              {activeMorph.name}
            </span>

            {!isShowingSprite && (
              <div
                role="group"
                aria-label="渲染模式切换"
                className="hidden sm:inline-flex items-center p-0.5 bg-[#ECE8E0] rounded-lg shrink-0"
              >
                <button
                  type="button"
                  disabled={!webglAvailable}
                  onClick={() => setRenderMode('sdf')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    renderMode === 'sdf'
                      ? 'bg-white text-[#1C1917] shadow-xs'
                      : 'text-[#57534E] hover:text-[#1C1917] disabled:opacity-40'
                  }`}
                >
                  3D
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRenderMode('2d');
                    setCloseupMode(false);
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    renderMode === '2d'
                      ? 'bg-white text-[#1C1917] shadow-xs'
                      : 'text-[#57534E] hover:text-[#1C1917]'
                  }`}
                >
                  2D
                </button>
              </div>
            )}

            {!isShowingSprite && renderMode === 'sdf' && (
              <div
                role="group"
                aria-label="描边样式切换"
                className="hidden md:inline-flex items-center p-0.5 bg-[#ECE8E0] rounded-lg shrink-0"
              >
                {(
                  [
                    { id: 'none', label: '无边' },
                    { id: 'soft', label: '柔边' },
                    { id: 'sticker', label: '贴纸边' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={rimStyle === opt.id}
                    onClick={() => setRimStyle(opt.id)}
                    className={`px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      rimStyle === opt.id
                        ? 'bg-white text-[#1C1917] shadow-xs'
                        : 'text-[#57534E] hover:text-[#1C1917]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              aria-pressed={cursorMode === 'cursor'}
              onClick={() => setCursorMode((m) => (m === 'cursor' ? 'follow' : 'cursor'))}
              title="Ctrl+Shift+G"
              className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                cursorMode === 'cursor'
                  ? 'bg-[#FFF3E6] border-[#E8853A] text-[#9A3412]'
                  : 'bg-white border-[#DED8CE] text-[#57534E] hover:text-[#1C1917]'
              }`}
            >
              <MousePointer2 className="w-3 h-3" />
              <span>{cursorMode === 'cursor' ? '守宫光标' : '伴随'}</span>
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-[#78716C] shrink-0">
            <span data-testid="gecko-state-label" className="font-sans font-medium text-[#C9520B]">
              {petVisible ? meta.label : '已隐藏'}
            </span>
            <span aria-hidden="true">·</span>
            <span data-testid="gecko-fps-label">{currentFps} Hz</span>
          </div>
        </div>

        {/* Simulated Desktop Surface: glare-free matte warm linen mat (zero dot-grid pattern glare!) */}
        <div
          ref={stageRef}
          data-testid="desktop-stage"
          data-gecko-behavior={activeBehavior}
          data-gecko-visible={String(petVisible)}
          data-gecko-morph={activeMorph.id}
          data-cursor-mode={cursorMode}
          data-render-mode={effectiveRenderMode}
          data-rim-style={rimStyle}
          onPointerMove={handlePointerMove}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={handlePointerLeave}
          onWheel={handleWheel}
          onContextMenu={(e) => e.preventDefault()}
          className={`relative flex-1 min-h-[360px] sm:min-h-[530px] select-none touch-none overflow-hidden bg-gradient-to-b from-[#F2EFE9] to-[#EAE5DC] ${
            hideNativeCursor ? 'cursor-none [&_*]:cursor-none' : ''
          }`}
        >
          {/* Minimal Self-Evident Interactive Targets */}
          <div
            className={`relative z-10 hidden sm:grid grid-cols-1 md:grid-cols-2 gap-3.5 p-4 max-w-2xl transition-opacity duration-200 ${
              closeupMode && renderMode === 'sdf' ? 'opacity-15 pointer-events-none' : 'opacity-100'
            }`}
          >
            {/* Card 1: Direct Click Targets */}
            <div className="bg-[#FCFBF8]/90 border border-[#E7E2D9] rounded-xl p-3.5">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-[#292524]">点击</span>
                <span className="text-[11px] font-mono tabular-nums text-[#78716C]">
                  {clickThroughCount}
                </span>
              </div>
              <ul className="space-y-1">
                {DEMO_TASKS.map((task, idx) => (
                  <li key={task}>
                    <button
                      type="button"
                      onClick={() => toggleTask(idx)}
                      className="w-full flex items-center gap-2 text-left text-xs text-[#44403C] hover:text-[#1C1917] transition-colors py-1"
                    >
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                          checkedTasks[idx]
                            ? 'bg-[#E06414] border-[#E06414] text-white'
                            : 'border-[#CFC8BC] bg-white'
                        }`}
                      >
                        {checkedTasks[idx] && <Check className="w-3 h-3" strokeWidth={2.5} />}
                      </span>
                      <span className={checkedTasks[idx] ? 'line-through text-[#A8A29E]' : ''}>
                        {task}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            {/* Card 2: Type / Drag / Hover Targets */}
            <div className="bg-[#FCFBF8]/90 border border-[#E7E2D9] rounded-xl p-3.5 flex flex-col justify-between gap-2.5">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-[#292524]">交互</span>
                  <span className="text-[11px] font-mono tabular-nums text-[#78716C]">
                    Y {scrollOffset}
                  </span>
                </div>

                <label htmlFor="sandbox-typing-input" className="sr-only">
                  打字测试
                </label>
                <input
                  id="sandbox-typing-input"
                  type="text"
                  value={memoText}
                  onChange={(e) => setMemoText(e.target.value)}
                  onPointerDown={(e) => e.stopPropagation()}
                  placeholder="打字试试..."
                  className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#E5E0D6] bg-white text-[#1C1917] placeholder:text-[#A8A29E] focus:outline-none focus:border-[#E06414]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="button"
                  tabIndex={0}
                  data-testid="drag-tug-chip"
                  data-cursor-intent="pointer"
                  onPointerDown={(e) => {
                    e.stopPropagation();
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
                  }}
                  style={{
                    transform: `translate3d(${dragChipOffset.x}px, ${dragChipOffset.y}px, 0)`,
                  }}
                  className={`relative z-20 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#FFF3E6] border border-[#F0C8A0] text-[#9A3412] select-none hover:shadow-xs ${
                    dragChipOffset.x === 0 && dragChipOffset.y === 0
                      ? 'transition-transform duration-300 ease-out'
                      : 'shadow-md'
                  }`}
                >
                  <GripHorizontal className="w-3.5 h-3.5 shrink-0" />
                  <span>拖我拔河</span>
                </div>

                <div
                  data-testid="wait-tail-chase-badge"
                  data-cursor-intent="wait"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#F5F2EB] border border-[#E2DCD2] text-[#57534E]"
                >
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C9520B]" />
                  <span>悬停追尾</span>
                </div>
              </div>
            </div>
          </div>

          {/* Mobile compact gesture cues */}
          <div className="sm:hidden relative z-10 px-4 pt-3 pointer-events-none">
            <p className="text-xs text-[#78716C]">划屏 · 轻点 · 双击 · 长按</p>
          </div>

          {/* Dedicated compact local-sprite 3D SDF WebGL2 mount container */}
          <div
            ref={sdfMountRef}
            className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-hidden"
          />

          {/* On-demand Expression Overlay & 2D Fallback Canvas */}
          <canvas
            ref={canvas2dRef}
            data-testid="gecko-canvas"
            className="absolute inset-0 w-full h-full pointer-events-none z-20"
          />

          {/* Parameterized delicate 3px precision pinpoint dot (HOTSPOT_CURSOR_PARAMS) */}
          <div
            ref={hotspotElRef}
            data-testid="precision-hotspot-dot"
            aria-hidden="true"
            data-mode="dot"
            style={{
              opacity: 0,
              width: `${HOTSPOT_CURSOR_PARAMS.dotSizePx}px`,
              height: `${HOTSPOT_CURSOR_PARAMS.dotSizePx}px`,
              backgroundColor: HOTSPOT_CURSOR_PARAMS.colorHex,
              boxShadow: `0 0 0 ${HOTSPOT_CURSOR_PARAMS.haloWidthPx}px ${HOTSPOT_CURSOR_PARAMS.haloHex}`,
              willChange: 'transform',
            }}
            className="pointer-events-none absolute top-0 left-0 z-30 rounded-full"
          />

          {/* Minimal Bottom Control Bar */}
          <div className="absolute bottom-0 inset-x-0 z-30 h-11 px-3 sm:px-4 bg-[#FAF9F6] border-t border-[#E5E0D8] flex items-center justify-between gap-2 sm:gap-3">
            <div className="hidden sm:block text-xs font-mono text-[#78716C] truncate">
              {petVisible ? 'Ctrl+Shift+G 切换箭头' : '已隐藏 · 0 Hz'}
            </div>
            <div className="sm:hidden text-xs text-[#78716C] truncate">
              滑动互动 · 轻点吐舌
            </div>

            <div className="relative flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                aria-pressed={soundEnabled}
                aria-label={soundEnabled ? '静音' : '开启声效'}
                onClick={(e) => {
                  e.stopPropagation();
                  setSoundEnabled((v) => !v);
                }}
                onPointerDown={(e) => e.stopPropagation()}
                className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                  soundEnabled
                    ? 'bg-white border-[#DED8CE] text-[#44403C] hover:border-[#C9520B]'
                    : 'bg-[#F5F2EB] border-[#E2DCD2] text-[#A8A29E] hover:text-[#57534E]'
                }`}
              >
                {soundEnabled ? (
                  <Volume2 className="w-3.5 h-3.5 text-[#C9520B]" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">{soundEnabled ? '声效' : '静音'}</span>
              </button>

              {renderMode === 'sdf' && !isShowingSprite && (
                <button
                  type="button"
                  aria-pressed={closeupMode}
                  onClick={(e) => {
                    e.stopPropagation();
                    setCloseupMode((v) => !v);
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                    closeupMode
                      ? 'bg-[#FFF3E6] border-[#E8853A] text-[#9A3412]'
                      : 'bg-white border-[#DED8CE] text-[#44403C] hover:border-[#C9520B]'
                  }`}
                >
                  <Focus className="w-3.5 h-3.5" />
                  <span>{closeupMode ? '返回' : '特写'}</span>
                </button>
              )}

              <button
                type="button"
                aria-expanded={trayOpen}
                aria-label="打开托盘菜单"
                onClick={(e) => {
                  e.stopPropagation();
                  setTrayOpen((v) => !v);
                }}
                onPointerDown={(e) => e.stopPropagation()}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#1C1917] bg-white border border-[#DED8CE] hover:border-[#C9520B] transition-colors whitespace-nowrap shrink-0"
              >
                <span
                  aria-hidden="true"
                  className="inline-block w-3.5 h-3.5 rounded-full border border-black/10"
                  style={{
                    background: `linear-gradient(135deg, ${activeMorph.swatchHex}, ${activeMorph.tailHex})`,
                  }}
                />
                <span>托盘</span>
                <ChevronUp
                  className={`w-3.5 h-3.5 text-[#78716C] transition-transform ${
                    trayOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {trayOpen && (
                <div
                  role="menu"
                  aria-label="托盘菜单"
                  onPointerDown={(e) => e.stopPropagation()}
                  className="absolute right-0 bottom-12 w-56 bg-white border border-[#E2DCD2] rounded-xl shadow-lg py-1.5 z-40"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setCursorMode((m) => (m === 'cursor' ? 'follow' : 'cursor'));
                      setTrayOpen(false);
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#1C1917] hover:bg-[#FAF6F0] flex items-center justify-between"
                  >
                    <span>{cursorMode === 'cursor' ? '切换为伴随模式' : '启用守宫光标'}</span>
                    <MousePointer2 className="w-3.5 h-3.5 text-[#C9520B]" />
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onToggleVisible();
                      setTrayOpen(false);
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#1C1917] hover:bg-[#FAF6F0] flex items-center justify-between"
                  >
                    <span>{petVisible ? '隐藏守宫' : '显示守宫'}</span>
                    {petVisible ? (
                      <EyeOff className="w-3.5 h-3.5 text-[#78716C]" />
                    ) : (
                      <Eye className="w-3.5 h-3.5 text-[#C9520B]" />
                    )}
                  </button>

                  <div className="my-1 border-t border-[#F1EDE6]" />

                  <div className="px-3.5 py-1 text-[11px] text-[#78716C]">尺寸</div>
                  <div className="px-2.5 pb-1 grid grid-cols-3 gap-1">
                    {[
                      { label: '96', val: 96 },
                      { label: '128', val: 128 },
                      { label: '168', val: 168 },
                    ].map((opt) => (
                      <button
                        key={opt.val}
                        type="button"
                        role="menuitem"
                        onClick={() => onChangeSize(opt.val)}
                        className={`py-1.5 text-xs rounded-md font-mono font-medium transition-colors whitespace-nowrap ${
                          petSize === opt.val
                            ? 'bg-[#FFF0E0] text-[#C9520B]'
                            : 'text-[#57534E] hover:bg-[#F5F2EB]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {renderMode === 'sdf' && !isShowingSprite && (
                    <>
                      <div className="px-3.5 py-1 text-[11px] text-[#78716C]">描边</div>
                      <div className="px-2.5 pb-1 grid grid-cols-3 gap-1">
                        {(
                          [
                            { id: 'none', label: '无边' },
                            { id: 'soft', label: '柔边' },
                            { id: 'sticker', label: '贴纸边' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            role="menuitem"
                            onClick={() => setRimStyle(opt.id)}
                            className={`py-1.5 text-xs rounded-md font-medium transition-colors whitespace-nowrap ${
                              rimStyle === opt.id
                                ? 'bg-[#FFF0E0] text-[#C9520B]'
                                : 'text-[#57534E] hover:bg-[#F5F2EB]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </>
                  )}

                  <div className="my-1 border-t border-[#F1EDE6]" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onToggleSpriteMode();
                      setTrayOpen(false);
                    }}
                    disabled={!customSprite}
                    className="w-full px-3.5 py-2 text-left text-xs text-[#1C1917] hover:bg-[#FAF6F0] disabled:text-[#A8A29E] disabled:hover:bg-transparent flex items-center justify-between"
                  >
                    <span>
                      {customSprite
                        ? useSpriteSheet
                          ? '切换回默认外观'
                          : '使用自定义精灵图'
                        : '无自定义精灵图'}
                    </span>
                    <Sparkles className="w-3.5 h-3.5 text-[#78716C]" />
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      handleQuickTrigger(activeBehavior === 'sleep' ? 'idle' : 'sleep');
                      setTrayOpen(false);
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs text-[#1C1917] hover:bg-[#FAF6F0]"
                  >
                    {activeBehavior === 'sleep' ? '唤醒' : '哄睡'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Xiaohongshu Minimal Strip: Morph Swatches + GitHub PC Jump Card */}
      <div className="sm:hidden space-y-3">
        <div
          role="radiogroup"
          aria-label="切换守宫品系"
          className="flex items-center gap-1.5 overflow-x-auto pb-1"
        >
          {GECKO_MORPHS.map((m) => {
            const selected = m.id === morphId;
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onChangeMorph(m.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  selected
                    ? 'bg-[#FFF3E6] border-[#E8853A] text-[#9A3412]'
                    : 'bg-white border-[#E5E0D8] text-[#44403C]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="w-3 h-3 rounded-full border border-black/10"
                  style={{
                    background: `linear-gradient(135deg, ${m.swatchHex} 52%, ${m.tailHex} 52%)`,
                  }}
                />
                <span>{m.name}</span>
              </button>
            );
          })}
        </div>

        <div className="bg-white border border-[#E5E0D8] rounded-2xl p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-[#1C1917]">电脑桌面版</div>
            <div className="text-xs text-[#78716C] truncate">Windows / macOS · 双击替换鼠标</div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              aria-label="复制 GitHub 链接发给电脑"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(githubLinks.releasesUrl);
                  setCopiedMobileLink(true);
                  window.setTimeout(() => setCopiedMobileLink(false), 1800);
                } catch {
                  onOpenDesktopDownload();
                }
              }}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-medium text-[#1C1917] bg-[#FAF9F6] border border-[#DDD7CD] whitespace-nowrap"
            >
              {copiedMobileLink ? (
                <Check className="w-3.5 h-3.5 text-[#16A34A]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#78716C]" />
              )}
              <span>{copiedMobileLink ? '已复制' : '复制'}</span>
            </button>
            <a
              href={githubLinks.releasesUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl text-xs font-semibold text-white bg-[#E06414] hover:bg-[#C9520B] whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>GitHub</span>
            </a>
          </div>
        </div>
      </div>

      {/* Desktop Right: Morph Swatches + Quick Export + Action Chips */}
      <aside className="hidden sm:flex bg-white border border-[#E5E0D8] rounded-2xl p-4 flex-col justify-between gap-4">
        {/* 1. 8 Morph Swatches + Blindbox */}
        <div>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#1C1917]">品系</h2>
            <button
              type="button"
              onClick={onRollBlindbox}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold text-[#9A3412] bg-[#FFF3E6] border border-[#F2CBA6] hover:bg-[#FFE8D1] transition-colors whitespace-nowrap shrink-0"
            >
              <Dice5 className="w-3.5 h-3.5" />
              <span>盲盒</span>
            </button>
          </div>

          <div className="mt-2.5 flex items-center gap-2">
            <label htmlFor="gecko-nickname-input" className="sr-only">
              守宫昵称
            </label>
            <input
              id="gecko-nickname-input"
              type="text"
              maxLength={12}
              value={petName}
              onChange={(e) => onChangePetName(e.target.value)}
              placeholder="昵称"
              className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg border border-[#E5E0D8] bg-[#FAF9F6] text-[#1C1917] focus:outline-none focus:border-[#E06414]"
            />
            <span className="text-[11px] text-[#78716C] font-mono tabular-nums shrink-0">
              #{String(geneSeed).padStart(4, '0')}
            </span>
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="选择守宫品系">
            {GECKO_MORPHS.map((m) => {
              const selected = m.id === morphId;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onChangeMorph(m.id)}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left transition-colors ${
                    selected
                      ? 'bg-[#FFF3E6] border-[#E8853A] text-[#9A3412]'
                      : 'bg-[#FAF9F6] border-[#EAE5DC] text-[#1C1917] hover:border-[#D6CFC2] hover:bg-white'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/10"
                    style={{
                      background: `linear-gradient(135deg, ${m.swatchHex} 52%, ${m.tailHex} 52%)`,
                    }}
                  />
                  <span className="text-xs font-medium truncate">{m.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. One-click Exports */}
        <div className="pt-3.5 border-t border-[#EDE9E2] space-y-1.5">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => handleOpenExport('sticker')}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-semibold text-white bg-[#E06414] hover:bg-[#C9520B] transition-colors whitespace-nowrap"
            >
              <Sticker className="w-3.5 h-3.5" />
              <span>透明贴纸</span>
            </button>
            <button
              type="button"
              onClick={() => handleOpenExport('card')}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-semibold text-[#1C1917] bg-[#FAF9F6] border border-[#DDD7CD] hover:border-[#C9520B] transition-colors whitespace-nowrap"
            >
              <ImageDown className="w-3.5 h-3.5" />
              <span>领养证</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => handleOpenExport('embed')}
            className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium text-[#57534E] bg-white border border-[#E5E0D8] hover:text-[#1C1917] hover:border-[#C9520B] transition-colors whitespace-nowrap"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>分享 / OBS</span>
          </button>
        </div>

        {/* 3. Action Triggers */}
        <div className="pt-3.5 border-t border-[#EDE9E2]">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-sm font-semibold text-[#1C1917]">动作</h2>
            <button
              type="button"
              aria-expanded={showAllActions}
              onClick={() => setShowAllActions((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#78716C] hover:text-[#C9520B] transition-colors"
            >
              <span>{showAllActions ? '收起' : '更多'}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${showAllActions ? 'rotate-180' : ''}`}
              />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {PRIMARY_ACTIONS.map((item) => {
              const isActive = activeBehavior === item.id && petVisible;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleQuickTrigger(item.id)}
                  className={`px-3 py-2 rounded-xl border text-center text-xs font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#FFF3E6] border-[#E8853A] text-[#9A3412]'
                      : 'bg-[#FAF9F6] border-[#EAE5DC] text-[#1C1917] hover:border-[#D6CFC2] hover:bg-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {showAllActions && (
            <div className="mt-2 grid grid-cols-4 gap-1.5 pt-2 border-t border-[#F1EDE6]">
              {EXTRA_ACTIONS.map((item) => {
                const isActive = activeBehavior === item.id && petVisible;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleQuickTrigger(item.id)}
                    className={`px-1.5 py-1.5 rounded-lg border text-center text-[11px] font-medium transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[#FFF3E6] border-[#E8853A] text-[#9A3412]'
                        : 'bg-[#FAF9F6] border-[#EAE5DC] text-[#1C1917] hover:border-[#D6CFC2] hover:bg-white'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </section>
  );
};
