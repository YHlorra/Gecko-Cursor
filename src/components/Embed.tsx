import { useState } from 'preact/hooks';
import { buildShareQuery, type GeckoShareState } from '../gecko/morphs';
import { Check, Copy, ExternalLink } from '../ui/icons';

export function Embed({pet}: {pet: GeckoShareState}) {
  const [message, setMessage] = useState('');
  const [fallback, setFallback] = useState('');
  const obs = new URL(buildShareQuery(pet, true), location.href).href;
  const petLink = new URL(buildShareQuery(pet), location.protocol === 'file:'
    ? 'https://yhlorra.github.io/Gecko-Cursor/' : location.href).href;
  async function copy(url: string, label: string) {
    try {
      await navigator.clipboard.writeText(url);
      setMessage(label + '已复制');
      setFallback('');
    } catch {
      setFallback(url);
      setMessage('请选择下方内容手动复制');
    }
  }
  return <div className="embed-options">
    <h3>收藏这只守宫</h3>
    <p>把同款链接存为书签，下次打开就能见到它。链接包含昵称和花纹编号。想跨窗口跟随，请使用桌面版。</p>
    <button className="secondary" onClick={() => copy(petLink, '同款链接')}><Copy size={14}/>复制同款链接</button>
    <h3>OBS 透明图层</h3>
    <p>将链接添加为 OBS 浏览器来源。</p>
    <button className="secondary" onClick={() => copy(obs, 'OBS 链接')}><Copy size={14}/>复制 OBS 链接</button>
    <a href={obs} target="_blank" rel="noreferrer">预览 <ExternalLink size={12}/></a>
    <p role="status">{message && !fallback && <Check size={14}/>} {message}</p>
    {fallback && <textarea readOnly value={fallback} onFocus={e => e.currentTarget.select()}/>}
  </div>;
}
