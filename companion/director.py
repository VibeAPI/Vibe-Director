#!/usr/bin/env python3
"""Single user, loopback-only Vibe storyboard director. Python 3.9+, macOS."""
import argparse
import errno
import fcntl
import sqlite3
import http.client
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit
import studio
from contextlib import closing

ROOT=Path(__file__).resolve().parent
HOME=Path(os.environ.get('VIBE_DIRECTOR_HOME',Path.home()/'Library/Application Support/VibeDirectorCompanion'))
HOST='127.0.0.1'
PUBLIC={'/': ('studio.html','text/html'), '/studio.js': ('studio.js','text/javascript'), '/studio.css': ('studio.css','text/css')}


def initialize():
    with closing(studio.database(HOME)):
        pass


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, status, value, mime='application/json'):
        data = value if isinstance(value, bytes) else json.dumps(value, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', mime+'; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Content-Security-Policy', "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
        self.end_headers()
        self.wfile.write(data)

    def dispatch(self):
        origin = self.server.origin
        if self.headers.get('Host') != origin[7:] or self.headers.get('Origin', origin) != origin:
            return self.send(403, {'error':'仅限本机使用'})
        path = urlsplit(self.path).path
        if self.command == 'GET' and path in PUBLIC:
            name, mime = PUBLIC[path]
            return self.send(200, (ROOT/'web'/name).read_bytes(), mime)
        if self.command != 'POST' or self.headers.get_content_type() != 'application/json':
            return self.send(404, {'error':'无此入口'})
        if path not in ('/agent','/studio-api'):
            return self.send(404, {'error':'无此入口'})
        role = 'agent' if path=='/agent' else 'browser'
        if not secrets.compare_digest(self.headers.get('Authorization','').encode(), ('Bearer '+self.server.info[role]).encode()):
            return self.send(403, {'error':'请从启动器重新打开审片导演台'})
        size = int(self.headers.get('Content-Length','0'))
        if size <= 0 or size > 8*1024*1024:
            raise ValueError('请求大小不符合限制')
        p = json.loads(self.rfile.read(size))
        if not isinstance(p, dict):
            raise ValueError('参数错误')
        action = p.get('action')
        if path == '/agent':
            if action!='storyboard_get':
                raise ValueError('未知审片工具')
            return self.send(200,studio.inspect_shot(HOME,p.get('revision'),p.get('shot')))
        if action=='summary':
            return self.send(200,{'shots':len(studio.SHOTS)})
        value,mime=studio.request(HOME,p)
        return self.send(200,value,mime)

    def do_GET(self):
        self.connection.settimeout(130)
        try:
            self.dispatch()
        except (ValueError, TypeError, RecursionError, OSError) as e:
            msg = str(e) if isinstance(e, ValueError) and not isinstance(e, UnicodeError) else '输入无效或读取失败'
            self.send(400, {'error': msg})
        except Exception:
            self.send(500, {'error':'服务处理失败，请检查数据目录和磁盘空间'})

    do_POST = do_GET


def call(info, data, role='agent'):
    conn = http.client.HTTPConnection(HOST, int(info['port']), timeout=35)
    try:
        conn.request('POST', '/'+role, json.dumps(data,ensure_ascii=False).encode(),
                     {'Content-Type':'application/json','Authorization':'Bearer '+info[role]})
        response = conn.getresponse()
        body = json.loads(response.read())
        if response.status != 200:
            raise ValueError(body['error'])
        return body
    finally:
        conn.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--open', action='store_true')
    ap.add_argument('--port', type=int, default=4878)
    args = ap.parse_args()
    os.umask(0o077)
    HOME.mkdir(mode=0o700, parents=True, exist_ok=True)
    state = HOME/'service.json'
    lock = (HOME/'service.lock').open('a')
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        first = True
    except BlockingIOError:
        first = False
    if first:
        initialize()
        try:
            server = ThreadingHTTPServer((HOST, args.port), Handler)
        except OSError as e:
            if e.errno != errno.EADDRINUSE or args.port != 4878:
                raise
            server = ThreadingHTTPServer((HOST, 0), Handler)
        info = server.info = dict(plugin="vibe-director", port=server.server_port, browser=secrets.token_hex(32), agent=secrets.token_hex(32))
        server.origin = f'http://{HOST}:{info["port"]}'
        tmp = HOME/'service.tmp'
        tmp.write_text(json.dumps(info))
        tmp.replace(state)
    else:
        info = json.loads(state.read_text())
        if info.get('plugin')!='vibe-director':raise ValueError('本机服务身份不匹配')
    url = f'http://{HOST}:{info["port"]}/'
    print(f'Vibe审片导演台  {url}  '+('保持此窗口打开，按 Control+C 停止。' if first else '已复用本机服务。'), flush=True)
    if args.open:
        subprocess.run(['/usr/bin/open',url+'#'+info['browser']],check=False)
    if first:
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            server.server_close()
            state.unlink(missing_ok=True)


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError) as e:
        sys.exit('启动失败：'+str(e))
