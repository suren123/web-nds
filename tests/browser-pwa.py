"""End-to-end offline library and release checks using only generated DS software."""

import asyncio
import base64
import hashlib
import http.server
import io
import json
import os
import pathlib
import re
import shutil
import struct
import subprocess
import tarfile
import tempfile
import threading

from playwright.async_api import async_playwright, expect

PROJECT = pathlib.Path(__file__).resolve().parents[1]
PORTRAIT = {"width": 402, "height": 874}
LANDSCAPE = {"width": 874, "height": 402}
BOOTSTRAP = "__storage_fixture.html"
LEGACY_OPACITY = 67
IPHONE_UA = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2_1 like Mac OS X) "
    "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1"
)

WORKER_OBSERVER = """
Object.defineProperty(navigator, 'standalone', {get: () => true});
window.testCoreMessages = [];
const BrowserWorker = window.Worker;
window.Worker = class extends BrowserWorker {
    constructor(url, options) {
        super(url, options);
        this.isNDSCore = String(url).includes('nds-worker.js');
        if (this.isNDSCore) this.addEventListener('message', ({data}) => {
            if (data.type !== 'frame' || !data.scales) return;
            const width = 256 * data.scales[0], height = 192 * data.scales[0];
            const center = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4;
            window.testVideo = {scales: data.scales, bytes: data.pixels.length, center: [...data.pixels.slice(center, center + 3)]};
        });
    }
    postMessage(event, ...rest) {
        if (this.isNDSCore && ['load', 'resume', 'pause', 'input', 'save'].includes(event.type)) {
            testCoreMessages.push({type: event.type, id: event.id, mask: event.mask, touch: event.touch,
                persist: event.persist, hasSnapshot: Boolean(event.state?.length)});
        }
        return super.postMessage(event, ...rest);
    }
};
"""


def make_games(root):
    # Only the unused body changes: the previous header-only identity collides.
    one = root / "Legacy Court.nds"
    subprocess.run(["python3", str(PROJECT / "tests/homebrew-rom.py"), str(one)], check=True)
    patch = root / "alternate"
    patch.mkdir()
    two = patch / one.name
    modified = bytearray(one.read_bytes())
    modified[0x8000] = 123
    two.write_bytes(modified)
    duplicate = root / "Same ROM, different name.nds"
    shutil.copyfile(one, duplicate)
    return one, two, duplicate


def rom_id(path):
    data = path.read_bytes()
    return f"sha256-{hashlib.sha256(data).hexdigest()}-{len(data)}"


def dsv(seed):
    # Source: DeSmuME's doc/dsv.txt. This is ordinary 512-byte EEPROM data.
    note = b"|<--Snip above here to create a raw sav by excluding this DeSmuME savedata footer:"
    footer = struct.pack("<6I", 512, 512, 1, 1, 512, 0) + b"|-DESMUME SAVE-|"
    return bytes([seed]) * 512 + note + footer


def synthetic_release(source, target):
    shutil.copytree(source, target)
    manifest_path = target / "assets-manifest.json"
    manifest = json.loads(manifest_path.read_bytes())
    for entry in manifest["assets"]:
        data = (target / entry["path"]).read_bytes()
        assert hashlib.sha256(data).hexdigest() == entry["sha256"], (
            f"{entry['path']} changed after signing the offline manifest. Run npm run package first."
        )
    baseline = manifest["version"]
    version = baseline + "-browser-test"
    for file in target.rglob("*"):
        if file.is_file() and file.suffix in {".js", ".mjs", ".html", ".css"}:
            file.write_text(file.read_text().replace(baseline, version))
    manifest["version"] = version
    for entry in manifest["assets"]:
        content = (target / entry["path"]).read_bytes()
        entry.update(
            url=f"{entry['path']}?v={version}",
            bytes=len(content),
            sha256=hashlib.sha256(content).hexdigest(),
        )
    contents = (json.dumps(manifest, ensure_ascii=False, separators=(",", ":")) + "\n").encode()
    manifest_path.write_bytes(contents)
    worker = target / "sw.js"
    worker.write_text(re.sub(
        "const MANIFEST_HASH='[^']*';",
        f"const MANIFEST_HASH='{hashlib.sha256(contents).hexdigest()}';",
        worker.read_text(),
    ))
    return baseline, version


