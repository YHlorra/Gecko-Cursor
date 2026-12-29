import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {defineConfig, type Plugin} from 'vite';

function thirdPartyNotices(standalone: boolean): Plugin {
  const fileName = 'THIRD_PARTY_NOTICES.txt';
  return {
    name: 'gecko-notices',
    apply: 'build',
    generateBundle(_, bundle) {
      const source = readFileSync(fileName, 'utf8');
      if (!standalone) {
        this.emitFile({type: 'asset', fileName, source});
        return;
      }
      // Single-file distributions retain the license text without external links.
      const text = source.split('=== Native desktop only ===')[0]
        .replace(/^Source: .+$/gm, '').replace(/ \(https?:\/\/[^)]+\)/g, '');
      for (const entry of Object.values(bundle)) {
        if (entry.type === 'chunk' && entry.isEntry) entry.code += '\n/*!\n' + text + '\n*/\n';
      }
    },
  };
}

// Only icons imported by the current entry are rendered. Freeze the named
// outline components at rest instead of shipping the hover engine on mobile.
function staticKubai(): Plugin {
  const prefix = 'kubai-icons-react/line/icons/';
  return {
    name: 'gecko-static-kubai',
    enforce: 'pre',
    resolveId(id) {
      if (id.startsWith(prefix)) return '\0' + id;
    },
    async load(id) {
      if (!id.startsWith('\0' + prefix)) return;
      const name = id.slice(1 + prefix.length);
      if (!/^[a-z0-9-]+$/.test(name)) throw new Error('Invalid Kubai icon name');
      const {default: Icon} = await import(id.slice(1));
      const svg = renderToStaticMarkup(createElement(Icon, {trigger: 'none'}));
      if (!svg.includes('viewBox="0 0 24 24"')) throw new Error('Unexpected icon geometry: ' + name);
      const inner = svg.slice(svg.indexOf('>') + 1, svg.lastIndexOf('</svg>'))
        .replace(/ data-l="[^"]*"/g, '');
      return [
        "import {staticOutline} from '/src/ui/staticOutline';",
        'export default /*#__PURE__*/ staticOutline(' + JSON.stringify(name) + ',' + JSON.stringify(inner) + ');',
      ].join('\n');
    },
  };
}

// Keep readable shader sources in the project. Drop GLSL line comments and
// redundant spaces in the two shader literals only, preserving preprocessor lines.
function compactShaders(): Plugin {
  return {
    name: 'gecko-compact-shaders',
    apply: 'build',
    enforce: 'pre',
    transform(source, id) {
      if (!id.endsWith('/geckoScene.ts')) return;
      return source.replace(/`#version 300 es[^`]*`/g, shader =>
        shader.replace(/\/\/[^\n]*/g, '').replace(/[ \t]+/g, ' ')
          .replace(/ *([=;,{}()\[\]]) */g, '$1').replace(/\n\s*\n/g, '\n'));
    },
  };
}

export default defineConfig(({mode}) => {
  const mini = mode === 'minitool';
  const portable = mode === 'portable';
  return {
    base: './',
    plugins: [staticKubai(), compactShaders(), thirdPartyNotices(mini || portable), react(), !mini && tailwindcss()],
    resolve: {dedupe: ['react', 'react-dom']},
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    ...(mini || portable) && {
      publicDir: false,
      define: {'process.env.NODE_ENV': '"production"'},
      build: {
        outDir: mini ? 'artifacts/minitool' : '.work/portable',
        rolldownOptions: {output: {codeSplitting: false}},
        target: ['es2017', 'chrome61'],
        cssTarget: 'chrome61',
        lib: {
          entry: mini ? 'src/minitool.tsx' : 'src/main.tsx', name: 'GeckoCursor', formats: ['iife'] as ['iife'],
          fileName: () => 'app.js', cssFileName: 'app',
        },
      },
    },
  };
});
