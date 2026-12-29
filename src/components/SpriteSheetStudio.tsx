import { GeckoSdfEngine } from '../gecko/geckoSdfRenderer';
import React, { useEffect, useRef, useState } from 'react';
import { Download, Upload, RotateCcw } from '../ui/icons';
import {
  DEFAULT_SPRITE_MANIFEST,
  renderProceduralSpriteSheet,
  SPRITE_ROW_ORDER,
  type SpriteSheetManifest,
} from '../gecko/spriteSheet';
import { getMorphById, type MorphId } from '../gecko/morphs';
import { BEHAVIOR_CATALOG } from '../gecko/stateMachine';
import type { CustomSpriteAsset } from './DesktopSandbox';

interface SpriteSheetStudioProps {
  customSprite: CustomSpriteAsset | null;
  onLoadCustomSprite: (asset: CustomSpriteAsset | null) => void;
  onJumpToSandbox: () => void;
  morphId: MorphId;
  geneSeed: number;
}

export const SpriteSheetStudio: React.FC<SpriteSheetStudioProps> = ({
  customSprite,
  onLoadCustomSprite,
  onJumpToSandbox,
  morphId,
  geneSeed,
}) => {
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showGrid, setShowGrid] = useState(true);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const morph = getMorphById(morphId);

  const [status, setStatus] = useState<'loading'|'ready'|'unavailable'>('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    setStatus('loading');
    let disposed = false;
    let engine: GeckoSdfEngine | undefined;
    const release = () => { engine?.dispose(); engine = undefined; };
    const fail = () => {
      if (disposed) return;
      setStatus('unavailable');
      release();
    };
    try {
      engine = new GeckoSdfEngine(document.createElement('div'), state => {
        if (disposed) return;
        if (state !== 'ready' || !engine) { queueMicrotask(fail); return; }
        void renderProceduralSpriteSheet(canvas, engine, morph, geneSeed, () => disposed || !engine)
          .then(() => {
            if (!disposed && engine) setStatus('ready');
          }, fail).finally(release);
      });
    } catch { fail(); }
    return () => { disposed = true; release(); };
  }, [morph, geneSeed, attempt]);

  const handleExportPng = () => {
    const offscreen = previewCanvasRef.current;
    if (!offscreen || status !== 'ready') return;
    const link = document.createElement('a');
    link.download = `gecko_sheet_${morph.id}.png`;
    link.href = offscreen.toDataURL('image/png');
    link.click();
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(DEFAULT_SPRITE_MANIFEST, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = 'gecko_sheet.json';
    link.href = url;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleUploadPng = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 16 * 1024 * 1024 || file.type !== 'image/png') {
      setUploadNotice('请选择不超过 16 MB 的 PNG 精灵图。');
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setUploadNotice('读取图片失败，请重新选择。');
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => setUploadNotice('图片无法解码，请确认文件是有效的 PNG。');
      img.onload = () => {
        if (img.naturalWidth % 6 || img.naturalHeight % 11 ||
            img.naturalWidth < 192 || img.naturalHeight < 352 ||
            img.naturalWidth * img.naturalHeight > 16 * 1024 * 1024) {
          setUploadNotice('精灵图需要 6 列、11 行，每帧至少 32 × 32 像素，总面积最多 16 Mpx。');
          return;
        }
        const fw = Math.max(32, Math.floor(img.naturalWidth / 6));
        const fh = Math.max(32, Math.floor(img.naturalHeight / 11));
        const manifest: SpriteSheetManifest = {
          ...DEFAULT_SPRITE_MANIFEST,
          frame_width: fw,
          frame_height: fh,
        };
        onLoadCustomSprite({ image: img, manifest, fileName: file.name });
        setUploadNotice(`已载入「${file.name}」（单帧推断 ${fw}×${fh} px），可直接前往交互试玩预览效果。`);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  return (
    <section className="space-y-6">
      <div className="bg-white border border-[#E5E0D8] rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#EDE9E2]">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-semibold text-[#1C1917]">精灵图模板 · {morph.name}</h2>
            <code className="font-mono text-xs text-[#57534E] bg-[#F5F2EB] px-2 py-0.5 rounded-md">
              sprites/gecko_sheet.png
            </code>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 min-w-0 max-w-full">
            <button
              type="button"
              onClick={handleExportPng}
              disabled={status !== 'ready'}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#E06414] hover:bg-[#C9520B] transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              导出模板 PNG
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium text-[#1C1917] bg-[#FAF9F6] border border-[#DDD7CD] hover:border-[#BEB6A8] transition-colors whitespace-nowrap shrink-0"
            >
              导出 JSON 清单
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium text-[#1C1917] bg-white border border-[#DDD7CD] hover:border-[#C9520B] transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              上传自定义 PNG 预览
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png"
              onChange={handleUploadPng}
              className="hidden"
            />
          </div>
        </div>

        {uploadNotice && (
          <div className="mt-4 px-4 py-3 rounded-xl bg-[#FFF6EC] border border-[#F3D2B2] flex flex-wrap items-center justify-between gap-3 text-xs text-[#9A3412]">
            <span>{uploadNotice}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onJumpToSandbox}
                className="font-semibold underline underline-offset-2 hover:text-[#7C2D12]"
              >
                去试玩区查看
              </button>
              <button
                type="button"
                onClick={() => {
                  onLoadCustomSprite(null);
                  setUploadNotice(null);
                }}
                className="inline-flex items-center gap-1 text-[#78716C] hover:text-[#1C1917]"
              >
                <RotateCcw className="w-3 h-3" />
                恢复默认
              </button>
            </div>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-4 text-xs text-[#57534E]">
          <div className="flex items-center gap-2 font-mono tabular-nums">
            <span>规格 768 × 1408 px</span>
            <span aria-hidden="true">·</span>
            <span>单帧 128 × 128 px</span>
            <span aria-hidden="true">·</span>
            <span>11 组动作序列</span>
          </div>
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showGrid}
              onChange={(e) => setShowGrid(e.target.checked)}
              className="accent-[#E06414]"
            />
            <span>显示单帧参考网格（导出 PNG 时自动去除）</span>
          </label>
        </div>

        {status === 'loading' && <p role="status" className="mt-4 text-sm">正在用 3D 模型生成动作帧…</p>}
        {status === 'unavailable' && <button className="secondary mt-4" onClick={() => setAttempt(n => n + 1)}>3D 暂不可用 · 点此重试</button>}
        <div hidden={status !== 'ready'} className="mt-5 rounded-xl border border-[#E5E0D8] bg-[#FAF8F4] p-4 sm:p-5 overflow-x-auto">
          <div className="min-w-[640px] max-w-[820px] mx-auto grid grid-cols-[170px_1fr] gap-4 items-stretch">
            <div className="grid grid-rows-11">
              {SPRITE_ROW_ORDER.map((key, idx) => {
                const spec = DEFAULT_SPRITE_MANIFEST.animations[key];
                return (
                  <div
                    key={key}
                    className="flex items-center justify-between pr-3 text-xs text-[#44403C] border-b border-[#EDE9E2] last:border-b-0"
                  >
                    <span className="truncate">
                      <span className="font-mono text-[#78716C] mr-2 tabular-nums">
                        {String(idx).padStart(2, '0')}
                      </span>
                      {BEHAVIOR_CATALOG[key].label}
                    </span>
                    <span className="font-mono text-[11px] text-[#78716C] tabular-nums shrink-0 ml-1">
                      {spec?.frames ?? 6}f
                    </span>
                  </div>
                );
              })}
            </div>

            <div>
              <canvas
                ref={previewCanvasRef}
                data-testid="sprite-sheet-canvas"
                data-ready={status === 'ready'}
                style={showGrid ? {backgroundImage: 'linear-gradient(to right,#b48c6447 1px,transparent 1px),linear-gradient(to bottom,#b48c6447 1px,transparent 1px)',backgroundSize:'calc(100% / 6) calc(100% / 11)'} : undefined}
                className="w-full h-auto block"
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
