# Chạy: python3 tools/kiem_tra_may_tinh.py            (ghép hình bằng CPU, như máy văn phòng không có tăng tốc đồ họa)
#       GPU=1 python3 tools/kiem_tra_may_tinh.py      (đi đường card đồ họa như máy thật có card; cần lavapipe, xem dưới)
# Dùng mỗi khi sửa phần cuộn / kéo bản đồ trên máy tính, ảnh chụp tạm, vẽ đón đầu, bộ nhớ đệm ô, đưa ảnh lên card. Phải ra "KẾT QUẢ: ỔN".
# Cần mật khẩu trong phiên (như kiem_tra_o.py).
#
# Cách kiểm: cuộn phóng / đảo chiều dồn dập / kéo / vung tay / nút +− ngẫu nhiên (N thao tác, hạt SEED), cứ 3 thao tác lại chờ yên rồi
#   (1) lấy "vân tay" từng ô quy hoạch đang hiện ở đủ độ phân giải — cùng một ô phải luôn ra cùng một hình;
#   (2) vẽ lại một nửa số ô bằng đường vẽ chuẩn ở luồng chính rồi so từng điểm ảnh — ô trống, ô hiện nhầm hình, ô vẽ thiếu là lộ ngay;
#   (3) không còn ảnh chụp tạm, không còn khung lớp bị ẩn sót, trang không báo lỗi.
#
# Biến: N=60 SEED=1 L=moi,rgpk,rgxa VP=1600x900 DPR=1.25 ENG=chromium|webkit|firefox
# GPU=1: mở Chromium thật với Vulkan giả lập bằng CPU (lavapipe: /opt/lavapipe/lvp_icd.json, hoặc đặt LVP_ICD=…) — trình duyệt ghép hình và
#   giữ ảnh ô trên "card" như máy có card đồ họa. Thời gian đo trên đường này bị đội lên (card giả lập), chỉ số lần nạp ảnh và thời gian
#   luồng chính là có nghĩa. Trang được báo "máy có card" qua window.__QH_DBG = {gpu: 1} (trang tự dò thì coi lavapipe là không có card).
import sys, os, json, base64, collections, random, glob
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'lib'))
import browser
from common import master, keyjson
from playwright.sync_api import sync_playwright

VP = tuple(map(int, os.environ.get('VP', '1600x900').split('x'))); DPR = float(os.environ.get('DPR', '1.25'))
LAYS = os.environ.get('L', 'moi,rgpk,rgxa').split(','); N = int(os.environ.get('N', '60')); SEED = int(os.environ.get('SEED', '1'))
ENG = os.environ.get('ENG', 'chromium'); GPU = os.environ.get('GPU') == '1' and ENG == 'chromium'
DBG = {k: 1 for k in os.environ.get('DBG', '').split(',') if k}


def launch_kw():
    """Tham số mở trình duyệt. GPU=1: bản Chromium thật (không qua lớp bọc ép ghép hình bằng CPU) + Vulkan lavapipe."""
    if not GPU: return {}
    icd = os.environ.get('LVP_ICD', '/opt/lavapipe/lvp_icd.json')
    real = sorted(glob.glob('/opt/pw-browsers/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell.real'))
    if not os.path.exists(icd) or not real:
        sys.exit('GPU=1: không thấy lavapipe (%s) hoặc bản Chromium thật (chrome-headless-shell.real). Chạy không có GPU=1, hoặc đặt LVP_ICD.' % icd)
    env = dict(os.environ); env['VK_ICD_FILENAMES'] = icd; env.pop('VK_DRIVER_FILES', None); env['LP_NUM_THREADS'] = os.environ.get('LPT', '0')
    DBG['gpu'] = 1
    return dict(executable_path=real[-1], env=env, args=['--font-render-hinting=none', '--disable-lcd-text', '--force-color-profile=srgb', '--use-angle=vulkan',
                                                         '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--disable-gpu-watchdog', '--enable-features=Vulkan'])


