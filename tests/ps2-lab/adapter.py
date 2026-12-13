"""Exercise PlayEngine with real Play! assets and a generated ELF and ISO."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
import os
from pathlib import Path
import shutil
from struct import pack, pack_into
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import Thread

from PIL import Image
from playwright.sync_api import sync_playwright
from graphics import build_graphics_elf
from particles import build_cpu_elf
from poll import build_poll_elf
from probe import build_elf, WORKER

ROOT = Path(__file__).resolve().parents[2]


def build_iso(elf):
    """Minimal ISO 9660 volume containing SYSTEM.CNF and our ELF."""
    block = 2048
    cnf = b'BOOT2 = cdrom0:\\SLUS_000.00;1\r\nVER = 1.00\r\nVMODE = NTSC\r\n'
    size = 22 + (len(elf) + block - 1) // block
    data = bytearray(size * block)

    def both(fmt, n):
        return pack('<' + fmt, n) + pack('>' + fmt, n)

    def record(name, pos, length, flags=0):
        n = 33 + len(name) + (len(name) % 2 == 0)
        return (bytes([n, 0]) + both('I', pos) + both('I', length) +
                bytes([126, 1, 1, 0, 0, 0, 0, flags, 0, 0]) + both('H', 1) +
                bytes([len(name)]) + name).ljust(n, b'\0')

    pvd = memoryview(data)[block * 16:block * 17]
    pvd[:7] = b'\1CD001\1'
    pvd[8:40] = b'PLAYSTATION'.ljust(32)
    pvd[40:72] = b'PS2 TEST'.ljust(32)
    pvd[80:88] = both('I', size)
    pvd[120:132] = both('H', 1) + both('H', 1) + both('H', block)
    pvd[132:140] = both('I', 10)
    pack_into('<I', pvd, 140, 18)
    pack_into('>I', pvd, 148, 19)
    pvd[156:190] = record(b'\0', 20, block, 2)
    pvd[881] = 1
    data[17 * block:17 * block + 7] = b'\xffCD001\1'
    pack_into('<BBIHH', data, 18 * block, 1, 0, 20, 1, 0)
    pack_into('>BBIHH', data, 19 * block, 1, 0, 20, 1, 0)
    root = (pvd[156:190].tobytes() + record(b'\1', 20, block, 2) +
            record(b'SYSTEM.CNF;1', 21, len(cnf)) + record(b'SLUS_000.00;1', 22, len(elf)))
    data[20 * block:20 * block + len(root)] = root
    data[21 * block:21 * block + len(cnf)] = cnf
    data[22 * block:22 * block + len(elf)] = elf
    return data


PAGE = """
<!doctype html><link rel="icon" href="data:,">
<style>body{margin:0}iframe{position:absolute;border:0}</style>
<script type=module>
import {PlayEngine,validatePlaySave} from './play-engine.mjs';
window.validatePlaySave = validatePlaySave;
window.errors = [];
window.boot = async (ext,ps2Mode='standard')=>{
 const engine=window.engine=new PlayEngine({
  container:document.body,
  onError:message=>errors.push(message),
  onSave:bytes=>window.saved=bytes
 });
 engine.sound();
 await engine.load(files[ext],window.saved,{system:'ps2',ps2Mode});
 engine.position({x:0,y:0,width:640,height:480},640,480);
 engine.resume();
};
window.files={};
for(const ext of ['elf','iso']){
 files[ext]=new File([await(await fetch('lab.'+ext,{cache:'no-store'})).blob()],'lab.'+ext);
}
</script>
"""


def prepare(folder):
    elf = build_elf()
    (folder / 'lab.iso').write_bytes(build_iso(elf))
    (folder / 'lab.elf').write_bytes(elf)
    (folder / 'sw.js').write_text(WORKER)
    (folder / 'index.html').write_text(PAGE)
    shutil.copy(ROOT / 'dist/play-engine.mjs', folder)
    shutil.copytree(ROOT / 'dist/play-mobile', folder / 'play-mobile')
    shutil.copytree(ROOT / 'dist/play-gs', folder / 'play-gs')
    shutil.copytree(ROOT / 'dist/play-ios', folder / 'play-ios')
    if 'PLAY_ASSET_DIR' in os.environ:
        shutil.copytree(os.environ['PLAY_ASSET_DIR'], folder / 'play')
    else:
        subprocess.run([sys.executable, str(ROOT / 'scripts/prepare-play.py'),
                        '--output', str(folder / 'play')], check=True)


def check_frames(page, ext, mode='standard', feedback=False):
    page.evaluate('args=>boot(...args)', [ext, mode])
    page.wait_for_function("engine.module.getFrames()>3", timeout=15000)
    graphics = mode in ('gs', 'gs75', 'ios')
    if graphics:
        # With worker rendering the visible canvas is a bitmap sink. Asking it
        # for a WebGL context would test the wrong surface.
        page.wait_for_function("engine.framesReceived>2", timeout=15000)
        status = page.evaluate("engine.module.getGsStatus()")
        assert status in (1, 2) and page.evaluate("!!engine.output") == (status == 2)
        assert page.evaluate("engine.canvas.width===640 && engine.canvas.height===480")
        print(mode, "graphics path:", "worker" if status == 2 else "main thread")
    elif mode != 'standard':
        assert page.evaluate("""()=>{
            const gl=engine.canvas.getContext('webgl2'), attrs=gl.getContextAttributes();
            return gl.drawingBufferWidth===640 && gl.drawingBufferHeight===480 &&
                   !attrs.antialias && !attrs.depth;
        }""")
    check_pixels(page, graphics, feedback)


def check_pixels(page, graphics, feedback):
    colors = []
    for _ in range(10):
        frame = Image.open(BytesIO(page.screenshot()))
        rgb = frame.getpixel((320, 240))
        if rgb[2] == 126:
            if graphics:
                # The center gutter changes color. Also require a shaded tile
                # so a plain background cannot accidentally pass this test.
                assert frame.getpixel((20, 44))[2] > 200
            if feedback:
                assert frame.getpixel((10, 27))[:3] == (244, 34, 206)
                assert frame.getpixel((154, 97))[:3] == (244, 34, 206)
                samples = [frame.getpixel((x, y))[:3] for y in (92, 124, 156) for x in (216, 248)]
                assert samples == [(65, 223, 48), (34, 112, 239),
                                   (65, 223, 48), (236, 85, 56),
                                   (242, 190, 63), (236, 85, 56)], samples
                # Verify both sides of the flat-color seam, the gap between
                # strips, and both triangles of the final column.
                cyan, orange = (30, 76, 196), (240, 155, 36)
                strip = [frame.getpixel((x, y))[:3] for x, y in
                         [(83, 200), (84, 200), (130, 200), (145, 200), (204, 192), (207, 208)]]
                assert strip == [cyan, orange, (17, 19, 23), cyan, orange, orange], strip
            colors.append(rgb)
        if len(set(colors)) >= 2:
            break
        page.wait_for_timeout(200)
    print("center pixels:", colors)
    assert len(set(colors)) >= 2, "Expected two distinct frames"


def check_pause(page):
    page.evaluate("engine.pause()")
    page.wait_for_timeout(200)
    counters = '[engine.module.getFrames(), engine.framesReceived]'
    paused = page.evaluate(counters)
    page.wait_for_timeout(400)
    assert paused == page.evaluate(counters), "PS2 advanced while paused"
    page.evaluate("engine.resume()")
    page.wait_for_function("""([gs,shown])=>engine.module.getFrames()>gs+2 &&
        (!engine.useGS || engine.framesReceived>shown+1)""", arg=paused, timeout=15000)


# Exercise the opt-in iOS profile on desktop Playwright engines. This only
# simulates build selection, never a device's GPU, thermals or WebKit version.
IPHONE_UA = """Object.defineProperty(navigator, 'userAgent', {value:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'
});"""


def benchmark(page, folder, seconds, graphics=False, ios=False, wide=False):
    # Exercise both direct memory access and the path through a Wasm helper.
    # This synthetic loop does not measure any particular commercial game.
    workloads = ['graphics'] if graphics else ['base', 'LWL']
    modes = ['standard', 'mobile', 'ee75', 'gs', 'gs75']
    if ios:
        workloads, modes = ['wide' if wide else 'mixed'], ['gs', 'ios']
    for workload in workloads:
        if workload == 'wide':
            data = build_cpu_elf(118, True, 18, wide=True)
        elif workload == 'mixed':
            data = build_cpu_elf(112, True, 18)
        else:
            data = build_graphics_elf() if graphics else build_elf()
        if workload == 'LWL':
            # Fill the delay slot of the loop with LWL $13,3($10).
            offset = data.index(pack('<II', 0x1580FFFE, 0))
            pack_into('<I', data, offset + 4, 0x894D0003)
        iso_size = (folder / 'lab.iso').write_bytes(build_iso(data))
        for mode in modes + modes[::-1]:
            page.reload()
            page.wait_for_function('window.files?.iso?.size>1024')
            assert page.evaluate('files.iso.size') == iso_size
            if ios:
                page.evaluate(IPHONE_UA)
            page.evaluate("mode=>boot('iso',mode)", mode)
            page.wait_for_timeout(1800)
            rates = page.evaluate("""ms=>new Promise(resolve=>{
                engine.presentFrame();
                const start=performance.now(), first=engine.module.getFrames();
                let previous=engine.framesReceived,changes=0,callbacks=0;
                function sample(){
                    const now=performance.now();
                    engine.presentFrame();
                    callbacks++;
                    if(engine.framesReceived!==previous)changes++;
                    previous=engine.framesReceived;
                    if(now-start<ms)return requestAnimationFrame(sample);
                    const scale=1000/(now-start);
                    resolve({gs:(engine.module.getFrames()-first)*scale,observed:changes*scale,
                             raf:callbacks*scale,worker:!!engine.output,stats:engine.rates});
                }
                requestAnimationFrame(sample);
            })""", seconds * 1000)
            print(workload, mode, rates, flush=True)
            assert rates['gs'] > 0 and rates['observed'] > 0
            if ios and seconds > 3:
                assert abs(rates['stats']['draws'] - 289) < 8, 'Expected the mixed graphics workload'
            if mode == 'ios':
                assert page.evaluate('engine.module.getWebGroups()>0')
                if seconds > 3:
                    assert rates['stats']['workMs'] > 0
                    assert 0 < rates['stats']['groupCoverage'] <= 100
                    assert 0 <= rates['stats']['overBudget'] <= 100
            assert not page.evaluate('errors')
            page.evaluate('engine.stop()')
    (folder / 'lab.iso').write_bytes(build_iso(build_elf()))
    page.reload()
    page.wait_for_function('window.files?.iso && files.elf')


def exercise(context, url, folder):
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(url)
    page.wait_for_function('window.files?.iso?.size>1024')
    assert '跨源隔离' in page.evaluate("boot('elf').catch(e=>e.message)")
    page.evaluate("""async () => {
        await navigator.serviceWorker.register('./sw.js');
        await navigator.serviceWorker.ready;
    }""")
    page.reload()
    # The module's top-level await continues fetching the two fixtures after
    # the load event. Finish it before the next benchmark navigation.
    page.wait_for_function('window.files?.iso?.size>1024')
    assert page.evaluate("crossOriginIsolated && typeof SharedArrayBuffer==='function'")
    graphics = os.environ.get('BENCHMARK_GRAPHICS') == '1'
    wide = os.environ.get('BENCHMARK_WIDE') == '1'
    ios = wide or os.environ.get('BENCHMARK_IOS') == '1'
    if seconds := int(os.environ.get('BENCHMARK_SECONDS', '5' if graphics or ios else '0')):
        benchmark(page, folder, seconds, graphics, ios, wide)
    check_frames(page, 'elf')
    pressed = page.evaluate("""()=>{
        const keys = [];
        engine.canvas.addEventListener('keydown',e=>keys.push(e.code));
        engine.canvas.addEventListener('keyup',e=>keys.push('-'+e.code));
        engine.setInput(new Set(['a','b','l3']),null,{x:-.8,y:0});
        engine.setInput(new Set());
        return keys;
    }""")
    assert pressed == ['KeyX', 'KeyZ', 'Key3', 'KeyF', '-KeyX', '-KeyZ', '-Key3', '-KeyF'], pressed
    assert page.evaluate('engine.setMuted(true);engine.gain.gain.value') == 0
    check_pause(page)
    assert page.evaluate('engine.setMuted(false);engine.gain.gain.value') == 1
    # Inject bytes into the real Play! virtual memory cards. Check both slots,
    # truncation and malicious paths before restarting from the exported backup.
    assert page.evaluate("""async ()=>{
        const fs=engine.module.FS;
        const root=window.vfs='/home/web_user/.local/share/Play Data Files/vfs/';
        fs.mkdir(root+'mc0/AB');
        fs.writeFile(root+'mc0/AB/data',new Uint8Array([1,2,3]));
        fs.writeFile(root+'mc1/zero',new Uint8Array());
        await engine.pause({persist:true});
        const unsafe=saved.slice();
        unsafe.set([46,46],new TextDecoder().decode(saved).indexOf('AB'));
        return validatePlaySave(saved)&&!validatePlaySave(saved.subarray(0,saved.length-1))
            &&!validatePlaySave(unsafe);
    }""")
    page.evaluate("engine.stop()")
    page.wait_for_function("document.querySelector('iframe')===null")
    # Require the second boot to use only cached, reverified engine bytes.
    shutil.rmtree(folder / 'play')
    check_frames(page, 'iso')
    assert page.evaluate("""async ()=>{
        const fs=engine.module.FS;
        return fs.readFile(vfs+'mc0/AB/data').join()==='1,2,3'
            &&fs.stat(vfs+'mc1/zero').size===0
            &&(await engine.readSave()).join()===saved.join();
    }""")
    page.evaluate('engine.stop()')
    # Load the same cards in the alternate core, then reuse its cache offline.
    for mode in ['mobile', 'ee75']:
        check_frames(page, 'iso', mode)
        assert page.evaluate('async ()=>(await engine.readSave()).join()===saved.join()')
        page.evaluate('engine.stop()')
        if mode == 'mobile':
            shutil.rmtree(folder / 'play-mobile')
    # Keep window.saved and the same origin. Exercise GS with a more demanding
    # scene, persist a change, then boot GS75 with all core files unavailable.
    (folder / 'graphics.iso').write_bytes(build_iso(build_graphics_elf()))
    page.evaluate("""async ()=>{
        const response=await fetch('graphics.iso');
        files.iso=new File([await response.blob()],'graphics.iso');
    }""")
    check_frames(page, 'iso', 'gs')
    assert page.evaluate('async ()=>(await engine.readSave()).join()===saved.join()')
    page.evaluate("engine.pause(); engine.resume(); engine.pause(); engine.resume()")
    check_pause(page)
    assert page.evaluate("""async ()=>{
        engine.module.FS.writeFile(vfs+'mc0/AB/data',new Uint8Array([4,5,6]));
        engine.pause();
        await engine.save();
        return !engine.module.webTransitionPending() && validatePlaySave(saved);
    }""")
    page.evaluate('engine.stop()')
    shutil.rmtree(folder / 'play-gs')
    check_frames(page, 'iso', 'gs75')
    assert page.evaluate("""async ()=>{
        const fs=engine.module.FS;
        return fs.readFile(vfs+'mc0/AB/data').join()==='4,5,6'
            && fs.stat(vfs+'mc1/zero').size===0
            && (await engine.readSave()).join()===saved.join();
    }""")
    page.evaluate('engine.stop()')
    # Force repeated EE branches, function calls, FPU work and VBlank waits.
    # Verify the actual optimized code path and then the cached reboot.
    page.evaluate(IPHONE_UA)

    def select_iso(name):
        page.evaluate("""async name=>{
            const response=await fetch(name);
            files.iso=new File([await response.blob()],name);
        }""", name)

    for offline in [False, True]:
        if offline:
            shutil.rmtree(folder / 'play-ios')
        name = 'wide.iso' if offline else 'particles.iso'
        (folder / name).write_bytes(build_iso(build_cpu_elf(52, True, verify=True, wide=offline)))
        select_iso(name)
        check_frames(page, 'iso', 'ios')
        assert not page.evaluate('engine.previousIOS')
        page.wait_for_function('engine.module.getWebGroups()>0', timeout=10000)
        page.wait_for_function('engine.module.getWebMetric(4)>0 && engine.module.getWebMetric(1)>5',
                               timeout=10000)
        page.evaluate('engine.pause(); engine.resume(); engine.pause(); engine.resume()')
        check_pause(page)
        assert page.evaluate('async ()=>(await engine.readSave()).join()===saved.join()')
        page.evaluate('engine.stop()')
    (folder / 'feedback.iso').write_bytes(build_iso(build_graphics_elf(feedback=True)))
    select_iso('feedback.iso')
    check_frames(page, 'iso', 'ios', feedback=True)
    page.evaluate('engine.stop()')
    # Verify the EE optimization actually runs, then wake the guest between
    # slices. Ordinary MMIO-based VBlank waits must continue to draw normally.
    (folder / 'poll.iso').write_bytes(build_iso(build_poll_elf()))
    select_iso('poll.iso')
    page.evaluate("boot('iso','ios')")
    page.wait_for_function("engine.module.getWebMetric(5)>0", timeout=15000)
    page.evaluate("engine.pause()")
    page.wait_for_function("!engine.module.webTransitionPending()")
    folded = page.evaluate("""()=>{
        const vm=engine.module, words=vm.HEAPU32, matches=[];
        for(let i=words.indexOf(0x4ba72f31);i>=0;i=words.indexOf(0x4ba72f31,i+1)){
            if(words[i+1]===0x5e3c9d76 && words[i+2]===0)matches.push(i);
        }
        if(matches.length!==1)throw Error('Missing or ambiguous homebrew RAM flag');
        Atomics.store(words,matches[0]+2,1);
        return vm.getWebMetric(5);
    }""")
    page.evaluate('engine.resume()')
    check_pixels(page, True, False)
    assert page.evaluate('engine.module.getWebMetric(5)') == folded
    page.evaluate('engine.stop()')
    print('Verified EE polling, RAM wake-up and subsequent MMIO updates')
    # Simulate an offline launch immediately after updating the app shell,
    # with the previous version of the optional iOS core still in Cache Storage.
    if previous := os.getenv('PLAY_IOS_PREVIOUS_DIR'):
        shutil.copytree(previous, folder / 'old')
        page.evaluate("""async ()=>{
            await caches.delete('web-nds-play:/play-ios/:c15873b5-ios4');
            const cache=await caches.open('web-nds-play:/play-ios/:c15873b5-ios3');
            for(const name of ['Play.js','Play.wasm'])
                await cache.put(new URL('play-ios/'+name,location),await fetch('old/'+name));
        }""")
        select_iso('graphics.iso')
        check_frames(page, 'iso', 'ios')
        assert page.evaluate('engine.previousIOS && !!engine.module.getWebMetric && !!engine.module.getWebGroups')
        assert page.evaluate('async ()=>(await engine.readSave()).join()===saved.join()')
        page.evaluate('engine.stop()')
        print('Verified offline iOS fallback with previous cached core')
    assert not page.evaluate('errors') and not errors, errors
    print("Play! input, mute, pause, resume, card roundtrip and offline restart passed")


if __name__ == '__main__':
    with TemporaryDirectory() as tmp, TemporaryDirectory() as profile:
        directory = Path(tmp)
        prepare(directory)
        handler = partial(SimpleHTTPRequestHandler, directory=tmp)
        with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
            Thread(target=server.serve_forever, daemon=True).start()
            # Offline restarts need persistent Cache Storage. WebKit private
            # contexts may discard caches on repeated navigation.
            webkit = os.getenv('WEBKIT')
            browser = pw.webkit if webkit else pw.chromium
            options = {} if webkit else dict(executable_path='/usr/bin/chromium',
                                              args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
            context = browser.launch_persistent_context(profile, viewport={'width':640, 'height':480}, **options)
            try:
                exercise(context, f'http://127.0.0.1:{server.server_port}/', directory)
            finally:
                context.close()
                server.shutdown()
