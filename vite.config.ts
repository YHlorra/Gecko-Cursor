import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';
import { lineIconMarkup } from 'kubai-icons/runtime';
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
  const prefix = 'virtual:kubai-line/';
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
      const {default: icon} = await import('kubai-icons/line/icons/' + name);
      const inner = lineIconMarkup(icon).replace(/ data-l="[^"]*"/g, '')
        .replaceAll('__K__', 'kubai-' + name);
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

// Start both downloads on the first request. The smaller 3D entry can run
// as soon as it arrives. Standalone builds already have a single script.
function preloadInterface(): Plugin {
  return {
    name: 'gecko-preload-ui',
    apply: 'build',
    transformIndexHtml(html, {bundle}) {
      const ui = Object.values(bundle ?? {}).find(chunk =>
        chunk.type === 'chunk' && chunk.facadeModuleId?.endsWith('/mount.tsx'));
      if (!ui) return;
      // The small loading message has its own styles. A body stylesheet lets
      // the browser paint that message before the rest of the CSS arrives.
      const css = html.match(/<link rel="stylesheet"[^>]*>/g);
      const marker = '<!-- web-opening -->';
      if (css?.length === 1 && html.includes(marker)) {
        html = html.replace(css[0], '').replace(marker, () => css[0] + marker);
      }
      return {
        html,
        tags: [{
          tag: 'link', injectTo: 'head',
          attrs: {rel: 'modulepreload', crossorigin: '', href: './' + ui.fileName},
        }],
      };
    },
  };
}

export default defineConfig(({mode}) => {
  const mini = mode === 'minitool';
  const portable = mode === 'portable';
  return {
    base: './',
    plugins: [staticKubai(), compactShaders(), thirdPartyNotices(mini || portable),
      !mini && !portable && preloadInterface(), !mini && tailwindcss()],
    // Scan the app entries only. Local QA builds and the Rust toolchain
    // contain their own HTML files, unrelated to Vite's dependency graph.
    optimizeDeps: {entries: ['index.html', 'src/minitool.tsx']},
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {
        ignored: ['**/.work/**', '**/artifacts/**', '**/gecko-cursor/target/**'],
      },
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