# vân tay từng ô đang hiện (1:1, không thu nhỏ); truth = tỉ lệ ô được vẽ lại bằng đường chuẩn để so (lệch quá 3 mức, tính trên màu đã nhân độ đục, mới tính là sai)
SIG = '''(truth)=>{const out=[],Q=window.__QH,W=Math.round(256*devicePixelRatio);const q=document.createElement('canvas');q.width=q.height=W;const x=q.getContext('2d',{willReadFrequently:true});
 const grab=(src)=>{x.globalCompositeOperation='copy';x.drawImage(src,0,0,W,W);return x.getImageData(0,0,W,W).data};
 const fp=(a)=>{let h=0,nz=0;for(let i=0;i<a.length;i+=4){if(a[i+3]>8){nz++;h=(h*31+(a[i]>>3)*1024+(a[i+1]>>3)*32+(a[i+2]>>3))>>>0}}return nz+':'+h};
 let tc=null,tx=null; if(truth){tc=new OffscreenCanvas(W,W);tx=tc.getContext('2d',{willReadFrequently:true});}
 for(const l of Q.layers){ if(!l.visible||!l.gl||l.kind!=='vector')continue; const ts=Object.entries(l.gl._tiles).filter(([k,t])=>t.current&&t.loaded);
   for(const [k,t] of ts){ const c=t.coords, ov=l._ovr&&l.tile&&l.tile.ovr&&c.z<=l.tile.ovr.z1;
     if(t.el.tagName!=='CANVAS'){ out.push([l.id+'|'+k,'div',null,ov?1:0]); continue; }
     let a,s; try{a=grab(t.el).slice();s=fp(a)}catch(e){s='ERR'}
     let tr=null; if(truth&&!ov&&a&&Math.random()<truth){ tx.setTransform(1,0,0,1,0,0); tx.clearRect(0,0,W,W); try{ l.render(tx,{x:c.x,y:c.y,z:c.z}); const b=tx.getImageData(0,0,W,W).data; let bad=0,mx=0; for(let i=0;i<b.length;i+=4){const A=a[i+3],B=b[i+3]; let d=Math.abs(A-B); for(let c=0;c<3;c++){const e=Math.abs(a[i+c]*A-b[i+c]*B)/255; if(e>d)d=e} if(d>3){bad++; if(d>mx)mx=Math.round(d)}} tr=bad?('LỆCH '+bad+' max '+mx):s;}catch(e){tr='ERR '+e.message} }
     out.push([l.id+'|'+k,s,tr,ov?1:0]); } }
 return out;}'''
# bản đồ đã yên: hết ô chờ vẽ, hết ảnh chụp tạm, không đang cuộn, mọi ô đang hiện đã vẽ xong
SETTLE = "()=>{const Q=window.__QH;return Q.qlen()===0&&Q.pending()===0&&!Q.snap.el&&!Q.map._qhWheel&&Q.layers.filter(l=>l.visible&&l.gl).every(l=>Object.values(l.gl._tiles).filter(t=>t.current).every(t=>t.loaded))}"

