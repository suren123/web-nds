"""Stage an isolated build under the production GitHub Pages site's beta route."""

import hashlib
import json
from pathlib import Path
import re
import shutil
import sys
import zipfile

source = Path(sys.argv[1]).resolve()
beta = Path(sys.argv[2]).resolve()
raw_manifest = (source / 'assets-manifest.json').read_bytes()
manifest = json.loads(raw_manifest)
unmodified_worker = (source / 'sw.js').read_text()
assert hashlib.sha256(raw_manifest).hexdigest() in unmodified_worker, 'Beta manifest is out of date'
for asset in manifest['assets']:
    data = (source / asset['path']).read_bytes()
    assert len(data) == asset['bytes'], asset['path']
    assert hashlib.sha256(data).hexdigest() == asset['sha256'], asset['path']

shutil.copytree(source, beta)
for path in beta.iterdir():
    if path.suffix not in {'.mjs', '.js', '.css', '.html'}:
        continue
    original = path.read_text()
    # The existing production worker controls nested routes on their first visit.
    # A separate query key lets the beta bootstrap even under that controller.
    content = original.replace('?v=', '?beta=').replace("searchParams.get('v')", "searchParams.get('beta')")
    for key in ('court-nds-v1', 'court-touch-layout-v1', 'court-layout-recovery', 'web-nds-show-fps', 'web-nds-mute'):
        content = content.replace(key, 'beta-' + key)
    if content != original:
        path.write_text(content)

app_manifest = beta / 'manifest.webmanifest'
install = json.loads(app_manifest.read_text())
install['id'] = '/web-nds/beta/'
app_manifest.write_text(json.dumps(install, ensure_ascii=False, separators=(',', ':')) + '\n')

for asset in manifest['assets']:
    data = (beta / asset['path']).read_bytes()
    asset['url'] = asset['url'].replace('?v=', '?beta=')
    asset['bytes'] = len(data)
    asset['sha256'] = hashlib.sha256(data).hexdigest()
raw_manifest = (json.dumps(manifest, ensure_ascii=False, separators=(',', ':')) + '\n').encode()
(beta / 'assets-manifest.json').write_bytes(raw_manifest)
sw = beta / 'sw.js'
sw.write_text(re.sub(r"const MANIFEST_HASH='[^']*';",
                     f"const MANIFEST_HASH='{hashlib.sha256(raw_manifest).hexdigest()}';",
                     sw.read_text()))

# Keep the downloadable source consistent with the files served on this route.
with zipfile.ZipFile(source / 'court-app-source.zip') as original:
    with zipfile.ZipFile(beta / 'court-app-source.zip', 'w', zipfile.ZIP_DEFLATED) as staged:
        for name in original.namelist():
            file = beta / name
            data = file.read_bytes() if file.is_file() else original.read(name)
            staged.writestr(name, data)
print(f"Staged beta {manifest['version']} with {len(manifest['assets'])} verified assets")
