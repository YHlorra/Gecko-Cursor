import { render } from 'preact';
import App from './App';
import type { GeckoSdfEngine } from './gecko/geckoSdfRenderer';

export function mount(prepared: GeckoSdfEngine | null) {
  const root = document.getElementById('root')!;
  root.textContent = '';
  render(<App prepared={prepared}/>, root);
}
