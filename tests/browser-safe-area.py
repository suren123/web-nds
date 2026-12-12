"""Check portrait, gameplay and editor geometry with simulated iPhone safe areas.

Run with python3 tests/browser-safe-area.py or WEBKIT=1 python3 tests/browser-safe-area.py.
Desktop WebKit cannot emulate physical cutouts. We inject the CSS inset inputs,
drive real touch events and run the same generated DS program as browser-pwa.py.
"""
import asyncio
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

from playwright.async_api import async_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
pwa = runpy.run_path(str(ROOT / 'tests/browser-pwa.py'))

# width, height, safe top/right/bottom/left. Safari's bars reduce the viewport.
ISLAND = (402, 874, 62, 0, 34, 0)
CASES = {
    'island': (ISLAND, (874, 402, 0, 62, 21, 62)),
    'island left': (ISLAND, (874, 402, 0, 0, 21, 62)),
    'island right': (ISLAND, (874, 402, 0, 62, 21, 0)),
    'notch': ((375, 812, 44, 0, 34, 0), (812, 375, 0, 44, 21, 44)),
    'no notch': ((320, 568, 20, 0, 0, 0), (568, 320, 0, 0, 0, 0)),
    'Safari': ((402, 708, 0, 0, 0, 0), (874, 312, 0, 62, 0, 62)),
}


async def resize(page, size):
    width, height, *edges = size
    await page.evaluate("""edges => ['top','right','bottom','left'].forEach((edge,i) =>
        document.body.style.setProperty('--game-safe-' + edge, edges[i] + 'px'))""", edges)
    await pwa['rotate'](page, dict(width=width, height=height))
    assert await page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), size


async def inside(page, size, selectors, scroll=False):
    """Check full bounds and hit-test center, including sticky headers and modal overlays."""
    width, height, top, right, bottom, left = size
    for selector in selectors.split():
        item = page.locator(selector)
        await expect(item).to_be_visible()
        box = await item.evaluate("""(e, scroll) => {
            if (scroll) e.scrollIntoView({block:'center', behavior:'instant'});
            const {x,y,width,height} = e.getBoundingClientRect();
            const target = document.elementFromPoint(x+width/2, y+height/2);
            return [x,y,width,height,e.contains(target)];
        }""", scroll)
        x, y, w, h, reachable = box
        assert left - 1 <= x and x + w <= width - right + 1, (selector, size, box)
        assert top - 1 <= y and y + h <= height - bottom + 1, (selector, size, box)
        assert reachable, (selector, 'covered', size, box)


async def board(page, size, editor=False):
    await inside(page, size, '#board ' + ('#close' if editor else '#exitFocus'))
    box = await page.locator('#board').bounding_box()
    assert abs(box['width'] * 402 / 874 - box['height']) < 1, box
    assert await page.evaluate('scrollX === 0 && scrollY === 0')
    if editor:
        await expect(page.locator('#fpsOverlay')).to_be_hidden()
        panel = await page.locator('#panel').bounding_box()
        assert box['x'] + box['width'] <= panel['x'], (box, panel)
    else:
        await expect(page.locator('#fpsOverlay')).to_be_visible()
        assert await page.locator('#fpsOverlay').evaluate("e => getComputedStyle(e).pointerEvents === 'none'")
        width, height, top, right, bottom, left = size
        available = min(width - 2 * max(left, right), (height - top - bottom) * 874 / 402)
        assert box['width'] >= available - 1, ('excessive inset', size, box)
    return box


async def check_touch(page, size, editor=False):
    box = await board(page, size, editor)
    # The logical positions come from the game's default NDS profile.
    keys = await page.evaluate("""async () => {
        const {rects,DEFAULT} = await import('./layout.mjs');
        return Object.fromEntries(rects(DEFAULT).map(r=>[r.id,[r.x+r.width/2, r.y+r.height/2]]));
    }""")
    for key, bit in [('l',10), ('select',4), ('start',5), ('r',11), ('a',7), ('b',6)]:
        x, y = keys[key]
        await page.touchscreen.tap(box['x'] + box['width'] * x / 874, box['y'] + box['height'] * y / 402)
        if editor:
            await expect(page.locator('#selected')).to_have_value(key)
        else:
            await page.wait_for_function(
                "mask => testCoreMessages.some(e => e.type==='input' && e.mask===mask)", arg=1 << bit)
    return box


