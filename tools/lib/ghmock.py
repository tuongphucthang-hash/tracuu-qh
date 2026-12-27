# Máy chủ GitHub giả lập cho bài thử mục Quản lý lớp gốc: các lệnh API ghi vào MỘT KHO GIT THẬT trên máy (cùng luật như GitHub:
# blob / tree / commit / ref không đẩy đè), rồi "dựng trang" = cập nhật thư mục làm việc của kho (máy chủ tĩnh phục vụ thư mục đó).
# Chạy: python3 ghmock.py <thư mục kho> <cổng API> <cổng trang>
import sys, os, json, base64, subprocess, threading, time, re, tempfile, urllib.parse
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler, SimpleHTTPRequestHandler
import functools
REPO, PA, PS = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
LOCK = threading.RLock()
CTL = {'delay': 0.0, 'fail': None, 'log': []}
ENV = dict(os.environ, GIT_AUTHOR_NAME='Thang (thu)', GIT_AUTHOR_EMAIL='thang@example.invalid', GIT_COMMITTER_NAME='Thang (thu)', GIT_COMMITTER_EMAIL='thang@example.invalid')

def git(*a, inp=None, env=None, ok=(0,)):
    r = subprocess.run(['git', '-C', REPO] + list(a), input=inp, capture_output=True, env=env or ENV)
    if r.returncode not in ok: raise RuntimeError('git ' + ' '.join(a[:3]) + ': ' + r.stderr.decode()[:300])
    return r.stdout

def exists(sha, typ=None):
    if not re.fullmatch(r'[0-9a-f]{40}', sha or ''): return False
    r = subprocess.run(['git', '-C', REPO, 'cat-file', '-t', sha], capture_output=True)
    return r.returncode == 0 and (typ is None or r.stdout.decode().strip() == typ)

def ls_tree(sha, rec):
    out = git('ls-tree', '-z', '-l', *(['-r', '-t'] if rec else []), sha).decode('utf-8', 'surrogateescape')
    T = []
    for ln in out.split('\0'):
        if not ln: continue
        meta, path = ln.split('\t', 1); mode, typ, s, size = meta.split()
        e = {'path': path, 'mode': mode, 'type': typ, 'sha': s}
        if typ == 'blob': e['size'] = int(size)
        T.append(e)
    return T

def commit_json(sha):
    raw = git('cat-file', '-p', sha).decode('utf-8', 'replace'); head, _, msg = raw.partition('\n\n')
    tree = re.search(r'^tree (\w+)', head, re.M).group(1); par = re.findall(r'^parent (\w+)', head, re.M)
    m = re.search(r'^committer .*? (\d+) [+-]\d+$', head, re.M); d = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(int(m.group(1)))) if m else None
    return {'sha': sha, 'tree': {'sha': tree}, 'parents': [{'sha': p} for p in par], 'message': msg, 'committer': {'date': d, 'name': 'Thang (thu)'}, 'author': {'date': d}}

def deploy():   # "GitHub Pages dựng lại trang": đưa thư mục làm việc về đúng lần ghi mới nhất
    def run():
        time.sleep(CTL['delay'])
        with LOCK: git('reset', '--hard', '-q', 'refs/heads/main')
    threading.Thread(target=run, daemon=True).start()

