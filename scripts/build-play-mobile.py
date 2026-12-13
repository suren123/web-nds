"""Rebuild the on-demand Play! mobile variant. Requires emsdk 4.0.1 and Python 3.12+.

Use a clean output directory. Review the hashes printed here against the ones
in play-engine.mjs before explicitly replacing any published JS or Wasm.
"""
from argparse import ArgumentParser
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import shutil
from subprocess import check_output, run
import tarfile
from tempfile import TemporaryDirectory
from urllib.request import urlopen

HERE = Path(__file__).resolve().parent
# Play! and the exact submodule revisions used by its browser build.
SOURCES = [
    ('.', 'jpd002/Play-', 'c15873b5', 'bdb794588d155c0722d4663dc3992cad0e6e0fa4d102aad2713a7b3a2b821ca8'),
    ('deps/CodeGen', 'jpd002/Play--CodeGen', 'a5009f7dca062695b8e5aebbd71e67b4ddfa9251', 'c9699563583ff4811d0c227259da1782a685303f7c3f5de0af0696e47ed706b5'),
    ('deps/Framework', 'jpd002/Play--Framework', '587f278917acc0026bf5fc34b39f995fc26bd015', '3e4f87b6df7228dad15d9270cb15d855f8dd1b8803c7c30361549ff0f89326bc'),
    ('deps/Nuanceur', 'jpd002/Nuanceur', 'd96578b5a18edc67a268ed4811f0a035c56de7a0', '07e63150025de47068f9be3146af92e34aba884887c20ad441e536e32fe3f1ef'),
    ('deps/libchdr', 'jpd002/libchdr', '284e38b6e53e0a7270cc234934e45230ed915a25', '5c184845ac1c40fc5edd351887eb32ef42c2c016fe9daaeb6eeb2bab378bd148'),
    ('deps/Dependencies', 'jpd002/Play-Dependencies', '8a5f6b1dea0b888b5a42b821e79470142bbea4e3', 'fa8dc6c346a5141af959260037f6ac30b9987456dc07d13405e7bfb065076f93'),
    ('deps/Dependencies/ghc_filesystem', 'gulrak/filesystem', '2a8b380f8d4e77b389c42a194ab9c70d8e3a0f1e', 'e11db30e695764cb19daf5058a9997c933c5ebdb3e29c697898258cbded8d65f'),
    ('deps/Dependencies/xxHash', 'Cyan4973/xxHash', 'e626a72bc2321cd320e953a0ccf1584cad60f363', '34e71c085636fbc1726482996d92719d0a16e6a6097970ecf2990a27b3821162'),
    ('deps/Dependencies/zstd', 'facebook/zstd', 'f8745da6ff1ad1e7bab384bd1f9d742439278e99', '4b0bd1f0cfb25e61b9103c35f27395530ff5b4c0d2513a00fd745849e85ea52c'),
    ('deps/Dependencies/zlib', 'madler/zlib', '5a82f71ed1dfc0bec044d9702463dbdf84ea3b71', '54577b3e64db3d85268e909609faac1410d816376b037a1a415418f87f35814d'),
]


def apply_patch(root, name):
    patch = HERE / name
    # A few upstream files use CRLF. Normalize only the patch targets.
    for line in patch.read_text().splitlines():
        if line.startswith('--- a/'):
            target = root / line[6:]
            target.write_text(target.read_text())
    run(['patch', '--batch', '-p1', '--fuzz=0', '-i', patch], cwd=root, check=True)


