import {createRoot} from 'react-dom/client';
import App from './App';
import './index.css';

if (new URLSearchParams(location.search).get('mode')?.match(/^(obs|overlay)$/)) {
  document.documentElement.classList.add('obs');
}
createRoot(document.getElementById('root')!).render(<App/>);