def previous_release(root):
    # The default test works in a shallow clone. Maintainers can additionally
    # test the real deployed release before the seeded migration.
    ref = os.environ.get("PWA_PREVIOUS_REF")
    if not ref:
        return None
    preview = root / "previous"
    preview.mkdir()
    archive = subprocess.check_output(["git", "archive", ref, "dist"], cwd=PROJECT)
    with tarfile.open(fileobj=io.BytesIO(archive)) as packaged:
        packaged.extractall(preview, filter="data")
    return preview / "dist"


def serve(current):
    class Handler(http.server.SimpleHTTPRequestHandler):
        def translate_path(self, path):
            self.directory = str(current[0])
            return super().translate_path(path)

        def send_head(self):
            if self.path == "/sw.js" and "If-Modified-Since" in self.headers:
                # The fixtures may be created during the same HTTP clock tick.
                del self.headers["If-Modified-Since"]
            return super().send_head()

        def log_message(self, *args):
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def b64(data):
    return base64.b64encode(data).decode("ascii")


async def seed_legacy(page, base, game):
    await page.goto(base + BOOTSTRAP)
    raw = game.read_bytes()
    key = hashlib.sha256(raw[:512]).hexdigest() + f"-{len(raw)}"
    return await page.evaluate(
        """async ({encoded, filename, key, saved, opacity}) => {
            const {DEFAULT, clone, applyOpacity} = await import('./layout.mjs');
            const {dbPutMany} = await import('./storage.mjs');
            const bytes = text => Uint8Array.from(atob(text), ch => ch.charCodeAt(0));
            const layout = applyOpacity(clone(DEFAULT), opacity);
            localStorage.setItem('court-touch-layout-v1', JSON.stringify(layout));
            await dbPutMany([
                ['recent', {file: new File([bytes(encoded)], filename), name: filename}],
                ['save:' + key, bytes(saved)],
                ['save-meta:' + key, {name: filename, updatedAt: '2025-01-01T00:00:00.000Z'}],
            ]);
            return layout;
        }""",
        {
            "encoded": b64(raw), "filename": game.name, "key": key,
            "saved": b64(dsv(0x7A)), "opacity": LEGACY_OPACITY,
        },
    )


def game_card(page, identifier):
    return page.locator(f'#gameGrid button[data-game-id="{identifier}"]')


async def show_library(page):
    await expect(page.locator("#libraryPage")).to_be_visible()
    await expect(page.locator("#pageTitle")).to_have_text("Web Arcade")


async def back_to_library(page):
    await page.locator("#homeBack").click()
    await show_library(page)


async def import_game(page, rom):
    async with page.expect_file_chooser() as event:
        await page.locator("#chooseROM").click()
    await (await event.value).set_files(rom)
    await expect(page.locator("#detailPage")).to_be_visible(timeout=20000)


