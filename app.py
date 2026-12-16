import os
import sys
import json
import re
import time
import uuid
import hashlib
import ctypes
import socket
import ssl
import threading
import mimetypes
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

if os.name != 'nt':
    _typelib_dirs = [d for d in ('/usr/lib/girepository-1.0', '/usr/lib64/girepository-1.0') if os.path.isdir(d)]
    if _typelib_dirs:
        _cur_tl = os.environ.get('GI_TYPELIB_PATH', '')
        os.environ['GI_TYPELIB_PATH'] = ':'.join(_typelib_dirs) + (':' + _cur_tl if _cur_tl else '')

import webview

BASE = getattr(sys, '_MEIPASS', os.path.dirname(os.path.abspath(__file__)))
if os.name == 'nt':
    DATA = os.path.join(os.environ.get('LOCALAPPDATA', os.path.expanduser('~')), 'OnxOStudio')
else:
    DATA = os.path.join(os.environ.get('XDG_DATA_HOME', os.path.expanduser('~/.local/share')), 'OnxOStudio')
SERVER = os.environ.get('ONXO_SERVER', 'https://onxo.cooperccertyuiop.workers.dev')
TOKEN_PATH = os.path.join(DATA, 'session.bin')

ERROR_MESSAGES = {
    'login': 'ชื่อบัญชีหรือรหัสผ่านไม่ถูกต้อง',
    'weak': 'รหัสผ่านต้องยาว 10-128 ตัวอักษร',
    'taken': 'มีบัญชีนี้แล้ว',
    'email': 'ชื่อบัญชีต้องยาว 3-32 ตัว และไม่มีเว้นวรรค',
    'locked': 'ลองผิดหลายครั้ง ถูกล็อกชั่วคราว',
    'slow': 'ส่งคำขอถี่เกินไป รอสักครู่',
    'auth': 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่',
    'conflict': 'โปรเจกต์ถูกแก้จากที่อื่น ใช้ "บันทึกเป็น" เพื่อไม่ให้ทับกัน',
    'full': 'โปรเจกต์ครบ 50 แล้ว',
    'missing': 'ไม่พบโปรเจกต์',
}
OLD_SERVER_MSG = 'เซิร์ฟเวอร์ยังไม่ได้อัปเดต worker.js (ดูวิธี deploy)'

os.makedirs(DATA, exist_ok=True)

_PARSED_SERVER = urlparse(SERVER)
_BASE_PATH = _PARSED_SERVER.path.rstrip('/')
_SSL_CTX = ssl.create_default_context()
_HTTP_LOCK = threading.Lock()
_HTTP_CONN = None


def dpapi_crypt(data, decrypt=False):
    """เข้ารหัส/ถอดรหัส token ด้วย Windows DPAPI (บน Linux ใช้ไฟล์สิทธิ์ 0600)"""
    if os.name != 'nt':
        return data

    class DataBlob(ctypes.Structure):
        _fields_ = [
            ('cbData', ctypes.c_ulong),
            ('pbData', ctypes.POINTER(ctypes.c_char)),
        ]

    buf = ctypes.create_string_buffer(data, len(data))
    src = DataBlob(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))
    out = DataBlob()
    fn = ctypes.windll.crypt32.CryptUnprotectData if decrypt else ctypes.windll.crypt32.CryptProtectData

    if not fn(ctypes.byref(src), None, None, None, None, 0, ctypes.byref(out)):
        return None

    result = ctypes.string_at(out.pbData, out.cbData)
    ctypes.windll.kernel32.LocalFree(out.pbData)
    return result


def write_json(path, obj):
    tmp_path = path + '.tmp'
    with open(tmp_path, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False)
    os.replace(tmp_path, path)


