# Chạy: python3 tools/do_toc_do.py            (đo cả cuộn và kéo; MODE=cuon hoặc MODE=keo để đo một loại)
#       GPU=1 python3 tools/do_toc_do.py      (đi đường card đồ họa giả lập, xem kiem_tra_may_tinh.py)
# Đo độ trễ trên máy tính với lớp nặng: từ lúc dừng tay tới lúc hình NÉT hiện ra.
#   Cuộn: nấc cuộn cuối → bản đồ trượt xong → ô nét thay ảnh chụp tạm; kèm số ô phải vẽ mới / lấy từ bộ nhớ đệm.
#   Kéo:  việc dài nhất của luồng chính lúc bắt đầu kéo và trong lúc kéo; nhả chuột → bản đồ đứng yên → đủ ô nét.
# Cách dùng để so trước / sau: chạy TRƯỚC khi sửa mã và ghi lại dòng tổng kết, sửa xong chạy lại (cùng máy, đừng chạy việc nặng khác song song).
# Số đo là của máy dựng (2 nhân, không có card đồ họa): chỉ để so tương đối giữa hai bản, không phải tốc độ trên máy người dùng.
# Số mốc (27/12/2026, lớp moi, 2 nấc cuộn): hiện ô nét sau nấc cuối trung vị ~230 ms; kéo: đủ ô nét sau khi đứng yên trung vị ~70 ms, gần như không phải vẽ mới.
#   Bản trước khi có vẽ đón đầu (commit 27b3b32): ~450 ms và ~310 ms.
# Biến: L=moi VP=2048x1010 DPR=1.25 NOTCH=2 GAP=60 (ms giữa hai nấc) IDLE=3500 (ms nghỉ trước mỗi lần đo, để trang kịp vẽ đón đầu)
# Cần mật khẩu trong phiên (như kiem_tra_o.py).
import sys, os, json, base64, glob
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'lib'))
import browser
from common import master, keyjson
from playwright.sync_api import sync_playwright

VP = tuple(map(int, os.environ.get('VP', '2048x1010').split('x'))); DPR = float(os.environ.get('DPR', '1.25')); LAYS = os.environ.get('L', 'moi').split(',')
NOTCH = int(os.environ.get('NOTCH', '2')); GAP = int(os.environ.get('GAP', '60')); IDLE = int(os.environ.get('IDLE', '3500')); MODE = os.environ.get('MODE', 'cuon,keo').split(',')
GPU = os.environ.get('GPU') == '1'; DBG = {k: 1 for k in os.environ.get('DBG', '').split(',') if k}


def launch_kw():
    if not GPU: return {}
    icd = os.environ.get('LVP_ICD', '/opt/lavapipe/lvp_icd.json')
    real = sorted(glob.glob('/opt/pw-browsers/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell.real'))
    if not os.path.exists(icd) or not real: sys.exit('GPU=1: không thấy lavapipe (%s) hoặc bản Chromium thật. Chạy không có GPU=1, hoặc đặt LVP_ICD.' % icd)
    env = dict(os.environ); env['VK_ICD_FILENAMES'] = icd; env.pop('VK_DRIVER_FILES', None); env['LP_NUM_THREADS'] = os.environ.get('LPT', '0'); DBG['gpu'] = 1
    return dict(executable_path=real[-1], env=env, args=['--font-render-hinting=none', '--disable-lcd-text', '--force-color-profile=srgb', '--use-angle=vulkan',
                                                         '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--disable-gpu-watchdog', '--enable-features=Vulkan'])


