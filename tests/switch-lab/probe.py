"""Compile an original NRO and test the Switch adapter in Chromium.

Requires devkitPro switch-dev (set DEVKITPRO), Python Playwright and Chromium.
Set CHROMIUM or EDEN_ASSET_DIR to use another browser or a local copy of the
pinned Eden assets. The engine checks the same hashes in either case.
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import sync_playwright

LAB = Path(__file__).resolve().parent
DIST = LAB.parents[1] / 'dist'

PAGE = """<!doctype html><meta charset="utf-8">
<style>body{margin:0}.core-video{position:absolute;border:0}</style>
<body><div id="screen" hidden></div><script type="module">
import {SwitchEngine, switchAvailable} from './switch-engine.mjs';
const fail = message => window.failure = String(message);
window.launch = async () => {
    if (!switchAvailable()) throw Error('Switch requirements missing');
    const file = window.nro;
    const container = document.getElementById("screen");
    const engine = window.engine = new SwitchEngine({container, onError:fail});
    await engine.load(file, null, {});
    container.hidden=false;
    engine.position({x:0,y:0,width:640,height:360},640,360);
    engine.resume();
};
window.sample = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 36;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(engine.frame.contentDocument.querySelector('canvas'), 0, 0, 64, 36);
    return [4,18,32].map(y=>[...ctx.getImageData(32,y,1,1).data].slice(0,3).join(','));
};
</script>"""


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cross-Origin-Opener-Policy', 'same-origin')
        self.send_header('Cross-Origin-Embedder-Policy', 'require-corp')
        super().end_headers()


def prepare(root):
    sdk = Path(os.getenv('DEVKITPRO', '/opt/devkitpro')).resolve()
    lib = sdk / 'libnx'
    subprocess.run([
        sdk / 'devkitA64/bin/aarch64-none-elf-gcc', '-march=armv8-a+crc+crypto',
        '-mtune=cortex-a57', '-mtp=soft', '-fPIE', '-O2', '-D__SWITCH__',
        f'-specs={lib}/switch.specs', f'-I{lib}/include', f'-L{lib}/lib',
        LAB / 'pad.c', '-lnx', '-o', root / 'pad.elf'
    ], check=True, env={**os.environ, 'DEVKITPRO': str(sdk)})
    subprocess.run([sdk / 'tools/bin/elf2nro', root / 'pad.elf', root / 'pad.nro'], check=True)
    for name in ('switch-engine.mjs', 'switch-assets.mjs'):
        shutil.copy(DIST / name, root / name)
    if os.getenv('EDEN_ASSET_DIR'):
        for name in ('eden.js', 'eden.wasm'):
            shutil.copy(Path(os.environ['EDEN_ASSET_DIR']) / name, root / name)
    (root / 'index.html').write_text(PAGE)


def run(browser, url):
    page = browser.new_page(viewport={'width': 640, 'height': 360})
    page.goto(url)
    page.evaluate('''async () => {
        window.nro = new File([await (await fetch('./pad.nro')).blob()], 'pad.nro');
    }''')
    if os.getenv('EDEN_ASSET_DIR'):
        # Pre-seed Cache Storage via localhost. Avoid copying a 21 MiB response
        # through Playwright's control channel on slow CI machines.
        page.evaluate("""async () => {
            const cache = await caches.open('web-nds-eden:/:d358e857c4');
            for (const name of ['eden.js','eden.wasm']) {
                await cache.put('https://shubin123.github.io/eden_web/runtime/'+name, await fetch(name));
            }
        }""")
        page.context.set_offline(True)
    page.evaluate('launch()')
    page.wait_for_function("sample()[1]==='255,0,0' && sample()[2]==='0,0,255'")
    top = page.evaluate('sample()[0]')
    page.evaluate("engine.setInput(new Set(['a']), null, {x:1,y:0})")
    page.wait_for_function("""top => sample()[0]!==top && sample()[1]==='0,255,0'
                            && sample()[2]==='255,0,255'""", arg=top)
    page.evaluate('engine.pause()')
    page.wait_for_function('engine.module._eden_get_state()===3')
    page.evaluate('engine.resume()')
    page.wait_for_function("sample()[1]==='255,0,0' && sample()[2]==='0,0,255'")
    page.evaluate('engine.presentFrame()')
    assert page.evaluate('!window.failure && engine.framesReceived>0')
    page.evaluate('engine.stop()')
    assert page.evaluate("!engine.workers.size && !document.querySelector('iframe')")
    print('Switch NRO rendering, A, left stick, pause, resume and cleanup passed.')


if __name__ == '__main__':
    with TemporaryDirectory() as temp, sync_playwright() as pw:
        root = Path(temp)
        prepare(root)
        with ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=temp)) as server:
            Thread(target=server.serve_forever, daemon=True).start()
            browser = pw.chromium.launch(
                executable_path=os.getenv('CHROMIUM', '/usr/bin/chromium'),
                args=['--enable-features=Vulkan,UseSkiaRenderer', '--use-vulkan=swiftshader',
                      '--enable-unsafe-swiftshader', '--enable-unsafe-webgpu', '--use-angle=swiftshader'])
            try:
                run(browser, f'http://127.0.0.1:{server.server_port}/')
            finally:
                browser.close()
                server.shutdown()
