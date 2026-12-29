"""Exercise actual offline assets with a private, silent Chromium. Never contact a host."""
import argparse
import base64
import json
import os
import struct
import subprocess
import zipfile
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--out', default='artifacts/qa')
parser.add_argument('--quick', action='store_true')
parser.add_argument('--native-frames', type=Path, help='Compare the real desktop hidden_gpu captures to WebGL')
options = parser.parse_args()
out = Path(options.out)
out.mkdir(parents=True, exist_ok=True)
package = zipfile.ZipFile('artifacts/GeckoCursor-XHS.zip')
assert sorted(package.namelist()) == ['app.css', 'app.js', 'index.html']
assert not package.testzip()
assert all(info.external_attr >> 28 != 10 for info in package.infolist())

init = """
window.probe={context:0, drawn:0, clear:0, encode:0, frames:[], methods:[], seeds:[], errors:[], tasks:[]};
const st=window.probe;
st.raf=0;
const originalRaf=window.requestAnimationFrame.bind(window);
window.requestAnimationFrame=callback=>{st.raf++;return originalRaf(callback)};

const wrap=(obj,key,called)=>{const orig=obj[key];obj[key]=function(...args){return called.call(this,orig,args)}};
wrap(HTMLCanvasElement.prototype,'toBlob',function(fn,args){st.encode++;return fn.apply(this,args)});
const contexts=new WeakSet();
wrap(HTMLCanvasElement.prototype,'getContext',function(fn,args){
  if(args[0]!=='webgl2')return fn.apply(this,args);
  if(window.noGL)return null;
  const gl=fn.apply(this,args);
  if(gl&&!contexts.has(gl)){st.context++;contexts.add(gl)}
  return gl;
});
const glp=WebGL2RenderingContext.prototype;
wrap(glp,'clear',function(fn,args){st.clear++;return fn.apply(this,args)});
wrap(glp,'linkProgram',function(fn,args){st.links=(st.links||0)+1;return fn.apply(this,args)});
wrap(glp,'drawArrays',function(fn,args){st.drawn++;return fn.apply(this,args)});
wrap(glp,'getUniformLocation',function(fn,args){const value=fn.apply(this,args);if(value)value._n=args[1];return value});
for (const name of ['fill','stroke','drawImage','fillRect']) {
  wrap(CanvasRenderingContext2D.prototype,name,function(fn,args){
    if(this.canvas.closest('[data-render-mode], [data-testid=obs-overlay-stage]')) st.petVectorPaints = (st.petVectorPaints||0)+1;
    return fn.apply(this,args);
  });
}
wrap(glp,'uniform1fv',function(fn,args){
  if(args[0]?._n==='uSeed' && st.seeds.at(-1)!==args[1][0])st.seeds.push(args[1][0]);
  return fn.apply(this,args);
});
new PerformanceObserver(l=>l.getEntries().forEach(e=>st.tasks.push(Math.round(e.duration)))).observe({entryTypes:['longtask']});
new MutationObserver(list=>{for (const r of list)st.frames.push([Math.round(performance.now()),r.target.dataset.frameMs])})
  .observe(document,{attributes:true,attributeFilter:['data-frame-ms'],subtree:true});
"""
mock = """
const storage = new Map();
window.xhs = {
  launchOptions:{miniToolEnv:{buildVersion:9620001}},
  miniTool: {
    async getWindowInfo(){return {menuButtons:{capsule:{width:84,height:32,bottom:48}},windowHeight:innerHeight,safeArea:{top:22,bottom:innerHeight-15}}},
    async getStorage({key}){probe.reads=(probe.reads||0)+1;return {data:storage.get(key)||null}},
    async setStorage({key,data}){probe.writes=(probe.writes||0)+1;storage.set(key,data);probe.saved=data;return {errMsg:"setStorage:ok"}},
    async saveMediaToPhotosAlbum({items}) {
      probe.methods.push(['save',items[0].type,items[0].filePath.slice(0,22)]);
      return {results:[{errCode:window.deny?15101:0}]};
    },
    async share({type,image_resource}){probe.methods.push(['share',type,image_resource.slice(0,22)])},
    async postNote({title,pageType,mediaInfo}){probe.methods.push(['post',pageType,mediaInfo.image_resources[0].url.slice(0,22)])}
  }
}
"""
def shot(page, label):
    page.evaluate("document.fonts.ready")
    page.screenshot(path=out / (label + '.png'), scale='css', full_page=True)