# ghi lại từng lần ảnh chụp tạm đổi trạng thái (E có ảnh · L đang dùng · H đang chờ thay · W đang ghép dở), các mốc của bản đồ và việc dài của luồng chính
OBS = '''()=>{const Q=window.__QH,S=Q.snap,m=Q.map;window.__T=[];let st='';(function f(){const s=(S.el?'E':'-')+(S.live?'L':'-')+(S.hold?'H':'-')+(S.wait?'W':'-');if(s!==st){__T.push([performance.now(),s]);st=s}requestAnimationFrame(f)})();
 for(const n of ['zoomend','moveend','dragstart']) m.on(n,()=>__T.push([performance.now(),n]));
 window.__LT=[]; try{new PerformanceObserver(L=>{for(const e of L.getEntries())__LT.push([e.startTime,e.duration])}).observe({type:'longtask'})}catch(e){}
 window.__sharp=()=>Q.qlen()===0&&Q.layers.filter(l=>l.visible&&l.gl).every(l=>Object.values(l.gl._tiles).filter(t=>t.current).every(t=>t.loaded));}'''
EVS = ('zoomend', 'moveend', 'dragstart')
med = lambda v: sorted(v)[len(v) // 2] if v else None
rd = lambda v: None if v is None else round(v)

with browser.serve() as url, sync_playwright() as pw:
    kw = launch_kw(); m = master()
    init = 'window.__QH_DBG=' + json.dumps(DBG) + ';try{localStorage.setItem("tcqh:base",\'"none"\');localStorage.setItem(%s,%s)}catch(e){}' % (
        json.dumps('tcqh:key:' + keyjson()['salt']), json.dumps(json.dumps(base64.b64encode(m.raw).decode())))
    b = pw.chromium.launch(**kw); c = b.new_context(viewport={'width': VP[0], 'height': VP[1]}, device_scale_factor=DPR); c.add_init_script(init); p = c.new_page()
    errs = []; p.on('pageerror', lambda e: errs.append(str(e)[:200])); p.goto(url); p.wait_for_function('()=>window.__QH&&window.__QH.ready', timeout=60000)
    p.evaluate("(a)=>{for(const l of window.__QH.layers)window.__QH.show(l.id,a.includes(l.id))}", LAYS); p.evaluate("document.body.classList.add('nopanel')"); p.wait_for_timeout(2500); p.evaluate(OBS)
    stats = lambda: p.evaluate("()=>{const s=window.__QH.STATS;return [s.wk||0,s.hit||0,s.ohit||0]}")
    now = lambda: p.evaluate('()=>performance.now()')
    print(f'{VP[0]}x{VP[1]} DPR {DPR} · lớp {",".join(LAYS)} · đường card đồ họa: {"có" if p.evaluate("()=>!!(window.__QH.gpu&&window.__QH.gpu.ok)") else "không"}')

    if 'cuon' in MODE:
        R = []
        # (zoom đầu, hướng: −1 phóng to / 1 thu nhỏ, vị trí chuột theo tỉ lệ khung)
        for z0, d, (fx, fy) in [(14, -1, (.5, .5)), (14, -1, (.2, .25)), (15, -1, (.7, .7)), (15, 1, (.5, .5)), (15, 1, (.2, .3)), (16, -1, (.75, .3)), (16, 1, (.3, .7)), (13, -1, (.6, .4)), (13, 1, (.4, .6))]:
            p.evaluate("(z)=>{window.__QH.map.setView([21.0285,105.8542],z,{animate:false})}", z0); p.mouse.move(VP[0] * fx, VP[1] * fy); p.wait_for_timeout(IDLE)
            s0 = stats(); p.evaluate("()=>{__T.length=0}")
            for i in range(NOTCH): p.mouse.wheel(0, 100 * d); p.wait_for_timeout(GAP)
            tl = now() - GAP; ts = None
            for _ in range(150):
                if p.evaluate("()=>__sharp()&&!window.__QH.snap.el&&!window.__QH.map._qhWheel"): ts = now(); break
                p.wait_for_timeout(30)
            T = p.evaluate('()=>__T'); s1 = stats()
            ze = next((t for t, s in T if s == 'zoomend'), None)
            rv = next((t for t, s in T if s not in EVS and s[0] == 'E' and s[1] == '-' and t > tl), None)   # ô nét đã hiện, ảnh tạm còn nằm dưới
            dr = next((t for t, s in T if s not in EVS and s[0] == '-' and t > tl), None)                    # ảnh tạm đã gỡ
            sharp = rv if rv is not None else dr if dr is not None else ts
            R.append((ze and ze - tl, sharp and sharp - tl, s1[0] - s0[0], s1[1] - s0[1]))
            print(f"  z{z0} {'vào' if d < 0 else 'ra '} chuột({fx},{fy}): trượt xong {rd(ze and ze - tl)} · hiện ô nét {rd(sharp and sharp - tl)} ms sau nấc cuối | vẽ mới {s1[0] - s0[0]} · từ bộ đệm {s1[1] - s0[1]} · ảnh tổng quan {s1[2] - s0[2]}", flush=True)
        v = [r[1] for r in R if r[1] is not None]
        print(f"CUỘN {NOTCH} nấc: trượt xong trung vị {rd(med([r[0] for r in R if r[0]]))} ms · hiện ô nét trung vị {rd(med(v))} ms, lâu nhất {rd(max(v)) if v else None} ms · vẽ mới {sum(r[2] for r in R)} ô · từ bộ đệm {sum(r[3] for r in R)} ô")

    if 'keo' in MODE:
        R = []
        # (zoom, dx, dy, số bước, ms mỗi bước, ms giữ yên trước khi nhả — 0 là vung tay cho trượt theo đà)
        for z0, dx, dy, st, ms, hold in [(15, -500, -120, 20, 16, 80), (15, 700, 300, 24, 16, 80), (16, -900, 0, 30, 12, 0), (14, 300, -400, 16, 16, 150), (16, 1200, 500, 26, 10, 0), (15, -250, 60, 10, 16, 200)]:
            p.evaluate("(z)=>{window.__QH.map.setView([21.0285,105.8542],z,{animate:false})}", z0); x0, y0 = VP[0] * .5, VP[1] * .5; p.mouse.move(x0, y0); p.wait_for_timeout(IDLE)
            s0 = stats(); p.evaluate("()=>{__T.length=0;__LT.length=0}")
            td = now(); p.mouse.down()
            for k in range(st): p.mouse.move(x0 + dx * (k + 1) / st, y0 + dy * (k + 1) / st); p.wait_for_timeout(ms)
            if hold: p.wait_for_timeout(hold)
            p.mouse.up(); tu = now(); ts = None
            for _ in range(200):
                if p.evaluate("()=>__sharp()&&!window.__QH.snap.el&&__T.some(t=>t[1]==='moveend')"): ts = now(); break
                p.wait_for_timeout(25)
            T = p.evaluate('()=>__T'); LT = p.evaluate('()=>__LT'); s1 = stats()
            me = next((t for t, s in T if s == 'moveend'), None); ds = next((t for t, s in T if s == 'dragstart'), td)
            lt0 = max([d for t, d in LT if ds - 30 <= t < ds + 250] or [0]); ltm = max([d for t, d in LT if ds + 250 <= t < tu] or [0])
            R.append((lt0, ltm, (ts - me) if ts and me else None, s1[0] - s0[0], s1[1] - s0[1]))
            print(f"  z{z0} kéo({dx},{dy}): việc dài nhất lúc bắt đầu {round(lt0)} ms · trong lúc kéo {round(ltm)} ms · đứng yên {rd(me and me - tu)} ms sau nhả · đủ ô nét {rd((ts - me) if ts and me else None)} ms sau khi đứng yên | vẽ mới {s1[0] - s0[0]} · từ bộ đệm {s1[1] - s0[1]}", flush=True)
        v = [r[2] for r in R if r[2] is not None]
        print(f"KÉO: việc dài nhất lúc bắt đầu trung vị {round(med([r[0] for r in R]))} ms, lâu nhất {round(max(r[0] for r in R))} ms · đủ ô nét sau khi đứng yên trung vị {rd(med(v))} ms, lâu nhất {rd(max(v)) if v else None} ms · vẽ mới {sum(r[3] for r in R)} ô · từ bộ đệm {sum(r[4] for r in R)} ô")
    if errs: print('lỗi trang:', errs[:3])
    b.close()
