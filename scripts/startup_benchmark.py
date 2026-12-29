"""Compare offline builds using fresh Chromium profiles and a real GPU completion fence."""
import argparse
import json
import os
from pathlib import Path
from statistics import median

from playwright.sync_api import sync_playwright

# FCP is browser content, which may include text. Probe the first actual WebGL
# draw separately. Never force a synchronous readPixels or finish on startup.
PROBE = """
const timing = window.boot = {fallbackPaints:0, draws:0};
const now = () => Math.round(performance.now());
const canvas = HTMLCanvasElement.prototype;
const getContext = canvas.getContext;
canvas.getContext = function(type,...args) {
  if (type === 'webgl2') timing.contextStart = now();
  const result = getContext.call(this,type,...args);
  if (type === 'webgl2') timing.contextEnd = now();
  return result;
};
const ctx = CanvasRenderingContext2D.prototype;
const paint = ctx.fill;
ctx.fill = function(...args){
  if (!timing.draws && this.canvas.closest('[data-render-mode], [data-testid=obs-overlay-stage]')) timing.fallbackPaints++;
  return paint.apply(this,args);
};
const glp = WebGL2RenderingContext.prototype;
const link = glp.linkProgram;
glp.linkProgram = function(program) {
  timing.linkStart = now();
  return link.call(this,program);
};
const draw = glp.drawArrays;
glp.drawArrays = function(...args) {
  draw.apply(this,args);
  if (++timing.draws !== 1) return;
  timing.draw = now();
  timing.buffer = [this.drawingBufferWidth,this.drawingBufferHeight];
  const fence = this.fenceSync(this.SYNC_GPU_COMMANDS_COMPLETE,0);
  this.flush();
  const poll = () => {
    if (this.isContextLost()) throw new Error('Lost WebGL during startup');
    if (this.getSyncParameter(fence,this.SYNC_STATUS) === this.UNSIGNALED) {
      setTimeout(poll,5);
      return;
    }
    timing.gpu = now();
    this.deleteSync(fence);
    const info = this.getExtension('WEBGL_debug_renderer_info');
    timing.renderer = info && this.getParameter(info.UNMASKED_RENDERER_WEBGL);
    requestAnimationFrame(() => {
      timing.nextFrame = now();
      timing.fcp = Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime || 0);
    });
  };
  setTimeout(poll,5);
};
"""


def measure(browser, url):
    page = browser.new_page(viewport={'width': 1366, 'height': 820}, device_scale_factor=1)
    requests = []
    page.on('request', lambda req: requests.append(req.url) if req.url.startswith('http') else None)
    page.add_init_script(PROBE)
    try:
        page.goto(url, wait_until='commit')
        page.wait_for_function('!!boot.nextFrame', timeout=45000)
        assert not requests, 'Unexpected external request'
        return page.evaluate('boot')
    finally:
        page.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--before', type=Path, help='Optional saved copy of an earlier offline HTML build')
    parser.add_argument('--runs', type=int, default=5)
    parser.add_argument('--software', action='store_true', help='Use SwiftShader in the isolated test process')
    parser.add_argument('--out', type=Path, default=Path('artifacts/qa/startup.json'))
    args = parser.parse_args()
    if args.runs < 1:
        parser.error('--runs must be positive')
    files = {'current': Path('artifacts/GeckoCursor.html')}
    if args.before:
        files['previous'] = args.before
    results = {key: [] for key in files}
    flags = ['--no-first-run', '--disable-sync', '--mute-audio', '--disable-background-networking']
    if args.software:
        flags += ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
    with sync_playwright() as pw:
        for iteration in range(args.runs):
            for key in list(files)[::1 if iteration % 2 else -1]:
                browser = pw.chromium.launch(executable_path=os.getenv('CHROME') or None,
                                             headless=True, args=flags)
                try:
                    url = files[key].resolve(strict=True).as_uri() + '?m=tangerine&seed=1024'
                    cold = measure(browser, url)
                    warm = measure(browser, url)
                    if key == 'current':
                        assert cold['fallbackPaints'] == warm['fallbackPaints'] == 0
                    results[key].append({'chrome': browser.version, 'cold': cold, 'warm': warm})
                    print(key, iteration + 1, cold['gpu'], warm['gpu'], 'ms', flush=True)
                finally:
                    browser.close()
                args.out.parent.mkdir(parents=True, exist_ok=True)
                args.out.write_text(json.dumps(results, indent=2), encoding='utf8')
    for key, records in results.items():
        for mode in ['cold','warm']:
            values = [run[mode] for run in records]
            stats = {k: median(v[k] for v in values) for k in ('fcp','draw','gpu','fallbackPaints')}
            stats['linkToDraw'] = median(v['draw'] - v['linkStart'] for v in values)
            print(key, mode, 'median', stats)


if __name__ == '__main__':
    main()
