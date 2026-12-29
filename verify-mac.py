"""Validate the unpacked Apple Silicon application and the checked-in icon."""
import pathlib,struct,hashlib,plistlib,os,sys,subprocess,tempfile

if not __debug__:
    raise RuntimeError("Verification requires Python assertions enabled")

def check_icon(data):
    # iconutil can use ARGB for the two smallest 1x representations.
    sizes = {
        b'ic04':16, b'ic05':32, b'ic07':128, b'ic08':256, b'ic09':512,
        b'ic11':32, b'ic12':64, b'ic13':256, b'ic14':512, b'ic10':1024,
    }
    assert data[:4] == b'icns' and int.from_bytes(data[4:8], 'big') == len(data)
    pos = 8
    seen = set()
    while pos < len(data):
        kind, length = struct.unpack_from('>4sI', data, pos)
        assert 8 <= length <= len(data) - pos, (kind, length)
        raw = data[pos+8:pos+length]
        pos += length
        if kind not in sizes:
            continue
        assert kind not in seen, kind
        seen.add(kind)
        size = sizes[kind]
        if raw.startswith(b'ARGB'):
            # Four separately compressed planar channels (A, R, G, B).
            offset = 4
            for channel in range(4):
                plane = bytearray()
                while len(plane) < size * size:
                    code = raw[offset]
                    offset += 1
                    if code < 128:
                        plane.extend(raw[offset:offset+code+1])
                        offset += code + 1
                    else:
                        plane.extend([raw[offset]] * (code - 125))
                        offset += 1
                assert len(plane) == size * size, kind
                if channel == 0:
                    assert plane[0] == 0 and max(plane) == 255, kind
            assert offset == len(raw)
        else:
            assert raw.startswith(b'\x89PNG\r\n\x1a\n') and raw[12:16] == b'IHDR', kind
            assert struct.unpack_from('>II', raw, 16) == (size, size) and raw[25] == 6, kind
    assert seen == set(sizes), set(sizes)-seen

def check_bundle(app):
    contents = app / 'Contents'
    meta = plistlib.loads((contents / 'Info.plist').read_bytes())
    assert meta['CFBundleIdentifier'] == 'org.bibliotheca.desktop'
    assert meta['CFBundleIconFile'] == 'Bibliotheca.icns'
    icon = contents / 'Resources' / meta['CFBundleIconFile']
    data = icon.read_bytes()
    assert data == (pathlib.Path(__file__).parent / 'src/macOS.icns').read_bytes()
    check_icon(data)
    assert not (contents / 'Resources/electron.icns').exists()
    for path in [app, *app.rglob('*')]:
        assert path.lstat().st_mtime >= 1577836800, ('stale mtime', path)
    if sys.platform == 'darwin':
        with tempfile.TemporaryDirectory() as tmp:
            decoded = pathlib.Path(tmp) / 'check.iconset'
            subprocess.run(['/usr/bin/iconutil','-c','iconset','-o',decoded,icon],check=True)
            for n in [16,32,128,256,512]:
                for suffix in ['', '@2x']:
                    assert (decoded / f'icon_{n}x{n}{suffix}.png').is_file()
        subprocess.run(['/usr/bin/codesign','--verify','--deep','--strict','--verbose=2',app],check=True)
    print('10 icon representations, bundle icon and modification times OK')

app=pathlib.Path(sys.argv[1])
check_bundle(app)
n=0
cdhash={}
for p in app.rglob('*'):
 if p.is_symlink():assert p.exists() and p.resolve().is_relative_to(app.resolve());continue
 if not p.is_file():continue
 with p.open('rb') as f:
  if f.read(4)!=b'\xcf\xfa\xed\xfe':continue
 b=p.read_bytes()
 assert struct.unpack_from('<I',b,4)[0]==0x100000c
 off=32;sig=None
 for i in range(struct.unpack_from('<I',b,16)[0]):
  cmd,size=struct.unpack_from('<II',b,off)
  if cmd==29:sig=struct.unpack_from('<I',b,off+8)[0]
  off+=size
 assert sig,p
 cd=sig+struct.unpack_from('>I',b,sig+16)[0]
 assert struct.unpack_from('>I',b,cd)[0]==0xfade0c02
 h,ident,sp,count,end=struct.unpack_from('>5I',b,cd+16)
 width,kind,_,exp=struct.unpack_from('4B',b,cd+36)
 assert kind==2 and width==32 and count>0 and end==sig,p
 for i in range(count):
  page=b[i<<exp:min(end,(i+1)<<exp)]
  assert hashlib.sha256(page).digest()==b[cd+h+i*32:cd+h+i*32+32],p
 if p.parent.name=='MacOS':
  info=p.parent.parent/'Info.plist'
  assert plistlib.loads(info.read_bytes())['CFBundleExecutable']==p.name and os.access(p,os.X_OK)
  assert hashlib.sha256(info.read_bytes()).digest()==b[cd+h-32:cd+h]
 assert os.access(p,os.X_OK) and struct.unpack_from(">I",b,cd+12)[0]&2
 cdhash[p.resolve()]=hashlib.sha256(b[cd:cd+struct.unpack_from(">I",b,cd+4)[0]]).digest()[:20]
 if sp>=3:
  base=p.parent.parent if p.parent.name=="MacOS" else p.parent
  info=base/("Info.plist" if p.parent.name=="MacOS" else "Resources/Info.plist")
  assert hashlib.sha256(info.read_bytes()).digest()==b[cd+h-32:cd+h]
  assert hashlib.sha256((base/"_CodeSignature/CodeResources").read_bytes()).digest()==b[cd+h-96:cd+h-64]
 n+=1
print(n,'arm64 signed Mach-O files, SHA256 pages OK')
c=app/'Contents'
a=(c/'Resources/app.asar').read_bytes()
assert hashlib.sha256(a[16:16+struct.unpack_from('<I',a,12)[0]]).hexdigest()==plistlib.loads((c/'Info.plist').read_bytes())['ElectronAsarIntegrity']['Resources/app.asar']['hash']

assert n==14
meta=plistlib.loads((c/"Info.plist").read_bytes())
assert meta["CFBundleVersion"]==meta["CFBundleShortVersionString"]=="1.0.0"
total=0
for f in app.rglob("CodeResources"):
 for k,v in plistlib.loads(f.read_bytes())["files2"].items():
  p=f.parent.parent/k
  if "cdhash" in v:
   if p.suffix==".app": p=p/"Contents/MacOS"/p.stem
   elif p.suffix==".framework": p=p/p.stem
   assert cdhash[p.resolve()]==v["cdhash"],p
  elif "symlink" in v: assert os.readlink(p)==v["symlink"]
  else: assert hashlib.sha256(p.read_bytes()).digest()==v["hash2"],p
  total+=1
print(total,"resource seals OK")
