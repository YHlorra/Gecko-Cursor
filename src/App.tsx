import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { DesktopSandbox, type CustomSpriteAsset } from './components/DesktopSandbox';
import { ShareExportModal, type ShareModalMode } from './components/ShareExportModal';
import {
  loadStoredGitHubRepo,
  resolveGitHubLinks,
  saveStoredGitHubRepo,
} from './data/desktopRelease';
import {
  buildShareQuery,
  getDefaultPetName,
  getMorphById,
  parseShareStateFromSearch,
  rollBlindboxGene,
  type MorphId,
} from './gecko/morphs';

// Lazy-load secondary views so initial first-paint JS stays ultra-light for mobile preview!
const SpriteSheetStudio = lazy(() =>
  import('./components/SpriteSheetStudio').then((m) => ({ default: m.SpriteSheetStudio })),
);
const RustCodeExplorer = lazy(() =>
  import('./components/RustCodeExplorer').then((m) => ({ default: m.RustCodeExplorer })),
);

type ActiveTab = 'sandbox' | 'sprites' | 'rust';

export default function App() {
  const initialSearch = typeof window !== 'undefined' ? window.location.search : '';
  const initialShare = parseShareStateFromSearch(initialSearch);

  const [activeTab, setActiveTab] = useState<ActiveTab>('sandbox');
  const [petSize, setPetSize] = useState<number>(initialShare.petSize);
  const [petVisible, setPetVisible] = useState<boolean>(true);
  const [useSpriteSheet, setUseSpriteSheet] = useState<boolean>(false);
  const [customSprite, setCustomSprite] = useState<CustomSpriteAsset | null>(null);

  const [morphId, setMorphId] = useState<MorphId>(initialShare.morphId);
  const [petName, setPetName] = useState<string>(initialShare.petName);
  const [geneSeed, setGeneSeed] = useState<number>(initialShare.seed);
  const [obsMode] = useState<boolean>(initialShare.obsMode);

  const [storedRepo, setStoredRepo] = useState<string | null>(() =>
    typeof window !== 'undefined' ? loadStoredGitHubRepo() : null,
  );

  const githubLinks = useMemo(
    () =>
      resolveGitHubLinks(
        initialSearch,
        storedRepo,
        import.meta.env.VITE_GITHUB_REPO as string | undefined,
      ),
    [initialSearch, storedRepo],
  );

  const [shareModal, setShareModal] = useState<{
    mode: ShareModalMode;
    stickerUrl: string;
    cardUrl: string;
  } | null>(null);

  // Keep URL query synchronized with active morph/name/seed (preserving ?repo=... if set!)
  useEffect(() => {
    if (typeof window === 'undefined' || obsMode) return;
    try {
      const baseQuery = buildShareQuery({ morphId, petName, seed: geneSeed, petSize }, false);
      const params = new URLSearchParams(baseQuery);
      if (githubLinks.isConfigured) {
        params.set('repo', githubLinks.repoSlug);
      }
      const nextQuery = `?${params.toString()}`;
      if (window.location.search !== nextQuery) {
        window.history.replaceState(null, '', nextQuery);
      }
    } catch {
      // Ignore restricted history API in hermetic mobile sandboxes
    }
  }, [morphId, petName, geneSeed, petSize, obsMode, githubLinks.isConfigured, githubLinks.repoSlug]);

  const handleSaveGitHubRepo = (slug: string | null) => {
    setStoredRepo(slug);
    saveStoredGitHubRepo(slug);
  };

  const handleDownloadRustZip = async () => {
    const [{ RUST_PROJECT_FILES }, { buildZipArchive }] = await Promise.all([
      import('./data/rustProjectFiles'),
      import('./utils/zipBuilder'),
    ]);
    const zipBytes = buildZipArchive(
      RUST_PROJECT_FILES.map((file) => ({
        path: file.path,
        content: file.content,
      })),
    );
    const blob = new Blob([zipBytes.slice().buffer], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'gecko-cursor-desktop-repo.zip';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleLoadCustomSprite = (asset: CustomSpriteAsset | null) => {
    setCustomSprite(asset);
    setUseSpriteSheet(asset !== null);
  };

  const handleChangeMorph = (nextId: MorphId) => {
    const prevDefault = getDefaultPetName(morphId);
    setMorphId(nextId);
    if (!petName.trim() || petName === prevDefault) {
      setPetName(getDefaultPetName(nextId));
    }
  };

  const handleRollBlindbox = () => {
    const rolled = rollBlindboxGene(geneSeed + (Date.now() % 97) + 1);
    setMorphId(rolled.morphId);
    setPetName(rolled.petName);
    setGeneSeed(rolled.seed);
  };

  // Pure transparent OBS overlay view (?mode=obs)
  if (obsMode) {
    return (
      <DesktopSandbox
        petSize={petSize}
        onChangeSize={setPetSize}
        petVisible={petVisible}
        onToggleVisible={() => setPetVisible((v) => !v)}
        useSpriteSheet={useSpriteSheet}
        onToggleSpriteMode={() => setUseSpriteSheet((v) => !v)}
        customSprite={customSprite}
        morphId={morphId}
        onChangeMorph={handleChangeMorph}
        petName={petName}
        onChangePetName={setPetName}
        geneSeed={geneSeed}
        onRollBlindbox={handleRollBlindbox}
        obsMode
        githubLinks={githubLinks}
        onOpenDesktopDownload={() => {}}
        onOpenShare={() => {}}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F7F4] text-[#1C1917]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-[#F8F7F4] border-b border-[#E5E0D8]">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 h-14 sm:h-16 flex items-center justify-between gap-3 sm:gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('sandbox');
            }}
            className="text-base sm:text-lg font-bold tracking-tight text-[#1C1917] whitespace-nowrap shrink-0"
          >
            蜜橘守宫
          </a>

          {/* Zone 2: Clean Typography Navigation Links */}
          <nav aria-label="主导航" className="flex items-center gap-4 sm:gap-7">
            {(
              [
                { id: 'sandbox', label: '预览', mobile: true },
                { id: 'rust', label: '桌面下载', mobile: true },
                { id: 'sprites', label: '精灵图', mobile: false },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setActiveTab(tab.id)}
                  className={`${
                    tab.mobile ? 'inline-block' : 'hidden sm:inline-block'
                  } py-1.5 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    active
                      ? 'text-[#1C1917] border-[#E06414]'
                      : 'text-[#57534E] border-transparent hover:text-[#1C1917]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Action — GitHub Desktop App */}
          <div className="shrink-0">
            {githubLinks.isConfigured ? (
              <a
                href={githubLinks.releasesUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg text-xs font-semibold text-white bg-[#E06414] hover:bg-[#C9520B] transition-colors whitespace-nowrap shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>GitHub 下载</span>
              </a>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('rust')}
                className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg text-xs font-semibold text-white bg-[#E06414] hover:bg-[#C9520B] transition-colors whitespace-nowrap shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>GitHub 下载</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main id="top" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-8 py-4 sm:py-7">
        {activeTab === 'sandbox' && (
          <DesktopSandbox
            petSize={petSize}
            onChangeSize={setPetSize}
            petVisible={petVisible}
            onToggleVisible={() => setPetVisible((v) => !v)}
            useSpriteSheet={useSpriteSheet}
            onToggleSpriteMode={() => setUseSpriteSheet((v) => !v)}
            customSprite={customSprite}
            morphId={morphId}
            onChangeMorph={handleChangeMorph}
            petName={petName}
            onChangePetName={setPetName}
            geneSeed={geneSeed}
            onRollBlindbox={handleRollBlindbox}
            githubLinks={githubLinks}
            onOpenDesktopDownload={() => setActiveTab('rust')}
            onOpenShare={(mode, stickerUrl, cardUrl) =>
              setShareModal({ mode, stickerUrl, cardUrl })
            }
          />
        )}

        {activeTab === 'sprites' && (
          <Suspense
            fallback={
              <div className="bg-white border border-[#E5E0D8] rounded-2xl p-8 text-center text-xs text-[#78716C]">
                加载中...
              </div>
            }
          >
            <SpriteSheetStudio
              customSprite={customSprite}
              onLoadCustomSprite={handleLoadCustomSprite}
              onJumpToSandbox={() => setActiveTab('sandbox')}
              morphId={morphId}
            />
          </Suspense>
        )}

        {activeTab === 'rust' && (
          <Suspense
            fallback={
              <div className="bg-white border border-[#E5E0D8] rounded-2xl p-8 text-center text-xs text-[#78716C]">
                加载中...
              </div>
            }
          >
            <RustCodeExplorer
              githubLinks={githubLinks}
              onSaveGitHubRepo={handleSaveGitHubRepo}
              onDownloadZip={handleDownloadRustZip}
            />
          </Suspense>
        )}
      </main>

      {shareModal && (
        <ShareExportModal
          mode={shareModal.mode}
          onChangeMode={(mode) => setShareModal((prev) => (prev ? { ...prev, mode } : null))}
          onClose={() => setShareModal(null)}
          stickerDataUrl={shareModal.stickerUrl}
          cardDataUrl={shareModal.cardUrl}
          morph={getMorphById(morphId)}
          petName={petName}
          geneSeed={geneSeed}
          petSize={petSize}
          onDownloadRustZip={handleDownloadRustZip}
        />
      )}
    </div>
  );
}