async def check_render_resolution(page, root):
    triangle = root / "3D Triangle.nds"
    subprocess.run(["python3", str(PROJECT / "tests/homebrew-rom.py"), str(triangle), "--3d"], check=True)
    await enter_landscape(page)
    await import_game(page, triangle)
    await expect(page.locator("#detailRenderScale")).to_have_value("1")
    await page.locator("#detailRenderScale").select_option("1.5")
    await page.locator("#playGame").click()

    async def expect_frame(scale):
        await page.wait_for_function("""scale => {
            const frame = window.testVideo;
            return frame?.scales[0] === scale && frame.scales[1] === 1 &&
                frame.bytes === (scale * scale + 1) * 256 * 192 * 4 &&
                frame.center[0] > 200 && frame.center[2] < 80;
        }""", arg=scale, timeout=20000)

    await expect_frame(1.5)
    await page.locator("#exitFocus").click()
    await expect(page.locator("#pauseRenderScale")).to_have_value("1.5")
    await page.locator("#pauseRenderScale").select_option("2")
    await page.locator("#resumeGame").click()
    await expect_frame(2)
    await pause_and_exit(page)
    await page.reload()
    await page.locator("#recentROM").click()
    await expect_frame(2)
    assert await page.evaluate("testCoreMessages.filter(x => x.type === 'load').map(x => x.hasSnapshot)") == [True]

    await page.locator("#exitFocus").click()
    await page.locator("#pauseRenderScale").select_option("1")
    await page.locator("#resumeGame").click()
    await expect_frame(1)


async def rotate(page, viewport):
    await page.set_viewport_size(viewport)
    await page.wait_for_function(
        "height => parseFloat(document.documentElement.style.getPropertyValue('--app-height')) === height",
        arg=viewport["height"],
    )


async def enter_landscape(page):
    await rotate(page, LANDSCAPE)


async def enter_portrait(page):
    await rotate(page, PORTRAIT)


async def check_rotation_gate(page, button, *, leave_waiting=False):
    before = await page.evaluate("testCoreMessages.filter(x => x.type === 'load').length")
    await page.locator(button).click()
    await expect(page.locator("#rotateDialog")).to_be_visible()
    assert await page.evaluate("testCoreMessages.filter(x => x.type === 'load').length") == before
    if not leave_waiting:
        await page.locator("#cancelRotate").click()
        await expect(page.locator("#rotateDialog")).to_be_hidden()


async def edit_layout(page, initial, updated=None, drag_face=None, stick_mode="fixed", new_stick_mode=None, enable_hold=False):
    await page.locator("#open").click()
    await expect(page.locator("#panel")).to_be_visible()
    slider = page.locator("#allOpacity")
    await expect(slider).to_have_value(str(initial))
    mode = page.get_by_label("方向控制")
    await expect(mode).to_have_value(stick_mode)
    if new_stick_mode:
        await mode.select_option(new_stick_mode)
        await check_press_feedback(page, page.locator("#close"))
    if enable_hold:
        await page.locator("#selected").select_option("a")
        await page.get_by_role("switch", name="持续按住").check()
    if updated is not None:
        await slider.evaluate(
            "(slider, value) => {slider.value = value; slider.dispatchEvent(new Event('input', {bubbles:true}));}",
            str(updated),
        )
        await expect(slider).to_have_value(str(updated))
    if drag_face:
        bounds = await page.locator("#board").bounding_box()
        scale_x, scale_y = bounds["width"] / 874, bounds["height"] / 402
        x = bounds["x"] + (drag_face["x"] + drag_face["size"] / 2) * scale_x
        y = bounds["y"] + (drag_face["y"] + drag_face["size"] / 2) * scale_y
        target = await page.evaluate("([x,y]) => document.elementFromPoint(x,y)?.id", [x, y])
        assert target == "board", (x, y, target, bounds)
        await page.mouse.move(x, y)
        await page.mouse.down()
        await page.mouse.move(x + 25 * scale_x, y - 21 * scale_y)
        await page.mouse.up()
        await expect(page.locator("#selected")).to_have_value(drag_face["id"])
        await expect(page.get_by_role("switch", name="持续按住")).not_to_be_checked()
    await page.locator("#close").click()
    await expect(page.locator("#panel")).to_be_hidden()
    await expect(page.locator("#detailPage")).to_be_visible()


async def read_record(page, key):
    return await page.evaluate(
        "async key => (await import('./storage.mjs')).dbGet(key)", key,
    )


