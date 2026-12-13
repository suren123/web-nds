"""Build a deterministic, non-recursive integrity list for the PWA release."""
from pathlib import Path
import hashlib
import json
import re

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'
VERSION = '0.0.1-pwa30'
entries = []
for path in sorted(DIST.rglob('*')):
    rel = path.relative_to(DIST).as_posix()
    if not path.is_file() or rel.startswith(('play/', 'play-mobile/', 'play-gs/', 'play-ios/', 'beta/')) or rel == 'sw.js' or path.suffix not in {'.html', '.css', '.mjs', '.js', '.webmanifest', '.png', '.txt', '.wasm', '.webp', '.svg'}:
        continue
    data = path.read_bytes()
    entries.append({'path': rel, 'url': rel + '?v=' + VERSION,
                    'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()})
data = (json.dumps({'version': VERSION, 'assets': entries}, ensure_ascii=False,
                   separators=(',', ':')) + '\n').encode()
(DIST / 'assets-manifest.json').write_bytes(data)
sw = DIST / 'sw.js'
text = sw.read_text()
text = re.sub(r"const MANIFEST_HASH='[^']*';", "const MANIFEST_HASH='" + hashlib.sha256(data).hexdigest() + "';", text)
sw.write_text(text)
print(f'PWA manifest: {VERSION}, {len(entries)} verified assets')
