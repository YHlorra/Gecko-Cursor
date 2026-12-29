import { useState } from 'react';
import { buildShareQuery, getMorphById, type GeckoShareState } from '../gecko/morphs';
import { buildGeckoBookmarklet } from '../gecko/bookmarklet';
import { Check, Copy, ExternalLink } from '../ui/icons';

export function Embed({pet}: {pet: GeckoShareState}) {
  const [message, setMessage] = useState('');
  const [fallback, setFallback] = useState('');
  const obs = new URL(buildShareQuery(pet, true), location.href).href;
  const bookmark = buildGeckoBookmarklet(getMorphById(pet.morphId));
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
    <h3>在其他网页上陪你</h3>
    <p>复制书签代码，粘贴到新书签的网址栏。打开普通网页后点一下书签即可切换。</p>
    <button className="secondary" onClick={() => copy(bookmark, '书签代码')}><Copy size={14}/>复制书签代码</button>
    <h3>OBS 透明图层</h3>
    <p>将链接添加为 OBS 浏览器来源。</p>
    <button className="secondary" onClick={() => copy(obs, 'OBS 链接')}><Copy size={14}/>复制 OBS 链接</button>
    <a href={obs} target="_blank" rel="noreferrer">预览 <ExternalLink size={12}/></a>
    <p role="status">{message && !fallback && <Check size={14}/>} {message}</p>
    {fallback && <textarea readOnly value={fallback} onFocus={e => e.target.select()}/>}
  </div>;
}
