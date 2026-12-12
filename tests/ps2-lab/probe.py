"""Run an original PS2 GS test on localhost, with and without cross-origin isolation."""

from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
from struct import pack_into
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.request import urlopen

from PIL import Image
from playwright.sync_api import sync_playwright

# Play! 0.77-20-gc15873b5. Check both files before launching Chromium.
DIGESTS = {
    "Play.js": "ff2b26ab864d39a6da817b6815614fdd84b98fe3948e8a6272fca4d43b6954b3",
    "Play.wasm": "1261215ca7eb593d18a2a73516cb5d5a864d137700f3ca1329bb3ac1e322d0a7",
}


def build_elf():
    """A single R5900 program that sends one color-changing rectangle to the GS."""
    data = bytearray(8192)
    base = 0x00100000
    pack_into("<16sHHIIIIIHHHHHH", data, 0, b"\x7fELF\1\1\1", 2, 8, 1, base, 52,
              0, 0x20924001, 52, 32, 1, 40, 0, 0)
    pack_into("<8I", data, 52, 1, 4096, base, base, 4096, 4096, 7, 4096)

    # A+D GIF packet. Frame buffer, clip, depth, sprite primitive, color and corners.
    regs = [(0x4C, 10 << 16), (0x4E, 0x100000080), (0x18, 0), (0x1A, 1),
            (0x40, (639 << 16) | (447 << 48)), (0x47, 0x30000), (0, 6),
            (1, 0x807E3222), (5, 0), (5, 640 * 16 | (448 * 16 << 16))]
    pack_into("<QQ", data, 0x1200, 0x1000000000008000 | len(regs), 0xE)
    for index, (reg, value) in enumerate(regs):
        pack_into("<QQ", data, 0x1210 + 16 * index, value, reg)

    words = []

    def load(reg, value):
        words.extend([0x3C000000 | reg << 16 | value >> 16,
                      0x34000000 | reg << 21 | reg << 16 | value & 0xFFFF])

    def write(offset, value):
        load(9, value)
        words.append(0xAD090000 | offset)  # sw $9,offset($8)

    load(8, 0x12000000)  # GS privileged registers
    for offset, value in [(0, 0xFF62), (0x20, 0), (0x90, 10 << 9), (0xA0, 0x1BF9FF72617467)]:
        write(offset, value & 0xFFFFFFFF)
        write(offset + 4, value >> 32)
    load(8, 0x1000A000)  # GIF DMA channel
    load(10, base + 0x210 + 16 * 7)
    load(11, regs[7][1])
    loop = base // 4 + len(words)
    words.append(0xAD4B0000)  # Store color into the packet.
    write(0x10, base + 0x200)
    write(0x20, len(regs) + 1)
    write(0, 0x101)
    load(12, 0x4FFFF)
    # Delay, jump back to the packet write and increment color in the delay slot.
    words.extend([0x258CFFFF, 0x1580FFFE, 0, 0x08000000 | loop, 0x256B0005])
    pack_into(f"<{len(words)}I", data, 4096, *words)
    return data


# This worker is scoped to the temporary browser context, never the application.
WORKER = """
self.onfetch = event => {
    if (new URL(event.request.url).origin !== self.location.origin) return;
    event.respondWith(fetch(event.request).then(response => {
        const headers = new Headers(response.headers);
        headers.set('Cross-Origin-Opener-Policy', 'same-origin');
        headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
        return new Response(response.body, {headers, status: response.status});
    }));
};
"""

PAGE = """
<!doctype html><link rel="icon" href="data:,"><canvas id="outputCanvas" width="640" height="480"></canvas>
<script type="module">
import Play from './Play.js';
addEventListener("unhandledrejection", event => window.bootError = String(event.reason));
addEventListener("error", event => window.bootError = event.message);
try {
    const vm = await Play({mainScriptUrlOrBlob: new URL('./Play.js', location.href).href});
    vm.FS.mkdir('/work');
    vm.ccall('initVm', null, [], []);
    vm.FS.writeFile('lab.elf', new Uint8Array(await (await fetch('lab.elf')).arrayBuffer()));
    vm.bootElf('lab.elf');
    window.vm = vm;
} catch (error) {
    window.bootError = String(error);
}
</script>
"""


def prepare(root):
    for name, expected in DIGESTS.items():
        with urlopen("https://playjs.purei.org/" + name, timeout=30) as response:
            content = response.read(4 * 1024 * 1024)
        if sha256(content).hexdigest() != expected:
            raise RuntimeError(f"{name} changed upstream. Review the new version before running.")
        (root / name).write_bytes(content)
    (root / "lab.elf").write_bytes(build_elf())
    (root / "index.html").write_text(PAGE)
    (root / "sw.js").write_text(WORKER)


def compare(url):
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path="/usr/bin/chromium", args=[
            "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        page = browser.new_page()
        page.goto(url)
        assert not page.evaluate("crossOriginIsolated")
        page.wait_for_function("window.bootError || window.vm", timeout=15000)
        message = page.evaluate("window.bootError")
        print("Plain static server:", message)
        assert "SharedArrayBuffer" in (message or "")
        page.evaluate("""async () => {
            await navigator.serviceWorker.register('./sw.js');
            await navigator.serviceWorker.ready;
        }""")
        page.reload()
        assert page.evaluate("crossOriginIsolated && typeof SharedArrayBuffer === 'function'")
        page.wait_for_function("window.bootError || window.vm?.getFrames() > 2", timeout=20000)
        assert not page.evaluate("window.bootError"), page.evaluate("window.bootError")
        colors = []
        for _ in range(6):
            frame = Image.open(BytesIO(page.locator("canvas").screenshot()))
            rgb = frame.getpixel((320, 240))
            if rgb[2] == 126:  # Known blue channel in the GS packet.
                colors.append(rgb)
            if len(set(colors)) >= 2:
                break
            page.wait_for_timeout(400)
        print("After isolation, center pixels:", colors)
        assert len(set(colors)) >= 2, "Expected two distinct frames from the test program"
        browser.close()


if __name__ == "__main__":
    with TemporaryDirectory() as temp:
        prepare(Path(temp))
        handler = partial(SimpleHTTPRequestHandler, directory=temp)
        with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
            Thread(target=server.serve_forever, daemon=True).start()
            try:
                compare(f"http://127.0.0.1:{server.server_port}/")
            finally:
                server.shutdown()
