"""Exercise the real EmulatorJS builds and PWA with only generated test programs."""
import io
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
serve = runpy.run_path(str(ROOT / 'tests/browser-pwa.py'))['serve']
LANDSCAPE = {'width': 874, 'height': 402}
PORTRAIT = {'width': 402, 'height': 874}


def exercise(context, base, tmp, served):
    def offline(value):
        # Playwright WebKit's set_offline blocks even service-worker responses.
        # Withhold the entire site at the server instead. Unexpected CDN access
        # is checked by the request counter below.
        served[0] = tmp / 'empty' if value else ROOT/'dist'
        if not os.getenv('WEBKIT'):
            context.set_offline(value)

    cached = os.environ.get('EJS_ASSET_DIR')
    requests, errors = [], []
    if cached:
        def fixture(route):
            rel = route.request.url.split('/data/', 1)[1]
            route.fulfill(path=Path(cached) / rel, headers={'access-control-allow-origin': '*'})
        context.route('https://cdn.emulatorjs.org/4.2.3/data/**', fixture)
    page = context.new_page()
    if os.getenv("SCREENSHOT_DIR"):
        def shot(name): page.screenshot(path=Path(os.environ["SCREENSHOT_DIR"])/(name+".png"))
    else: shot = lambda name: None
    page.set_default_timeout(15000)
    page.on('pageerror', lambda e: errors.append(str(e)))
    if os.getenv('DEBUG_EJS'):
        page.on('console', lambda m: print(m.type,m.text[:200]))
        page.on('pageerror',lambda m:print('ERROR',m))
        page.on('requestfailed',lambda r: print('FAILED',r.url,r.failure))
        page.add_init_script("""addEventListener('load',()=>{let t=document.querySelector('#toast');if(t)new MutationObserver(()=>console.log('toast:', t.textContent)).observe(t,{childList:true})})""")
    page.on('request', lambda r: requests.append(r.url) if r.url.startswith('https://cdn.') else None)
    loc = page.locator

    def click(id_):
        loc('#' + id_).click()

    def sample_frames(platform):
        seconds = int(os.getenv('BENCHMARK_SECONDS', 0))
        if not seconds:
            return
        # Use the same presentation sequence as the app, ignoring duplicate
        # rAF calls. Track long intervals across the automatic 15s checkpoint.
        stats = page.evaluate("""async seconds => {
            const query = new URL(document.querySelector('script[type=module]').src).search;
            const {FrameMeter} = await import('./frame-meter.mjs'+query);
            const proto = FrameMeter.prototype;
            const original = proto.sample, stamps = [];
            let last = -1;
            try {
                proto.sample = function (sequence, now, running) {
                    if (running && sequence && sequence !== last) {
                        last = sequence;
                        stamps.push(now);
                    }
                    return original.call(this, sequence, now, running);
                };
                await new Promise(resolve=>setTimeout(resolve, seconds*1000));
            } finally { proto.sample = original; }
            const gaps = stamps.slice(1).map((t,i)=>t-stamps[i]).sort((a,b)=>a-b);
            return {
                frames: stamps.length, fps: (stamps.length/seconds).toFixed(1),
                p95_ms: gaps[Math.floor(gaps.length * .95)]?.toFixed(1),
                max_ms: gaps.at(-1)?.toFixed(1), over_33_ms: gaps.filter(g=>g>33.4).length
            };
        }""", seconds)
        print(platform, seconds, 'seconds', stats)
        assert stats['frames'] > seconds

    def import_program(ext):
        file = tmp / ('Sample.' + ext)
        subprocess.run([sys.executable, str(ROOT / 'tests/homebrew-systems.py'), str(file)], check=True)
        loc('#romFile').set_input_files(file)
        expect(loc('#detailPage')).to_be_visible()
        expect(loc('#detailScaleRow')).to_be_hidden()

    def play(button='playGame'):
        click(button)
        try:
            expect(loc('body')).to_have_class('focus', timeout=35000)
        except AssertionError:
            print('Launch failed', loc('#toast').inner_text(), loc('#coreStatus').inner_text(), errors)
            raise
        expect(loc('.core-video')).to_have_count(1)

    def back():
        click('exitFocus')
        click('pauseLibrary')
        expect(loc('#libraryPage')).to_be_visible()
        expect(loc('.core-video')).to_have_count(0)

    def check_pixels(test, label):
        for _ in range(20):
            page.wait_for_timeout(100)
            data = page.screenshot()
            im = Image.open(io.BytesIO(data)).convert('RGB')
            colors = [im.getpixel((437, y)) for y in (63, 200, 350)]
            if test(*colors):
                return
        raise AssertionError((label, colors, page.locator('#toast').text_content(), errors))

    page.goto(base)
    page.evaluate('navigator.serviceWorker.ready')
    expect(loc('#importEmpty')).to_be_visible()
    click('openSettings')
    shot("settings")
    loc('#showFPS').check()
    loc('#layoutSystem').select_option('gba')
    click('defaultLayout')
    expect(loc('#screenActions')).to_be_hidden()
    loc('#allOpacity').evaluate("e=>{e.value=48;e.dispatchEvent(new Event('input'))}")
    click('close')
    loc('#layoutSystem').select_option('psx')
    click('defaultLayout')
    expect(loc('#allOpacity')).to_have_value('35')
    loc('#selected').select_option('a')
    shot("editor")
    assert [t.strip() for t in loc('#comboChoices label').all_text_contents()] == [
        'L1','R1','L2','R2','○','×','△','□','SELECT','START']
    click('close')
    loc('#layoutSystem').select_option('nds')
    click('defaultLayout')
    expect(loc('#allOpacity')).to_have_value('35')
    expect(loc('#screenActions')).not_to_have_attribute('hidden', '')
    click('close')
    click('homeBack')
    import_program('gba')
    shot("detail")
    click('open')
    expect(loc('#allOpacity')).to_have_value('48')
    expect(loc('#comboChoices input')).to_have_count(6)
    loc('#selected').select_option('a')
    shot("editor")
    loc('#holdToggle').check()
    click('close')
    play()
    check_pixels(lambda top,mid,low: top[2]>180 and mid[0]>180 and low[2]>180,'GBA boot')
    shot("game")
    click('exitFocus')
    click('pauseMute')
    click('resumeGame')
    page.wait_for_timeout(600)  # A suspended audio clock stalls gameplay even when muted.
    page.touchscreen.tap(713,345)
    check_pixels(lambda top,mid,low: mid[1]>180 and top[0]>180,'A held')
    page.touchscreen.tap(713,345)
    page.mouse.move(613,345)
    page.mouse.down()
    check_pixels(lambda top,mid,low: mid[0]>180 and low[0]>180 and low[2]>180,'B latch')
    page.mouse.up()
    page.wait_for_function("parseInt(document.querySelector('#fpsOverlay').textContent.slice(4))>0")
    print('GBA', loc('#fpsOverlay').inner_text())
    sample_frames("GBA")
    click('exitFocus')
    expect(loc('#pauseScaleRow')).to_be_hidden()
    click('saveSnapshot')
    expect(loc('#gameStatus')).to_have_text('快照已保存')
    click('pauseLibrary')
    expect(loc('#recentROM')).to_be_visible()
    expect(loc('.core-video')).to_have_count(0)
    assert len(requests)==3,requests
    offline(True)
    page.reload()
    play('recentROM')
    check_pixels(lambda top,mid,low: top[1]>180 and mid[0]>180 and low[0]>180 and low[2]>180,'snapshot')
    back()
    loc('.game-card').first.click()
    click('viewSaves')
    with page.expect_download() as event:
        click('backupSave')
    download = event.value
    assert download.suggested_filename=='Sample.sav'
    save = Path(download.path()).read_bytes()
    assert len(save)==32768 and save[0]==0x5a
    play('launchSave')
    check_pixels(lambda top,mid,low: top[1]>180 and low[0]<50 and low[2]>180,'battery')
    page.mouse.move(613,345)
    page.mouse.down()
    check_pixels(lambda t,m,b: b[0]>180 and b[2]>180,'B before rotate')
    page.mouse.up()
    click('exitFocus')
    click('pauseControls')
    expect(loc('#panel')).to_be_visible()
    page.set_viewport_size(PORTRAIT)
    click('cancelRotate')
    expect(loc('#libraryPage')).to_be_visible()
    expect(loc('.core-video')).to_have_count(0)
    page.set_viewport_size(LANDSCAPE)
    play('recentROM')
    check_pixels(lambda t,m,b: b[0]>180 and b[2]>180,'snapshot on editor rotation')
    back()
    assert len(requests)==3
    print('PASS GBA controls, platform defaults, snapshot vs battery and offline reload')
    offline(False)
    for ext in ('gb','gbc','nes','sfc','md','exe','chd','pbp'):
        import_program(ext)
        play()
        if ext in ('chd','exe','pbp'):
            check_pixels(lambda t,m,b: m[0]>150 and m[2]>150 and m[1]<80,ext)
            if ext=='chd':
                sample_frames('PS1 CHD')
        else:
            check_pixels(lambda t,m,b: m[0]>140,ext)
            page.keyboard.down('x')
            if ext=='gb':
                check_pixels(lambda t,m,b: 5<m[0]<135,'GB A')
            else:
                check_pixels(lambda t,m,b: m[1]>140 and m[1]>m[0]+45,ext+' A')
            page.keyboard.up('x')
        back()
        print('PASS',ext)
    assert len(requests)==8,requests
    # Switch back to the native dual-screen path without a page reload.
    nds = tmp / 'Sample.nds'
    subprocess.run([sys.executable, str(ROOT/'tests/homebrew-rom.py'), str(nds)], check=True)
    loc('#romFile').set_input_files(nds)
    expect(loc('#detailScaleRow')).to_be_visible()
    click('playGame')
    expect(loc('#exitFocus')).to_be_visible()
    expect(loc('.core-video')).to_have_count(0)
    check_pixels(lambda t,m,b: m[0]>180 and m[1]<80, 'NDS after PS1')
    back()
    page.set_viewport_size(PORTRAIT)
    page.wait_for_timeout(500)
    shot("library")
    loc('#systemFilter button',has_text='PS1').click()
    expect(loc('.game-card')).to_have_count(3)
    loc('#systemFilter button',has_text='GBA').click()
    expect(loc('.game-card')).to_have_count(1)
    offline(True)
    click('recentROM')
    expect(loc('#rotateDialog')).to_be_visible()
    page.set_viewport_size(LANDSCAPE)
    expect(loc('.core-video')).to_have_count(1)
    back()
    assert not errors,errors
    print('PASS platform filtering, rotation and reuse of verified assets')
    context.close()


if __name__=='__main__':
    with TemporaryDirectory() as folder, sync_playwright() as pw:
        served = [ROOT/'dist']
        server = serve(served)
        try:
            # WebKit private contexts reject IndexedDB blobs. Match installed
            # PWAs with a fresh persistent profile, removed after the test.
            webkit = os.getenv('WEBKIT')
            browser = pw.webkit if webkit else pw.chromium
            options = {} if webkit else dict(executable_path=shutil.which('chromium'),
                                             args=['--enable-unsafe-swiftshader'])
            context = browser.launch_persistent_context(
                Path(folder)/'profile', viewport=LANDSCAPE, has_touch=True, **options)
            exercise(context, 'http://127.0.0.1:%d/' % server.server_port, Path(folder), served)
        finally:
            server.shutdown()
