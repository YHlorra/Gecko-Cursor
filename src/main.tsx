import { GeckoSdfEngine } from './gecko/geckoSdfRenderer';
import './index.css';

const query = new URLSearchParams(location.search);
const overlay = /^(obs|overlay)$/.test(query.get('mode') ?? '');
const root = document.getElementById('root')!;
const opening = document.querySelector<HTMLTemplateElement>('#opening');
if (overlay) {
  document.documentElement.classList.add('obs');
  root.textContent = '';
}

function start() {
  // The UI is already downloading via modulepreload. Cancel the detached
  // renderer if the UI can mount before the next task.
  const ui = import('./mount');
  let prepared: GeckoSdfEngine | null = null;
  let timer = 0;
  if (opening && !document.hidden && !overlay) {
    // Only the default 1-1024 matches the still.
    if ((query.get('m') ?? 'tangerine') === 'tangerine' &&
        (query.get('seed') ?? '1024') === '1024') {
      root.replaceChildren(opening.content);
    }
    timer = window.setTimeout(() => {
      if (document.hidden) return;
      try {
        prepared = new GeckoSdfEngine(null, () => {});
      } catch { /* The mounted stage handles unavailable WebGL and offers retry. */ }
    }, 0);
  }

  ui.then(({mount}) => {
    clearTimeout(timer);
    mount(prepared);
    prepared = null;
  }, () => {
    clearTimeout(timer);
    prepared?.dispose();
    if (!overlay) root.textContent = '加载失败，请刷新页面重试';
  });
}

// Let the loading message paint before getContext can block the main thread.
// A busy compositor can delay the first frame indefinitely. Allow two frames
// at 30 Hz, then continue even if the browser hasn't sent a frame callback.
if (opening && !overlay && !document.hidden) {
  const timeout = window.setTimeout(() => {
    cancelAnimationFrame(frame);
    start();
  }, 67);
  const frame = requestAnimationFrame(() => {
    clearTimeout(timeout);
    window.setTimeout(start, 0);
  });
} else {
  start();
}
