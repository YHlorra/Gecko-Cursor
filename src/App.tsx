import { useEffect, useRef, useState } from 'preact/hooks';
import { DesktopSandbox } from './components/DesktopSandbox';
import { StageRenderer } from './components/useGeckoStage';
import type { GeckoSdfEngine } from './gecko/geckoSdfRenderer';
import { Adoption } from './components/Adoption';
import { Brand } from './components/Brand';
import { Modal } from './components/Modal';
import { ShareExportModal, type ExportRequest } from './components/ShareExportModal';
import { Embed } from './components/Embed';
import { desktopAssets, repository, releasesUrl } from './data/desktopRelease';
import { adoptionCode, buildShareQuery, getDefaultPetName, parseShareStateFromSearch,
  rollBlindboxGene, type GeckoShareState } from './gecko/morphs';
import { webHost } from './platform/web';
import { Download, ExternalLink, Monitor } from './ui/icons';
import github from './ui/github.svg';

const assets = desktopAssets(import.meta.env.VITE_RELEASE_ASSETS);
type Page = 'adopt' | 'demo';

function DesktopInfo({pet, close}: {pet: GeckoShareState; close: () => void}) {
  return <Modal title="Gecko Cursor 桌面版" onClose={close}>
    <div className="desktop-info">
      <p>手机上直接玩网页版。想让它跟着电脑鼠标走？在电脑上选一个版本。</p>
      {assets.length > 0 && <div className="download-list">
        {assets.map((asset, index) =>
          <a className={(index ? 'secondary' : 'primary') + ' wide'} href={asset.href} key={asset.key}>
            <Download size={16}/>{asset.label}
          </a>)}
      </div>}
      <p><strong>Windows</strong> 双击启动，右击托盘里的守宫。选「跟随模式」保留原箭头，选「守宫光标」用鼻尖旁的小圆点定位。按 <kbd>Ctrl + Shift + G</kbd> 也能切换。想从启动时就保留箭头，可以用 <code>--follow</code>。</p>
      {assets.some(asset => asset.key === 'mac') &&
        <p><strong>Mac</strong> 需 macOS 12 或以上。打开 DMG，把应用拖入「应用程序」。版本未经 Apple 公证，如遇系统拦截，请继续使用网页版。</p>}
      <div className="desktop-code">
        <span>当前领养码</span><strong>{adoptionCode(pet.morphId, pet.seed)}</strong>
        <p>在 Windows 上，把上面的编号写入程序同目录的 <code>adoption.txt</code>。重新打开就能找回品系和花纹编号。</p>
      </div>
      <a className="secondary wide" href={releasesUrl} target="_blank" rel="noreferrer">
        <ExternalLink size={14}/>在 GitHub 查看下载和使用说明
      </a>
    </div>
  </Modal>;
}

export default function App({prepared}: {prepared: GeckoSdfEngine | null}) {
  // Exactly one live 3D stage is mounted at a time. Its GPU resources belong
  // to this app, while each view keeps its own controls and motion state.
  const renderer = useRef(prepared);
  useEffect(() => () => {
    renderer.current?.dispose();
    renderer.current = null;
  }, []);
  const [pet, setPet] = useState(() => parseShareStateFromSearch(location.search));
  const [page, setPage] = useState<Page>('adopt');
  const [desktop, showDesktop] = useState(false);
  const [request, share] = useState<ExportRequest | null>(null);
  const [visible, setVisible] = useState(true);
  const update = (patch: Partial<GeckoShareState>) => setPet(prev => ({...prev,...patch}));
  useEffect(() => {
    if (pet.obsMode) return;
    try {
      const query = buildShareQuery(pet, false);
      if (query !== location.search) history.replaceState(null, '', query);
    } catch { /* File previews can run with history disabled. */ }
  }, [pet]);
  const demo = <DesktopSandbox
    petSize={pet.petSize} onChangeSize={petSize => update({petSize})}
    petVisible={visible} onToggleVisible={() => setVisible(v => !v)}
    morphId={pet.morphId} petName={pet.petName} geneSeed={pet.seed}
    onChangeMorph={morphId => update({morphId, petName: !pet.petName.trim() ||
      pet.petName === getDefaultPetName(pet.morphId) ? getDefaultPetName(morphId) : pet.petName})}
    onChangePetName={petName => update({petName})}
    onRollBlindbox={() => update(rollBlindboxGene(Date.now() % 9999))}
    obsMode={pet.obsMode} paused={!!request || desktop}
    onOpenShare={(mode, capture) => share({mode, capture})}
  />;
  if (pet.obsMode) return demo;
  return <div className="web-shell">
    <header className="site-header">
      <button className="home-link" onClick={() => setPage('adopt')}><Brand/></button>
      <nav aria-label="主导航">
        {([['adopt','领养守宫'], ['demo','桌面试玩']] as const).map(([key, label]) =>
          <button key={key} aria-current={page === key ? 'page' : undefined}
                  onClick={() => setPage(key)}>{label}</button>)}
      </nav>
      <div className="header-links">
        <a className="repo-link" aria-label="GitHub 仓库" href={repository} target="_blank" rel="noreferrer">
          <img src={github} alt="" width={20} height={20}/><span>GitHub</span>
        </a>
        <button className="primary" onClick={() => showDesktop(true)}><Monitor size={16}/>下载桌面版</button>
      </div>
    </header>
    <main className={page === 'adopt' ? 'home' : 'tools'}>
      <StageRenderer.Provider value={renderer}>
        {page === 'adopt' && <Adoption pet={pet} update={update} onOpen={share} paused={!!request || desktop}/>}
        {page === 'demo' && demo}
      </StageRenderer.Provider>
    </main>
    {request && <ShareExportModal request={request} pet={pet} host={webHost} onClose={() => share(null)}
                                  embed={<Embed pet={pet}/>}/>}
    {desktop && <DesktopInfo pet={pet} close={() => showDesktop(false)}/>}
  </div>;
}
