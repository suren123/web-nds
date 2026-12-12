"""Boot real Azahar in an isolated browser. No copyrighted ROM, keys or firmware needed."""
import contextlib
import functools
import http.server
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import threading

from playwright.sync_api import sync_playwright
from probe import make_homebrew

ROOT = pathlib.Path(__file__).resolve().parents[2]
ASSETS = os.environ.get('THREE_ASSET_DIR')


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def test():
    # Test the real service worker with the same header-less hosting as
    # GitHub Pages. Keep unrelated cores out of this test's temporary shell.
    with contextlib.ExitStack() as stack:
        root = pathlib.Path(stack.enter_context(tempfile.TemporaryDirectory()))
        dist = root / 'dist'
        dist.mkdir()
        (root / 'scripts').mkdir()
        build = root / 'scripts/build-assets.py'
        shutil.copy(ROOT / 'scripts/build-assets.py', build)
        for asset in ['sw.js', 'systems.mjs', 'three-engine.mjs', 'three-worker.mjs', 'three-assets.mjs']:
            shutil.copy(ROOT / 'dist' / asset, dist / asset)
        (dist / 'index.html').write_text('<!doctype html><meta charset="UTF-8"><link rel="icon" href="data:,">')
        subprocess.run([sys.executable, build], check=True)
        handler = functools.partial(Handler, directory=dist)
        server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        stack.callback(server.server_close)
        stack.callback(server.shutdown)
        p = stack.enter_context(sync_playwright())
        if os.environ.get('WEBKIT'):
            browser = p.webkit.launch()
        else:
            browser = p.chromium.launch(executable_path=shutil.which('chromium'), args=['--enable-unsafe-swiftshader'])
        stack.callback(browser.close)
        page = browser.new_page()
        if ASSETS:
            def local(route):
                file = pathlib.Path(ASSETS) / route.request.url.rsplit('/', 1)[-1]
                route.fulfill(path=file, headers={'access-control-allow-origin': '*'})
            page.route('https://raw.githubusercontent.com/**', local)
        page.on('pageerror', lambda e: print('error', e))
        page.on('console', lambda msg: print(msg.type, msg.text[:300]))
        page.goto('http://127.0.0.1:%s/' % server.server_port)
        assert not page.evaluate('crossOriginIsolated')
        page.evaluate("async()=>{await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready;}")
        page.reload()
        assert page.evaluate("crossOriginIsolated&&typeof SharedArrayBuffer==='function'")
        page.evaluate("""async bytes=>{
          const {ThreeEngine,isThreeSave}=await import('./three-engine.mjs');
          window.game=new File([new Uint8Array(bytes)],'probe.3dsx');
          window.validSave=isThreeSave;
          window.newEngine=()=>new ThreeEngine({
            onSave:(save,context,state)=>{window.battery=save;window.snapshot=state;},
            onStatus:console.info,onError:console.error
          });
          window.engine=newEngine();
          engine.sound();
          await engine.load(game,null,{system:'3ds'});
          engine.resume();
          window.checkScreen=()=>engine.screens.map(c=>Array.from(c.getContext('2d').getImageData(30,30,1,1).data));
        }""", list(make_homebrew()))
        page.wait_for_function('()=>{engine.presentFrame();return engine.framesReceived>15}', timeout=20000)
        colors = page.evaluate('checkScreen()')
        print('colors', colors, 'GPU', page.evaluate('engine.gpu'))
        assert colors[0][:3] == [255, 0, 0] and colors[1][:3] == [0, 255, 0]
        words = page.evaluate("""()=>{
          engine.setInput(new Set(['l','r','a','l2','right']),{x:127,y:95},{x:1,y:-0.5});
          return Array.from(engine.words.slice(6,12));
        }""")
        assert words == [7552, -102, 16298, 1, 32767, -16383], words
        page.evaluate('engine.pause({persist:true,captureState:true})')
        assert page.evaluate('validSave(battery)&&snapshot.length>0&&engine.words[6]===0&&engine.words[9]===0')
        print('save/snapshot bytes', page.evaluate('[battery.length,snapshot.length]'))
        page.evaluate('engine.stop()')
        # Playwright WebKit's offline mode blocks service worker responses.
        # Remove all site assets and block upstream instead.
        shutil.rmtree(dist)
        if not os.environ.get('WEBKIT'):
            page.context.set_offline(True)
        if ASSETS:
            page.unroute('https://raw.githubusercontent.com/**')
        page.route('https://raw.githubusercontent.com/**', lambda route: route.abort())
        page.evaluate("""async()=>{
          window.engine=newEngine();
          await engine.load(game,battery,{system:'3ds'},snapshot);
          engine.resume();
        }""")
        page.wait_for_function('()=>{engine.presentFrame();return engine.framesReceived>5}', timeout=20000)
        assert page.evaluate('checkScreen()') == colors
        page.evaluate('engine.stop()')
        print('3DS OK')


if __name__ == '__main__':
    test()
