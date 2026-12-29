import { render } from 'preact';
import { useState, useRef, useEffect } from 'preact/hooks';
import { Brand } from './components/Brand';
import { Adoption } from './components/Adoption';
import { ShareExportModal, type ExportRequest } from './components/ShareExportModal';
import { createXhsHost } from './platform/xhs';
import type { Host } from './platform/host';
import { getMorphById, parseShareStateFromSearch, type GeckoShareState } from './gecko/morphs';
import './studio.css';

function validPet(value: unknown): value is GeckoShareState {
  const pet = value as GeckoShareState;
  return !!pet && getMorphById(pet.morphId).id === pet.morphId &&
    typeof pet.petName === 'string' && pet.petName.length <= 12 &&
    Number.isInteger(pet.seed) && pet.seed > 0 && pet.seed <= 9999;
}

function MiniTool() {
  const [pet, setPet] = useState(() => parseShareStateFromSearch(''));
  const [request, share] = useState<ExportRequest | null>(null);
  const [host, setHost] = useState<Host>({ actions: [] });
  const edited = useRef(false);
  const [saveError, setSaveError] = useState(false);
  const saving = useRef(Promise.resolve());
  useEffect(() => {
    let active = true;
    createXhsHost().then(current => {
      if (!active) return;
      setHost(current);
      current.load?.().then(saved => {
        if (!active || edited.current || !validPet(saved)) return;
        setPet({morphId: saved.morphId, petName: saved.petName, seed: saved.seed, obsMode:false, petSize:128});
      }).catch(() => { if (active) setSaveError(true); });
    });
    return () => {active = false;};
  }, []);

  useEffect(() => {
    let generation = 0;
    const update = () => {
      const token = ++generation;
      host.insets?.().then(({top,bottom}) => {
        if (token !== generation) return;
        const root = document.documentElement.style;
        root.setProperty('--host-top', top + 'px');
        root.setProperty('--host-bottom', bottom + 'px');
      }).catch(() => { /* CSS safe-area fallback */ });
    };
    update();
    window.addEventListener('resize', update);
    return () => { ++generation; window.removeEventListener('resize', update); };
  }, [host]);

  useEffect(() => {
    const persist = host.persist;
    if (!edited.current || !persist) return;
    const timer = window.setTimeout(() => {
      saving.current = saving.current.then(() => persist(pet))
        .then(() => setSaveError(false), () => setSaveError(true));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [pet, host]);

  return <main className="mini">
    <header><Brand/></header>
    <Adoption pet={pet} paused={!!request} onOpen={share} mini update={change => {
      edited.current = true;
      setPet(prev => ({...prev, ...change}));
    }}/>
    {saveError && <p className="caption">本机记录暂不可用，记下领养码就能找回品系和花纹。</p>}
    {request && <ShareExportModal request={request} pet={pet} host={host} onClose={() => share(null)}/>}
  </main>;
}

const root = document.getElementById('root')!;
root.textContent = '';
render(<MiniTool/>, root);
