# melonDS experiment

Upstream: https://github.com/44670/melonDS-wasm
Commit: a3dfaa8a8a2e36ceb9bfdaa8f23f89497a4119cf (melonDS 0.9.2)
Compiler: Emscripten 4.0.22. Software rasterizer, interpreter, no pthreads.

Extract dist/core/melonds/source.tar.gz. The archive contains the exact source
(including restored save-file flushing) under upstream/ and this adapter under
adapter/. Activate Emscripten and run:

    emcmake cmake -S adapter -B build -DMELON_SOURCE="$PWD/upstream" -DCMAKE_BUILD_TYPE=Release
    cmake --build build -j4

Copy build/melon.js to dist/core/melonds/melon.mjs and build/melon.wasm to the
same directory. No BIOS, firmware, user saves or commercial ROMs are included.
This adapter and the modified standalone melonDS core are GPL-3.0-or-later.

FreeBIOS_Data.h comes from melonDS upstream commit ff972523f8a70e877dd054439876c3c8c6b79197, src/FreeBIOS_Data.h. The BSD copyright and license are included in FreeBIOS-LICENSE.txt. Default firmware contains only generated settings, no boot code. upstream.patch records restoration of save flushing and preservation of plaintext secure areas for direct boot.
