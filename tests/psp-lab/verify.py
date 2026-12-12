"""PPSSPP Web integration using the original pad display program.

Run python3 tests/psp-lab/verify.py with Playwright and Pillow. WEBKIT=1
selects WebKit. PSP_ASSET_DIR may point to a previously downloaded upstream
build-wasm directory. The adapter still checks the three upstream hashes.
"""
import io
import os
import runpy
import shutil
from struct import pack
import tempfile
import threading
import zlib
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

HERE = Path(__file__).parent.resolve()
ROOT = HERE.parents[1]
BUILD = 'https://root-hunter.github.io/ppsspp-web/build-wasm/'
PAGE = """<!doctype html><meta charset="utf-8">
<style>body{margin:0}.core-video{position:absolute;pointer-events:none;border:0}</style>
<div id="scene" hidden></div>
<script type="module">
import {PSPEngine} from './dist/psp-engine.mjs';
const scene=document.querySelector('#scene');
window.root='/home/web_user/.config/ppsspp/PSP/SAVEDATA';
window.start=async ext=>{
 const name='pad.'+ext;
 const file=new File([await fetch(name).then(r=>r.blob())],name);
 const engine=window.e=new PSPEngine({
  container:scene,
  onSave:bytes=>window.save=bytes,
  onError:message=>{throw Error(message);},
  onStatus:console.log
 });
 engine.sound();
 engine.setMuted(true);
 await engine.load(file,window.save,{system:'psp'});
 scene.hidden=false;
 engine.position({x:100,y:10,width:680,height:385},874,402);
 engine.resume();
};
</script>"""


def compress_iso(image):
    sector_size = 2048
    sectors = len(image) // sector_size
    head = pack('<4sIQIBBH', b'CISO', 24, len(image), sector_size, 1, 0, 0)
    offsets = [len(head) + 4 * (1 + sectors)]
    payload = bytearray()
    for i in range(sectors):
        sector = image[i*sector_size:(i+1)*sector_size]
        compressor = zlib.compressobj(wbits=-15)
        block = compressor.compress(sector) + compressor.flush()
        offsets.append(offsets[-1] + len(block))
        payload.extend(block)
    return head + pack(f'<{len(offsets)}I', *offsets) + payload


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cross-Origin-Opener-Policy', 'same-origin')
        self.send_header('Cross-Origin-Embedder-Policy', 'require-corp')
        super().end_headers()

    def log_message(self, *_):
        pass


def exercise(context, url):
    errors = []
    page = context.new_page()
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('console', lambda message: print(message.text[:180]) if message.type == 'log' else None)
    page.add_init_script("""const load=window.fetch.bind(window);
       window.coreRequests=[];
       window.fetch=(url,opts)=>{
          if(typeof url==='string' && url.startsWith('%s')){
            window.coreRequests.push(url);
            if(window.blockCore)throw Error('Offline');
            if(%s)url=url.replace('%s',location.origin+'/build-wasm/');
          }
          return load(url,opts);
       }""" % (BUILD, 'true' if os.getenv('PSP_ASSET_DIR') else 'false', BUILD))
    page.goto(url)
    page.wait_for_function('!!window.start')
    page.set_default_timeout(90000)

    def pixels(y, color):
        for _ in range(20):
            page.wait_for_timeout(140)
            img = Image.open(io.BytesIO(page.screenshot()))
            rgb = img.getpixel((435, y))[:3]
            if all(abs(a - b) < 30 for a, b in zip(rgb, color)):
                return
        raise AssertionError((y, color, rgb, errors))

    for ext in ['elf', 'pbp', 'iso', 'cso']:
        print('Booting PSP', ext, flush=True)
        page.evaluate('ext=>start(ext)', ext)
        page.wait_for_function('e.framesReceived>2')
        print('Started', ext, flush=True)
        assert page.evaluate('coreRequests.length===3 && !document.fullscreenElement')
        assert page.evaluate('e.gain.gain.value===0')
        pixels(205, (255, 0, 0))
        page.evaluate("e.setInput(new Set(['b']),null,{x:0.25,y:-0.5})")
        pixels(205, (0, 255, 0))
        page.evaluate("e.setInput(new Set(['a']))")
        pixels(345, (255, 0, 255))
        page.evaluate('e.pause()')
        count = page.evaluate('e.framesReceived')
        page.wait_for_timeout(250)
        assert page.evaluate('e.framesReceived') == count
        page.evaluate('e.setMuted(false);e.resume()')
        page.wait_for_function('n=>e.framesReceived>n', arg=count)
        assert page.evaluate('e.gain.gain.value===1')
        if ext == 'elf':
            page.evaluate("""async()=>{
                e.fs.mkdir(root+'/SAMPLE');
                e.fs.writeFile(root+'/SAMPLE/data.bin',new Uint8Array([1,2,3]));
                await e.save();
            }""")
            assert page.evaluate('save.length>20')
            page.evaluate('window.blockCore=true')
        else:
            assert page.evaluate("Array.from(e.fs.readFile(root+'/SAMPLE/data.bin'))") == [1, 2, 3]
        page.evaluate("e.stop();document.querySelector('#scene').hidden=true")
        assert not page.locator('iframe').count()
        assert not errors, errors
        print('PASS', ext, 'boot, input, pause/resume, audio control, memory stick and cleanup')


with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    path = Path(tmp)
    modules = path/'dist'
    modules.mkdir()
    for name in ('psp-assets', 'psp-engine', 'psp-save', 'systems'):
        shutil.copy(ROOT/'dist'/(name+'.mjs'), modules)
    if os.getenv('PSP_ASSET_DIR'):
        build = path/'build-wasm'
        build.mkdir()
        for suffix in ('js', 'data', 'wasm'):
            shutil.copy(Path(os.environ['PSP_ASSET_DIR'])/('PPSSPPSDL.'+suffix), build)
    (path/'index.html').write_text(PAGE)
    programs = runpy.run_path(str(HERE/'generate.py'))
    for extension in ('elf', 'pbp', 'iso'):
        (path/('pad.'+extension)).write_bytes(programs['build_'+extension]())
    (path/'pad.cso').write_bytes(compress_iso(programs['build_iso']()))
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=path))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    opts = {'viewport': {'width': 874, 'height': 402}}
    if os.getenv('WEBKIT'):
        engine = pw.webkit
    else:
        engine = pw.chromium
        opts['args'] = ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--autoplay-policy=no-user-gesture-required']
        if shutil.which('chromium'):
            opts['executable_path'] = shutil.which('chromium')
    with tempfile.TemporaryDirectory() as profile:
        ctx = engine.launch_persistent_context(profile, **opts)
        try:
            exercise(ctx, f'http://127.0.0.1:{server.server_port}/')
        finally:
            ctx.close()
            server.shutdown()