def read_json(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def forget_token():
    if os.path.exists(TOKEN_PATH):
        os.remove(TOKEN_PATH)


def create_ipv4_first_socket(host, port, timeout):
    """เชื่อมต่อแบบ IPv4 ก่อน เพื่อเลี่ยงอาการค้างบนเน็ตที่ IPv6 ตอบช้าหรือใช้งานไม่ได้"""
    last_err = None
    for family in (socket.AF_INET, socket.AF_UNSPEC):
        try:
            infos = socket.getaddrinfo(host, port, family, socket.SOCK_STREAM)
        except socket.gaierror as err:
            last_err = err
            continue
        for af, socktype, proto, _, addr in infos:
            sock = None
            try:
                sock = socket.socket(af, socktype, proto)
                sock.settimeout(timeout)
                sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
                sock.connect(addr)
                return sock
            except OSError as err:
                last_err = err
                if sock:
                    sock.close()
    if last_err:
        raise last_err
    raise OSError('Cannot resolve host')


class KeepAliveHTTPS(http.client.HTTPSConnection):
    def connect(self):
        raw_sock = create_ipv4_first_socket(self.host, self.port, self.timeout)
        self.sock = self._context.wrap_socket(raw_sock, server_hostname=self.host)


class KeepAliveHTTP(http.client.HTTPConnection):
    def connect(self):
        self.sock = create_ipv4_first_socket(self.host, self.port, self.timeout)


def _get_connection():
    global _HTTP_CONN
    if _HTTP_CONN is not None:
        return _HTTP_CONN

    scheme = _PARSED_SERVER.scheme
    host = _PARSED_SERVER.hostname
    if scheme == 'https':
        port = _PARSED_SERVER.port or 443
        _HTTP_CONN = KeepAliveHTTPS(host, port, timeout=10, context=_SSL_CTX)
    elif scheme == 'http' and host == '127.0.0.1':
        port = _PARSED_SERVER.port or 80
        _HTTP_CONN = KeepAliveHTTP(host, port, timeout=10)
    else:
        raise Exception('ต้องใช้ HTTPS')
    return _HTTP_CONN


def _reset_connection():
    global _HTTP_CONN
    if _HTTP_CONN is not None:
        try:
            _HTTP_CONN.close()
        except Exception:
            pass
        _HTTP_CONN = None


class Api:
    def __init__(self):
        self._sid = None
        self._user = None
        self._ver = {}

    def _call(self, route, **body):
        started = time.time()
        payload = json.dumps(body).encode('utf-8')
        path = f'{_BASE_PATH}/api/{route}'
        headers = {
            'Content-Type': 'application/json',
            'User-Agent': 'OnxOStudio/1.0',
            'Connection': 'keep-alive',
        }
        if self._sid:
            headers['Cookie'] = 'sid=' + self._sid

        with _HTTP_LOCK:
            for attempt in range(2):
                try:
                    conn = _get_connection()
                    conn.request('POST', path, body=payload, headers=headers)
                    resp = conn.getresponse()
                    raw_body = resp.read()
                    status = resp.status
                    set_cookie = resp.getheader('Set-Cookie') or ''
                    break
                except (
                    http.client.RemoteDisconnected,
                    http.client.CannotSendRequest,
                    ConnectionResetError,
                    BrokenPipeError,
                ):
                    _reset_connection()
                    if attempt == 1:
                        raise Exception('เชื่อมต่อเซิร์ฟเวอร์ OnxO ไม่ได้ ตรวจอินเทอร์เน็ต')
                except (OSError, TimeoutError, ssl.SSLError):
                    _reset_connection()
                    raise Exception('เชื่อมต่อเซิร์ฟเวอร์ OnxO ไม่ได้ ตรวจอินเทอร์เน็ต')

        print(f'[OnxO] {route} -> {status} ({time.time() - started:.2f}s)')

        if set_cookie:
            match = re.search(r'sid=([0-9a-f]+)', set_cookie)
            if match:
                self._sid = match.group(1)

        try:
            data = json.loads(raw_body.decode('utf-8')) if raw_body else {}
        except ValueError:
            data = {}

        if status >= 400:
            code = data.get('error')
            if code == 'auth':
                self._sid = None
                forget_token()
            if status == 404 and code == 'error':
                raise Exception(OLD_SERVER_MSG)
            raise Exception(ERROR_MESSAGES.get(code, f'เซิร์ฟเวอร์ตอบผิดพลาด ({status})'))

        return data

    def _project_file(self, pid, ext):
        if not re.fullmatch(r'[0-9a-f]{32}', pid):
            raise ValueError('bad id')
        user_hash = hashlib.sha256(self._user.encode('utf-8')).hexdigest()[:24]
        user_dir = os.path.join(DATA, 'users', user_hash)
        os.makedirs(user_dir, exist_ok=True)
        return os.path.join(user_dir, pid + ext)

    def _format_user(self, view_data):
        self._user = view_data['account']
        return {
            'account': view_data['account'],
            'colors': view_data.get('colors') or {},
        }

    def start(self):
        if not self._sid and os.path.exists(TOKEN_PATH):
            with open(TOKEN_PATH, 'rb') as f:
                raw = dpapi_crypt(f.read(), decrypt=True)
            self._sid = raw.decode('utf-8') if raw else None
        return self._format_user(self._call('me')) if self._sid else None

    def auth(self, kind, account, password, remember):
        self._sid = None
        forget_token()

        if kind == 'signup':
            self._call('signup', account=account, password=password)

        user_view = self._call('login', account=account, password=password, studio=True)
        if not user_view.get('studio'):
            self._sid = None
            raise Exception(OLD_SERVER_MSG)

        if remember and self._sid:
            blob = dpapi_crypt(self._sid.encode('utf-8'))
            if blob:
                with open(TOKEN_PATH, 'wb') as f:
                    f.write(blob)
                if os.name != 'nt':
                    try:
                        os.chmod(TOKEN_PATH, 0o600)
                    except OSError:
                        pass

        return self._format_user(user_view)

    def check(self):
        self._call('me', passive=True)

    def logout(self):
        try:
            self._call('logout')
        finally:
            self._sid = None
            self._user = None
            forget_token()

    def list(self):
        return self._call('studio/list')['items']

    def friends(self):
        return self._call('friends/list').get('friends', [])

    def ws_ticket(self, pid):
        return self._call('studio/ws-ticket', id=pid)

    def load(self, pid):
        doc = self._call('studio/load', id=pid)
        self._ver[pid] = doc['ver']
        recover_path = self._project_file(pid, '.recover')
        if os.path.exists(recover_path):
            doc['data'] = read_json(recover_path)
            doc['recovered'] = True
        return doc

    def save(self, pid, name, data, thumb, template):
        pid = pid or uuid.uuid4().hex
        doc = json.loads(data)
        recover_path = self._project_file(pid, '.recover')
        backup_path = self._project_file(pid, '.backup.json')

        write_json(recover_path, doc)
        res = self._call(
            'studio/save',
            id=pid,
            name=name,
            data=doc,
            thumb=thumb,
            template=template,
            ver=self._ver.get(pid),
        )
        self._ver[pid] = res['ver']
        write_json(backup_path, {'name': name, 'template': template, 'data': doc})

        if os.path.exists(recover_path):
            os.remove(recover_path)
        return pid

    def publish(self, pid, name, data, thumb, template):
        pid = pid or uuid.uuid4().hex
        doc = json.loads(data)
        self._call(
            'studio/publish',
            id=pid,
            name=name,
            data=doc,
            thumb=thumb,
            template=template,
        )
        return pid

    def auto(self, pid, data):
        write_json(self._project_file(pid, '.recover'), json.loads(data))

    def rename(self, pid, name):
        doc = self._call('studio/load', id=pid)
        res = self._call(
            'studio/save',
            id=pid,
            name=name,
            data=doc['data'],
            thumb=doc['thumb'],
            template=doc['template'],
            ver=doc['ver'],
        )
        self._ver[pid] = res['ver']

    def duplicate(self, pid):
        doc = self.load(pid)
        self.save(None, doc['name'] + ' (สำเนา)', json.dumps(doc['data']), doc['thumb'], doc['template'])

    def delete(self, pid):
        self._call('studio/delete', id=pid)
        self._ver.pop(pid, None)
        recover_path = self._project_file(pid, '.recover')
        if os.path.exists(recover_path):
            os.remove(recover_path)

    def skin(self, colors, avatar_config=None):
        payload = {'colors': colors}
        if isinstance(avatar_config, dict):
            payload['avatarConfig'] = avatar_config
        self._call('save', **payload)

    def _settings_path(self):
        user_hash = hashlib.sha256(self._user.encode('utf-8')).hexdigest()[:24]
        user_dir = os.path.join(DATA, 'users', user_hash)
        os.makedirs(user_dir, exist_ok=True)
        return os.path.join(user_dir, 'settings.json')

    def settings_get(self):
        if not self._user:
            return None
        path = self._settings_path()
        try:
            return read_json(path) if os.path.exists(path) else None
        except (OSError, ValueError):
            return None

    def settings_set(self, data):
        if not self._user or not isinstance(data, dict):
            return False
        clean = {
            k: v for k, v in data.items()
            if isinstance(k, str) and len(k) < 40 and isinstance(v, (int, float, str, bool))
        }
        write_json(self._settings_path(), clean)
        return True

    def import_old(self):
        old_dir = os.path.join(DATA, 'projects')
        if not os.path.isdir(old_dir):
            return 0

        imported_count = 0
        for filename in os.listdir(old_dir):
            if not filename.endswith('.json'):
                continue
            full_path = os.path.join(old_dir, filename)
            doc = read_json(full_path)
            self.save(
                None,
                doc['name'],
                json.dumps(doc['data']),
                doc.get('thumb', ''),
                doc.get('template', 'baseplate'),
            )
            os.replace(full_path, full_path + '.imported')
            imported_count += 1
        return imported_count


ALLOWED_API_METHODS = {
    'start', 'auth', 'check', 'logout', 'list', 'friends', 'ws_ticket', 'load',
    'save', 'publish', 'auto', 'rename', 'duplicate', 'delete', 'skin', 'import_old',
    'settings_get', 'settings_set',
}
MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
}


