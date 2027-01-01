# Dựng TRANG THỬ giao diện: một tệp HTML chạy độc lập, đúng mã trang đang sửa và đúng danh sách lớp, nhưng hình bản vẽ là các ô GIẢ và khóa tự sinh.
# Dùng để xem, thử bảng lớp, so sánh, chụp ảnh… mà không cần mật khẩu, không đụng dữ liệu thật.
#   python3 tools/trang_thu.py RA.html          rồi mở tệp qua http(s); thêm ?kt vào địa chỉ thì trang tự chạy bài kiểm tra (kiem_tra_bang_lop.js)
#   ?moi&bam=<bộ chọn>|<bộ chọn>… : mở như máy mới rồi bấm lần lượt các nút (để dựng cảnh chụp ảnh)
#   ?kt&cu : trước khi mở, ghi sẵn trạng thái kiểu cũ vào máy (máy người xem đã dùng trang từ trước)
#   ?dt=thuong|vuot|cu|sap1|sap2|mo3|tat : giả lập điện thoại mở lại trang khi đang bật nhiều lớp (kiem_tra_mo_lai.js)
import sys, os, json, base64, gzip, secrets, subprocess, tempfile, shutil
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, 'lib'))
import common, page
from common import Key, ec_priv, b64u

TAM = {'tt': (21.02, 105.78), 'b': (21.25, 105.82), 'd': (21.02, 105.95), 'n': (20.75, 105.90), 'ntn': (20.68, 105.74), 'tn': (20.88, 105.66), 't': (20.99, 105.55), 'tb': (21.17, 105.42), 'sh': (21.13, 105.72)}
JS = r'''
const fs=require('fs'),vm=require('vm');vm.runInThisContext(fs.readFileSync(process.argv[2]+'/geo.js','utf8')+';globalThis.Geo=Geo');vm.runInThisContext(fs.readFileSync(process.argv[2]+'/cadconv.js','utf8')+';globalThis.CadConv=typeof CadConv==="undefined"?globalThis.CadConv:CadConv');
const zlib=require('zlib'),out={};
for(const o of JSON.parse(fs.readFileSync(0,'utf8'))){
  const [E,N]=Geo.fromWGS(Geo.HN,o.lat,o.lng),r=o.r,rg=[E-r,N-r,E+r,N-r,E+r*.8,N+r,E-r*.8,N+r],P=[],L=[{l:0,c:0x333333,t:-1,w:-1.6,z:1,pts:rg.slice()}],T=[[E,N,-13,0,4,0x222222,o.t,2,1,1]];
  if(!o.net) o.col.forEach((c,i)=>{const a=i/o.col.length*2-1,b=a+2/o.col.length;P.push({l:2+i,c:(c|(200<<24))>>>0,p:-1,rings:[[E+r*a*.8,N-r*.9,E+r*b*.8,N-r*.9,E+r*b*.7,N+r*.9,E+r*a*.7,N+r*.9]],area:r*r})});
  const res={layers:[{n:'Ranh',c:0x333333},{n:'Chữ',c:0x222222},...o.col.map((c,i)=>({n:['QHDH_DAT_O','QHDH_DAT_CayxanhCC','QHDH_DAT_CongCong'][i],c}))],pats:[],lts:[],polys:P,lines:L,texts:T};
  const q=CadConv.pack(res,{name:o.t}),c=CadConv.compact(q.header,q.buf),h=Buffer.from(JSON.stringify(c.header)),n=Buffer.alloc(4);n.writeUInt32LE(h.length);
  out[o.id]=zlib.gzipSync(Buffer.concat([n,h,Buffer.from(c.buf)])).toString('base64');
}
process.stdout.write(JSON.stringify(out));'''