async def wait_for_opacity(page, key, opacity):
    await page.wait_for_function(
        """async ([key, opacity]) => {
            const layout = await (await import('./storage.mjs')).dbGet(key);
            return layout?.controlsOpacity === opacity;
        }""",
        arg=[key, opacity], polling=100,
    )


async def wait_running(page, previous=0):
    await page.wait_for_function("document.body.classList.contains('focus')", timeout=45000)
    await page.wait_for_function(
        "count => testCoreMessages.filter(x => x.type === 'resume').length > count",
        arg=previous, timeout=45000,
    )
    await expect(page.locator("#rotateDialog")).to_be_hidden()
    # The fixture paints the main DS screen red. Exercise the WASM-to-canvas path.
    await page.wait_for_function(
        """() => {
            const canvas = document.querySelector('#board');
            const x = Math.floor(canvas.width * 419/874), y = Math.floor(canvas.height * 210/402);
            const [red, green, blue] = canvas.getContext('2d').getImageData(x, y, 1, 1).data;
            return red > 120 && red > green * 2 && red > blue * 2;
        }""", timeout=20000, polling=100,
    )


async def pause_and_exit(page):
    await page.locator("#exitFocus").click()
    await expect(page.locator("#gameDialog")).to_be_visible()
    await page.locator("#pauseLibrary").click()
    await show_library(page)


async def check_press_feedback(page, control):
    session = await page.context.new_cdp_session(page)
    await control.scroll_into_view_if_needed()
    bounds = await control.bounding_box()
    rest = await control.evaluate("element => getComputedStyle(element).boxShadow")
    await session.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [
        {"x": bounds["x"] + bounds["width"] / 2, "y": bounds["y"] + bounds["height"] / 2},
    ]})
    await expect(control).to_have_class(re.compile(r"\btouch-pressed\b"))
    assert await control.evaluate("element => getComputedStyle(element).boxShadow") != rest
    await session.send("Input.dispatchTouchEvent", {"type": "touchCancel", "touchPoints": []})
    await expect(control).not_to_have_class(re.compile(r"\btouch-pressed\b"))
    await session.detach()


async def check_background_save(page, game_id):
    save_meta = "save-meta:" + game_id
    await page.evaluate("""async key => (await import('./storage.mjs')).dbPut(key, {updatedAt:'pending'})""", save_meta)
    mark = await page.evaluate("testCoreMessages.length")
    await page.evaluate("""() => {
        Object.defineProperty(document, 'hidden', {configurable:true, value:true});
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('pagehide'));
    }""")
    await page.wait_for_function("""async key => {
        const {dbGet} = await import('./storage.mjs');
        const result = await dbGet(key);
        const snapshot = await dbGet('snapshot:' + key.slice('save-meta:'.length));
        return Boolean(result?.updatedAt && result.updatedAt !== 'pending' && snapshot?.bytes?.length > 32);
    }""", arg=save_meta)
    pauses = await page.evaluate("index => testCoreMessages.slice(index).filter(x => x.type === 'pause')", mark)
    assert len(pauses) == 1 and pauses[0]["persist"] and pauses[0]["id"]
    resumes = await page.evaluate("testCoreMessages.filter(x => x.type === 'resume').length")
    await page.evaluate("""() => {
        delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
    }""")
    await expect(page.locator("#gameDialog")).to_be_visible()
    await check_press_feedback(page, page.locator("#resumeGame"))
    await page.locator("#resumeGame").click()
    await wait_running(page, resumes)


