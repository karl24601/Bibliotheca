"""Run with Python 3, rcodesign 0.29 on PATH, Node 24, unzip and zip."""
import hashlib,plistlib,shutil,subprocess,sys,struct,os,time,tempfile,zipfile
if not __debug__:
    raise RuntimeError("Build verification requires Python assertions enabled")
from pathlib import Path
def run(*args,**kw): subprocess.run(args,check=True,**kw)
base=Path.cwd()
dest=base/'build/Bibliotheca-1.0.0-macOS-arm64.zip'
if dest.exists(): raise FileExistsError(dest)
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
# Use a stable, app-specific resource name and remove the runtime's stock icon.
assert d['CFBundleIconFile']=='electron.icns'
(r/'electron.icns').unlink()
d['CFBundleIconFile']='Bibliotheca.icns'
info.write_bytes(plistlib.dumps(d))
shutil.copyfile('src/macOS.icns',r/d['CFBundleIconFile'])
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

# Electron ships ZIP epoch dates. Include directories and links without
# following them. Use an even second so ZIP and Unix times agree.
stamp = int(time.time()) // 2 * 2
entries = list(out.rglob('*'))
for path in [*entries, out]:
    os.utime(path, (stamp, stamp), follow_symlinks=False)

def verify(root):
    run(sys.executable, base/'verify-mac.py', root/'Bibliotheca.app')
    assert (root/'Bibliotheca.app/Contents/Resources/app.asar').read_bytes() == data

verify(out)
with tempfile.TemporaryDirectory(dir=dest.parent) as work:
    archive = Path(work)/dest.name
    run('zip','-qyr',archive,'.',cwd=out)
    with zipfile.ZipFile(archive) as z:
        names = {p.relative_to(out).as_posix() for p in entries}
        assert len(z.infolist()) == len(names)
        for item in z.infolist():
            names.remove(item.filename.rstrip('/'))
            assert item.date_time == time.localtime(stamp)[:6], item.filename
        assert not names and z.testzip() is None
    check = Path(work)/'unpacked'
    run('unzip','-q',archive,'-d',check)
    for path in entries:
        copy = check/path.relative_to(out)
        assert copy.is_symlink() == path.is_symlink(), path
        if path.is_symlink():
            assert os.readlink(copy) == os.readlink(path), path
        elif path.is_file():
            assert copy.stat().st_size == path.stat().st_size, path
    verify(check)
    archive.rename(dest)
print(hashlib.sha256(dest.read_bytes()).hexdigest(), dest.name)