def start_local_server(api_instance):
    base_real = os.path.realpath(BASE)

    class StudioHandler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            pass

        def _send_json(self, status, payload):
            raw = json.dumps(payload, ensure_ascii=False).encode('utf-8')
            self.send_response(status)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self):
            req_path = urlparse(self.path).path.lstrip('/') or 'index.html'
            target = os.path.realpath(os.path.join(base_real, req_path))
            if not target.startswith(base_real + os.sep) or not os.path.isfile(target):
                self.send_error(404)
                return

            ext = os.path.splitext(target)[1].lower()
            ctype = MIME_TYPES.get(ext) or mimetypes.guess_type(target)[0] or 'application/octet-stream'
            with open(target, 'rb') as f:
                body = f.read()

            self.send_response(200)
            self.send_header('Content-Type', ctype)
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self):
            req_path = urlparse(self.path).path
            if not req_path.startswith('/local-api/'):
                self.send_error(404)
                return

            method = req_path[len('/local-api/'):]
            if method not in ALLOWED_API_METHODS:
                self._send_json(404, {'error': 'ไม่พบคำสั่งที่เรียก'})
                return

            try:
                length = int(self.headers.get('Content-Length', '0'))
                raw = self.rfile.read(length) if length > 0 else b'[]'
                args = json.loads(raw.decode('utf-8'))
                if not isinstance(args, list):
                    args = []
                result = getattr(api_instance, method)(*args)
                self._send_json(200, {'result': result})
            except Exception as err:
                self._send_json(400, {'error': str(err)})

    server = ThreadingHTTPServer(('127.0.0.1', 0), StudioHandler)
    server.daemon_threads = True
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server