def prepare(folder, gs=False, ios=False):
    root = folder / 'Play--c15873b5'
    for target, repo, ref, digest in SOURCES:
        with urlopen(f'https://codeload.github.com/{repo}/tar.gz/{ref}', timeout=90) as response:
            data = response.read(12 * 1024 * 1024)
        if sha256(data).hexdigest() != digest:
            raise ValueError(f'{repo} content changed, check the source archive')
        with tarfile.open(fileobj=BytesIO(data)) as archive:
            parent = archive.getmembers()[0].name
            archive.extractall(folder, filter='data')
        if target != '.':
            (folder / parent).replace(root / target)
    # The upstream VM file uses CRLF. Keep the patch portable across checkouts.
    vm = root / 'Source/PS2VM.cpp'
    vm.write_text(vm.read_text())
    run(['patch', '--batch', '-p1', '--fuzz=0', '-i', HERE / 'play-mobile.patch'], cwd=root, check=True)
    if gs or ios:
        apply_patch(root, 'play-gs.patch')
    if ios:
        apply_patch(root, 'play-ios.patch')
    return root


def stage(root, output, gs=False, ios=False):
    output.mkdir(parents=True, exist_ok=True)
    built = root / 'build_cmake/build/wasm-ninja/Source/ui_js/Release'
    for asset in ['Play.js', 'Play.wasm']:
        data = (built / asset).read_bytes()
        print(asset, len(data), sha256(data).hexdigest())
        (output / asset).write_bytes(data)
    variant = 'iOS 1' if ios else 'GS 1' if gs else 'mobile 1'
    notices = [f'Web Arcade {variant}, based on https://github.com/jpd002/Play-/tree/c15873b5',
               'Modified Wasm calls, output context and optional EE clock. See scripts/play-mobile.patch.']
    if gs or ios:
        notices.append('Modified WebGL, worker presentation, VM pause, counters, VU data access and Wasm code generation. See scripts/play-gs.patch.')
    if ios:
        notices.append('Modified WebKit Wasm block dispatch, renderer, SPU mixing and worker pacing. See scripts/play-ios.patch.')
    for license_file in [
        'License.txt', 'deps/Framework/License.txt', 'deps/CodeGen/License.txt', 'deps/Nuanceur/License.txt',
        'deps/libchdr/LICENSE.txt', 'deps/libchdr/deps/zlib-1.3.1/LICENSE', 'deps/libchdr/deps/zstd-1.5.6/LICENSE',
        'deps/Dependencies/bzip2-1.0.6/LICENSE', 'deps/Dependencies/zlib/LICENSE', 'deps/Dependencies/zstd/LICENSE',
        'deps/Dependencies/xxHash/LICENSE', 'deps/Dependencies/nlohmann_json/LICENSE.MIT',
        'deps/Dependencies/ghc_filesystem/LICENSE',
    ]:
        notices.extend([license_file, (root / license_file).read_text()])
    notices.extend(['Emscripten', (Path(shutil.which('emcc')).parent / 'LICENSE').read_text()])
    (output / 'LICENSE.txt').write_text('\n\n'.join('\n'.join(line.rstrip() for line in s.strip().splitlines())
                                                     for s in notices) + '\n')


if __name__ == '__main__':
    cli = ArgumentParser(description=__doc__)
    cli.add_argument('output', type=Path)
    cli.add_argument('--gs', action='store_true', help='Build the experimental GS variant on top of mobile')
    cli.add_argument('--ios', action='store_true', help='Build the WebKit variant on top of GS')
    args = cli.parse_args()
    if ' 4.0.1 ' not in check_output(['emcc', '--version'], text=True).splitlines()[0]:
        raise SystemExit('Activate emsdk 4.0.1 first')
    with TemporaryDirectory() as tmp:
        root = prepare(Path(tmp), args.gs, args.ios)
        flags = '-O3 -DNDEBUG -msimd128'
        run(['emcmake', 'cmake', '--preset', 'wasm-ninja', '-DBUILD_PSFPLAYER=OFF',
             '-DCMAKE_CXX_FLAGS_RELEASE=' + flags, '-DCMAKE_C_FLAGS_RELEASE=' + flags], cwd=root, check=True)
        run(['cmake', '--build', 'build_cmake/build/wasm-ninja', '--config', 'Release',
             '--target', 'Play', '-j4'], cwd=root, check=True)
        stage(root, args.output, args.gs, args.ios)
