"""Run with Python 3 + Pillow, rcodesign 0.29 on PATH, Node 24, unzip and zip."""
import hashlib,plistlib,shutil,subprocess,sys,struct,os
from pathlib import Path
from PIL import Image
def run(*args,**kw): subprocess.run(args,check=True,**kw)
base=Path.cwd()
runtime=Path(sys.argv[1]).resolve()
assert hashlib.sha256(runtime.read_bytes()).hexdigest()=='4b70082b29acbb746d1a0d4f20290ca7f988f2c07a29a2082b2b3b88bac79b1e'
run('node','make.mjs')
out=base/'build/mac'
out.mkdir(parents=True,exist_ok=False)
run('unzip','-q',runtime,'-d',out)
app=out/'Bibliotheca.app'
(out/'Electron.app').rename(app)
c=app/'Contents'
r=c/'Resources'
(r/'default_app.asar').unlink()
asar=r/'app.asar'
shutil.copyfile('build/app.asar',asar)
data=asar.read_bytes()
header=data[16:16+struct.unpack_from('<I',data,12)[0]]
info=c/'Info.plist'
d=plistlib.loads(info.read_bytes())
d.update(CFBundleName='Bibliotheca',CFBundleDisplayName='Bibliotheca',CFBundleIdentifier='org.bibliotheca.desktop',CFBundleShortVersionString='1.0.0',CFBundleVersion='1.0.0',ElectronAsarIntegrity={'Resources/app.asar':dict(algorithm='SHA256',hash=hashlib.sha256(header).hexdigest())})
for key in ['NSDesktopFolderUsageDescription','NSDocumentsFolderUsageDescription','NSDownloadsFolderUsageDescription','NSNetworkVolumesUsageDescription','NSRemovableVolumesUsageDescription']:
 d[key]='访问您选择的书库、文献附件、导入导出和备份文件。'
info.write_bytes(plistlib.dumps(d))
Image.open('src/icon.png').save(r/'electron.icns',format='ICNS')
for f in ['MCP.md','third-party-notices.txt','MAC.md','LICENSE']:
 shutil.copyfile(f,out/('LICENSE-Bibliotheca.txt' if f=='LICENSE' else f))
for helper in (c/'Frameworks').glob('*.app'):
 plist=helper/'Contents/Info.plist'
 meta=plistlib.loads(plist.read_bytes())
 meta['CFBundleExecutable']=helper.stem
 assert (helper/'Contents/MacOS'/helper.stem).is_file()
 meta['CFBundleIdentifier']='org.bibliotheca.desktop.helper'+helper.stem.replace('Electron Helper','').replace(' (','.').replace(')','').lower()
 plist.write_bytes(plistlib.dumps(meta))
run('rcodesign','sign',app)
dest=base/'build/Bibliotheca-1.0.0-macOS-arm64.zip'
if dest.exists(): raise FileExistsError(dest)
run('zip','-qyr',dest,'.',cwd=out)
