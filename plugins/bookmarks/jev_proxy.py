#!/usr/bin/env python3
"""Local CORS relay for Bookmarks -> TypeSafe Jev API (api.typesafe.ai blocks browser CORS origins).

    python3 plugins/bookmarks/jev_proxy.py [--port 13109]

Optional: set TYPESAFE_API_KEY in the environment so the key stays out of the browser,
or send it in the Authorization header from the Bookmarks plugin dialog.
"""
import argparse, os, urllib.error, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

UPSTREAM = 'https://api.typesafe.ai/v1/systemone'


class Handler(BaseHTTPRequestHandler):
    def _cors(self):
        origin = self.headers.get('Origin') or '*'
        self.send_header('Access-Control-Allow-Origin', origin)
        self.send_header('Vary', 'Origin')
        self.send_header('Access-Control-Allow-Methods', 'POST, OPTIONS, GET')
        self.send_header('Access-Control-Allow-Headers', 'Authorization, Content-Type')
        self.send_header('Access-Control-Allow-Private-Network', 'true')
        self.send_header('Access-Control-Max-Age', '7200')

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        self.send_response(200)
        self._cors()
        self.send_header('Content-Type', 'application/json')
        self.end_headers()
        self.wfile.write(b'{"ok":true,"service":"bookmarks-jev-proxy"}')

    def do_POST(self):
        length = int(self.headers.get('Content-Length', '0') or 0)
        body = self.rfile.read(length)
        auth = self.headers.get('Authorization')
        if not auth and os.environ.get('TYPESAFE_API_KEY'):
            auth = 'Bearer ' + os.environ['TYPESAFE_API_KEY'].strip()
        if not auth:
            self.send_response(401)
            self._cors()
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(b'{"detail":"Missing Authorization header or TYPESAFE_API_KEY"}')
            return
        req = urllib.request.Request(
            UPSTREAM,
            data=body,
            headers={
                'Authorization': auth,
                'Content-Type': 'application/json',
                'Accept': 'application/json',
                'User-Agent': 'thymer-bookmarks-jev-proxy/1.0',
            },
            method='POST',
        )
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                data = resp.read()
                self.send_response(resp.status)
                self._cors()
                self.send_header('Content-Type', resp.headers.get('Content-Type', 'application/json'))
                self.end_headers()
                self.wfile.write(data)
        except urllib.error.HTTPError as e:
            data = e.read()
            self.send_response(e.code)
            self._cors()
            self.send_header('Content-Type', e.headers.get('Content-Type', 'application/json'))
            self.end_headers()
            self.wfile.write(data)
        except Exception as e:
            self.send_response(502)
            self._cors()
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(('{"detail":' + repr(str(e)).replace("'", '"') + '}').encode())

    def log_message(self, fmt, *args):
        print(f'[jev-proxy] {fmt % args}', flush=True)


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--host', default='127.0.0.1')
    ap.add_argument('--port', type=int, default=13109)
    a = ap.parse_args()
    srv = ThreadingHTTPServer((a.host, a.port), Handler)
    print(f'[jev-proxy] listening on http://{a.host}:{a.port}/v1/systemone -> {UPSTREAM}', flush=True)
    srv.serve_forever()
