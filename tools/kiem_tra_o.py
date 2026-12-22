# Chạy: ENG=webkit N=6 python3 tools/kiem_tra_o.py   (ENG=chromium cho Chrome; cần mật khẩu trong phiên và: playwright install webkit)
# Dùng mỗi khi sửa phần vẽ ô, luồng phụ, bộ nhớ đệm ô. Phải ra "ô sai hình 0 lần".
# Mỗi ô bản đồ phải luôn ra đúng một hình: vẽ nhiều lần, nhiều vùng, so "vân tay" từng ô. Ô trắng hoặc hiện nhầm hình ô khác là lộ ngay.
import sys, os, json, base64, collections
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'lib'))
import browser
from common import master, keyjson
from playwright.sync_api import sync_playwright
ENG=os.environ.get('ENG','webkit'); DEV={'webkit':'iPhone 15','chromium':'Pixel 7'}[ENG]
JS='''()=>{const out={};const l=window.__QH.layers.find(l=>l.id==='moi');for(const [k,t] of Object.entries(l.gl._tiles)){if(!t.current||!t.loaded||t.el.tagName!=='CANVAS'||!t.el.width)continue;const q=document.createElement('canvas');q.width=q.height=48;const x=q.getContext('2d');x.drawImage(t.el,0,0,48,48);const a=x.getImageData(0,0,48,48).data;let h=0,nz=0;for(let i=0;i<a.length;i+=4){if(a[i+3]>8){nz++;h=(h*31+(a[i]>>4)*256+(a[i+1]>>4)*16+(a[i+2]>>4))>>>0}}out[k]=nz+':'+h}return out}'''
V=[(21.0285,105.8542,16),(21.06,105.78,16),(20.98,105.52,15),(21.12,105.80,16),(21.03,105.83,17),(21.0285,105.8542,16),(21.03,105.83,14),(21.0,105.7,13),(21.03,105.80,12),(21.05,105.6,11)]
sig=collections.defaultdict(collections.Counter)
with browser.serve() as url, sync_playwright() as pw:
    m=master(); key='try{localStorage.setItem("tcqh:base",\'"none"\');localStorage.setItem(%s,%s)}catch(e){};'%(json.dumps('tcqh:key:'+keyjson()['salt']),json.dumps(json.dumps(base64.b64encode(m.raw).decode())))
    b=getattr(pw,ENG).launch()
    for n in range(int(os.environ.get('N','6'))):
        c=b.new_context(**pw.devices[DEV]); c.add_init_script(key); p=c.new_page(); p.goto(url); p.wait_for_function('()=>window.__QH&&window.__QH.ready'); p.wait_for_timeout(500)
        for la,lo,z in V:
            p.evaluate("(a)=>{window.__QH.map.setView(a.slice(0,2),a[2],{animate:false})}",[la,lo,z])
            for _ in range(40):
                p.wait_for_timeout(200)
                if p.evaluate("()=>window.__QH.qlen()===0&&window.__QH.pending()===0&&Object.values(window.__QH.layers.find(l=>l.id==='moi').gl._tiles).every(t=>t.loaded)"): break
            p.wait_for_timeout(400)
            for k,s in p.evaluate(JS).items(): sig[k][s]+=1
        c.close()
    b.close()
bad={k:dict(v) for k,v in sig.items() if len(v)>1}; tot=sum(sum(v.values()) for v in sig.values()); wrong=sum(sum(v.values())-max(v.values()) for v in sig.values())
print(f'{ENG}: {len(sig)} ô khác nhau, {tot} lần vẽ · ô sai hình {wrong} lần, ở {len(bad)} ô · ví dụ {list(bad.items())[:3]}')
