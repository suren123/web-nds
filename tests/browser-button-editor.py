"""Exercise the shoulder-key editor with touch in Chromium or WEBKIT=1."""
import asyncio
import os
from pathlib import Path
import runpy
import shutil
from tempfile import TemporaryDirectory

from playwright.async_api import async_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
safe = runpy.run_path(str(ROOT / 'tests/browser-safe-area.py'))
pwa = safe['pwa']
LANDSCAPE = safe['CASES']['island'][1]


async def exercise(page, base, game):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(8000)
    await page.add_init_script(pwa['WORKER_OBSERVER'])
    await page.goto(base)
    await safe['resize'](page, LANDSCAPE)
    await pwa['import_game'](page, game)
    loc = page.locator
    await loc('#open').tap()
    select = loc('#selected')
    await select.select_option('r')
    await loc('#deleteControl').tap()
    await expect(select.locator('option[value="r"]')).to_have_count(0)
    await loc('#undo').tap()
    await expect(select.locator('option[value="r"]')).to_have_count(1)

    circles = {}
    for key in ('l', 'r'):
        await select.select_option(key)
        await safe['inside'](page, LANDSCAPE, '#moveToCircle', True)
        await loc('#moveToCircle').tap()
        circles[key] = await select.input_value()
        await expect(select.locator(f'option[value="{key}"]')).to_have_count(0)
    await select.select_option('menu')
    await loc('#deleteControl').tap()
    await loc('#close').tap()
    await expect(loc('#detailPage')).to_be_visible()

    # Reopen from IndexedDB, not the currently edited state.
    await page.reload()
    await safe['resize'](page, LANDSCAPE)
    game_id = pwa['rom_id'](game)
    await pwa['game_card'](page, game_id).tap()
    await loc('#playGame').tap()
    await pwa['wait_running'](page)

    async def controls():
        layout = await pwa['read_record'](page, 'layout:' + game_id)
        return await page.evaluate("""async profile => {
            const {playLayout,rects} = await import('./layout.mjs');
            const fitted = playLayout(profile, {x:62,y:0,width:750,height:381});
            return Object.fromEntries(rects(fitted).map(r=>[r.id,r]));
        }""", layout)

    async def press(button, bit):
        start = await page.evaluate('testCoreMessages.length')
        await page.touchscreen.tap(button['x']+button['width']/2, button['y']+button['height']/2)
        await page.wait_for_function("""([i,mask]) => {
            const sent=testCoreMessages.slice(i).filter(e=>e.type==='input').map(e=>e.mask);
            return sent.includes(mask) && sent.at(-1)===0;
        }""", arg=[start, 1 << bit])

    buttons = await controls()
    assert not {'l', 'r', 'menu'}.intersection(buttons)
    start = await page.evaluate('testCoreMessages.length')
    for x in (133, 757):  # Former L and R hit targets.
        await page.touchscreen.tap(x, 25)
    assert not await page.evaluate(
        "i => testCoreMessages.slice(i).some(e => e.type==='input' && e.mask)", start)
    for key, bit in [('l', 10), ('r', 11)]:
        button = buttons[circles[key]]
        assert button['inputs'] == [key] and button['y'] + button['height']/2 > 201, button
        await press(button, bit)

    # The fallback pause control must work even after removing MENU.
    await safe['inside'](page, LANDSCAPE, '#exitFocus.pause-icon')
    await loc('#exitFocus').tap()
    await loc('#pauseControls').tap()
    for key in ('l', 'r', 'menu'):
        if not await loc('#topKeys').is_visible():
            await loc('#toggleTopKeys').tap()
        toggle = loc(f'#topKeys [data-top-key="{key}"]')
        await expect(toggle).to_have_attribute('aria-pressed', 'false')
        await toggle.tap()
        await expect(toggle).to_have_attribute('aria-pressed', 'true')
    await loc('#close').tap()
    await pwa['wait_running'](page, 1)
    await safe['inside'](page, LANDSCAPE, '#exitFocus:not(.pause-icon)')
    restored = await controls()
    for key, bit in [('l', 10), ('r', 11)]:
        await press(restored[key], bit)
    button = restored['menu']
    await page.touchscreen.tap(button['x']+button['width']/2, button['y']+button['height']/2)
    await expect(loc('#gameDialog')).to_be_visible()
    assert not errors, errors
    print('PASS top keys: undo, L/R circles after reload, press/release, fallback pause, restore')


async def run(root, base):
    game, *_ = pwa['make_games'](root)
    async with async_playwright() as pw:
        browser = pw.webkit if os.getenv('WEBKIT') else pw.chromium
        options = {} if os.getenv('WEBKIT') else dict(executable_path=shutil.which('chromium'))
        context = await browser.launch_persistent_context(
            root/'profile', viewport=pwa['LANDSCAPE'], is_mobile=True, has_touch=True,
            user_agent=pwa['IPHONE_UA'], service_workers='block', **options)
        try:
            await exercise(context.pages[0], base, game)
        finally:
            await context.close()


if __name__ == '__main__':
    with TemporaryDirectory() as folder:
        server = pwa['serve']([ROOT/'dist'])
        try:
            asyncio.run(run(Path(folder), f'http://127.0.0.1:{server.server_port}/'))
        finally:
            server.shutdown()
            server.server_close()
