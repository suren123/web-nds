"""Fresh install, real service worker isolation and generated PS2 and 3DS games."""
import hashlib
import io
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

from PIL import Image
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
pwa = runpy.run_path(str(ROOT / 'tests/browser-pwa.py'))
serve = pwa['serve']
LANDSCAPE = {'width': 874, 'height': 402}
PORTRAIT = {'width': 402, 'height': 874}
THREE_URL = 'https://raw.githubusercontent.com/DomenicoGonnelli/gaemboy-3ds-web/**'


def generate(folder):
    sys.path.insert(0, str(ROOT / 'tests/ps2-lab'))
    try:
        ps2 = runpy.run_path(str(ROOT / 'tests/ps2-lab/adapter.py'))
    finally:
        sys.path.pop(0)
    three = runpy.run_path(str(ROOT / 'tests/3ds-lab/probe.py'))
    (folder / 'Color.iso').write_bytes(ps2['build_iso'](ps2['build_elf']()))
    (folder / 'Dual.3dsx').write_bytes(three['make_homebrew']())


def exercise(context, base, folder, served):
    errors, requests = [], []
    if os.getenv('THREE_ASSET_DIR'):
        def upstream(route):
            file = Path(os.environ['THREE_ASSET_DIR']) / route.request.url.split('/')[-1]
            route.fulfill(path=file, headers={'Access-Control-Allow-Origin': '*'})
        context.route(THREE_URL, upstream)
    page = context.new_page()
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.on('request', lambda r: requests.append(r.url) if r.url.startswith('https://raw.') else None)
    page.set_default_timeout(30000)
    if os.getenv('DEBUG_MODERN'):
        page.on('pageerror', lambda e: print('ERROR', e))
        page.on('requestfailed', lambda r: print('FAILED', r.url, r.failure))
        page.on('console', lambda m: print(m.type, m.text[:240]) if not m.text.startswith('WebGL') else None)
        page.on('framenavigated', lambda f: print('Navigated', f.url))
    # Observe worker boundary without replacing the real emulator or its storage.
    page.add_init_script("""{
        window.bootStates=[];
        window.captures=[];
        const send=Worker.prototype.postMessage;
        Worker.prototype.postMessage=function(data,...rest){
            if(data.type==='boot'){
                window.bootStates.push(data.state?.length||0);
                this.addEventListener('message',event=>{
                    const result=event.data;
                    if(result.type==='saved'&&result.state?.length)window.captures.push(result.state.length);
                });
            }
            return send.call(this,data,...rest);
        };
    }""")
    loc = page.locator

    def click(button):
        loc('#' + button).click()

    def upload(name, system):
        expect(loc('#chooseROM')).to_be_visible()
        expect(loc('#chooseROM')).to_be_enabled()
        loc('#romFile').set_input_files(folder / name)
        expect(loc('#detailSystem')).to_contain_text(system)
        expect(loc('#detailScaleRow')).to_be_hidden()

    def running():
        expect(loc('body.focus')).to_have_count(1, timeout=65000)
        expect(loc('#exitFocus')).to_be_visible()
        expect(loc('#gameDialog')).to_be_hidden()
        assert page.evaluate("crossOriginIsolated && typeof SharedArrayBuffer==='function'")

    def check_dual():
        page.wait_for_function("""()=>{
            const board=document.querySelector('#board'), ctx=board.getContext('2d');
            const pixel=(x,y)=>ctx.getImageData(x*board.width/874,y*board.height/402,1,1).data;
            const a=pixel(440,205), b=pixel(120,115);
            return a[0]>220&&a[1]<30&&b[0]<30&&b[1]>220;
        }""")

    def rotate():
        page.set_viewport_size(PORTRAIT)
        expect(loc('#rotateDialog')).to_be_visible()
        page.set_viewport_size(LANDSCAPE)
        expect(loc('#rotateDialog')).to_be_hidden()
        running()

    def background():
        page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}))")
        page.evaluate("window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}))")
        expect(loc('#gameDialog')).to_be_visible()

    def back():
        click('pauseLibrary')
        expect(loc('#libraryPage')).to_be_visible(timeout=45000)
        expect(loc('.core-video')).to_have_count(0)

    try:
        page.goto(base)
        ios = bool(os.getenv('WEBKIT'))
        expect(loc('#importEmpty')).to_be_visible()
        assert not page.evaluate('crossOriginIsolated')
        click('openSettings')
        loc('#showFPS').check()
        click('homeBack')
        upload('Color.iso', 'PS2')
        expect(loc('#ps2Mode')).to_have_value('standard')
        expect(loc('#ps2Mode option[value=ios]')).to_have_count(int(ios))
        loc('#ps2Mode').select_option('ee75')
        expect(loc('#ps2Hint')).to_be_visible()
        loc('#ps2Mode').select_option('mobile')
        expect(loc('#ps2Hint')).to_be_hidden()
        loc('#ps2Mode').select_option('gs75')
        expect(loc('#ps2Hint')).to_be_visible()
        loc('#ps2Mode').select_option('gs')
        expect(loc('#ps2Hint')).to_be_hidden()
        if ios:
            loc('#ps2Mode').select_option('ios')
            expect(loc('#ps2Hint')).to_be_hidden()
        expect(loc('#playGame')).to_be_enabled()
        with page.expect_navigation(timeout=65000) as nav:
            click('playGame')
        assert nav.value.from_service_worker
        print('Reload', page.evaluate('[crossOriginIsolated,typeof SharedArrayBuffer]'))
        running()
        expect(loc('.core-video')).to_have_count(1)
        assert page.frame_locator('.core-video').locator('canvas').evaluate(
            "el=>el.width===640&&el.height===480&&!el.getContext('webgl2')?.getContextAttributes().antialias")
        colors = set()
        for _ in range(10):
            rgb = Image.open(io.BytesIO(page.screenshot())).convert('RGB').getpixel((437, 200))
            if rgb[2] == 126:
                colors.add(rgb)
            if len(colors) > 1:
                break
            page.wait_for_timeout(200)
        assert len(colors) > 1, colors
        page.wait_for_timeout(3400)
        click('exitFocus')
        expect(loc('#ps2Rates')).to_contain_text('帧/秒')
        expect(loc('#ps2Rates')).to_contain_text('渲染 · 图形等待')
        assert ('iOS' in loc('#ps2Rates').inner_text()) == ios
        if ios:
            expect(loc('#ps2Rates')).to_contain_text('内核耗时')
            expect(loc('#ps2Rates')).to_contain_text('超时帧')
            expect(loc('#ps2Rates')).to_contain_text('EE 合并')
            expect(loc('#ps2Rates')).to_contain_text('空转合并')
        else:
            expect(loc('#ps2Rates')).not_to_contain_text('内核耗时')
        assert page.evaluate("(async()=> (await caches.keys()).some(key=>key.includes('/play-ios/')))()") == ios
        print('PS2', loc('#ps2Rates').inner_text())
        click('resumeGame')
        running()
        rotate()
        background()
        expect(loc('#saveSnapshot')).to_be_hidden()
        click('resumeGame')
        running()
        click('exitFocus')
        expect(loc('#saveSnapshot')).to_be_hidden()
        back()
        loc('.game-card').click()
        expect(loc('#ps2Mode')).to_have_value('ios' if ios else 'gs')
        loc('#ps2Mode').select_option('standard')
        expect(loc('#homeBack')).to_be_enabled()
        click('homeBack')
        print('PASS PS2 ISO, isolation reload, changing pixels, rotation, pause without snapshots')

        upload('Dual.3dsx', '3DS')
        expect(loc('#ps2ModeRow')).to_be_hidden()
        click('playGame')
        running()
        check_dual()
        assert page.evaluate('bootStates') == [0]
        rotate()
        check_dual()
        background()
        expect(loc('#ps2Rates')).to_be_hidden()
        expect(loc('#saveSnapshot')).to_be_visible()
        page.wait_for_function('captures.length===1', timeout=35000)
        print('Background snapshot bytes', page.evaluate('captures[0]'))
        click('resumeGame')
        running()
        click('exitFocus')
        click('saveSnapshot')
        expect(loc('#gameStatus')).to_have_text('快照已保存', timeout=45000)
        assert page.evaluate('captures.length') == 2
        back()
        expect(loc('.game-card')).to_have_count(2)
        assert len(requests) == 3, requests
        served[0] = folder / 'empty'
        context.route(THREE_URL, lambda route: route.abort())
        page.reload()
        expect(loc('.game-card')).to_have_count(2)
        click('recentROM')
        running()
        check_dual()
        assert page.evaluate('bootStates.length===1&&bootStates[0]>0'), page.evaluate('bootStates')
        click('exitFocus')
        back()
        assert len(requests) == 3, requests
        assert not errors, errors
        print('PASS 3DS dual screens, background, snapshot, offline restoration')
    except Exception:
        status = page.evaluate("""
            ['toast','gameStatus','detailStatus','coreStatus','libraryStatus']
                .map(id=>[id,document.getElementById(id)?.textContent])
        """)
        print('Failed', page.url, errors, status)
        raise