async def check_floating_stick(page):
    session = await page.context.new_cdp_session(page)
    bounds = await page.locator("#board").bounding_box()

    def point(x, y, finger=1):
        return {"id": finger, "x": bounds["x"] + x * bounds["width"] / 874,
                "y": bounds["y"] + y * bounds["height"] / 402}

    async def touch(kind, *points):
        await session.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})

    async def expect_input(mask, stylus=False):
        await page.wait_for_function(
            """([mask, stylus]) => {
                const input = testCoreMessages.findLast(x => x.type === 'input');
                return input?.mask === mask && Boolean(input.touch) === stylus;
            }""", arg=[mask, stylus],
        )

    # The thumb starts away from the fixed stick, over the view-only upper screen.
    await touch("touchStart", point(320, 255))
    await touch("touchMove", point(327, 255))
    await expect_input(0)
    await touch("touchMove", point(285, 255))
    await expect_input(1 << 1)
    crossed = point(710, 255)  # X underneath the captured thumb.
    await touch("touchMove", crossed)
    await expect_input(1)
    await touch("touchStart", crossed, point(750, 25, finger=2))
    await expect_input(1 | (1 << 11))
    await touch("touchCancel")
    await expect_input(0)

    await touch("touchStart", point(120, 30))  # L is inside the left half.
    await expect_input(1 << 10)
    await touch("touchEnd")
    await touch("touchStart", point(110, 78))  # DS touch screen is inside it too.
    await expect_input(0, stylus=True)
    await touch("touchMove", point(330, 78))
    await expect_input(0)
    await touch("touchEnd")

    a_key = point(713, 345)
    await touch("touchStart", a_key)
    await touch("touchEnd")
    await expect_input(1 << 7)
    await touch("touchStart", point(320, 255))
    steer = point(285, 255)
    await touch("touchMove", steer)
    await expect_input((1 << 7) | (1 << 1))
    await touch("touchStart", steer, point(750, 25, finger=2))
    await expect_input((1 << 7) | (1 << 1) | (1 << 11))
    await touch("touchEnd")
    await expect_input(1 << 7)
    await touch("touchStart", a_key)
    await touch("touchEnd")
    await expect_input(0)
    await session.detach()


async def check_rotate_while_playing(page, layout):
    board = page.locator("#board")
    bounds = await board.bounding_box()
    assert bounds is not None and bounds["width"] > bounds["height"], bounds
    combo = next(button for button in layout["buttons"] if button["id"] == "comboA")
    x = bounds["x"] + bounds["width"] * (combo["x"] + combo["width"]/2) / 874
    y = bounds["y"] + bounds["height"] * (combo["y"] + combo["height"]/2) / 402
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.wait_for_function("testCoreMessages.at(-1)?.mask === ((1<<7)|(1<<10)|(1<<11))")
    mark = await page.evaluate("testCoreMessages.length")
    resumes = await page.evaluate("testCoreMessages.filter(x => x.type === 'resume').length")
    await enter_portrait(page)
    await expect(page.locator("#rotateDialog")).to_be_visible()
    await page.wait_for_function(
        """index => {
            const events = testCoreMessages.slice(index);
            return events.some(x => x.type === 'input' && !x.mask)
                && events.some(x => x.type === 'pause');
        }""",
        arg=mark,
    )
    await page.mouse.up()
    await enter_landscape(page)
    await wait_running(page, resumes)
    assert await page.evaluate("testCoreMessages.filter(x => x.type === 'load').length") == 1

    await page.locator("#exitFocus").click()
    await expect(page.locator("#gameDialog")).to_be_visible()
    paused = await page.evaluate("testCoreMessages.filter(x => x.type === 'resume').length")
    await enter_portrait(page)
    await enter_landscape(page)
    await expect(page.locator("#gameDialog")).to_be_visible()
    assert await page.evaluate("testCoreMessages.filter(x => x.type === 'resume').length") == paused
    await page.locator("#resumeGame").click()
    await wait_running(page, paused)


async def accept_confirmation(dialog):
    # These fixtures explicitly test export/import and removal confirmation.
    if dialog.type == "confirm":
        await dialog.accept()
    else:
        await dialog.dismiss()