class API(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def log_message(self, *a): pass
    def send(self, code, obj=None, raw=None):
        b = raw if raw is not None else (json.dumps(obj).encode() if obj is not None else b'')
        self.send_response(code)
        self.send_header('Access-Control-Allow-Origin', '*'); self.send_header('Access-Control-Expose-Headers', 'x-ratelimit-remaining')
        self.send_header('x-ratelimit-remaining', '0' if CTL.get('limited') else '4990')
        self.send_header('Cache-Control', 'private, max-age=60, s-maxage=60')   # như GitHub thật: trang phải tự né bộ nhớ đệm
        self.send_header('Content-Type', 'application/octet-stream' if raw is not None else 'application/json; charset=utf-8'); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)
        CTL['log'].append([self.command, self.path.split('?')[0], code, (self.headers.get('Authorization') or '')[-6:]])
    def do_OPTIONS(self):
        self.send_response(204); self.send_header('Access-Control-Allow-Origin', '*'); self.send_header('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE')
        self.send_header('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept'); self.send_header('Access-Control-Max-Age', '600'); self.send_header('Content-Length', '0'); self.end_headers()
    def body(self): return self._body
    def auth(self, write):
        t = (self.headers.get('Authorization') or '').replace('Bearer ', '')
        if t and t not in ('good-token', 'ro-token'): self.send(401, {'message': 'Bad credentials'}); return False
        if write and t != 'good-token':
            if t == 'ro-token': self.send(403, {'message': 'Resource not accessible by personal access token'})
            else: self.send(401, {'message': 'Requires authentication'})
            return False
        return True
    def route(self):
        u = urllib.parse.urlparse(self.path); q = urllib.parse.parse_qs(u.query); p = u.path
        if p == '/__ctl':
            for k, v in q.items():
                if k == 'delay': CTL['delay'] = float(v[0])
                elif k == 'fail': CTL['fail'] = v[0] or None
                elif k == 'limited': CTL['limited'] = v[0] == '1'
                elif k == 'push':   # mô phỏng nơi khác vừa ghi vào kho (vd Claude đẩy bản dựng mới)
                    with LOCK:
                        head = git('rev-parse', 'refs/heads/main').decode().strip(); tree = git('rev-parse', head + '^{tree}').decode().strip()
                        c = git('commit-tree', tree, '-p', head, '-m', v[0]).decode().strip(); git('update-ref', 'refs/heads/main', c); deploy()
                elif k == 'clearlog': CTL['log'] = []
            return self.send(200, {'log': CTL['log'], 'head': git('rev-parse', 'refs/heads/main').decode().strip()})
        m = re.fullmatch(r'/repos/o/r(/.*)?', p)
        if not m: return self.send(404, {'message': 'Not Found'})
        sub = m.group(1) or ''; W = self.command != 'GET'
        if not self.auth(W): return
        f = CTL.get('fail')
        if f and W and f.split(':')[0] in sub: CTL['fail'] = None; return self.send(int(f.split(':')[1]), {'message': 'loi gia lap'})
        with LOCK:
            if self.command == 'GET':
                if sub == '': return self.send(200, {'full_name': 'o/r', 'default_branch': 'main', 'permissions': {'admin': True, 'push': True, 'pull': True}})
                if sub == '/git/ref/heads/main': return self.send(200, {'ref': 'refs/heads/main', 'object': {'type': 'commit', 'sha': git('rev-parse', 'refs/heads/main').decode().strip()}})
                m2 = re.fullmatch(r'/git/commits/(\w+)', sub)
                if m2: return self.send(200, commit_json(m2.group(1))) if exists(m2.group(1), 'commit') else self.send(404, {'message': 'Not Found'})
                m2 = re.fullmatch(r'/git/trees/(\w+)', sub)
                if m2:
                    if not exists(m2.group(1), 'tree'): return self.send(404, {'message': 'Not Found'})
                    return self.send(200, {'sha': m2.group(1), 'tree': ls_tree(m2.group(1), 'recursive' in q), 'truncated': False})
                m2 = re.fullmatch(r'/git/blobs/(\w+)', sub)
                if m2:
                    if not exists(m2.group(1), 'blob'): return self.send(404, {'message': 'Not Found'})
                    b = git('cat-file', 'blob', m2.group(1))
                    if 'raw' in (self.headers.get('Accept') or ''): return self.send(200, raw=b)
                    return self.send(200, {'sha': m2.group(1), 'encoding': 'base64', 'content': base64.b64encode(b).decode(), 'size': len(b)})
                if sub == '/commits':
                    n = int(q.get('per_page', ['30'])[0]); L = git('log', '-n', str(n), '--format=%H', 'refs/heads/main').decode().split()
                    return self.send(200, [{'sha': s, 'commit': {'message': commit_json(s)['message'], 'committer': commit_json(s)['committer']}} for s in L])
                return self.send(404, {'message': 'Not Found'})
            B = self.body()
            if self.command == 'POST' and sub == '/git/blobs':
                data = base64.b64decode(B['content']) if B.get('encoding') == 'base64' else B['content'].encode()
                if len(data) > 100e6: return self.send(422, {'message': 'too large'})
                sha = git('hash-object', '-w', '--stdin', inp=data).decode().strip(); return self.send(201, {'sha': sha, 'url': ''})
            if self.command == 'POST' and sub == '/git/trees':
                with tempfile.TemporaryDirectory() as td:
                    env = dict(ENV, GIT_INDEX_FILE=td + '/index')
                    if B.get('base_tree'):
                        if not exists(B['base_tree'], 'tree'): return self.send(422, {'message': 'base_tree is not a valid tree oid'})
                        git('read-tree', B['base_tree'], env=env)
                    else: git('read-tree', '--empty', env=env)
                    if not B.get('tree'): return self.send(422, {'message': 'Invalid tree info'})
                    for e in B['tree']:
                        path, mode, typ = e['path'], e.get('mode'), e.get('type')
                        if path.startswith('/') or '..' in path.split('/'): return self.send(422, {'message': 'tree.path contains a malformed path component'})
                        if typ == 'tree' or mode == '040000':
                            git('rm', '-r', '--cached', '--ignore-unmatch', '-q', '--', path, env=env)
                            if e.get('sha') is not None:
                                if not exists(e['sha'], 'tree'): return self.send(422, {'message': 'tree.sha ' + str(e['sha']) + ' is not a valid tree'})
                                git('read-tree', '--prefix=' + path + '/', e['sha'], env=env)
                        else:
                            sha = e.get('sha')
                            if 'content' in e: sha = git('hash-object', '-w', '--stdin', inp=e['content'].encode()).decode().strip()
                            if sha is None:
                                if not git('ls-files', '--', path, env=env).strip(): return self.send(422, {'message': 'GitRPC::BadObjectState'})   # GitHub báo lỗi khi xóa tệp không có
                                git('update-index', '--force-remove', '--', path, env=env)
                            else:
                                if not exists(sha, 'blob'): return self.send(422, {'message': 'tree.sha ' + str(sha) + ' is not a valid blob'})
                                git('rm', '-r', '--cached', '--ignore-unmatch', '-q', '--', path, env=env)
                                git('update-index', '--add', '--cacheinfo', f'{mode},{sha},{path}', env=env)
                    sha = git('write-tree', env=env).decode().strip()
                return self.send(201, {'sha': sha, 'tree': []})
            if self.command == 'POST' and sub == '/git/commits':
                if not exists(B.get('tree'), 'tree'): return self.send(422, {'message': 'Tree SHA does not exist'})
                for p_ in B.get('parents', []):
                    if not exists(p_, 'commit'): return self.send(422, {'message': 'Parent SHA does not exist or is not a commit object'})
                a = ['commit-tree', B['tree']]
                for p_ in B.get('parents', []): a += ['-p', p_]
                sha = git(*a, inp=B['message'].encode()).decode().strip(); return self.send(201, commit_json(sha))
            if self.command == 'PATCH' and sub == '/git/refs/heads/main':
                new = B.get('sha'); old = git('rev-parse', 'refs/heads/main').decode().strip()
                if not exists(new, 'commit'): return self.send(422, {'message': 'Object does not exist'})
                ff = subprocess.run(['git', '-C', REPO, 'merge-base', '--is-ancestor', old, new]).returncode == 0
                if B.get('force'): CTL['log'].append(['FORCE', sub, 0, ''])
                if not ff and not B.get('force'): return self.send(422, {'message': 'Update is not a fast forward'})
                git('update-ref', 'refs/heads/main', new); deploy()
                return self.send(200, {'ref': 'refs/heads/main', 'object': {'sha': new, 'type': 'commit'}})
            return self.send(404, {'message': 'Not Found'})
    def do_GET(self):
        try:
            n = int(self.headers.get('Content-Length') or 0); raw = self.rfile.read(n) if n else b''   # đọc hết thân yêu cầu trước khi trả lời (kết nối giữ lại dùng tiếp)
            self._body = json.loads(raw) if raw else {}
            self.route()
        except Exception as e: self.send(500, {'message': 'mock: ' + str(e)[:300]})
    do_POST = do_PATCH = do_GET

class Site(SimpleHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def log_message(self, *a): pass
    def end_headers(self):
        self.send_header('Cache-Control', 'max-age=600'); super().end_headers()   # như GitHub Pages
    def do_GET(self):
        with LOCK: pass   # không trả tệp giữa lúc đang "dựng trang"
        return super().do_GET()

if __name__ == '__main__':
    ThreadingHTTPServer.daemon_threads = True
    a = ThreadingHTTPServer(('127.0.0.1', PA), API); s = ThreadingHTTPServer(('127.0.0.1', PS), functools.partial(Site, directory=REPO))
    threading.Thread(target=s.serve_forever, daemon=True).start()
    print('san sang', flush=True); a.serve_forever()