def _get_primary_window_rect(default_w=1280, default_h=800):
    if os.name != 'nt':
        return None
    try:
        user32 = ctypes.windll.user32
        try:
            user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
        except Exception:
            try:
                user32.SetProcessDPIAware()
            except Exception:
                pass
        class RECT(ctypes.Structure):
            _fields_ = [('left', ctypes.c_long), ('top', ctypes.c_long), ('right', ctypes.c_long), ('bottom', ctypes.c_long)]
        rc = RECT()
        if user32.SystemParametersInfoW(0x0030, 0, ctypes.byref(rc), 0):
            aw = max(900, rc.right - rc.left)
            ah = max(600, rc.bottom - rc.top)
            w = min(default_w, aw)
            h = min(default_h, ah)
            x = rc.left + max(0, (aw - w) // 2)
            y = rc.top + max(0, (ah - h) // 2)
            return x, y, w, h
    except Exception:
        pass
    return None


if __name__ == '__main__':
    api_instance = Api()
    local_server = start_local_server(api_instance)
    local_url = f'http://127.0.0.1:{local_server.server_port}/index.html'
    rect = _get_primary_window_rect(1280, 800)
    win_kwargs = {'width': 1280, 'height': 800, 'min_size': (900, 600), 'maximized': True}
    if rect:
        wx, wy, ww, wh = rect
        win_kwargs.update({'x': wx, 'y': wy, 'width': ww, 'height': wh})
    webview.create_window('OnxO Studio', local_url, **win_kwargs)
    webview.start(private_mode=False, storage_path=DATA)
    local_server.shutdown()