async def check_backups_and_saves(page, root, legacy, one, two, id_one, id_two):
    await game_card(page, id_two).click()
    await page.locator("#viewSaves").click()
    await expect(page.locator("#savesPage")).to_be_visible()
    await expect(page.locator("#launchSave")).to_be_hidden()
    pair_save = root / "second.dsv"
    pair_save.write_bytes(dsv(0x6B))
    async with page.expect_file_chooser() as event:
        await page.locator("#restoreSave").click()
    await (await event.value).set_files(pair_save)
    await page.wait_for_function(
        """async key => {
            const data = await (await import('./storage.mjs')).dbGet(key);
            return data?.length > 512 && data[0] === 0x6B;
        }""",
        arg="save:" + id_two, polling=100,
    )
    async with page.expect_download() as event:
        await page.locator("#backupSave").click()
    download = await event.value
    path = await download.path()
    assert path.read_bytes() == pair_save.read_bytes()
    resumes = await page.evaluate("testCoreMessages.filter(x => x.type === 'resume').length")
    await page.locator("#launchSave").click()
    await wait_running(page, resumes)
    await pause_and_exit(page)

    # Removing the offline ROM while retaining saves/layout lets reimport recover both.
    await game_card(page, id_two).click()
    await page.locator("#forgetROM").click()
    await page.wait_for_function(
        """async id => !(await (await import('./library.mjs')).getGameFile(id))""",
        arg=id_two, polling=100,
    )
    await page.reload()
    await show_library(page)
    await import_game(page, two)
    await edit_layout(page, 53)
    assert await read_record(page, "save:" + id_two), "Removing an offline ROM must not erase its save"
    await back_to_library(page)

    await page.locator("#openSettings").click()
    await page.get_by_text("备份与恢复", exact=True).click()
    # Build an actual v1 backup with a distinct default but compatible legacy save ID.
    default = dict(legacy, controlsOpacity=79)
    backup = root / "legacy-backup.json"
    backup.write_text(json.dumps({
        "app": "Web NDS backup", "version": 1, "layout": default, "saves": [{
            "id": "save:" + id_one, "name": one.name, "data": b64(dsv(0x7A)),
        }],
    }))
    async with page.expect_file_chooser() as event:
        await page.locator("#importAll").click()
    await (await event.value).set_files(backup)
    await wait_for_opacity(page, "layout:default", 79)
    await wait_for_opacity(page, "layout:" + id_one, 42)
    await wait_for_opacity(page, "layout:" + id_two, 53)
    async with page.expect_download() as event:
        await page.locator("#exportAll").click()
    os_path = await (await event.value).path()
    exported = json.loads(os_path.read_bytes())
    assert exported["version"] == 2
    assert exported["layout"]["controlsOpacity"] == 79
    profiles = {entry["id"]: entry["layout"] for entry in exported["profiles"]}
    assert profiles[id_one]["controlsOpacity"] == 42
    assert profiles[id_two]["controlsOpacity"] == 53
    assert not any(key in exported for key in ("games", "roms"))


