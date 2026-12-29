// Standalone browser preview. The mini-tool ZIP deliberately uses external scripts.
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
const read = name => readFileSync(name, 'utf8');
const icon = readFileSync('gecko-cursor/brand/tray.png').toString('base64');
const css = read('.work/portable/app.css');
const js = read('.work/portable/app.js').replace(/<\/script/gi, '<\\/script');
const html = read('index.html')
  .replace(/<!-- web-opening -->[\s\S]*?<!-- \/web-opening -->/, '')
  .replace('./gecko-cursor/brand/tray.png?inline', 'data:image/png;base64,' + icon)
  .replace('</head>', () => '<style>' + css + '</style></head>')
  .replace('<script type="module" src="./src/main.tsx"></script>', () => '<script>' + js + '</script>');
mkdirSync('artifacts', {recursive:true});
writeFileSync('artifacts/GeckoCursor.html', html);
