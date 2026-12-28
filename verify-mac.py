import pathlib,struct,hashlib,plistlib,os,sys
app=pathlib.Path(sys.argv[1])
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
