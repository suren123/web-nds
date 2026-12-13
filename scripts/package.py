from pathlib import Path
import zipfile
root=Path(__file__).resolve().parents[1]
dist=root/'dist'
with zipfile.ZipFile(dist/'court-app-source.zip','w',zipfile.ZIP_DEFLATED) as z:
 for p in sorted(dist.iterdir()):
  if p.suffix in ['.js','.mjs','.html','.css','.webmanifest','.png']:z.write(p,p.name)
 for p in sorted((dist/'consoles').iterdir()):
  if p.is_file():z.write(p,p.relative_to(dist))
 z.write(dist/'assets-manifest.json','assets-manifest.json')
 z.write(root/'LICENSE','LICENSE.txt')
 z.write(dist/'core/NOTICE.html','core/NOTICE.html')
 z.write(root/'scripts/prepare-play.py','scripts/prepare-play.py')
 z.write(root/'scripts/build-play-mobile.py','scripts/build-play-mobile.py')
 z.write(root/'scripts/play-mobile.patch','scripts/play-mobile.patch')
 z.write(dist/'play-mobile/LICENSE.txt','play-mobile/LICENSE.txt')
 z.write(root/'scripts/play-gs.patch','scripts/play-gs.patch')
 z.write(dist/'play-gs/LICENSE.txt','play-gs/LICENSE.txt')
 z.write(root/'scripts/play-ios.patch','scripts/play-ios.patch')
 z.write(dist/'play-ios/LICENSE.txt','play-ios/LICENSE.txt')
 z.write(root/'README.md','README.md')
