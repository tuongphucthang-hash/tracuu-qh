# Chạy: python3 tools/kiem_tra_lien_ket_cad.py      (cần mật khẩu trong phiên như kiem_tra_o.py, và PowerShell: xem dưới)
# Dùng mỗi khi sửa phần "Liên kết AutoCAD": mã trang (app.js, mục Liên kết khung nhìn với AutoCAD) hoặc cầu nối lienket/QH-LienKet-AutoCAD.bat.
# Phải ra "KẾT QUẢ: ỔN".
#
# Máy dựng không có Windows và AutoCAD, nên bài này chạy NGUYÊN phần PowerShell của tệp cầu nối bằng pwsh (PowerShell 7 cho Linux), chỉ thay
# đúng một hàm Get-Acad bằng "AutoCAD giả" (trạng thái đọc / ghi ở /tmp/fakecad.json), rồi thử:
#   1. giao thức của cầu nối: chỉ trả lời đúng trang, từ chối trang khác; đọc khung nhìn; gửi zoom (ZoomCenter và cách dự phòng bằng lệnh ZOOM);
#      AutoCAD bận / đang ở Layout / chưa mở bản vẽ / chưa chạy; tham số sai; số luôn dùng dấu chấm dù Windows đặt vùng Việt Nam;
#   2. trang thật ↔ cầu nối ↔ AutoCAD giả: liên kết hai chiều, không vọng qua lại, CAD zoom dở không vẽ mức trung gian, mất cầu nối, tự nối lại.
# KHÔNG thử được: gọi COM thật vào AutoCAD (GetActiveObject, GetVariable, ZoomCenter), Windows PowerShell 5.1, hộp hỏi quyền của trình duyệt
# với trang công khai. Các phần này phải nhờ Thắng thử trên máy có AutoCAD.
#
# PowerShell cho Linux: tải bản chính thức powershell-7.x-linux-x64.tar.gz ở github.com/PowerShell/PowerShell/releases, giải nén vào
# /opt/pwsh (hoặc đặt biến PWSH=/đường/dẫn/pwsh).
import sys, os, json, base64, subprocess, time, math, socket, urllib.request, urllib.error
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'lib'))
import browser
from common import master, keyjson
from playwright.sync_api import sync_playwright

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); BAT = os.path.join(REPO, 'lienket', 'QH-LienKet-AutoCAD.bat')
PWSH = os.environ.get('PWSH', '/opt/pwsh/pwsh'); F = '/tmp/fakecad.json'; PS1 = '/tmp/qh_bridge_test.ps1'
B = 'http://127.0.0.1:37105'; OK = 'https://tuongphucthang-hash.github.io'; E0, N0 = 588592.23, 2326313.44
if not os.path.exists(PWSH): sys.exit('Chưa có PowerShell cho Linux ở ' + PWSH + ' — xem ghi chú đầu tệp.')