def build(out):
    from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
    from cryptography.hazmat.primitives import hashes
    cat = json.load(open(os.path.join(common.REPO, 'data/layers.json'), encoding='utf-8')); seen = {}; shapes = []
    for i, c in enumerate(cat['layers']):
        for k in ('ovr', 'skip', 'zone', 'hide', 'fix', 'leg', 'legk', 'legimg', 'lkey', 'legend', 'only', 'style', 'tstyle', 'gon', 'hid'): c.pop(k, None)
        t = c.get('short') or c['name']
        if c.get('set'):
            z = c.get('cuc') or 'tb'; k = (z, c['id'][:2]); n = seen[k] = seen.get(k, -1) + 1; la, lo = TAM[z]
            shapes.append({'id': c['id'], 'lat': la - .028 * (n // 4) + (.014 if k[1] == 'ht' else 0), 'lng': lo + .034 * (n % 4) - (.012 if k[1] == 'pk' else 0), 'r': 1400, 't': t, 'col': [[0xf4b183, 0x8fce6a, 0xe06666], [0xffd966, 0x6aa84f, 0xc27ba0], [0xd9d2e9, 0xb6d7a8, 0xcccccc]][0 if k[1] == 'pk' else 2 if k[1] == 'ht' else 1]})
        else: shapes.append({'id': c['id'], 'lat': 21.0 + i * .002, 'lng': 105.7, 'r': 38000 - i * 900, 't': t, 'col': [0xfff2cc, 0xd9ead3, 0xfce5cd], 'net': c['id'] != 'moi'})
    d = tempfile.mkdtemp(prefix='trangthu_'); js = os.path.join(d, 'hinh.js'); open(js, 'w').write(JS)
    bins = json.loads(subprocess.run(['node', js, HERE + '/src'], input=json.dumps(shapes), capture_output=True, text=True, check=True).stdout)
    page.build(d + '/trang.html'); html = open(d + '/trang.html', encoding='utf-8').read()   # dựng ở thư mục tạm: không đụng mã bản trang trong data/layers.json
    os.makedirs(d + '/data'); salt = secrets.token_bytes(16)
    raw = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=1000).derive(secrets.token_bytes(16)); m = Key(raw); n = ec_priv(raw).public_key().public_numbers()
    kj = {'salt': base64.b64encode(salt).decode(), 'iter': 1000, 'check': base64.b64encode(m.enc(b'tracuu-qh-ok')).decode(), 'pub': {'x': b64u(n.x.to_bytes(32, 'big')), 'y': b64u(n.y.to_bytes(32, 'big'))}}
    json.dump(kj, open(d + '/data/key.json', 'w')); F = {}; old = common.REPO; common.REPO = d
    def put(rel, b, k): F[rel] = base64.b64encode(k.enc(b)).decode()
    try:
        for c in cat['layers']:
            k = Key(); c['key'] = common.wrap(k)
            if c['kind'] == 'xyz': put(c['dir'] + '/pyr.bin', json.dumps({'z0': c['z0'], 'z1': c['z1'], 'g': 4, 'tiles': {str(c['z0']): []}}).encode(), k)
            else: put(c['dir'] + '.bin', base64.b64decode(bins[c['id']]), k)
        k = Key(); ds = {'ngay': 'số giả', 'ghi': 'Trang thử: số giả.', 'cuc': {z: {'ht': [1000, 400, 600, 2025], 'qh': [[2045, 2000, 900, 1100]], 'ds': [{'id': c['id'], 'ten': c['short'], 'loai': 'pk' if c['id'].startswith('pk') else 'xa', 'ht': [100, None, None, 2025]} for c in cat['layers'] if c.get('cuc') == z]} for z in TAM}}
        put('data/danso.bin', json.dumps(ds).encode(), k); cat['danso'] = {'f': 'data/danso.bin', 'key': common.wrap(k), 'ngay': 'số giả'}
    finally: common.REPO = old; shutil.rmtree(d)
    cat.pop('page', None); txt = {'data/layers.json': json.dumps(cat, ensure_ascii=False), 'data/key.json': json.dumps(kj)}
    nap = '''<script>(()=>{const F=%s,T=%s,K=%s,q=new URLSearchParams(location.search);
      if(q.has('moi')||q.has('kt')||q.has('dt'))for(const k of Object.keys(localStorage))if(k.startsWith('tcqh:'))localStorage.removeItem(k);
      localStorage.setItem('tcqh:key:'+%s,JSON.stringify(K));if(q.has('b'))localStorage.setItem('tcqh:base',JSON.stringify(q.get('b')));
      if(q.has('cu')){const s=(k,v)=>localStorage.setItem('tcqh:'+k,JSON.stringify(v));s('gfold',['Quy hoạch theo cực','Ranh giới, phân vùng']);s('order',{g:['Quy hoạch tổng thể','Quy hoạch theo cực','Nhóm đã bỏ'],u:['moi','S:qhc.xa','S:qhpk_xyk','lop_da_go','cuc9']});s('set:qhc.xa',{trien:false,last:['xa_ba_vi']});s('act','lop_da_go');for(const i of ['xa_ba_vi','pk_c1','cuc9'])s('lay:'+i,{visible:true,opacity:.6});}
      const dt=q.get('dt');if(dt){const l=(k,v)=>localStorage.setItem('tcqh:'+k,v),c=(k,v)=>sessionStorage.setItem('tcqh:'+k,v),N=Date.now();sessionStorage.removeItem('tcqh:open');sessionStorage.removeItem('tcqh:beat');
        for(const m of JSON.parse(T['data/layers.json']).layers)if(m.id.startsWith('xa_'))l('lay:'+m.id,'{"visible":true}');
        if(dt==='thuong')c('open','0');if(dt==='vuot'){c('open','1');c('beat',N-4e4)}if(dt==='cu')l('hb',N-4e4);if(/sap|tat/.test(dt)){c('open','1');c('beat',N-2e3)}if(dt==='sap2')l('crash',JSON.stringify([N-6e4]));if(dt==='mo3')l('boot','3');
        const mm=window.matchMedia.bind(window);window.matchMedia=x=>/pointer: ?coarse/.test(x)?{matches:true,addEventListener(){},addListener(){}}:mm(x)}
      const f0=window.fetch;window.fetch=(u,o)=>{const p=String(u&&u.url||u).split('?')[0].replace(/^.*?(?=data\\/)/,'');if(T[p])return Promise.resolve(new Response(T[p]));
        if(F[p]){const b=atob(F[p]),a=new Uint8Array(b.length);for(let i=0;i<b.length;i++)a[i]=b.charCodeAt(i);return Promise.resolve(new Response(a))}
        return p.startsWith('data/')?Promise.resolve(new Response('',{status:404})):f0?f0(u,o):Promise.reject(new TypeError('offline'))};
      window.__LOI=[];addEventListener('error',e=>__LOI.push(String(e.message)));addEventListener('unhandledrejection',e=>__LOI.push('promise: '+(e.reason&&e.reason.stack||e.reason)));const ce=console.error;console.error=(...a)=>{__LOI.push(a.map(x=>x&&x.stack||x).join(' '));ce(...a)};
    })();</script>''' % tuple(json.dumps(x, ensure_ascii=False).replace('</', '<\\/') for x in (F, txt, base64.b64encode(raw).decode(), kj['salt']))
    bam = '''<script>(()=>{const b=new URLSearchParams(location.search).get('bam');if(!b)return;const t=setInterval(()=>{if(!(window.__QH&&__QH.ready))return;clearInterval(t);
      const L=b.split('|');const go=()=>{const s=L.shift();if(!s){document.title='SẴN SÀNG';return}const e=document.querySelector(s);if(e)e.click();setTimeout(go,120)};go()},100)})()</script>'''
    bai = '<script>if(/[?&]kt(&|=|$)/.test(location.search)){\n' + open(HERE + '/kiem_tra_bang_lop.js', encoding='utf-8').read() + '\n}</script>'
    bai += '<script>if(/[?&]dt=/.test(location.search)){\n' + open(HERE + '/kiem_tra_mo_lai.js', encoding='utf-8').read() + '\n}</script>'
    a = '<meta charset="utf-8">'; assert a in html; html = html.replace(a, a + '\n<meta name="robots" content="noindex">\n' + nap, 1)
    i = html.rindex('</body>'); html = html[:i] + bam + bai + html[i:]
    html = html.replace('<title>Tra cứu quy hoạch</title>', '<title>Trang thử giao diện (hình giả)</title>')
    html = html.replace('tcqh', 'tcqhthu').replace("'tracuu-quyhoach'", "'tracuu-quyhoach-thu'").replace('qh-data-1', 'qh-thu-1')   # cùng tên miền với trang thật: dùng chỗ lưu riêng, không đụng khóa và trạng thái của trang thật
    open(out, 'w', encoding='utf-8').write(html); return len(html)

if __name__ == '__main__': print('Đã dựng', sys.argv[1], build(os.path.abspath(sys.argv[1])) // 1000, 'KB')
