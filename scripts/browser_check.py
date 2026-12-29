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
wrap(HTMLCanvasElement.prototype,'getContext',function(fn,args){
  if(args[0]==='webgl2'){st.context++;if(window.noGL)return null}
  return fn.apply(this,args);
});
const glp=WebGL2RenderingContext.prototype;
wrap(glp,'clear',function(fn,args){st.clear++;return fn.apply(this,args)});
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
    async getStorage({key}){return {data:storage.get(key)||null}},
    async setStorage({key,data}){storage.set(key,data);probe.saved=data;return {errMsg:"setStorage:ok"}},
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
    for name, data in [('logo-*.webp', logo), ('tray-*.png', tray)]:
        assert [p.read_bytes() for p in Path('dist/assets').glob(name)] == [data]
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

def open_page(browser, width, height, mini=False, bridge=False, fallback=False, query=''):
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
        else:
            route.fulfill(path=str(Path('dist')/name))
    page.route('**/*',intercept)
    page.add_init_script(init + (mock if bridge else '') + ('window.noGL=true;' if fallback else ''))
    page.goto('https://gecko.test/'+query,wait_until='networkidle',timeout=60000)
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
    print('built-in 3D only, toolbar, tray selection and shortcut passed',flush=True)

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
        if not options.quick: touch(page)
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