async def run(root, server, current, initial, source, candidate, baseline, version, games):
    one, two, duplicate = games
    id_one, id_two = rom_id(one), rom_id(two)
    base = f"http://127.0.0.1:{server.server_port}/"
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(
            executable_path=os.environ.get("CHROMIUM_EXECUTABLE", "/usr/bin/chromium"),
            headless=True, args=["--no-sandbox"],
        )
        try:
            context = await browser.new_context(
                viewport=PORTRAIT, has_touch=True, is_mobile=True, user_agent=IPHONE_UA,
            )
            await context.add_init_script(WORKER_OBSERVER)
            errors = []
            page = await context.new_page()
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("dialog", accept_confirmation)
            legacy = await seed_legacy(page, base, one)
            await page.goto(base)
            if initial:
                await page.wait_for_function("navigator.serviceWorker.controller !== null", timeout=45000)
                prior_version = json.loads((initial / "assets-manifest.json").read_bytes())["version"]
                assert prior_version in await page.locator("script[type=module]").get_attribute("src")
                current[0] = source
                settings_button = "#gameOpen" if await page.locator("#gameOpen").count() else "#openSettings"
                await page.locator(settings_button).click()
                await page.locator("#updateApp").click()
                await page.wait_for_function(
                    "next => document.querySelector('script[type=module]').src.endsWith(next)",
                    arg=baseline, timeout=60000, polling=100,
                )
            await show_library(page)
            assert await page.locator("#appHeader").evaluate("""header => {
                const safeArea = document.createElement('div');
                safeArea.style.paddingTop = 'env(safe-area-inset-top, 0px)';
                document.body.append(safeArea);
                const matches = getComputedStyle(header).paddingTop === getComputedStyle(safeArea).paddingTop;
                safeArea.remove();
                return matches;
            }""")
            await expect(game_card(page, id_one)).to_be_visible(timeout=20000)
            await check_press_feedback(page, game_card(page, id_one))
            assert await read_record(page, "recent"), "legacy record should remain available to old clients"
            await wait_for_opacity(page, "layout:" + id_one, LEGACY_OPACITY)
            print("PASS browser: reads legacy game and its controls after startup", flush=True)

            await game_card(page, id_one).click()
            await expect(page.locator("#detailPage").get_by_text("可离线", exact=True)).to_have_count(0)
            await check_rotation_gate(page, "#open")
            await enter_landscape(page)
            await edit_layout(page, LEGACY_OPACITY, 42, new_stick_mode="floating", enable_hold=True)
            await back_to_library(page)
            await import_game(page, two)
            face = next(face for face in legacy["faces"] if face["id"] == "a")
            await edit_layout(page, LEGACY_OPACITY, 53, drag_face=face)
            profile = await read_record(page, "layout:" + id_two)
            assert next(button for button in profile["faces"] if button["id"] == "a")["x"] != face["x"]
            await back_to_library(page)
            await import_game(page, duplicate)
            await edit_layout(page, 42, stick_mode="floating")
            await back_to_library(page)
            await expect(page.locator("#gameGrid button[data-game-id]")).to_have_count(2)
            print("PASS browser: same-name games, dedup and independent layouts", flush=True)

            # Test launch after an offline cold load, in both orientations.
            await page.wait_for_function("navigator.serviceWorker.controller !== null", timeout=45000)
            await context.set_offline(True)
            await enter_portrait(page)
            await page.reload()
            await expect(page.locator("#gameGrid button[data-game-id]")).to_have_count(2)
            await game_card(page, id_one).click()
            await check_rotation_gate(page, "#playGame", leave_waiting=True)
            await enter_landscape(page)
            await wait_running(page)
            await check_floating_stick(page)
            print("PASS browser: floating stick, multitouch, stylus priority and held accelerator with steering and drift", flush=True)
            await check_background_save(page, id_one)
            await check_rotate_while_playing(page, legacy)
            await pause_and_exit(page)
            await expect(page.locator("#recentROM")).to_be_visible()
            await expect(page.locator("#recentCard").get_by_text("可离线", exact=True)).to_have_count(0)
            assert await read_record(page, "save:" + id_one), "legacy save should be copied"
            await page.reload()
            await page.locator("#recentROM").click()
            await wait_running(page)
            loads = await page.evaluate("testCoreMessages.filter(x => x.type === 'load')")
            assert len(loads) == 1 and loads[0]["hasSnapshot"], loads
            await page.locator("#exitFocus").click()
            await page.locator("#saveSnapshot").click()
            await expect(page.locator("#gameStatus")).to_have_text("快照已保存")
            await page.locator("#pauseLibrary").click()
            await show_library(page)
            await context.set_offline(False)
            print("PASS browser: offline launch, portrait gate and touch release on rotation", flush=True)

            await check_backups_and_saves(page, root, legacy, one, two, id_one, id_two)
            print("PASS browser: selected-game save management, removal and backup compatibility", flush=True)
            await back_to_library(page)
            await page.locator("#openSettings").click()
            await check_press_feedback(page, page.locator("#settingsPage .switch-row").first)
            await page.locator("#showFPS").check()
            await expect(page.locator("#offlineStatus")).to_be_empty()
            await page.get_by_role("button", name="检查应用文件").click()
            await expect(page.locator("#offlineStatus")).to_have_text("应用文件校验通过")
            await back_to_library(page)
            await page.locator("#recentROM").click()
            await wait_running(page)

            second = await context.new_page()
            second.on("pageerror", lambda error: errors.append(str(error)))
            await second.goto(base)
            await show_library(second)
            await expect(second.locator("#gameGrid button[data-game-id]")).to_have_count(2)
            assert baseline in await second.locator("script[type=module]").get_attribute("src")
            current[0] = candidate

            await page.bring_to_front()
            # Foregrounding may already have produced the pause menu.
            if not await page.locator("#gameDialog").is_visible():
                await page.locator("#exitFocus").click()
            await page.locator("#pauseLibrary").click()
            await page.locator("#openSettings").click()
            await page.locator("#updateApp").click()
            version_check = "version => document.querySelector('script[type=module]').src.endsWith(version)"
            await page.wait_for_function(version_check, arg=version, timeout=60000, polling=100)
            assert baseline in await second.locator("script[type=module]").get_attribute("src")

            await second.bring_to_front()
            await second.locator("#openSettings").click()
            await second.locator("#updateApp").click()
            await second.wait_for_function(version_check, arg=version, timeout=60000, polling=100)
            await expect(second.locator("#gameGrid button[data-game-id]")).to_have_count(2)
            await wait_for_opacity(second, "layout:default", 79)
            await wait_for_opacity(second, "layout:" + id_one, 42)
            await wait_for_opacity(second, "layout:" + id_two, 53)
            await second.locator("#openSettings").click()
            await expect(second.locator("#showFPS")).to_be_checked()

            clean_context = await browser.new_context(viewport=PORTRAIT, user_agent=IPHONE_UA, is_mobile=True)
            try:
                await clean_context.add_init_script(WORKER_OBSERVER)
                empty = await clean_context.new_page()
                empty.on("pageerror", lambda error: errors.append(str(error)))
                await empty.goto(base)
                await expect(empty.locator("#importEmpty")).to_be_visible()
                await expect(empty.locator("#recentCard")).to_be_hidden()
                await expect(empty.locator("#gameGrid button[data-game-id]")).to_have_count(0)
                await check_render_resolution(empty, root)
            finally:
                await clean_context.close()
            assert not errors, errors
            print(json.dumps({
                "legacy_migration": True, "actual_previous_release": bool(initial),
                "empty_library": True, "multi_rom_dedup": True, "per_game_layout": True, "offline_relaunch": True,
                "portrait_gate": True, "rotation_releases_input_and_resumes": True, "floating_stick": True,
                "background_save_committed": True, "snapshot_resumed_offline": True,
                "real_3d_resolution_switching_and_snapshot_restore": True,
                "touch_feedback": True, "settings_preserved_on_update": True,
                "save_import_export": True, "rom_removal_preserves_data": True,
                "backup_compatibility": True, "controlled_dual_client_update": True,
                "page_errors": errors,
            }, ensure_ascii=False))
        finally:
            await browser.close()


def main():
    with tempfile.TemporaryDirectory(prefix="webnds-browser-") as folder:
        root = pathlib.Path(folder)
        games = make_games(root)
        source = root / "current"
        candidate = root / "next"
        shutil.copytree(PROJECT / "dist", source)
        baseline, version = synthetic_release(source, candidate)
        initial = previous_release(root)
        current = [initial or source]
        (current[0] / BOOTSTRAP).write_text("<!doctype html><html><title>Storage fixture</title></html>")
        server = serve(current)
        try:
            asyncio.run(run(root, server, current, initial, source, candidate, baseline, version, games))
        finally:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    main()