rnd = random.Random(SEED); sig = collections.defaultdict(collections.Counter); bad_truth = []; nt = 0; errs = []; notsettled = 0
with browser.serve() as url, sync_playwright() as pw:
    kw = launch_kw() if ENG == 'chromium' else {}
    m = master()
    init = 'window.__QH_DBG=' + json.dumps(DBG) + ';window.__QH_TILER=1;try{localStorage.setItem("tcqh:base",\'"none"\');localStorage.setItem(%s,%s)}catch(e){}' % (
        json.dumps('tcqh:key:' + keyjson()['salt']), json.dumps(json.dumps(base64.b64encode(m.raw).decode())))
    b = getattr(pw, ENG).launch(**kw); c = b.new_context(viewport={'width': VP[0], 'height': VP[1]}, device_scale_factor=DPR); c.add_init_script(init); p = c.new_page()
    p.on('pageerror', lambda e: errs.append('LỖI ' + str(e)[:200]))
    p.on('console', lambda m: (m.type == 'error' or 'Luồng phụ' in m.text) and 'net::' not in m.text and 'Failed to load' not in m.text and errs.append(m.text[:200]))
    p.goto(url); p.wait_for_function('()=>window.__QH&&window.__QH.ready', timeout=90000)
    p.evaluate("(a)=>{for(const l of window.__QH.layers)window.__QH.show(l.id,a.includes(l.id))}", LAYS); p.wait_for_timeout(2500)
    p.evaluate("document.body.classList.add('nopanel')")
    # nạp đủ tọa độ của các lớp CAD vào luồng chính để vẽ được hình chuẩn
    p.evaluate("async(a)=>{for(const id of a){const l=window.__QH.layers.find(l=>l.id===id); if(l&&l.kind==='vector') await window.__QH.tiler.loadAll(id)}}", LAYS)
    p.evaluate("()=>{window.__QH.map.setView([21.0285,105.8542],14,{animate:false})}"); p.wait_for_timeout(2500)   # có ngoặc nhọn: không trả đối tượng bản đồ về (Playwright treo)
    card = p.evaluate("()=>!!(window.__QH.gpu&&window.__QH.gpu.ok)")

    def settle(maxs=20):
        for _ in range(int(maxs / 0.15)):
            if p.evaluate(SETTLE): return True
            p.wait_for_timeout(150)
        return False

    def check(tag):
        global nt
        ok = settle(); p.wait_for_timeout(250)
        for k, s, tr, ov in p.evaluate(SIG, 0.5):
            sig[k][s] += 1
            if tr is not None:
                nt += 1
                if tr != s: bad_truth.append((tag, k, s, tr))
        return ok

    for i in range(N):
        a = rnd.random(); x = VP[0] * rnd.uniform(.08, .92); y = VP[1] * rnd.uniform(.12, .88); p.mouse.move(x, y)
        z = p.evaluate("()=>window.__QH.map.getZoom()")
        if a < .45:    # cuộn 1–4 nấc
            d = -1 if (z < 13 or (z < 16.5 and rnd.random() < .5)) else 1
            for _ in range(rnd.randint(1, 4)): p.mouse.wheel(0, 100 * d); p.wait_for_timeout(rnd.choice([25, 40, 70, 110, 160, 240]))
        elif a < .6:   # đảo chiều dồn dập
            d = -1 if z < 15 else 1
            for k in range(rnd.randint(2, 5)): p.mouse.wheel(0, 100 * d * (1 if k % 2 == 0 else -1)); p.wait_for_timeout(rnd.choice([60, 140, 220, 330]))
        elif a < .9:   # kéo (có lúc vung tay cho trượt theo đà, có lúc dừng giữa chừng)
            dx = rnd.uniform(-700, 700); dy = rnd.uniform(-400, 400); st = rnd.randint(6, 22); p.mouse.down()
            for k in range(st):
                p.mouse.move(x + dx * (k + 1) / st, y + dy * (k + 1) / st); p.wait_for_timeout(rnd.choice([8, 16, 16, 30]))
                if rnd.random() < .06: p.wait_for_timeout(300)
            if rnd.random() < .5: p.wait_for_timeout(120)
            p.mouse.up()
        else:          # nút +/− và nhảy thẳng
            if rnd.random() < .5: p.keyboard.press('+' if z < 16 else '-')
            else: p.evaluate("(a)=>{window.__QH.map.setView(a.slice(0,2),a[2],{animate:false})}", [21.0285 + rnd.uniform(-.03, .03), 105.8542 + rnd.uniform(-.04, .04), rnd.choice([13, 14, 15, 16, 16.5, 17])])
        p.wait_for_timeout(rnd.choice([0, 60, 150, 400, 900]))
        c0 = p.evaluate("()=>{const c=window.__QH.map.getCenter();return [c.lat,c.lng]}")
        if abs(c0[0] - 21.03) > .09 or abs(c0[1] - 105.85) > .12: p.evaluate("()=>{window.__QH.map.setView([21.0285,105.8542],14,{animate:false})}")
        if i % 3 == 2 and not check(i): notsettled += 1
    if not check('cuối'): notsettled += 1
    st = p.evaluate("()=>{const s=window.__QH.STATS;return {wk:s.wk,hit:s.hit,join:s.join||0,ahead:s.ahead||0,ohit:s.ohit||0,up:s.up||0}}")
    vis = p.evaluate("()=>['tilePane','plan'].map(n=>window.__QH.map.getPane(n).style.visibility)")
    b.close()

bad = {k: dict(v) for k, v in sig.items() if len(v) > 1}; tot = sum(sum(v.values()) for v in sig.values()); wrong = sum(sum(v.values()) - max(v.values()) for v in sig.values())
print(f'{ENG} {VP[0]}x{VP[1]} DPR {DPR} · lớp {",".join(LAYS)} · hạt {SEED} · {N} thao tác · đường card đồ họa: {"có" if card else "không"}')
print(f'  {len(sig)} ô khác nhau, {tot} lần xem · ô đổi hình {wrong} lần ở {len(bad)} ô · so với hình chuẩn {nt} lần, sai {len(bad_truth)}')
print(f'  chưa yên sau 20 giây: {notsettled} lần · khung lớp còn bị ẩn: {[v for v in vis if v] or "không"} · {st}')
if bad: print('  ví dụ đổi hình:', list(bad.items())[:4])
if bad_truth: print('  ví dụ sai chuẩn:', bad_truth[:6])
if errs: print('  lỗi trang:', errs[:5])
ok = not (wrong or bad_truth or notsettled or any(vis) or errs) and tot > 0 and nt > 0
print('KẾT QUẢ: ' + ('ỔN' if ok else 'CÓ LỖI'))
sys.exit(0 if ok else 1)
