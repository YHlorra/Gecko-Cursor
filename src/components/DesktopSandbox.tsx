import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Dice5,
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
} from '../ui/icons';
import { BEHAVIOR_CATALOG, getTargetFps, type GeckoBehavior } from '../gecko/stateMachine';
import { GECKO_MORPHS, type MorphId } from '../gecko/morphs';
import { HOTSPOT_CURSOR_PARAMS } from '../gecko/geckoParams';
import type { Capture } from '../gecko/cardExporter';
import { useGeckoStage, type CustomSpriteAsset } from './useGeckoStage';
export type { CustomSpriteAsset } from './useGeckoStage';
import type { ShareModalMode } from './ShareExportModal';
import { BrandMark } from './Brand';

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
  paused?: boolean;
  onOpenShare: (mode: ShareModalMode, capture: Capture) => void;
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
  paused,
  onOpenShare,
}) => {
  const [showAllActions, setShowAllActions] = useState<boolean>(false);
  const [trayOpen, setTrayOpen] = useState(false);
  const [checkedTasks, setCheckedTasks] = useState<boolean[]>([false, false, false]);
  const [clickThroughCount, setClickThroughCount] = useState(0);
  const [memoText, setMemoText] = useState('');
  const {
    stageRef, sdfMountRef, canvas2dRef, hotspotElRef, soundEnabled, setSoundEnabled,
    renderMode, setRenderMode, webglAvailable, rimStyle, setRimStyle, setCursorMode,
    cursorMode, closeupMode, setCloseupMode, activeBehavior, activeMorph, handleQuickTrigger,
    handlePointerMove, handlePointerDown, handlePointerUp, handlePointerLeave, handleWheel,
    startDrag, dragChipOffset, scrollOffset, capture, ready3d
  } = useGeckoStage({ petSize, petVisible, useSpriteSheet, customSprite,
    morphId, petName, geneSeed, obsMode, paused });
  const handleOpenExport = (mode: ShareModalMode) => onOpenShare(mode, capture());

  const toggleTask = (idx: number) => {
    setCheckedTasks((prev) => prev.map((v, i) => (i === idx ? !v : v)));
    setClickThroughCount((c) => c + 1);
  };

  const currentFps = getTargetFps(activeBehavior, !petVisible);
  const meta = BEHAVIOR_CATALOG[activeBehavior];
  const isShowingSprite = useSpriteSheet && customSprite !== null;
  const effectiveRenderMode = isShowingSprite ? 'sprite' : renderMode === 'sdf' && ready3d ? 'sdf' : '2d';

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
        onPointerCancel={handlePointerLeave}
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
          onPointerCancel={handlePointerLeave}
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
                    startDrag(e);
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
                <BrandMark size={16}/>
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

      {/* Desktop Right: Morph Swatches + Quick Export + Action Chips */}
      <aside className="flex bg-white border border-[#E5E0D8] rounded-2xl p-4 flex-col justify-between gap-4">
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
