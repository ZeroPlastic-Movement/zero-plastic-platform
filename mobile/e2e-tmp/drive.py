import subprocess,time,re,sys,os
P='lk.zeroplastic'; OUT=sys.argv[1]; os.makedirs(OUT,exist_ok=True)
def adb(*a,t=60): return subprocess.run(['adb',*a],capture_output=True,text=True,timeout=t).stdout
def sh(c): return adb('shell',c)
def dump():
    r=sh('rm -f /sdcard/u.xml; uiautomator dump /sdcard/u.xml 2>&1')
    if 'dumped' not in r: print('   dump:',r.strip()[:150],flush=True)
    return sh('cat /sdcard/u.xml 2>/dev/null')
def find(pat,x):
    for m in re.finditer(r'<node [^>]*>',x):
        n=m.group(0); t=re.search(r' text="([^"]*)"',n).group(1); d=re.search(r'content-desc="([^"]*)"',n).group(1)
        if re.search(pat,t) or re.search(pat,d):
            a=list(map(int,re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"',n).groups())); return (a[0]+a[2])//2,(a[1]+a[3])//2
def wait(pat,s=40):
    e=time.time()+s; x=''
    while time.time()<e:
        x=dump(); q=find(pat,x)
        if q: return q
        if find("isn.t responding",x):
            w=find('^Wait$',x)
            if w: sh('input tap %d %d'%w)
        time.sleep(1)
def tap(pat,s=40):
    q=wait(pat,s)
    if not q: raise Exception('not found: '+pat+' | texts: '+str([t for t in re.findall(r' text="([^"]+)"',dump())][:15]))
    sh('input tap %d %d'%q)
def shot(n):
    open(f'{OUT}/{n}.png','wb').write(subprocess.run(['adb','exec-out','screencap','-p'],capture_output=True).stdout)
    b=subprocess.run(f'python3 -c "from PIL import Image;import sys;i=Image.open('{OUT}/{n}.png').convert('RGB');i.resize((400,i.height*400//i.width)).save(sys.stdout.buffer,'JPEG',quality=70)" | base64 -w0',shell=True,capture_output=True,text=True).stdout
    print(f'IMG {n} {b}',flush=True)
def texts(): return [t for t in re.findall(r' text="([^"]+)"',dump())][:12]
def fresh():
    sh(f'am force-stop {P}; pm clear {P}; am force-stop com.android.chrome'); time.sleep(1)
    sh(f'monkey -p {P} -c android.intent.category.LAUNCHER 1'); 
def to_signin():
    fresh()
    for _ in range(4):
        q=wait('^Get started$|Continue with Google',30)
        if find('Continue with Google',dump()): return
        if q: sh('input tap %d %d'%q); time.sleep(2)
        if wait('Continue with Google',8): return
    raise Exception('no sign-in: '+str(texts()))
def google(cold,link):
    to_signin(); tap('Continue with Google'); wait('Mock Google',40) or None
    if cold:
        sh(f'am kill {P}'); time.sleep(2); print('   app killed, pid now:',repr(sh(f'pidof {P}').strip()))
    tap(link)
def s_warm(): google(0,'ALLOWIT'); time.sleep(1); shot('warm-1s'); return wait('First name|Full name|[Yy]our details|About you|Tell us',25)
def s_cold(): google(1,'ALLOWIT'); return wait('First name|Full name|[Yy]our details|About you|Tell us',35)
def s_deny(): google(0,'DENYIT'); return wait('Continue with Google',20)
def s_back():
    to_signin(); tap('Continue with Google'); wait('Mock Google'); sh('input keyevent 4'); wait('Continue with Google',20); time.sleep(1); tap('Continue with Google'); r=wait('Mock Google',30); tap('ALLOWIT'); return r and wait('First name|Full name|[Yy]our details|About you|Tell us',25)
def s_recents():
    # signed in by a cold link, app closed by Android, reopened with the same link
    google(1,'ALLOWIT'); wait('First name|Full name|[Yy]our details|About you|Tell us',35); 
    sh('input keyevent 3'); time.sleep(1); sh(f'am kill {P}'); time.sleep(1); sh('input keyevent 187'); time.sleep(2); sh('input tap 540 1000')
    return wait('First name|Full name|[Yy]our details|About you|Tell us',30)
def s_email():
    to_signin(); tap('you@example.com'); sh('input text a@example.com'); sh('input keyevent 111'); tap('Continue with email'); wait('6-digit'); sh('input text 123456'); return wait('First name|Full name|[Yy]our details|About you|Tell us',25)
def s_unknown():
    fresh(); wait('.',10); time.sleep(5); sh(f"am start -a android.intent.action.VIEW -d 'zeroplastic:///nothing-here' {P}"); time.sleep(4); return not find('Unmatched',dump())
def bounds(pat):
    x=dump(); 
    for m in re.finditer(r'<node [^>]*>',x):
        n=m.group(0)
        if re.search(' text="'+pat+'"',n): return re.search(r'bounds="([^"]*)"',n).group(1)
def s_nav():
    to_signin(); tap('you@example.com'); sh('input text b@example.com'); sh('input keyevent 111'); tap('Continue with email'); wait('6-digit'); sh('input text 123456')
    r=wait('^Projects$',30)
    for i in range(3):
        a=find('(?i)^(while using the app|allow|don.t allow)$',dump())
        if a: sh('input tap %d %d'%a); time.sleep(1)
    shot('home-first')
    q=wait('^Colombo District Club$|open your profile',10); print('   name area',q); q and sh('input tap 600 %d'%q[1]); time.sleep(3); shot('name-tap'); t=texts(); print('   after name tap',t,flush=True); r=r and any('Log out' in x or 'Edit' in x or 'Profile' in x for x in t)
    for mode in ['threebutton','gestural']:
        sh(f'cmd overlay enable-exclusive --category com.android.internal.systemui.navbar.{mode}'); time.sleep(6)
        for page in ['home','founder','notifications']:
            sh(f"am start -a android.intent.action.VIEW -d 'zeroplastic:///{page}' {P}"); time.sleep(4); shot(f'{mode}-{page}')
            if page=='home': print('   ',mode,'label',bounds('Projects'),'screen',sh('wm size').strip(),'navbar',re.findall(r'type=navigationBars frame=(\[[^ ]*)',sh('dumpsys window'))[:1],flush=True)
    return r
bad=0
for n in sys.argv[2:] or ['warm','cold','deny','back','recents','email','unknown','nav']:
    t0=time.time()
    try: ok=bool(globals()['s_'+n]()); extra=texts()
    except Exception as e: ok=False; extra=repr(e)[:400]
    shot(n); bad+=not ok
    print(('PASS ' if ok else 'FAIL ')+n,round(time.time()-t0),'s',extra,flush=True)
print('failed',bad)