def make_ps():
    """Phần PowerShell của tệp .bat, thay hàm Get-Acad bằng AutoCAD giả; chạy với vùng văn hóa vi-VN (dấu phẩy thập phân)."""
    raw = open(BAT, 'rb').read(); assert b'\r\n' in raw, 'tệp .bat phải dùng xuống dòng kiểu Windows (CRLF)'; raw.decode('ascii')   # chỉ ASCII
    src = raw.decode('ascii').replace('\r\n', '\n'); ps = src[src.index('#QH-PS-BEGIN'):]
    a = ps.index('function Get-Acad {'); b = ps.index('# ma loi COM')
    fake = r'''function Get-FakeState { return (Get-Content -Raw /tmp/fakecad.json | ConvertFrom-Json) }
function Get-Acad {
  $S = Get-FakeState
  if ($S.gone) { return $null }
  $busy = { param($S) if ($S.busy) { throw ([System.Runtime.InteropServices.COMException]::new('Call was rejected by callee.', -2147418111)) } }
  $util = New-Object psobject
  $util | Add-Member ScriptMethod TranslateCoordinates { param($p, $f, $t, $d) return ,([double[]]@($p[0], $p[1], 0.0)) }
  $doc = New-Object psobject
  $doc | Add-Member NoteProperty Name $S.name
  $doc | Add-Member NoteProperty Utility $util
  $doc | Add-Member ScriptMethod GetVariable { param($n) $S = Get-FakeState; if ($S.busy) { throw ([System.Runtime.InteropServices.COMException]::new('Call was rejected by callee.', -2147418111)) }
    switch ($n) { 'TILEMODE' { return $S.tile } 'VIEWCTR' { return ,([double[]]@($S.x, $S.y, 0.0)) } 'VIEWSIZE' { return [double]$S.h } 'SCREENSIZE' { return ,([double[]]@($S.sw, $S.sh)) } } }
  $doc | Add-Member ScriptMethod SendCommand { param($c) $S = Get-FakeState; $S | Add-Member -Force NoteProperty lastcmd $c; $S | ConvertTo-Json | Set-Content /tmp/fakecad.json }
  $app = New-Object psobject
  if ($S.nodoc) { $app | Add-Member ScriptProperty ActiveDocument { throw 'Failed to get the Document object' } } else { $app | Add-Member NoteProperty ActiveDocument $doc }
  $app | Add-Member ScriptMethod ZoomCenter { param($c, $m) $S = Get-FakeState
    if ($S.busy) { throw ([System.Runtime.InteropServices.COMException]::new('Call was rejected by callee.', -2147418111)) }
    if ($S.noapi) { throw ([System.Runtime.InteropServices.COMException]::new('Type mismatch.', -2147352571)) }
    $S.x = [double]$c[0]; $S.y = [double]$c[1]; $S.h = [double]$m; $S.zooms = [int]$S.zooms + 1; $S | ConvertTo-Json | Set-Content /tmp/fakecad.json }
  return $app
}
'''
    ps = "[Threading.Thread]::CurrentThread.CurrentCulture = [Globalization.CultureInfo]::GetCultureInfo('vi-VN')\n" + ps[:a] + fake + ps[b:]
    open(PS1, 'w').write(ps)
def st(**kw):
    s = json.load(open(F)) if os.path.exists(F) else {}; s.update(kw); json.dump(s, open(F, 'w'), ensure_ascii=False); return s
def cad(): return json.load(open(F))
def reset(): json.dump({"name": "Thử bản vẽ QH.dwg", "x": E0, "y": N0, "h": 350.5, "sw": 1600, "sh": 900, "tile": 1, "busy": False, "gone": False, "nodoc": False, "noapi": False, "zooms": 0}, open(F, 'w'), ensure_ascii=False)
def bridge():
    p = subprocess.Popen([PWSH, '-NoLogo', '-NoProfile', '-File', PS1], stdout=open('/tmp/qh_bridge.out', 'w'), stderr=subprocess.STDOUT, cwd='/tmp')
    for _ in range(60):
        time.sleep(0.25)
        try: socket.create_connection(('127.0.0.1', 37105), timeout=0.3).close(); return p
        except OSError: pass
    p.terminate(); sys.exit('Cầu nối không chạy được: ' + open('/tmp/qh_bridge.out').read()[-400:])
R = []
def ck(n, c, i=''): R.append((n, bool(c))); print(('  ĐẠT ' if c else '✗ HỎNG ') + n + (f' — {i}' if not c else ''), flush=True)
def get(path, origin=OK, method='GET', hdr=None):
    r = urllib.request.Request(B + path, method=method, headers=dict({'Origin': origin} if origin else {}, **(hdr or {}))); t = time.time()
    try:
        with urllib.request.urlopen(r, timeout=5) as f: b = f.read(); return f.status, dict(f.headers), (json.loads(b) if b else None), (time.time() - t) * 1000
    except urllib.error.HTTPError as e:
        b = e.read(); return e.code, dict(e.headers), (json.loads(b) if b else None), (time.time() - t) * 1000

