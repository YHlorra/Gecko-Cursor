import React, { useState } from 'react';
import { Check, Copy, Download, ExternalLink, X } from 'lucide-react';
import { buildGeckoBookmarklet } from '../gecko/bookmarklet';
import { buildShareQuery, type GeckoMorph } from '../gecko/morphs';

export type ShareModalMode = 'sticker' | 'card' | 'embed';

interface ShareExportModalProps {
  mode: ShareModalMode;
  onChangeMode: (mode: ShareModalMode) => void;
  onClose: () => void;
  stickerDataUrl: string;
  cardDataUrl: string;
  morph: GeckoMorph;
  petName: string;
  geneSeed: number;
  petSize: number;
  onDownloadRustZip: () => void;
}

export const ShareExportModal: React.FC<ShareExportModalProps> = ({
  mode,
  onChangeMode,
  onClose,
  stickerDataUrl,
  cardDataUrl,
  morph,
  petName,
  geneSeed,
  petSize,
  onDownloadRustZip,
}) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const shareBase =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://gecko-cursor.example/';
  const shareUrl = `${shareBase}${buildShareQuery({ morphId: morph.id, petName, seed: geneSeed, petSize }, false)}`;
  const obsUrl = `${shareBase}${buildShareQuery({ morphId: morph.id, petName, seed: geneSeed, petSize }, true)}`;
  const bookmarkletHref = buildGeckoBookmarklet(morph);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Fallback ignored in restricted sandboxes
    }
  };

  const triggerDownload = (dataUrl: string, fileName: string) => {
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = fileName;
    link.click();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="分享与导出守宫作品"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white border border-[#E5E0D8] rounded-2xl overflow-hidden shadow-xl max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-[#EDE9E2] bg-[#FAF9F6]">
          <div className="flex items-center gap-1 p-0.5 bg-[#ECE8E0] rounded-lg">
            {(
              [
                { id: 'sticker', label: '微信透明贴纸' },
                { id: 'card', label: '小红书领养证' },
                { id: 'embed', label: '带去任意网页 / OBS' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeMode(tab.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === tab.id
                    ? 'bg-white text-[#1C1917] shadow-xs'
                    : 'text-[#57534E] hover:text-[#1C1917]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-label="关闭分享窗口"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1C1917] hover:bg-[#EFECE6] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {mode === 'sticker' && (
            <>
              <div
                className="mx-auto w-64 h-64 sm:w-72 sm:h-72 rounded-xl border border-[#E5E0D8] flex items-center justify-center overflow-hidden"
                style={{
                  backgroundImage:
                    'linear-gradient(45deg, #F0ECE4 25%, transparent 25%), linear-gradient(-45deg, #F0ECE4 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #F0ECE4 75%), linear-gradient(-45deg, transparent 75%, #F0ECE4 75%)',
                  backgroundSize: '20px 20px',
                  backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
                  backgroundColor: '#FAF8F4',
                }}
              >
                {stickerDataUrl && (
                  <img
                    src={stickerDataUrl}
                    alt={`${petName} 透明贴纸`}
                    className="w-full h-full object-contain"
                  />
                )}
              </div>
              <p className="text-xs text-center text-[#78716C]">
                512 × 512 透明底白边贴纸，手机端可长按图片存相册，直接导入微信自定义表情包。
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => triggerDownload(stickerDataUrl, `${petName || 'gecko'}-sticker.png`)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#E06414] hover:bg-[#C9520B] transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  保存透明贴纸 PNG
                </button>
                <button
                  type="button"
                  onClick={() => copyText('share', shareUrl)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium text-[#1C1917] bg-[#FAF9F6] border border-[#DDD7CD] hover:border-[#C9520B] transition-colors whitespace-nowrap"
                >
                  {copiedKey === 'share' ? (
                    <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedKey === 'share' ? '已复制专属链接' : '复制同款守宫链接'}</span>
                </button>
              </div>
            </>
          )}

          {mode === 'card' && (
            <>
              <div className="mx-auto max-w-[300px] rounded-xl border border-[#E5E0D8] overflow-hidden bg-[#FAF8F4]">
                {cardDataUrl && (
                  <img
                    src={cardDataUrl}
                    alt={`${petName} 电子爬宠领养证`}
                    className="w-full h-auto block"
                  />
                )}
              </div>
              <p className="text-xs text-center text-[#78716C]">
                900 × 1200（小红书 3:4 竖版比例），可直接长按保存或下载发笔记晒自家守宫基因。
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => triggerDownload(cardDataUrl, `${petName || 'gecko'}-adoption-card.png`)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#E06414] hover:bg-[#C9520B] transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  保存领养证海报 PNG
                </button>
                <button
                  type="button"
                  onClick={() => copyText('share', shareUrl)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium text-[#1C1917] bg-[#FAF9F6] border border-[#DDD7CD] hover:border-[#C9520B] transition-colors whitespace-nowrap"
                >
                  {copiedKey === 'share' ? (
                    <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedKey === 'share' ? '已复制专属链接' : '复制同款基因链接'}</span>
                </button>
              </div>
            </>
          )}

          {mode === 'embed' && (
            <div className="space-y-3 text-xs">
              <div className="p-4 rounded-xl bg-[#FAF9F6] border border-[#EAE5DC] flex flex-wrap items-center justify-between gap-3">
                <a
                  href={bookmarkletHref}
                  onClick={(e) => e.preventDefault()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#E06414] hover:bg-[#C9520B] cursor-grab"
                >
                  拖到书签栏：{petName} ({morph.name})
                </a>
                <button
                  type="button"
                  onClick={() => copyText('bookmarklet', bookmarkletHref)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-white border border-[#DDD7CD] hover:border-[#C9520B] whitespace-nowrap"
                >
                  {copiedKey === 'bookmarklet' ? (
                    <Check className="w-3 h-3 text-[#16A34A]" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>{copiedKey === 'bookmarklet' ? '已复制' : '复制书签'}</span>
                </button>
              </div>

              <div className="p-4 rounded-xl bg-[#FAF9F6] border border-[#EAE5DC] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-[#1C1917]">OBS 透明源</div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => copyText('obs', obsUrl)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-white border border-[#DDD7CD] hover:border-[#C9520B] whitespace-nowrap"
                    >
                      {copiedKey === 'obs' ? (
                        <Check className="w-3 h-3 text-[#16A34A]" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{copiedKey === 'obs' ? '已复制' : '复制'}</span>
                    </button>
                    <a
                      href={obsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-white border border-[#DDD7CD] hover:border-[#C9520B] whitespace-nowrap"
                    >
                      <ExternalLink className="w-3 h-3" />
                      预览
                    </a>
                  </div>
                </div>
                <div className="font-mono text-[11px] text-[#57534E] bg-white border border-[#E5E0D8] rounded-lg px-3 py-2 truncate">
                  {obsUrl}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[#FAF9F6] border border-[#EAE5DC] flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-[#1C1917]">开源桌面版</div>
                  <div className="text-[11px] text-[#78716C] mt-0.5">
                    Windows / macOS · Ctrl+Shift+G 还原鼠标
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onDownloadRustZip}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#E06414] hover:bg-[#C9520B] whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  下载 (.zip)
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