def check_brand(browser):
    brand = Path('gecko-cursor/brand')
    tray = (brand/'tray.png').read_bytes()
    logo = (brand/'logo.webp').read_bytes()
    portable = Path('artifacts/GeckoCursor.html').read_bytes()
    assert base64.b64encode(logo) in package.read('app.js')
    assert base64.b64encode(logo) in portable and base64.b64encode(tray) in portable
    assert [p.read_bytes() for p in Path('dist/assets').glob('logo-*.webp')] == [logo]
    assert b'data:image/png;base64,'+base64.b64encode(tray) in Path('dist/index.html').read_bytes()
    ico = (brand/'GeckoCursor.ico').read_bytes()
    assert struct.unpack_from('<HHH', ico) == (0, 1, 7)
    images = {}
    for i in range(7):
        w, h, length, start = struct.unpack_from('<BB6xII', ico, 6 + i*16)
        png = ico[start:start+length]
        size = w or 256
        assert w == h and struct.unpack('>II', png[16:24]) == (size, size)
        images[size] = png
    assert sorted(images) == [16,24,32,48,64,128,256] and images[32] == tray
    icns = (brand/'GeckoCursor.icns').read_bytes()
    assert struct.unpack_from('>4sI', icns) == (b'icns', len(icns))
    offset = 8
    for n in [16,32,64,128,256,512,1024]:
        length = struct.unpack_from('>I', icns, offset + 4)[0]
        data = icns[offset+8:offset+length]
        assert struct.unpack('>II', data[16:24]) == (n,n)
        if n in images:
            assert data == images[n]
        offset += length
    assert offset == len(icns)
    page = browser.new_page(viewport={'width': 560, 'height': 352}, device_scale_factor=1)
    icons = ''.join(f'<div><img width="{n}" height="{n}" src="data:image/png;base64,{base64.b64encode(images[n]).decode()}"><span>{n} px</span></div>'
                    for n in [128,64,48,32,24,16])
    page.set_content('<style>body{margin:0;font:12px Segoe UI,sans-serif}section{display:flex;'
                     'justify-content:space-evenly;align-items:center;height:176px;background:#faf7f2;color:#59351f}'
                     'section+section{background:#282628;color:#fff3df}div{display:grid;gap:7px;justify-items:center}'
                     '</style><section>' + icons + '</section><section>' + icons + '</section>')
    assert page.evaluate('Array.from(document.images).every(img=>img.naturalWidth===img.width)')
    shot(page, 'brand')
    page.close()
    print('brand PNG, ICO, ICNS, website, portable and mini-tool matched')

def wait_pose(page):
    # The mini-tool's CSP forbids compiling predicates from strings.
    page.wait_for_selector('[data-frame-ms]', state='attached')
    page.wait_for_timeout(180)

def show(page, selector, state):
    page.wait_for_selector(f'{selector}[data-render-mode="{state}"]', state='attached', timeout=18000)

def during(page):
    return page.evaluate("""()=>({first:probe.frames[0], draws:probe.drawn,
        dimensions:[document.body.scrollWidth,document.body.scrollHeight],
        contexts:probe.context,encodes:probe.encode,seed:probe.seeds,tasks:probe.tasks})""")

def exact(page, text):
    return page.get_by_role('button',name=text,exact=True).first

