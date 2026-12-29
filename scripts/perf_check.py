"""Measure a production build with a cold Chrome profile and a loopback gzip server.
No external API, tracking, private browser profile, system cursor changes or app hooks.
Example: python scripts/perf_check.py --build before=.work/before/dist --build after=dist
"""
import argparse
import gzip
import hashlib
import json
import mimetypes
import os
import threading
from contextlib import contextmanager
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from statistics import median
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

# Speed in kbit/s. Throttle Chromium's renderer only. SwiftShader is an extra
# graphics stress test, not a model of any particular phone.
PROFILES = {
    "normal": dict(width=1366, height=820, dpr=1, cpu=1),
    "weak": dict(width=390, height=844, dpr=2, cpu=1, down=400, rtt=300),
    "slow": dict(width=390, height=844, dpr=2, cpu=6),
    "combined": dict(width=390, height=844, dpr=2, cpu=6, down=400, rtt=300),
    "software": dict(width=390, height=844, dpr=2, cpu=4, software=True),
}
FLAGS = ['--no-first-run', '--mute-audio', '--disable-background-networking', '--disable-sync']
QUERY = '?m=tangerine&seed=1024'


@contextmanager
def serve(folder):
    # Only serve the named static build. No directory index, traversal, or symlinks.
    data = {}
    for p in folder.rglob('*'):
        if not p.is_file() or p.is_symlink() or not p.resolve().is_relative_to(folder.resolve()):
            continue
        kind = {'.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html',
                '.svg': 'image/svg+xml'}.get(p.suffix, mimetypes.guess_type(p.name)[0])
        raw = p.read_bytes()
        compress = p.suffix in ('.html', '.js', '.css', '.svg')
        data['/' + p.relative_to(folder).as_posix()] = (
            gzip.compress(raw, 6, mtime=0) if compress else raw, kind, compress)
    data['/'] = data['/index.html']

    class Static(BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'

        def do_GET(self):
            path = urlsplit(self.path).path
            if path not in data:
                self.send_error(404)
                return
            raw, kind, compressed = data[path]
            self.send_response(200)
            self.send_header('Content-Type', kind or 'application/octet-stream')
            self.send_header('Content-Length', str(len(raw)))
            if compressed:
                self.send_header('Content-Encoding', 'gzip')
            self.send_header('Cache-Control', 'public, max-age=600')
            self.end_headers()
            try:
                self.wfile.write(raw)
            except (ConnectionResetError, BrokenPipeError):
                pass

        def log_message(self, *args):
            pass

    with ThreadingHTTPServer(('127.0.0.1', 0), Static) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield 'http://127.0.0.1:%d/' % server.server_port
        finally:
            server.shutdown()
            thread.join()


PROBE = r"""
(() => {
  const now = () => performance.now();
  const p = window.stats = {contexts:0, links:0, draws:0, tasks:[], lost:0,
      sql:0, idb:0, api:0, frames:[], switches:[], uniformCalls:0};
  let start=0, awaiting=true;
  const wrap = (o,k,call) => {
    const old=o?.[k];
    if (typeof old==='function') o[k]=function(...args){ return call.call(this,old,args); };
  };
  const count=(o,k,key)=>wrap(o,k,function(fn,args){p[key]++;return fn.apply(this,args)});
  count(window,'fetch','api');
  count(XMLHttpRequest.prototype,'send','api');
  count(window,'openDatabase','sql');
  count(window.IDBFactory?.prototype,'open','idb');
  new PerformanceObserver(list=>{for(const e of list.getEntries())p.tasks.push([e.startTime,e.duration])})
    .observe({type:'longtask',buffered:true});
  const ctx=HTMLCanvasElement.prototype;
  wrap(ctx,'getContext',function(fn,args){
    if (args[0]!=='webgl2')return fn.apply(this,args);
    const t=now(), gl=fn.apply(this,args);
    p.contexts++;
    if (p.contexts===1){p.contextAt=t;p.contextMs=now()-t;}
    this.addEventListener('webglcontextlost',()=>p.lost++);
    return gl;
  });
  const gp=WebGL2RenderingContext.prototype;
  for(const k of ['uniform1fv','uniform2fv','uniform3fv','uniform4fv','uniformMatrix3fv'])count(gp,k,'uniformCalls');
  wrap(gp,'linkProgram',function(fn,args){p.linkAt??=now();p.links++;return fn.apply(this,args);});
  // Measure completion with a nonblocking fence only for the first frame of each
  // view. Polling adds a small, identical timer quantization to both builds.
  wrap(gp,'drawArrays',function(fn,args){
    const t=now(), r=fn.apply(this,args);
    p.draws++;
    if (p.motion) p.frames.push(t);
    if (!awaiting || !this.canvas.isConnected) return r;
    awaiting=false;
    const gl=this, entry={submit:now()-start, size:[gl.drawingBufferWidth,gl.drawingBufferHeight], contexts:p.contexts,links:p.links};
    const selector = gl.canvas.closest('[data-testid="desktop-stage"]')?'desktop-stage':'pet-stage';
    const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
    if (!fence)throw new Error('WebGL fence unavailable');
    gl.flush();
    const base=start;
    const poll=()=>{
      if(gl.isContextLost())return;
      if(gl.getSyncParameter(fence,gl.SYNC_STATUS)===gl.UNSIGNALED){setTimeout(poll,3);return;}
      entry.gpu=now()-base;
      gl.deleteSync(fence);
      if(!p.first){
        const ext=gl.getExtension('WEBGL_debug_renderer_info');
        p.renderer=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
      }
      const presented=()=>{
        if(gl.canvas.closest('[data-testid="'+selector+'"]')?.dataset.renderMode!=='sdf'){
          requestAnimationFrame(presented);return;
        }
        entry.ready=now()-base;
        entry.view=selector;
        if (!p.first) p.first=entry;
        else p.switches.push(entry);
      };
      requestAnimationFrame(presented);
    };
    setTimeout(poll,3);
    return r;
  });
  p.go=i=>{
    const b=document.querySelectorAll('nav button')[i];
    if (!b || b.hasAttribute('aria-current'))throw new Error('wrong view');
    start=now(); awaiting=true;
    b.click();
  };
  const early=()=>{
    const preview=document.querySelector('.pet-preview');
    if(preview?.complete && preview.naturalWidth && preview.getBoundingClientRect().width>0)p.preview=now();
    if(!p.preview && !p.first) requestAnimationFrame(early);
  };
  requestAnimationFrame(early);
})();
"""

MOTION = r"""
async (ms)=>{
  const p=window.stats, stage=document.querySelector('[data-testid=pet-stage]');
  const rect=stage.getBoundingClientRect();
  let frame=0;
  const t0=performance.now(), u=p.uniformCalls;
  p.motion=true;
  await new Promise(resolve=>{
    const move=()=>{
      const t=performance.now()-t0;
      if(t>ms) {resolve();return;}
      const x=rect.left+rect.width*(.5+.27*Math.sin(t*.004));
      const y=rect.top+rect.height*(.5+.22*Math.cos(t*.005));
      stage.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerId:1,pointerType:'mouse',
          isPrimary:true,clientX:x,clientY:y}));
      frame++;
      requestAnimationFrame(move);
    };
    requestAnimationFrame(move);
  });
  p.motion=false;
  p.motionCalls=p.uniformCalls-u;p.moves=frame;p.motionMs=performance.now()-t0;
}
"""

def measure(pw, root, cfg, switches, motion_ms):
    flags = list(FLAGS)
    if cfg.get('software'):
        flags += ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
    with serve(root) as url:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROME') or None,
                                     headless=True, args=flags)
        try:
            page = browser.new_page(viewport=dict(width=cfg['width'],height=cfg['height']),
                                    is_mobile=cfg['width'] < 600, device_scale_factor=cfg['dpr'])
            page.set_default_timeout(50000)
            cdp = page.context.new_cdp_session(page)
            cdp.send('Network.enable')
            cdp.send('Emulation.setCPUThrottlingRate', {'rate': cfg['cpu']})
            if 'rtt' in cfg:
                cdp.send('Network.emulateNetworkConditions',dict(offline=False,latency=cfg['rtt'],
                         downloadThroughput=cfg['down']*125,uploadThroughput=cfg['down']*125))
            external, errors = [], []
            page.on('pageerror', lambda e:errors.append(str(e)))
            page.on('request',lambda req:external.append(req.url) if
                    req.url.startswith('http') and not req.url.startswith(url) else None)
            page.add_init_script(PROBE)
            page.goto(url+QUERY,wait_until='commit')
            page.wait_for_function("window.stats?.first")
            page.wait_for_timeout(180)
            page.evaluate("""()=>{
              const p=window.stats;
              p.fcp=performance.getEntriesByName('first-contentful-paint')[0]?.startTime;
              p.resources=()=>[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')]
                .filter(e=>e.name.startsWith(location.origin)).map(e=>({
                  name:new URL(e.name).pathname,t:e.startTime,end:e.responseEnd,ms:e.duration,
                  bytes:e.encodedBodySize,transfer:e.transferSize,initiator:e.initiatorType}));
              p.initial=p.resources();
            }""")
            page.evaluate(MOTION,motion_ms)
            # First switch pays the demo's one-time JS load. Report it separately.
            for i in range(switches):
                page.wait_for_timeout(120)
                page.evaluate("i=>window.stats.go(i)",1-i%2)
                page.wait_for_function("n=>window.stats.switches.length===n",arg=i+1)
            page.wait_for_timeout(120)
            row=page.evaluate("""()=>{const p=window.stats;p.all=p.resources();
                 delete p.go;delete p.resources;return p}""")
            row.update(chrome=browser.version, observed=datetime.now(timezone.utc).isoformat())
            assert not external and not errors,(external,errors)
            assert row['first']['size'][0]>0 and row['first']['size'][1]>0
            if cfg.get('software'):
                assert 'swiftshader' in row['renderer'].lower(),row['renderer']
            assert row['first']['view']=='pet-stage'
            assert [s['view'] for s in row['switches']]==[
                'desktop-stage' if i%2==0 else 'pet-stage' for i in range(switches)]
            return row
        finally:
            browser.close()


