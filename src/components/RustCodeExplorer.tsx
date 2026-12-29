import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  Keyboard,
  Link2,
  Monitor,
  Smartphone,
} from 'lucide-react';
import { RUST_PROJECT_FILES } from '../data/rustProjectFiles';
import {
  normalizeGitHubRepoSlug,
  type GitHubReleaseLinks,
} from '../data/desktopRelease';

interface RustCodeExplorerProps {
  githubLinks: GitHubReleaseLinks;
  onSaveGitHubRepo: (slug: string | null) => void;
  onDownloadZip: () => void;
}

export const RustCodeExplorer: React.FC<RustCodeExplorerProps> = ({
  githubLinks,
  onSaveGitHubRepo,
  onDownloadZip,
}) => {
  const [showDevPanel, setShowDevPanel] = useState(false);
  const [selectedPath, setSelectedPath] = useState(RUST_PROJECT_FILES[0].path);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [repoDraft, setRepoDraft] = useState(
    githubLinks.isConfigured ? githubLinks.repoSlug : '',
  );
  const [repoError, setRepoError] = useState<string | null>(null);

  const activeFile =
    RUST_PROJECT_FILES.find((f) => f.path === selectedPath) ?? RUST_PROJECT_FILES[0];

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Ignore restricted clipboard environments
    }
  };

  const handleSaveRepo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!repoDraft.trim()) {
      onSaveGitHubRepo(null);
      setRepoError(null);
      return;
    }
    const normalized = normalizeGitHubRepoSlug(repoDraft);
    if (!normalized) {
      setRepoError('请输入 owner/repo 格式或完整 GitHub 仓库链接');
      return;
    }
    setRepoError(null);
    setRepoDraft(normalized);
    onSaveGitHubRepo(normalized);
  };

  return (
    <section className="space-y-5 max-w-4xl mx-auto">
      {/* End-User Zero-Barrier Desktop Download Card */}
      <div className="bg-white border border-[#E5E0D8] rounded-2xl p-5 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-[#EDE9E2]">
          <div className="space-y-2">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1C1917]">
              蜜橘守宫 · 桌面应用
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#57534E]">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F5F2EB] font-medium">
                <Monitor className="w-3 h-3 text-[#C9520B]" />
                双击即用 · 无需环境
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FFF3E6] text-[#9A3412] font-mono">
                <Keyboard className="w-3 h-3" />
                Ctrl+Shift+G 还原鼠标
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href={githubLinks.releasesUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold text-white bg-[#E06414] hover:bg-[#C9520B] transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-4 h-4" />
              <span>前往 GitHub 下载</span>
            </a>

            <button
              type="button"
              onClick={() => copyText('github-url', githubLinks.releasesUrl)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-medium text-[#1C1917] bg-[#FAF9F6] border border-[#DDD7CD] hover:border-[#C9520B] transition-colors whitespace-nowrap"
            >
              {copiedKey === 'github-url' ? (
                <Check className="w-3.5 h-3.5 text-[#16A34A]" />
              ) : (
                <Smartphone className="w-3.5 h-3.5 text-[#78716C]" />
              )}
              <span>{copiedKey === 'github-url' ? '已复制链接' : '复制发给电脑'}</span>
            </button>
          </div>
        </div>

        {/* Two Direct Desktop Installers (Windows + macOS) */}
        <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="rounded-xl bg-[#FAF9F6] border border-[#ECE7DE] p-4 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[#1C1917]">Windows</span>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-[#FFF0E0] text-[#9A3412]">
                免安装单文件
              </span>
            </div>
            <div className="font-mono text-xs text-[#292524] bg-white border border-[#EAE5DC] rounded-lg px-3 py-2 truncate">
              GeckoCursor-Windows-Portable.exe
            </div>
            <div className="flex items-center justify-between gap-2 text-xs text-[#57534E]">
              <span>双击直接替换鼠标 · 无黑框</span>
              <a
                href={githubLinks.windowsPortableUrl}
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-[#C9520B] hover:underline whitespace-nowrap"
              >
                下载 .exe
              </a>
            </div>
          </div>

          <div className="rounded-xl bg-[#FAF9F6] border border-[#ECE7DE] p-4 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[#1C1917]">macOS</span>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-[#F0ECE4] text-[#57534E]">
                桌面安装包
              </span>
            </div>
            <div className="font-mono text-xs text-[#292524] bg-white border border-[#EAE5DC] rounded-lg px-3 py-2 truncate">
              GeckoCursor-macOS.dmg
            </div>
            <div className="flex items-center justify-between gap-2 text-xs text-[#57534E]">
              <span>拖入应用程序 · 授权辅助功能</span>
              <a
                href={githubLinks.macosDmgUrl}
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-[#C9520B] hover:underline whitespace-nowrap"
              >
                下载 .dmg
              </a>
            </div>
          </div>
        </div>

        {/* Clean 3-Chip Usage Strip */}
        <div className="mt-4 grid grid-cols-3 gap-2.5 text-center text-xs">
          <div className="px-3 py-2.5 rounded-xl bg-[#FCFBF9] border border-[#EDE9E2] text-[#44403C]">
            1. 电脑下载打开
          </div>
          <div className="px-3 py-2.5 rounded-xl bg-[#FCFBF9] border border-[#EDE9E2] text-[#44403C]">
            2. 托盘切换品系
          </div>
          <div className="px-3 py-2.5 rounded-xl bg-[#FCFBF9] border border-[#EDE9E2] text-[#44403C]">
            3. 退出自动还原
          </div>
        </div>
      </div>

      {/* Collapsible Author / Developer Publishing & Open-Source Code Panel */}
      <div className="bg-white border border-[#E5E0D8] rounded-2xl overflow-hidden">
        <button
          type="button"
          aria-expanded={showDevPanel}
          onClick={() => setShowDevPanel((v) => !v)}
          className="w-full px-5 sm:px-6 py-4 flex items-center justify-between text-left hover:bg-[#FAF9F6] transition-colors"
        >
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#1C1917]">
            <Code2 className="w-4 h-4 text-[#C9520B]" />
            <span>作者发版 & 开源源码（{RUST_PROJECT_FILES.length} 个文件）</span>
          </span>
          <ChevronDown
            className={`w-4 h-4 text-[#78716C] transition-transform ${
              showDevPanel ? 'rotate-180' : ''
            }`}
          />
        </button>

        {showDevPanel && (
          <div className="border-t border-[#EDE9E2] p-5 space-y-5">
            {/* Bind GitHub Repo + Download Standalone Repo ZIP */}
            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-end">
              <form onSubmit={handleSaveRepo} className="space-y-1.5">
                <label
                  htmlFor="github-repo-input"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#57534E]"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>绑定你的 GitHub 仓库（绑定后所有下载按钮自动指向你的 Releases）</span>
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="github-repo-input"
                    type="text"
                    value={repoDraft}
                    onChange={(e) => {
                      setRepoDraft(e.target.value);
                      setRepoError(null);
                    }}
                    placeholder="例如：yourname/gecko-cursor"
                    className="flex-1 min-w-0 px-3 py-1.5 text-xs font-mono rounded-lg border border-[#DDD7CD] bg-[#FAF9F6] text-[#1C1917] focus:outline-none focus:border-[#E06414]"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-[#1C1917] bg-[#F5F2EB] border border-[#DDD7CD] hover:border-[#C9520B] transition-colors whitespace-nowrap"
                  >
                    保存
                  </button>
                </div>
                {repoError && <p className="text-[11px] text-[#DC2626]">{repoError}</p>}
              </form>

              <button
                type="button"
                onClick={onDownloadZip}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#1C1917] hover:bg-[#292524] transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>下载独立仓库包 (.zip)</span>
              </button>
            </div>

            {/* Automated Release Tag Hint */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#FAF9F6] border border-[#ECE7DE] text-xs">
              <span className="text-[#57534E]">
                推送标签自动生成 Windows <code className="font-mono">.exe</code> / Setup & macOS <code className="font-mono">.dmg</code>
              </span>
              <div className="inline-flex items-center gap-2 font-mono text-[#1C1917]">
                <code>git tag v1.0.0 && git push origin v1.0.0</code>
                <button
                  type="button"
                  aria-label="复制发版命令"
                  onClick={() => copyText('tag-cmd', 'git tag v1.0.0 && git push origin v1.0.0')}
                  className="text-[#78716C] hover:text-[#C9520B]"
                >
                  {copiedKey === 'tag-cmd' ? (
                    <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            {/* Source File Tree + Viewer */}
            <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-4 items-start">
              <nav aria-label="开源文件列表" className="space-y-1">
                {RUST_PROJECT_FILES.map((file) => {
                  const isSelected = file.path === activeFile.path;
                  return (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => {
                        setSelectedPath(file.path);
                        setCopiedKey(null);
                      }}
                      className={`w-full text-left px-3 py-2 rounded-xl transition-colors ${
                        isSelected
                          ? 'bg-[#FFF3E6] text-[#9A3412]'
                          : 'text-[#44403C] hover:bg-[#FAF8F4] hover:text-[#1C1917]'
                      }`}
                    >
                      <div className="flex items-center gap-2 text-xs font-mono font-medium truncate">
                        <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-75" />
                        <span className="truncate">{file.label}</span>
                      </div>
                    </button>
                  );
                })}
              </nav>

              <div className="border border-[#E5E0D8] rounded-xl overflow-hidden">
                <div className="flex items-center justify-between gap-4 px-4 py-2.5 border-b border-[#EDE9E2] bg-[#FAF9F6]">
                  <span className="text-xs font-mono font-semibold text-[#1C1917] truncate">
                    {activeFile.path}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText('file', activeFile.content)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-[#1C1917] bg-white border border-[#DDD7CD] hover:border-[#C9520B] transition-colors whitespace-nowrap shrink-0"
                  >
                    {copiedKey === 'file' ? (
                      <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedKey === 'file' ? '已复制' : '复制'}</span>
                  </button>
                </div>
                <pre className="p-4 overflow-x-auto max-h-[440px] text-xs leading-relaxed font-mono text-[#292524] bg-[#FCFBF9]">
                  <code>{activeFile.content}</code>
                </pre>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
