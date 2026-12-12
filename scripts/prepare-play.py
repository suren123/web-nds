"""Stage the official Play! browser build for same-origin, on-demand loading.

playjs.purei.org doesn't serve CORS headers. Never check the generated files
into Git. If upstream replaces either file, review the new build, license,
runtime bindings and tests before updating the hashes here and in play-engine.
"""
import argparse
from hashlib import sha256
from pathlib import Path
from urllib.request import urlopen

UPSTREAM = "https://playjs.purei.org/"
FILES = {
    "Play.js": (206594, "ff2b26ab864d39a6da817b6815614fdd84b98fe3948e8a6272fca4d43b6954b3"),
    "Play.wasm": (2211871, "1261215ca7eb593d18a2a73516cb5d5a864d137700f3ca1329bb3ac1e322d0a7"),
}

NOTICE = """Play! 0.77-20-gc15873b5
Official Web build: https://playjs.purei.org/
Source: https://github.com/jpd002/Play-/tree/c15873b5
License: https://github.com/jpd002/Play-/blob/c15873b5/License.txt

Copyright (c) 2006-2026, Jean-Philip Desjardins
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 * Redistributions of source code must retain the above copyright notice,
   this list of conditions and the following disclaimer.
 * Redistributions in binary form must reproduce the above copyright
   notice, this list of conditions and the following disclaimer in the
   documentation and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE AUTHOR AND CONTRIBUTORS ``AS IS'' AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE AUTHOR OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT
LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY
OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH
DAMAGE.
"""


def download(name, size, digest):
    with urlopen(UPSTREAM + name, timeout=30) as response:
        data = response.read(size + 1)
    if len(data) != size or sha256(data).hexdigest() != digest:
        raise RuntimeError(f"Play! {name} changed upstream. Review the new version first.")
    return data


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parents[1] / "dist/play")
    output = parser.parse_args().output
    assets = {}
    for name, (size, checksum) in FILES.items():
        path = output / name
        cached = path.read_bytes() if path.is_file() and path.stat().st_size == size else b""
        assets[name] = cached if sha256(cached).hexdigest() == checksum else download(name, size, checksum)
    output.mkdir(parents=True, exist_ok=True)
    (output / "LICENSE.txt").write_text(NOTICE, encoding="utf-8")
    for name, data in assets.items():
        (output / name).write_bytes(data)
        print(f"{name}: {len(data)} bytes verified")