def metrics(r):
    intervals=[b-a for a,b in zip(r['frames'],r['frames'][1:])]
    samples=r['switches'][1:]
    initial=[e for e in r['initial'] if e['transfer']]
    all_requests=[e for e in r['all'] if e['transfer']]
    return {'fcp':r.get('fcp'), 'previewDecoded':r.get('preview'),
        'firstGpu':r['first']['gpu'], 'firstReady':r['first']['ready'],
        'motionFps':1000*len(r['frames'])/r['motionMs'],
        'frameP95':sorted(intervals)[int(.95*len(intervals))] if intervals else None,
        'firstDemo':r['switches'][0]['gpu'] if r['switches'] else None,
        'firstDemoReady':r['switches'][0]['ready'] if r['switches'] else None,
        'uniformCallsPerFrame':r['motionCalls']/len(r['frames']) if r['frames'] else None,
        'switchGpu':median(s['gpu'] for s in samples) if samples else None,
        'switchReady':median(s['ready'] for s in samples) if samples else None,
        'contexts':r['contexts'], 'links':r['links'], 'http':len(initial),
        'bytes':sum(e['bytes'] for e in initial), 'allHttp':len(all_requests),
        'allBytes':sum(e['bytes'] for e in all_requests), 'api':r['api'],'idb':r['idb'],'sql':r['sql']}


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--build', action='append',default=[],help='name=directory, repeat for interleaved A/B')
    ap.add_argument('--profiles',nargs='+',choices=PROFILES,default=list(PROFILES))
    ap.add_argument('--runs',type=int,default=3)
    ap.add_argument('--switches',type=int,default=6)
    ap.add_argument('--motion-ms',type=int,default=1800)
    ap.add_argument('--out',type=Path,default=Path('artifacts/qa/perf.json'))
    args=ap.parse_args()
    if min(args.runs, args.motion_ms) < 1 or args.switches < 0:
        ap.error('Use positive runs and motion time, and a nonnegative switch count.')
    builds=dict(x.split('=',1) for x in args.build or ['current=dist'])
    for folder in builds.values():
        if not (Path(folder)/'index.html').is_file(): ap.error(f'No production index in {folder}')
    result={'profiles':{k:PROFILES[k] for k in args.profiles},'switches':args.switches,
            'motionMs':args.motion_ms, 'runs':args.runs, 'data':[],
            'indexSha256':{k:hashlib.sha256((Path(v)/'index.html').read_bytes()).hexdigest()
                           for k,v in builds.items()}}
    args.out.parent.mkdir(exist_ok=True,parents=True)
    with sync_playwright() as pw:
        for n in range(args.runs):
            for name in args.profiles:
                for label in list(builds)[::-1 if n%2 else 1]:
                    row=measure(pw,Path(builds[label]),PROFILES[name],args.switches,args.motion_ms)
                    stats=metrics(row)
                    result['data'].append(dict(profile=name,build=label,iteration=n+1,
                                               stats=stats,raw=row))
                    args.out.write_text(json.dumps(result,indent=2)+'\n',encoding='utf8')
                    print(name,label,n+1,{k:round(v,1) for k,v in stats.items() if v is not None},flush=True)


if __name__=='__main__':
    main()
