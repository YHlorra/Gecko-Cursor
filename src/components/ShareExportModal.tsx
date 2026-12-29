import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { GeckoShareState } from '../gecko/morphs';
import type { Capture, Picture } from '../gecko/cardExporter';
import { describeFailure } from '../platform/xhs';
import type { Host, PhotoAction } from '../platform/host';
import { Copy, Download, ImageDown, Share2, Sticker } from '../ui/icons';
import { Modal } from './Modal';

export type ShareModalMode = Picture | 'embed';
export type ExportRequest = {mode: ShareModalMode; capture: Capture};
const actionIcons = { save: Download, post: ImageDown, share: Share2, copy: Copy };

export function ShareExportModal({ request, onClose, host, pet, embed }: {
  request: ExportRequest; onClose: () => void; host: Host; pet: GeckoShareState; embed?: ComponentChildren;
}) {
  const [mode, setMode] = useState(request.mode);
  const [picture, setPicture] = useState<{type: Picture; src: string}>();
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (mode === 'embed') return;
    let active = true;
    const frame = requestAnimationFrame(() => {
      request.capture(mode).then(src => {
        if (active) setPicture({type: mode, src});
      }).catch(error => {
        if (active) setFeedback(error instanceof Error && error.message.startsWith('3D')
          ? '3D 暂不可用，请关闭此窗口，等守宫出现后再试' : '生成图片失败，请重试');
      });
    });
    return () => { active = false; cancelAnimationFrame(frame); };
  }, [request.capture, mode, attempt]);
  const run = async (action: PhotoAction) => {
    if (busy || !picture || picture.type !== mode) return;
    setBusy(true);
    setFeedback('');
    try {
      setFeedback(await action.run(picture.src, picture.type, pet));
    } catch (error) {
      setFeedback(describeFailure(error));
    } finally {
      setBusy(false);
    }
  };
  const tab = (id: ShareModalMode, label: string, icon?: ComponentChildren) =>
    <button disabled={busy} aria-pressed={mode === id} onClick={() => {setMode(id); setFeedback('');}}>
      {icon}{label}
    </button>;

  return <Modal title="我的作品" onClose={onClose}>
    <div className="photo-tabs">
      {tab('card', '领养证', <ImageDown size={14} />)}
      {tab('sticker', '透明贴纸', <Sticker size={14} />)}
      {embed && tab('embed', '分享 / OBS')}
    </div>
    {mode === 'embed' ? embed : picture?.type === mode ? <>
      <div className={'photo-frame ' + mode}>
        <img src={picture.src} alt={pet.petName + (mode === 'card' ? ' 电子领养证' : ' 透明贴纸')} />
      </div>
      <div className="photo-actions">
        {host.actions.map(action => {
          const Icon = actionIcons[action.id];
          return <button key={action.id} disabled={busy} onClick={() => run(action)}
                         className={action.id === 'save' ? 'primary' : 'secondary'}>
            <Icon size={14}/>{action.label}
          </button>;
        })}
      </div>
      {!host.actions.length && <p className="caption">当前环境仅支持预览，可在小红书客户端中保存作品。</p>}
    </> : feedback ? <button className="secondary" onClick={() => {
      setFeedback(''); retry(last => last + 1);
    }}>重新生成</button> : <p className="loading-photo">正在冲印照片…</p>}
    <div className="dialog-message" role="status">{busy ? '等待客户端响应…' : feedback}</div>
  </Modal>;
}