make_ps(); reset(); BR = bridge()
try:
    print('1. Giao thức của cầu nối')
    c,h,j,ms=get('/v'); ck('đọc khung nhìn: tâm, độ cao, cỡ màn hình, tên bản vẽ có dấu', c==200 and j['ok']==1 and abs(j['x']-588592.23)<1e-6 and abs(j['y']-2326313.44)<1e-6 and j['h']==350.5 and j['sw']==1600 and j['sh']==900 and j['dwg']=='Thử bản vẽ QH.dwg' and j['ver']==1, j)
    ck('đầu trả lời cho phép đúng trang, không lưu đệm', h.get('Access-Control-Allow-Origin')==OK and h.get('Cache-Control')=='no-store' and h.get('Access-Control-Allow-Private-Network')=='true', h)
    c,h,j,ms=get('/v', origin='https://example.com'); ck('trang khác hỏi: từ chối 403, không có đầu cho phép', c==403 and 'Access-Control-Allow-Origin' not in h, (c,h))
    c,h,j,ms=get('/v', origin=None); ck('không có nguồn gốc (mở thẳng địa chỉ): từ chối', c==403, c)
    c,h,j,ms=get('/z?x=1&y=2&h=3', origin='https://tuongphucthang-hash.github.io.evil.com'); ck('tên miền giả đuôi: từ chối', c==403, c)
    c,h,j,ms=get('/v', method='OPTIONS', hdr={'Access-Control-Request-Method':'GET','Access-Control-Request-Private-Network':'true'}); ck('hỏi trước (OPTIONS): 204 + cho phép', c==204 and h.get('Access-Control-Allow-Origin')==OK and 'GET' in h.get('Access-Control-Allow-Methods',''), (c,h))
    c,h,j,ms=get('/z?x=590000.5&y=2327000.25&h=1200'); s=json.load(open(F)); ck('gửi khung nhìn sang CAD (ZoomCenter)', c==200 and j['ok']==1 and s['x']==590000.5 and s['y']==2327000.25 and s['h']==1200 and s['zooms']==1, (j,s))
    c,h,j,ms=get('/v'); ck('đọc lại thấy khung nhìn mới', j['x']==590000.5 and j['h']==1200, j)
    st(noapi=True); c,h,j,ms=get('/z?x=588592.2345&y=2326313.4&h=350'); s=json.load(open(F)); ck('ZoomCenter không nhận kiểu dữ liệu: chuyển sang lệnh ZOOM trong suốt, tọa độ WCS, dấu chấm thập phân', c==200 and j['ok']==1 and j.get('via')=='cmd' and s.get('lastcmd')=="'_.ZOOM _C *588592.235,2326313.4 350 ", (j,s.get('lastcmd')))
    st(noapi=False,busy=True); c,h,j,ms=get('/v'); ck('AutoCAD đang bận: báo busy, không sập', c==200 and j['ok']==0 and j['why']=='busy', j)
    c,h,j,ms=get('/z?x=1000&y=2000&h=30'); ck('đang bận mà gửi zoom: báo busy', j['ok']==0 and j['why']=='busy', j)
    st(busy=False,tile=0); c,h,j,ms=get('/v'); ck('đang ở Layout: báo layout kèm tên bản vẽ', j['ok']==0 and j['why']=='layout' and j['dwg'], j)
    c,h,j,ms=get('/z?x=1000&y=2000&h=30'); ck('đang ở Layout: không zoom', j['ok']==0 and j['why']=='layout', j)
    st(tile=1,nodoc=True); c,h,j,ms=get('/v'); ck('chưa mở bản vẽ: báo nodoc', j['ok']==0 and j['why']=='nodoc', j)
    st(nodoc=False,gone=True); c,h,j,ms=get('/v'); ck('AutoCAD chưa chạy: báo noacad', j['ok']==0 and j['why']=='noacad', j)
    st(gone=False); c,h,j,ms=get('/v'); ck('AutoCAD chạy lại: tự nối lại', j['ok']==1, j)
    for q in ('/z?x=abc&y=2&h=3','/z?x=1&y=2','/z?x=1&y=2&h=0','/z?x=1&y=2&h=-5','/z?x=1e12&y=2&h=5','/z?x=1,5&y=2&h=3'):
        c,h,j,ms=get(q); ck(f'tham số sai {q}: 400', c==400, (c,j))
    c,h,j,ms=get('/khac'); ck('đường dẫn lạ: 404', c==404, c)
    # kết nối mà không gửi gì: cầu nối không được treo
    s1=socket.create_connection(('127.0.0.1',37105)); t=time.time(); c,h,j,ms=get('/v'); ck('có kết nối treo vẫn trả lời (< 1 giây)', j['ok']==1 and ms<1000, f'{ms:.0f} ms'); s1.close()
    # 60 lượt hỏi liên tiếp như trang web: thời gian trả lời
    T=[]
    for i in range(60): c,h,j,ms=get('/v'); T.append(ms)
    T.sort(); ck(f'60 lượt hỏi liên tiếp đều trả lời (trung vị {T[30]:.0f} ms, lâu nhất {T[-1]:.0f} ms)', T[-1] < 1500)
    BR.terminate(); BR.wait(); reset(); BR = bridge()      # chạy lại để về chế độ ZoomCenter
    print('2. Trang web ↔ cầu nối ↔ AutoCAD giả')
    with browser.serve() as url, sync_playwright() as pw:
        mm=master(); init='window.__QH_DBG={cad:1};try{localStorage.setItem("tcqh:base",\'"none"\');localStorage.setItem(%s,%s)}catch(e){}'%(json.dumps('tcqh:key:'+keyjson()['salt']),json.dumps(json.dumps(base64.b64encode(mm.raw).decode())))
        b=pw.chromium.launch(); c=b.new_context(viewport={'width':1366,'height':768}); c.add_init_script(init); p=c.new_page(); p.set_default_timeout(15000); errs=[]; p.on('pageerror',lambda e:errs.append(str(e)[:200]))
        p.goto(url); p.wait_for_function('()=>window.__QH&&window.__QH.ready',timeout=120000); ev=p.evaluate
        ev("document.body.classList.add('nopanel')"); ev("()=>{window.__QH.map.setView([21.1,105.6],12,{animate:false})}"); p.wait_for_timeout(300)
        web=lambda: ev("()=>{const m=window.__QH.map,c=m.getCenter(),o=Geo.fromWGS(Geo.HN,c.lat,c.lng);return {x:o[0],y:o[1],z:m.getZoom()}}")
        wait_ok=lambda t=6000: p.wait_for_function("()=>window.__QH.cad.on&&window.__QH.cad.st==='ok'",timeout=t)
        ck('nút liên kết hiện trên máy tính', ev("()=>!document.querySelector('#tCad').hidden"))
        p.click('#tCad'); wait_ok(); p.wait_for_timeout(500); w=web()
        zexp=round(math.log2(156543.03392804097*math.cos(math.radians(21.0285))/(350.5/900))/0.25)*0.25
        ck('bấm Liên kết: bản đồ nhảy tới đúng tâm khung nhìn CAD', abs(w['x']-E0)<0.5 and abs(w['y']-N0)<0.5, w)
        ck(f'cùng tỉ lệ màn hình (zoom {zexp})', abs(w['z']-zexp)<0.01, w)
        ck('thanh dưới ghi tên bản vẽ', 'Thử bản vẽ QH.dwg' in p.inner_text('#sCad') and ev("()=>document.querySelector('#tCad').classList.contains('on')"), p.inner_text('#sCad'))
        ck('nhận khung nhìn từ CAD không gửi ngược lại CAD', cad()['zooms']==0, cad())
        # CAD pan
        st(x=E0+523.4,y=N0-311.2); p.wait_for_timeout(900); w=web(); ck('CAD kéo đi 600 m: bản đồ theo', abs(w['x']-(E0+523.4))<0.5 and abs(w['y']-(N0-311.2))<0.5 and abs(w['z']-zexp)<0.01, w)
        # CAD zoom out
        st(h=1400.0); p.wait_for_timeout(900); w=web(); z2=round(math.log2(156543.03392804097*math.cos(math.radians(21.0257))/(1400/900))/0.25)*0.25
        ck(f'CAD thu nhỏ (khung cao 1400 m): bản đồ về zoom {z2}', abs(w['z']-z2)<0.01, w); ck('vẫn không gửi ngược', cad()['zooms']==0, cad()['zooms'])
        # web pan (kéo chuột)
        p.mouse.move(683,400); p.mouse.down()
        for i in range(12): p.mouse.move(683-25*(i+1),400+10*(i+1)); p.wait_for_timeout(16)
        p.wait_for_timeout(150); p.mouse.up(); p.wait_for_timeout(1500); w=web(); s=cad()
        ck('kéo bản đồ: CAD nhận đúng tâm mới', abs(s['x']-w['x'])<0.5 and abs(s['y']-w['y'])<0.5 and s['zooms']>=1, (w,s))
        ck('kéo bản đồ (không đổi zoom): CAD giữ nguyên mức zoom 1400', abs(s['h']-1400)<1e-6, s['h'])
        n1=s['zooms']; p.wait_for_timeout(1200); w2=web(); ck('không vọng qua lại: bản đồ đứng yên, CAD không nhận thêm lệnh', abs(w2['x']-w['x'])<0.01 and abs(w2['y']-w['y'])<0.01 and cad()['zooms']==n1, (w2,cad()['zooms'],n1))
        # web zoom (cuộn 2 nấc vào)
        p.mouse.move(683,384)
        for i in range(2): p.mouse.wheel(0,-100); p.wait_for_timeout(70)
        p.wait_for_timeout(2200); w=web(); s=cad()
        mpp=ev("()=>{const m=window.__QH.map,s=m.getSize(),t=m.containerPointToLatLng([s.x/2,0]),b=m.containerPointToLatLng([s.x/2,s.y]);return (Geo.fromWGS(Geo.HN,t.lat,t.lng)[1]-Geo.fromWGS(Geo.HN,b.lat,b.lng)[1])/s.y}")
        ck('zoom bản đồ: CAD nhận mức zoom mới đúng tỉ lệ', abs(s['h']-mpp*900)<0.02*mpp*900 and abs(s['x']-w['x'])<0.5 and w['z']>z2, (w,s,mpp*900))
        n2=s['zooms']; p.wait_for_timeout(1200); w2=web(); ck('sau zoom không vọng', abs(w2['z']-w['z'])<0.01 and cad()['zooms']==n2, (w2,cad()['zooms']))
        # CAD đang zoom dở (đổi dần): bản đồ không chạy theo từng mức trung gian, đứng yên một nhịp mới theo
        zs=[]; h0=cad()['h']
        for k in range(6):
            st(h=h0*(1.25**(k+1))); p.wait_for_timeout(120); zs.append(web()['z'])
        p.wait_for_timeout(900); wend=web(); hend=cad()['h']
        zend=round(math.log2(156543.03392804097*math.cos(math.radians(21.03))/(hend/900))/0.25)*0.25
        ck('CAD zoom dần 6 nhịp: bản đồ không vẽ các mức trung gian, cuối cùng về đúng mức', len(set(zs))<=2 and abs(wend['z']-zend)<0.01, (zs,wend,zend))
        # đang kéo bản đồ mà CAD đổi khung nhìn: bản đồ dẫn; nhả ra thì CAD theo bản đồ
        p.mouse.move(683,400); p.mouse.down()
        for i in range(6): p.mouse.move(683-15*(i+1),400); p.wait_for_timeout(16)
        xw=web()['x']; st(x=cad()['x']+5000); p.wait_for_timeout(500); wmid=web(); p.mouse.up(); p.wait_for_timeout(1500); w=web(); s=cad()
        ck('đang kéo bản đồ thì CAD đổi: bản đồ không bị giật đi, nhả chuột CAD theo bản đồ', abs(wmid['x']-xw)<50 and abs(s['x']-w['x'])<0.5, (xw,wmid,w,s['x']))
        # trạng thái
        st(busy=True); p.wait_for_function("()=>window.__QH.cad.st==='busy'"); ck('AutoCAD bận: báo bận, nút đổi màu cảnh báo', 'đang bận' in p.inner_text('#sCad') and ev("()=>document.querySelector('#tCad').classList.contains('warn')"))
        st(busy=False); wait_ok(); st(tile=0); p.wait_for_function("()=>window.__QH.cad.st==='layout'"); ck('đang ở Layout: báo rõ', 'Layout' in p.inner_text('#sCad'))
        st(tile=1); wait_ok(); w0=web(); st(x=250.0,y=300.0); p.wait_for_function("()=>window.__QH.cad.st==='far'"); p.wait_for_timeout(500); w=web(); ck('bản vẽ không ở tọa độ VN-2000: báo, bản đồ không nhảy', abs(w['x']-w0['x'])<0.01 and 'VN-2000' in p.inner_text('#sCad'), w)
        st(x=E0,y=N0,h=500.0); wait_ok(); p.wait_for_timeout(700); w=web(); ck('bản vẽ về lại tọa độ đúng: bản đồ theo tiếp', abs(w['x']-E0)<0.5, w)
        # mất cầu nối rồi có lại
        BR.terminate(); BR.wait(); p.wait_for_function("()=>window.__QH.cad.st==='lost'",timeout=12000); ck('tắt cầu nối: báo mất kết nối', 'mất kết nối' in p.inner_text('#sCad'))
        BR = bridge(); wait_ok(12000); ck('chạy lại cầu nối: tự liên kết lại', True)
        # tải lại trang: tự nối lại
        p.reload(); p.wait_for_function('()=>window.__QH&&window.__QH.ready',timeout=120000); wait_ok(12000); ck('tải lại trang: tự nối lại (đã từng liên kết)', True)
        # ngắt
        p.click('#tCad'); p.wait_for_timeout(300); ck('bấm lần nữa: ngắt, hết ghi chú', ev("()=>!window.__QH.cad.on&&document.querySelector('#sCad').hidden&&!document.querySelector('#tCad').classList.contains('on')"))
        st(x=E0+2000); p.wait_for_timeout(800); w=web(); ck('đã ngắt: CAD đổi khung nhìn, bản đồ không theo', abs(w['x']-E0)<0.6, w)
        # không có cầu nối: hộp hướng dẫn
        BR.terminate(); BR.wait(); p.click('#tCad'); p.wait_for_selector('#dlg.on a[download]',timeout=10000); t=p.inner_text('#dlgBox'); href=p.get_attribute('#dlg.on a[download]','href')
        ck('không có cầu nối: hiện hướng dẫn và nút tải tệp', 'Tải QH-LienKet-AutoCAD.bat' in t and 'Thử lại' in t and href=='lienket/QH-LienKet-AutoCAD.bat', (t[:80],href)); p.screenshot(path='/tmp/cad_dlg.png')
        r=p.request.get(url+'lienket/QH-LienKet-AutoCAD.bat'); ck('tệp cầu nối tải được từ trang', r.status==200 and b'QH-PS-BEGIN' in r.body(), r.status)
        p.click('#dlg.on button[data-r="x"]'); p.reload(); p.wait_for_function('()=>window.__QH&&window.__QH.ready',timeout=120000); p.wait_for_timeout(3000); ck('tải lại khi đã ngắt: không tự nối, không hộp thoại', ev("()=>!window.__QH.cad.on&&!document.querySelector('#dlg').classList.contains('on')"))
        ck('trang không báo lỗi', not errs, errs[:3]); b.close()
finally:
    try: BR.terminate()
    except Exception: pass
bad = sum(1 for _, ok in R if not ok)
print(f'{len(R) - bad} / {len(R)} mục đạt'); print('KẾT QUẢ: ' + ('ỔN' if not bad else 'CÓ LỖI')); sys.exit(1 if bad else 0)