if __name__ == '__main__':
    with TemporaryDirectory() as tmp, sync_playwright() as pw:
        folder = Path(tmp)
        generate(folder)
        served = [folder / 'site']
        shutil.copytree(os.getenv('TEST_DIST', ROOT / 'dist'), served[0])
        # Fail before browser startup if the copied release has stale hashes.
        entries = json.loads((served[0] / 'assets-manifest.json').read_bytes())['assets']
        stale = [e['path'] for e in entries if
                 hashlib.sha256((served[0] / e['path']).read_bytes()).hexdigest() != e['sha256']]
        assert not stale, f'Run npm run package before starting the PWA test: {stale}'
        if not (served[0] / 'play/Play.wasm').exists():
            subprocess.run([sys.executable, str(ROOT / 'scripts/prepare-play.py'),
                            '--output', str(served[0] / 'play')], check=True)
        server = serve(served)
        try:
            webkit = os.getenv('WEBKIT')
            browser = pw.webkit if webkit else pw.chromium
            # Exercise the iOS opt-in UI with a simulated iPhone UA on desktop WebKit.
            options = (dict(user_agent=pwa['IPHONE_UA']) if webkit else
                       dict(executable_path=shutil.which('chromium'), args=['--enable-unsafe-swiftshader']))
            context = browser.launch_persistent_context(
                folder / 'profile', viewport=LANDSCAPE, has_touch=True, **options)
            try:
                exercise(context, 'http://127.0.0.1:%d/' % server.server_port, folder, served)
            finally:
                context.close()
        finally:
            server.shutdown()
            server.server_close()
