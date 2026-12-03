import asyncio,json,shutil,tempfile,pathlib,hashlib,re,threading,http.server,functools,subprocess,os
from playwright.async_api import async_playwright
project=pathlib.Path(__file__).resolve().parents[1]
root=pathlib.Path(tempfile.mkdtemp(prefix='webnds-update-'))
rom=root/'test.nds'
subprocess.run(['python3',str(project/'tests/homebrew-rom.py'),str(rom)],check=True)
a=root/'a';b=root/'b';shutil.copytree(str(project/'dist'),a);shutil.copytree(a,b)
for f in b.rglob('*'):
 if f.is_file() and f.suffix in ['.js','.mjs','.html','.css']:
  f.write_text(f.read_text().replace('0.0.1-pwa11','0.0.1-pwa12-test'))
assets=[]
for f in sorted(b.rglob('*')):
 if not f.is_file() or f.name=='sw.js' or f.suffix not in ['.html','.css','.mjs','.js','.webmanifest','.png','.txt','.wasm']:continue
 data=f.read_bytes();name=f.relative_to(b).as_posix();assets.append({'path':name,'url':name+'?v=0.0.1-pwa12-test','bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()})
data=(json.dumps({'version':'0.0.1-pwa12-test','assets':assets},ensure_ascii=False,separators=(',',':'))+'\n').encode();(b/'assets-manifest.json').write_bytes(data)
f=b/'sw.js';f.write_text(re.sub("const MANIFEST_HASH='[^']*';","const MANIFEST_HASH='"+hashlib.sha256(data).hexdigest()+"';",f.read_text()))
current=[a]
class Handler(http.server.SimpleHTTPRequestHandler):
 def translate_path(self,path):
  # A browser can open a connection before the release switches.
  self.directory=str(current[0])
  return super().translate_path(path)
 def send_head(self):
  # Both test releases can have the same HTTP Last-Modified timestamp.
  if self.path == '/sw.js' and 'If-Modified-Since' in self.headers:
   del self.headers['If-Modified-Since']
  return super().send_head()
 def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler);threading.Thread(target=server.serve_forever,daemon=True).start()
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE','/usr/bin/chromium'),headless=True,args=['--no-sandbox']);context=await browser.new_context(viewport={'width':874,'height':402});page=await context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  await page.goto(f'http://127.0.0.1:{server.server_port}/');await page.wait_for_function("document.querySelector('#offlineStatus').textContent.includes('校验通过')",timeout=45000)
  await page.click('#gameOpen');await page.set_input_files('#romFile',str(rom));await page.wait_for_function("document.body.classList.contains('focus')",timeout=45000)
  await context.set_offline(True);await page.reload();await page.wait_for_selector('#gameOpen');await page.click('#gameOpen');await page.click('#recentROM');await page.wait_for_function("document.body.classList.contains('focus')",timeout=45000);await context.set_offline(False)
  second=await context.new_page();await second.goto(f'http://127.0.0.1:{server.server_port}/');await second.wait_for_function("document.querySelector('#offlineStatus').textContent.includes('校验通过')",timeout=45000)
  current[0]=b
  await page.bring_to_front()
  # Update is initiated by the app, after saving, not by an unsolicited SW takeover.
  await page.click('#exitFocus');await page.click('#close');await page.evaluate("document.querySelector('#gameOpen').click()")
  await page.click('#updateApp');await page.wait_for_function("document.querySelector('script[type=module]').src.includes('pwa12-test')",timeout=60000,polling=100)
  assert 'pwa11' in await second.locator('script[type=module]').get_attribute('src')
  await second.bring_to_front();await second.click('#gameOpen');await second.click('#updateApp');await second.wait_for_function("document.querySelector('script[type=module]').src.includes('pwa12-test')",timeout=60000,polling=100)
  assert not errors,errors
  print(json.dumps({'offline_relaunch':True,'controlled_update':True,'real_ROM_save_before_update':True,'second_client_stays_open':True,'second_client_can_update_to_active_version':True,'page_errors':errors}))
  await browser.close()
try:asyncio.run(main())
finally:server.shutdown();shutil.rmtree(root)