def open_page(browser, width, height, mini=False, bridge=False, fallback=False, query='', hold_ui=False, hidden=False, stall_frames=False):
    page = browser.new_page(viewport={'width':width,'height':height}, device_scale_factor=2 if width<640 else 1,
                            has_touch=width<640, is_mobile=width<640, accept_downloads=False)
    page.set_default_timeout(18000)
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('console',lambda msg: errors.append(msg.text[:130]) if msg.type=='error' or 'INVALID_' in msg.text else None)
    def intercept(route):
        url=urlsplit(route.request.url)
        if url.hostname!='gecko.test' or '..' in url.path:
            errors.append('Unexpected request '+route.request.url[:100])
            route.abort()
            return
        name=url.path.lstrip('/') or 'index.html'
        if mini:
            route.fulfill(body=package.read(name),content_type={'css':'text/css','js':'application/javascript','html':'text/html; charset=utf-8'}[name.split('.')[-1]],
                          headers={'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'"})
        elif hold_ui and name.startswith('assets/mount-') and name.endswith('.js'):
            # Keep the UI pending independently of machine speed. The actual
            # production entry must prepare WebGL without mounting a second pet.
            gate = b'await new Promise(done=>window.mountNow=done);\n'
            route.fulfill(body=gate+(Path('dist')/name).read_bytes(), content_type='text/javascript')
        else:
            route.fulfill(path=str(Path('dist')/name))
    page.route('**/*',intercept)
    page.add_init_script(init + (mock if bridge else '') + ('window.noGL=true;' if fallback else ''))
    if hidden:
        page.add_init_script("Object.defineProperty(document,'hidden',{configurable:true,value:true})")
    if stall_frames:
        # A compositor which hasn't delivered its first callback must not block
        # the interface or create a second renderer when the callback resumes.
        page.add_init_script("""(()=>{
          const raf=window.requestAnimationFrame, cancel=window.cancelAnimationFrame;
          const queue=new Map();
          let id=0;
          window.requestAnimationFrame=cb=>{queue.set(++id,cb);return id;};
          window.cancelAnimationFrame=i=>queue.delete(i);
          window.resumeFrames=()=>{
            window.requestAnimationFrame=raf;
            window.cancelAnimationFrame=cancel;
            for(const cb of queue.values())window.requestAnimationFrame(cb);
            queue.clear();
          };
        })()""")
    page.goto('https://gecko.test/'+query,wait_until='commit' if hold_ui else 'networkidle',timeout=60000)
    if stall_frames:
        page.wait_for_function("probe.links===1 && document.querySelector('[data-testid=pet-stage]')!==null", polling=50)
        assert not page.evaluate("probe.drawn")
        page.evaluate("resumeFrames()")
    if hold_ui:
        page.wait_for_function('!!window.mountNow')
        return page
    if fallback:
        if 'mode=obs' not in query:
            show(page,'[data-testid=pet-stage]', 'unavailable')
    else:
        wait_pose(page)
    return page

def picture(page, kind, filename):
    page.locator('.photo-frame.'+kind+' img').wait_for()
    data = page.locator('.photo-frame.'+kind+' img').get_attribute('src')
    raw = base64.b64decode(data.split(',', 1)[1])
    assert struct.unpack('>II',raw[16:24]) == ((900,1200) if kind=='card' else (512,512))
    (out/(filename+'.png')).write_bytes(raw)

def check_lifecycle(page):
    details = page.evaluate("""async()=>{
      const c=document.querySelector('[data-testid=gecko-sdf-canvas]');
      const gl=c.getContext('webgl2'), ext=gl.getExtension('WEBGL_lose_context');
      if (!ext) return false;
      window._context=gl;
      window._ext=ext;
      ext.loseContext();
      return true;
    }""")
    assert details, "context loss extension not supported"
    show(page,'[data-testid=pet-stage]','loading')
    page.wait_for_timeout(300)
    assert exact(page,'生成领养证').is_disabled()
    assert not page.evaluate('probe.petVectorPaints || 0')
    shot(page,'lost-context')
    page.evaluate("window._ext.restoreContext()")
    show(page,'[data-testid=pet-stage]','sdf')
    page.wait_for_timeout(500)
    status = page.evaluate("""()=>({
      ready:!_context.isContextLost() && !!_context.getParameter(_context.CURRENT_PROGRAM),
      error:_context.getError()
    })""")
    assert status['ready'] and status['error']==0, status
    print('context recovery',status,flush=True)
    shot(page,'restored')
    for w,h in [(320,568),(375,812),(768,1024),(1280,720)]:
        page.set_viewport_size({'width':w,'height':h})
        page.wait_for_timeout(200)
        assert page.evaluate('document.body.scrollWidth<=innerWidth'), (w, 'horizontal overflow')
        shot(page, 'web-'+str(w))

def check_first_content(browser):
    # Hold all external resources: the original HTML alone must be enough for
    # a visible loading message, or a transparent OBS source.
    for mode in ('', 'obs', 'overlay'):
        p = browser.new_page(viewport={'width':390, 'height':844}, is_mobile=True)
        pending = []
        released = False
        def hold(route):
            if route.request.resource_type == 'document':
                route.fulfill(path='dist/index.html')
            elif released:
                route.abort()
            else:
                pending.append(route)
        p.route('**/*', hold)
        p.goto('https://gecko.test/?mode='+mode, wait_until='commit')
        p.wait_for_function("!!document.querySelector('#root .loading')")
        if mode:
            assert p.locator('.loading').is_hidden()
            assert p.evaluate("getComputedStyle(document.documentElement).backgroundColor==='rgba(0, 0, 0, 0)'")
        else:
            p.wait_for_function("performance.getEntriesByName('first-contentful-paint').length>0")
            assert p.get_by_role('status').is_visible()
            assert '正在唤醒' in p.get_by_role('status').inner_text()
        assert not p.locator('canvas').count()
        # Settle the intercepted downloads before closing their page. Otherwise
        # Playwright may leave an asynchronous route handler behind.
        released = True
        for route in pending:
            route.abort()
        p.unroute_all(behavior='wait')
        p.close()
    print('first content without external CSS or JS and transparent OBS startup passed',flush=True)

def check_inputs(page):
    # Exercise native input events, IME confirmation, focus and state retention.
    nickname=page.get_by_label('守宫昵称')
    nickname.fill('栗子')
    nickname.dispatch_event('keydown', {'key':'Enter', 'isComposing':True})
    assert nickname.evaluate('el=>el===document.activeElement')
    nickname.press('Enter')
    assert nickname.evaluate('el=>el!==document.activeElement')
    page.wait_for_function("new URLSearchParams(location.search).get('n')==='栗子'")
    opener=exact(page,'下载桌面版')
    opener.click()
    dialog=page.get_by_role('dialog')
    assert dialog.evaluate('el=>el.contains(document.activeElement)')
    page.keyboard.press('Escape')
    dialog.wait_for(state='detached')
    assert opener.evaluate('el=>el===document.activeElement')
    exact(page,'桌面试玩').click()
    show(page,'[data-testid=desktop-stage]','sdf')
    memo=page.get_by_label('打字测试')
    memo.fill('abc')
    memo.press('End')
    memo.press('d')
    assert memo.input_value()=='abcd'
    exact(page,'领养守宫').click()
    show(page,'[data-testid=pet-stage]','sdf')
    assert nickname.input_value()=='栗子'
    print('IME, nickname, dialog focus, keyboard and navigation state passed',flush=True)

def check_early_gpu(browser):
    for query in ('', '?m=super_snow&seed=1024', '?seed=7345', '?mode=obs'):
        p=open_page(browser,390,844,query=query,hold_ui=True)
        if query=='?mode=obs':
            assert not p.locator('#root').inner_text().strip()
            assert not p.evaluate('probe.context')
        else:
            p.wait_for_function('probe.links===1')
            assert not p.evaluate('probe.drawn')
        if query:
            assert not p.locator('.pet-preview').count()
        else:
            p.wait_for_function("document.querySelector('.opening .pet-preview')?.complete")
            img=p.locator('.opening .pet-preview')
            assert img.evaluate("el=>el.naturalWidth>0")
            shot(p,'opening-early')
        p.evaluate('mountNow()')
        wait_pose(p)
        assert p.evaluate("probe.context===1 && probe.links===1 && probe.drawn>0")
        assert not p.locator('.opening,.pet-preview').count()
        assert p.evaluate('probe.seeds.at(-1)')==(7345 if query=='?seed=7345' else 1024)
        if 'super_snow' in query:
            assert p.get_by_test_id('pet-stage').get_attribute('data-gecko-morph')=='super_snow'
        p.close()
    print('early WebGL handoff, custom pet, custom seed and transparent OBS passed',flush=True)

def check_hidden_start(browser):
    delayed=open_page(browser,390,844,stall_frames=True)
    assert delayed.evaluate("probe.links===1 && probe.context===1 && probe.drawn>0")
    delayed.close()
    print('delayed first animation frame does not block UI or duplicate WebGL',flush=True)
    p = open_page(browser, 390, 844, hold_ui=True, hidden=True)
    assert not p.evaluate('probe.context')
    p.evaluate('mountNow()')
    p.wait_for_selector('[data-testid=pet-stage]')
    # Allow the mounted stage's effects to run while still in the background.
    p.evaluate('()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))')
    assert p.evaluate('probe.context===0 && probe.drawn===0')
    p.evaluate("""()=>{
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    }""")
    show(p,'[data-testid=pet-stage]','sdf')
    assert p.evaluate('probe.context===1 && probe.links===1 && probe.drawn>0')
    p.close()
    print('hidden startup creates no context until visible, then links once',flush=True)

def check_opening(browser):
    # Simulate a slow GPU without timing assumptions. Hold the real program
    # at the link-status check, then verify a gesture and the handoff to 3D.
    page = browser.new_page(viewport={'width': 1366, 'height': 820})
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('request', lambda req: errors.append(req.url) if req.url.startswith('http') else None)
    page.add_init_script(init + """
      window.hold = true;
      const parallel = 0x91b1;
      wrap(glp,'getExtension',function(fn,args){
        const ext = fn.apply(this,args);
        if (args[0] !== 'KHR_parallel_shader_compile') return ext;
        probe.hasParallel = !!ext;
        return ext || {COMPLETION_STATUS_KHR:parallel};
      });
      wrap(glp,'getProgramParameter',function(fn,args){
        if (args[1] === parallel) {
          probe.waiting = true;
          if (hold) return false;
          if (!probe.hasParallel) return true;
        }
        return fn.apply(this,args);
      });
    """)
    page.goto(Path('artifacts/GeckoCursor.html').resolve().as_uri())
    page.wait_for_function("probe.waiting && document.querySelector('.pet-preview')?.naturalWidth > 0")
    stage = page.get_by_test_id('pet-stage')
    assert stage.get_attribute('data-render-mode') == 'preview'
    assert page.evaluate("probe.frames.length===0 && probe.drawn===0")
    stage.screenshot(path=out/'opening.png',scale='css')
    page.evaluate("window.hold=false")
    show(page,'[data-testid=pet-stage]','sdf')
    assert page.evaluate("probe.drawn>0 && !document.querySelector('.pet-preview')")
    stage.screenshot(path=out/'opening-live.png',scale='css')
    # Swap stages before compilation completes. The pending link should finish
    # in the new view without flashing the previous pet or starting over.
    page.reload()
    page.wait_for_function("probe.waiting")
    exact(page,'桌面试玩').click()
    page.wait_for_selector('[data-testid=desktop-stage] canvas',state='attached')
    assert page.evaluate('probe.context===1 && probe.links===1 && !probe.drawn')
    page.evaluate("window.hold=false")
    show(page,'[data-testid=desktop-stage]','sdf')
    assert page.evaluate('probe.context===1 && probe.links===1 && probe.drawn>0')
    page.reload()
    page.wait_for_function("probe.waiting")
    exact(page,'摸摸').click()
    assert stage.get_attribute('data-gecko-behavior')=='happy'
    assert stage.get_attribute('data-render-mode') == 'preview'
    exact(page,'超级雪花').click()
    show(page,'[data-testid=pet-stage]','loading')
    assert not page.locator('.pet-preview').count()
    assert exact(page,'生成领养证').is_disabled() and exact(page,'透明贴纸').is_disabled()
    assert page.evaluate('probe.drawn===0 && !probe.petVectorPaints')
    page.evaluate("window.hold=false")
    show(page,'[data-testid=pet-stage]','sdf')
    assert stage.get_attribute('data-gecko-morph')=='super_snow'
    assert page.evaluate("probe.context===1 && !document.querySelector('.pet-preview') && !probe.petVectorPaints")
    exact(page,'生成领养证').click()
    picture(page,'card','early-card')
    page.keyboard.press('Escape')
    page.close()
    print('cold preview, early gesture, morph, export, 3D handoff passed')

def built_in_only(page):
    assert page.locator('nav[aria-label=主导航] button').all_inner_texts() == ['领养守宫', '桌面试玩']
    assert page.locator('input[type=file]').count() == 0
    assert not page.locator('canvas:not([data-testid=gecko-sdf-canvas])').count()

def demo(page):
    built_in_only(page)
    page.evaluate("""()=>{probe.original=document.querySelector('[data-testid=gecko-sdf-canvas]');
                         probe.initialLinks=probe.links;}""")
    for title,selector in [('桌面试玩','desktop-stage'),('领养守宫','pet-stage')]*3:
        exact(page,title).click()
        show(page,'[data-testid='+selector+']','sdf')
        reuse=page.evaluate("""()=>[probe.context,probe.links-probe.initialLinks,
            document.querySelectorAll('canvas').length,
            document.querySelector('canvas')===probe.original,probe.original.style.visibility]""")
        assert reuse==[1,0,1,True,'visible'],(title,reuse)
    exact(page,'桌面试玩').click()
    page.wait_for_selector('[data-testid=desktop-stage]')
    tray = exact(page,'打开托盘菜单').locator('img')
    assert tray.get_attribute('src') == page.locator('.brand img').get_attribute('src')
    page.wait_for_function("probe.frames.length>5")
    page.wait_for_timeout(300)
    show(page,'[data-testid=desktop-stage]','sdf')
    built_in_only(page)
    stage=page.get_by_test_id('desktop-stage')
    def check_mode(mode):
        page.wait_for_function("m=>document.querySelector('[data-testid=desktop-stage]').dataset.cursorMode===m",arg=mode)
        assert stage.get_attribute('data-render-mode')=='sdf'
        assert stage.evaluate("(s)=>getComputedStyle(s).cursor==='none'") == (mode=='cursor')
        for title,key in [('跟随模式','follow'),('守宫光标','cursor')]:
            assert exact(page,title).get_attribute('aria-pressed') == str(mode==key).lower()
    check_mode('cursor')
    exact(page,'跟随模式').click()
    check_mode('follow')
    exact(page,'打开托盘菜单').click()
    keep=page.get_by_role('menuitemradio',name='跟随模式（保留箭头）')
    replace=page.get_by_role('menuitemradio',name='守宫光标（替换箭头）')
    assert keep.is_checked() and not replace.is_checked()
    shot(page,'demo-modes')
    replace.click()
    check_mode('cursor')
    exact(page,'打开托盘菜单').click()
    assert not keep.is_checked() and replace.is_checked()
    keep.click()
    check_mode('follow')
    exact(page,'守宫光标').click()
    check_mode('cursor')
    shot(page,'demo')
    exact(page,'精准点选 01').click()
    page.get_by_placeholder('打字试试...').press_sequentially('hello')
    page.keyboard.press('Control+Shift+g')
    check_mode('follow')
    page.keyboard.press('Control+Shift+g')
    check_mode('cursor')
    assert not exact(page,'2D').count()
    assert not page.evaluate('probe.petVectorPaints || 0')
    show(page,'[data-testid=desktop-stage]','sdf')
    def menu(text):
        exact(page,'打开托盘菜单').click()
        page.get_by_role('menuitem',name=text,exact=True).click()
        page.wait_for_timeout(350)
    menu('哄睡')
    def measure():
        return page.evaluate('()=>[probe.drawn,probe.clear,probe.frames.length,probe.raf,performance.now()]')
    start=measure()
    page.wait_for_timeout(5000)
    sleep=measure()
    print('sleep 5s [draws,clear,frames,raf,ms]', [round(b-a) for a,b in zip(start,sleep)],flush=True)
    assert 5 < sleep[2]-start[2]<42
    menu('隐藏守宫')
    start=measure()
    page.wait_for_timeout(5000)
    end=measure()
    print('hidden 5s [draws,clear,frames,raf,ms]', [round(b-a) for a,b in zip(start,end)],flush=True)
    assert start[:4]==end[:4]
    menu('显示守宫')
    assert measure()[2]>end[2]
    for width in (320,375,390):
        page.set_viewport_size({'width':width,'height':740})
        assert page.evaluate('document.body.scrollWidth<=innerWidth'), 'mobile demo overflow'
        exact(page,'打开托盘菜单').click()
        assert keep.is_visible() and replace.is_visible()
        if width==375:
            shot(page,'demo-small')
        keep.click()
        check_mode('follow')
    print('same 3D canvas after navigation, toolbar, tray selection and shortcut passed',flush=True)

def touch(page):
    stage=page.get_by_test_id('pet-stage')
    area=stage.bounding_box()
    x, y = int(area['x']+area['width']/2),int(area['y']+area['height']/2)
    page.touchscreen.tap(x,y)
    page.touchscreen.tap(x,y)
    assert stage.get_attribute('data-gecko-behavior')=='head_tilt'
    page.wait_for_timeout(400)
    page.touchscreen.tap(x-60,y+20)
    page.touchscreen.tap(x+60,y+20)
    assert stage.get_attribute('data-gecko-behavior')!='head_tilt'
    page.wait_for_timeout(350)
    cdp=page.context.new_cdp_session(page)
    cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
    page.wait_for_timeout(480)
    assert stage.get_attribute('data-gecko-behavior')=='crouch'
    cdp.send('Input.dispatchTouchEvent',{'type':'touchCancel','touchPoints':[]})
    page.wait_for_timeout(500)
    assert stage.get_attribute('data-gecko-behavior')!='crouch'
    exact(page,'翻肚皮').click()
    page.wait_for_timeout(450)
    shot(page,'flip')
    exact(page,'摸摸').click()
    page.wait_for_timeout(500)
    shot(page,'happy')
    exact(page,'哄睡').click()
    page.wait_for_timeout(600)
    shot(page,'sleep')
    exact(page,'叫醒').click()
    page.locator('.code-button').click()
    page.get_by_label('领养码',exact=True).fill('8-0000')
    exact(page,'找回守宫').click()
    assert page.get_by_role('status').inner_text().startswith('请输入')
    page.get_by_label('领养码',exact=True).fill('8-7809')
    exact(page,'找回守宫').click()
    assert stage.get_attribute('data-gecko-morph')=='dreamsicle'
    exact(page,'随机盲盒').click()
    page.wait_for_timeout(400)
    assert stage.get_attribute('data-gecko-morph')!='dreamsicle'
    print('touch, recovery code and blind box passed',flush=True)

def compare_native(browser, folder):
    cases = json.loads(Path('scripts/poseCases.json').read_text(encoding='utf8'))
    photos = {}
    for case in cases:
        name = case['behavior']
        raw = (folder / ('native-' + name + '.png')).read_bytes()
        photos[name] = 'data:image/png;base64,' + base64.b64encode(raw).decode()
    script = subprocess.run(['bun', 'build', 'scripts/compare_renderers.ts', '--format=iife',
                             '--target=browser', '--minify'], capture_output=True, check=True)
    page = browser.new_page(viewport={'width':1024,'height':768}, device_scale_factor=1)
    page.route('**/*', lambda route: route.abort())
    try:
        page.add_script_tag(content=script.stdout.decode('utf8'))
        result = page.evaluate('photos=>window.compareRenderers(photos)', photos)
    finally:
        page.close()
    for name,ext in [('samples','png'),('morphs','png'),('idle','webp')]:
        encoded = result[name].split(',')[1]
        (out/('parity-'+name+'.'+ext)).write_bytes(base64.b64decode(encoded))
    scores = result['summary']
    (out/'parity.json').write_text(json.dumps(scores,indent=2)+'\n',encoding='utf8')
    assert len(scores) == 8 * 15
    worst_outline = min(scores, key=lambda s: s['iou'])
    worst_color = max(scores, key=lambda s: s['mae'])
    print('120 real 3D frames. Min silhouette IoU:', worst_outline, 'max RGB MAE:', worst_color, flush=True)
    # Allow hardware-specific interpolation, rasterisation and noise sampling.
    assert worst_outline['iou'] >= .995 and worst_color['mae'] < 1

errors=[]
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv("CHROME") or None,headless=True,
        args=['--no-first-run','--disable-sync','--mute-audio','--disable-background-networking','--enable-unsafe-swiftshader'])
    try:
        print('Chrome', browser.version, flush=True)
        if options.native_frames:
            compare_native(browser, options.native_frames)
        check_brand(browser)
        if not options.quick:
            check_first_content(browser)
            check_early_gpu(browser)
            check_hidden_start(browser)
            check_opening(browser)
        page=open_page(browser,1440,900,query='?seed=7345&repo=other/user')
        assert page.locator('.repo-link').get_attribute('href')=='https://github.com/YHlorra/Gecko-Cursor'
        shot(page,'web-initial')
        show(page,'[data-testid=pet-stage]','sdf')
        assert not page.locator('input[type=file],canvas:not([data-testid=gecko-sdf-canvas])').count()
        page.wait_for_timeout(300)
        shot(page,'desktop')
        print('desktop',during(page),flush=True)
        exact(page,'分享 / OBS').click()
        page.wait_for_selector('.embed-options')
        assert page.evaluate("probe.encode") == 0
        page.keyboard.press('Escape')
        exact(page,'生成领养证').click()
        picture(page,'card','certificate')
        assert page.evaluate('probe.encode')==1
        page.locator('.photo-tabs button').nth(1).click()
        picture(page,'sticker','sticker')
        page.locator('.photo-tabs button').first.click()
        page.wait_for_selector('.photo-frame.card img')
        assert page.evaluate('probe.encode')==2
        assert page.evaluate('probe.context')==1
        assert page.evaluate('probe.seeds')==[7345]
        print('after export',during(page),flush=True)
        page.keyboard.press('Escape')
        if not options.quick:
            check_lifecycle(page)
            demo(page)
        page.close()

        page=open_page(browser,390,844,mini=True,bridge=True)
        show(page,'[data-testid=pet-stage]','sdf')
        assert not page.locator('input[type=file],canvas:not([data-testid=gecko-sdf-canvas])').count()
        page.wait_for_timeout(300)
        shot(page,'mini')
        print('mini',during(page),flush=True)
        assert not page.query_selector('a')
        if not options.quick:
            assert page.evaluate('probe.reads===1 && !probe.writes')
            field=page.get_by_label('守宫昵称')
            field.select_text()
            field.press_sequentially('abcdefghij',delay=20)
            # Wait through two full debounce intervals. The mini-tool CSP
            # forbids wait_for_function's runtime compilation of a predicate.
            page.wait_for_timeout(420)
            assert page.evaluate('probe.reads===1 && probe.writes===1')
            assert json.loads(page.evaluate('probe.saved'))['petName']=='abcdefghij'
            print('mini storage: one read, one write for ten keystrokes',flush=True)
            touch(page)
        page.get_by_label('守宫昵称').fill('雪糕')
        exact(page,'超级雪花').click()
        exact(page,'生成领养证').click()
        picture(page,'card','snow')
        shot(page,'mini-dialog')
        page.evaluate('window.deny=true')
        exact(page,'保存到相册').click()
        page.wait_for_selector('text=图片未保存，请检查相册权限和存储空间')
        page.evaluate('window.deny=false')
        for name in ['保存到相册','分享给好友','发笔记']: exact(page,name).click()
        assert page.evaluate('probe.methods.map(x=>x[0])')==['save','save','share','post']
        assert page.evaluate("probe.methods.every(x=>x[2].startsWith('data:image/png;base64,'))")
        print('bridge',page.evaluate('probe.methods'),flush=True)
        if not options.quick:
            page.keyboard.press('Escape')
            page.wait_for_timeout(260)
            assert json.loads(page.evaluate("probe.saved"))['petName']=='雪糕'
        page.close()

        if not options.quick:
            inputs=open_page(browser,1366,820)
            check_inputs(inputs)
            inputs.close()
            p = open_page(browser,320,568,mini=True,fallback=True)
            assert not p.query_selector('[data-testid=gecko-sdf-canvas]')
            assert not p.query_selector('.pet-preview')
            assert p.get_by_test_id('pet-stage').get_attribute('data-render-mode') == 'unavailable'
            assert p.evaluate('document.body.scrollWidth<=innerWidth')
            exact(p,'摸摸').click()
            exact(p,'超级雪花').click()
            assert exact(p,'生成领养证').is_disabled() and exact(p,'透明贴纸').is_disabled()
            assert p.evaluate('probe.drawn===0 && !probe.petVectorPaints')
            shot(p,'mini-no-gl')
            p.evaluate('window.noGL=false')
            exact(p,'3D 暂不可用 · 点此重试').click()
            show(p,'[data-testid=pet-stage]','sdf')
            assert exact(p,'透明贴纸').is_enabled()
            p.get_by_label('守宫昵称').fill('薄荷味的芝麻超级大汤圆呀')
            shot(p,'mini-small')
            exact(p,'生成领养证').click()
            picture(p,'card','long-name')
            assert not p.locator('.photo-actions button').count()
            p.close()
            p = open_page(browser,1024,768,query='?mode=obs&seed=7345',fallback=True)
            assert p.get_by_test_id('obs-overlay-stage').count()==1
            assert p.evaluate('probe.drawn===0 && !probe.petVectorPaints')
            shot(p,'obs')
            p.close()
            local = browser.new_page(viewport={"width":1366,"height":820}, accept_downloads=False)
            local.on('pageerror', lambda error: errors.append(str(error)))
            local.on('request', lambda req: errors.append(req.url) if req.url.startswith('http') else None)
            local.add_init_script(init)
            local.goto(Path('artifacts/GeckoCursor.html').resolve().as_uri(), wait_until='networkidle')
            wait_pose(local)
            show(local,'[data-testid=pet-stage]','sdf')
            exact(local,'摸摸').click()
            local.wait_for_timeout(370)
            shot(local,'portable')
            assert local.evaluate("document.querySelector('.brand img').naturalWidth===144")
            assert local.evaluate("document.querySelector('.dunes').naturalWidth > 0")
            exact(local,'下载桌面版').click()
            local.wait_for_selector('.desktop-info')
            assert '--follow' in local.locator('.desktop-info').inner_text()
            names = {'win': 'GeckoCursor-Windows-Portable.exe', 'setup':'GeckoCursor-Windows-Setup.exe',
                     'mac':'GeckoCursor-macOS.dmg'}
            enabled = {s.strip() for s in os.getenv('VITE_RELEASE_ASSETS','').split(',')}
            expected = ['https://github.com/YHlorra/Gecko-Cursor/releases/latest/download/'+n
                        for key,n in names.items() if key in enabled or n in enabled]
            actual = local.locator('.desktop-info .download-list a').evaluate_all('links=>links.map(a=>a.href)')
            assert actual == expected, (actual, expected)
            shot(local,'downloads')
            local.keyboard.press('Escape')
            exact(local,'生成领养证').click()
            picture(local,'card','portable-card')
            local.keyboard.press('Escape')
            exact(local,'桌面试玩').click()
            local.get_by_test_id('desktop-stage').wait_for()
            show(local,'[data-testid=desktop-stage]','sdf')
            built_in_only(local)
            local.close()
            print('portable HTML and embedded artwork passed')
    finally:
        browser.close()
assert not errors,errors[:10]
print('browser checks passed')