async def exercise(page, name, base, game):
    portrait, landscape = CASES[name]
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(8000)
    observer = pwa['WORKER_OBSERVER']
    if name == 'Safari':
        observer = observer.replace('get: () => true', 'get: () => false')
    await page.add_init_script(observer)
    await page.goto(base)
    await resize(page, portrait)
    assert await page.evaluate("document.body.classList.contains('standalone')") == (name != 'Safari')
    await inside(page, portrait, '#pageTitle #chooseROM #openSettings #importEmpty')
    await page.locator('#openSettings').tap()
    await page.locator('#showFPS').check()
    for size in (portrait, landscape):
        await resize(page, size)
        await inside(page, size, '#homeBack #pageTitle')
        await inside(page, size, '#mute #showFPS #layoutSystem #defaultLayout #updateApp #checkOffline .data-details:last-of-type>summary', True)
    await page.locator('#homeBack').tap()
    await resize(page, portrait)
    await pwa['import_game'](page, game)
    await inside(page, portrait, '#playGame #viewSaves #open #detailRenderScale #forgetROM', True)
    await page.locator('#playGame').tap()
    await inside(page, portrait, '#rotateDialog #cancelRotate')
    await resize(page, landscape)
    await pwa['wait_running'](page)
    initial = await check_touch(page, landscape)
    if name == 'Safari':
        # Browser bars animate through intermediate viewport heights before settling.
        for height in (330, 369, 380):
            await page.set_viewport_size(dict(width=874, height=height))
        expanded = (874, 380, 0, 62, 21, 62)
        await resize(page, expanded)
        await board(page, expanded)
    await resize(page, portrait)
    await inside(page, portrait, '#rotateDialog #cancelRotate')
    await resize(page, landscape)
    await pwa['wait_running'](page, 1)
    assert initial == await board(page, landscape), 'canvas drift on rotation'
    await page.locator('#exitFocus').tap()
    await inside(page, landscape, '#gameDialog')
    await inside(page, landscape, '#resumeGame #saveSnapshot #pauseControls #pauseMute #pauseLibrary', True)
    await page.locator('#pauseControls').tap()
    preview = await check_touch(page, landscape, editor=True)
    await inside(page, landscape, '#stickMode #selected #holdToggle #allOpacity #addControl #resetLayout .editor-advanced>summary', True)
    await page.locator('.editor-advanced>summary').tap()
    await inside(page, landscape, '#gridStep #rows #download #import #close', True)
    assert preview == await board(page, landscape, editor=True), 'preview moved when panel scrolled'
    await page.locator('#close').tap()
    await pwa['wait_running'](page, 2)
    await pwa['pause_and_exit'](page)
    await inside(page, landscape, '#pageTitle #chooseROM #openSettings')
    await resize(page, portrait)
    await inside(page, portrait, '#recentROM .game-card')
    assert not errors, errors
    print('PASS', name, 'game', initial, 'editor', preview, flush=True)


async def run(root, base, game):
    async with async_playwright() as pw:
        webkit = os.getenv('WEBKIT')
        browser = pw.webkit if webkit else pw.chromium
        options = {} if webkit else dict(executable_path=shutil.which('chromium'))
        for name in CASES:
            # Persistent profiles also allow WebKit to store the generated ROM Blob.
            context = await browser.launch_persistent_context(
                root/name, viewport=pwa['PORTRAIT'], is_mobile=True, has_touch=True,
                user_agent=pwa['IPHONE_UA'], service_workers='block', **options)
            try:
                await exercise(context.pages[0], name, base, game)
            finally:
                await context.close()


if __name__ == '__main__':
    with TemporaryDirectory() as folder:
        root = Path(folder)
        game = root / 'Safe area.nds'
        subprocess.run([sys.executable, str(ROOT/'tests/homebrew-rom.py'), str(game)], check=True)
        server = pwa['serve']([ROOT/'dist'])
        try:
            asyncio.run(run(root, 'http://127.0.0.1:%d/' % server.server_port, game))
        finally:
            server.shutdown()
            server.server_close()
