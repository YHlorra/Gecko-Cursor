import { useState } from 'react';
import { useGeckoStage } from './useGeckoStage';
import scenery from '../ui/habitat.svg';
import idle from '../ui/idle.webp?inline';
import { BEHAVIOR_CATALOG } from '../gecko/stateMachine';
import { GECKO_MORPHS, adoptionCode, getDefaultPetName, readAdoptionCode,
  rollBlindboxGene, type GeckoShareState, type MorphId } from '../gecko/morphs';
import type { ExportRequest } from './ShareExportModal';
import { Check, Dice5, Heart, ImageDown, Moon, Pencil, Sticker, Sun,
  Volume2, VolumeX, Wind, Fingerprint, Share2 } from '../ui/icons';
import { Modal } from './Modal';

export interface PetEditor {
  pet: GeckoShareState;
  update: (change: Partial<GeckoShareState>) => void;
}

export function Adoption({pet, update, onOpen, paused, mini = false}: PetEditor & {
  onOpen: (request: ExportRequest) => void; paused: boolean; mini?: boolean;
}) {
  const [codeInput, setCodeInput] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [rolling, setRolling] = useState(false);
  const {morphId, petName, seed, petSize} = pet;
  const scene = useGeckoStage({
    morphId, petName, geneSeed: seed, petSize, petVisible: true, habitat: true,
    paused: paused || codeInput !== null,
  });
  const {activeMorph, activeBehavior, handleQuickTrigger, soundEnabled, setSoundEnabled} = scene;
  const code = adoptionCode(morphId, seed);
  const sleep = activeBehavior === 'sleep';
  const label = BEHAVIOR_CATALOG[activeBehavior].label;
  const choose = (id: MorphId) => {
    const useDefault = !petName.trim() || petName === getDefaultPetName(morphId);
    update({morphId: id, petName: useDefault ? getDefaultPetName(id) : petName});
    handleQuickTrigger('head_tilt');
  };
  const roll = () => {
    const n = Math.floor(Math.random() * 9999) + 1;
    let next = rollBlindboxGene(n);
    if (next.morphId === morphId) next = rollBlindboxGene(n + 1);
    update(next);
    setRolling(true);
    handleQuickTrigger('happy');
  };
  const open = (mode: ExportRequest['mode']) => onOpen({mode, capture: scene.capture()});
  const restore = () => {
    const saved = readAdoptionCode(codeInput || '');
    if (!saved) return setInvalid(true);
    update(saved);
    handleQuickTrigger('happy');
    setCodeInput(null);
  };

  return <section className="adoption">
    <div className="enclosure">
      <div className="scenery" ref={scene.stageRef} data-testid="pet-stage"
        data-gecko-morph={morphId} data-gecko-behavior={activeBehavior}
        data-render-mode={scene.displayMode}
        onPointerMove={scene.handlePointerMove} onPointerDown={scene.handlePointerDown}
        onPointerUp={scene.handlePointerUp} onPointerCancel={scene.handlePointerLeave}
        onPointerLeave={scene.handlePointerLeave} onContextMenu={e => e.preventDefault()}>
        <img className="dunes" src={scenery} alt="" draggable={false}/>
        {scene.displayMode === 'preview' &&
          <img className="pet-preview" ref={scene.previewRef} src={idle} alt="" draggable={false}/>}
        <div className="animals" ref={scene.sdfMountRef}/>
        <canvas className="expressions" ref={scene.canvas2dRef} data-testid="gecko-canvas"/>
        <span className="mood"><i/>{label}</span>
      </div>
      {scene.displayMode === 'loading' && <span className="gecko-wait" role="status">正在加载 3D…</span>}
      {scene.displayMode === 'unavailable' && <button className="gecko-wait" onClick={scene.retry3d}>
        3D 暂不可用 · 点此重试
      </button>}
      <button className="sound icon-button" aria-label={soundEnabled ? '静音' : '开启音效'}
              aria-pressed={soundEnabled} onClick={() => setSoundEnabled(!soundEnabled)}>
        {soundEnabled ? <Volume2 size={16}/> : <VolumeX size={16}/>}
      </button>
      <div className="gestures">
        <button onClick={() => handleQuickTrigger('happy')}><Heart size={17}/>摸摸</button>
        <button onClick={() => handleQuickTrigger('dizzy')}><Wind size={17}/>翻肚皮</button>
        <button onClick={() => handleQuickTrigger(sleep ? 'idle' : 'sleep')}>
          {sleep ? <Sun size={17}/> : <Moon size={17}/>}{sleep ? '叫醒' : '哄睡'}
        </button>
      </div>
      <p className="touch-guide"><span>滑一滑，让它跟着你走</span><b/>双击歪头<b/>长按抖尾</p>
    </div>

    <section className={'pet-sheet' + (petName.length > 7 ? ' expanded-name' : '')} aria-label="领养信息">
      <div className="record">
        <span>我的守宫</span>
        <button className="code-button" onClick={() => {setInvalid(false);setCodeInput('');}}
                aria-label={'输入领养码，当前 ' + code}>
          <Fingerprint size={15}/> {code}
        </button>
      </div>
      <label className={'pet-name' + (petName.length > 7 ? ' long-name' : '')}>
        <input aria-label="守宫昵称" value={petName} maxLength={12}
               onChange={e => update({petName:e.target.value})}
               onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur(); }}
               onBlur={() => update({petName: petName.trim() || getDefaultPetName(morphId)})}
               style={{width: Math.max(2, Math.min(12, [...petName].reduce((total, c) => total + (c.charCodeAt(0) < 128 ? .66 : 1), 0))) + .35 + 'em'}}
               placeholder="取个名字" title={petName}/>
        <Pencil size={16}/>
      </label>
      <p className="trait">{activeMorph.trait}</p>
      <div className="morph-title">
        <h2>选择品系</h2>
        <button className={'roll' + (rolling ? ' rolling' : '')} onClick={roll}
                onAnimationEnd={() => setRolling(false)}>
          <Dice5 size={14}/>随机盲盒
        </button>
      </div>
      <div className="morph-grid" role="group" aria-label="守宫品系">
        {GECKO_MORPHS.map(m => (
          <button key={m.id} aria-label={m.name} aria-pressed={m.id === morphId} onClick={() => choose(m.id)}>
            <i style={{background: 'linear-gradient(122deg,' + m.swatchHex + ' 52%,' + m.tailHex + ' 52%)'}}/>
            {m.id === 'tangerine' ? <><span className="full-morph">{m.name}</span><span className="short-morph">蜜橘</span></> : m.name}
            {m.id === morphId && <Check size={14}/>}
          </button>
        ))}
      </div>
      <div className="pet-actions">
        <button className="primary" disabled={!scene.ready3d} onClick={() => open('card')}><ImageDown size={14}/>生成领养证</button>
        <button className="secondary" disabled={!scene.ready3d} onClick={() => open('sticker')}><Sticker size={14}/>透明贴纸</button>
      </div>
      {!mini && <button className="embed-link" onClick={() => open('embed')}><Share2 size={14}/>分享 / OBS</button>}
    </section>

    {codeInput !== null && <Modal title="用领养码找回守宫" onClose={() => setCodeInput(null)}>
      <p className="explain">领养证右上角的编号记录了品系和花纹。找回后可以重新起名。</p>
      <input className="code-field" value={codeInput} aria-label="领养码" placeholder="例如 1-7345"
             maxLength={6} onChange={e => {setInvalid(false);setCodeInput(e.target.value);}}
             onKeyDown={e => {if (e.key === 'Enter') restore();}}/>
      <button className="primary wide" onClick={restore}>找回守宫</button>
      <div role="status" className="dialog-message">{invalid ? '请输入有效编号，例如 1-7345' : ''}</div>
    </Modal>}
  </section>;
}
