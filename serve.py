"""Servidor de desenvolvimento restrito ao loopback."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from api.dashboard import handler

PUBLIC = Path(__file__).resolve().parent / 'public'
API = '/api/dashboard'


class Local(SimpleHTTPRequestHandler, handler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.css': 'text/css'}

    def list_directory(self, path):
        self.send_error(404)

    def do_GET(self):
        if urlsplit(self.path).path == API:
            return handler.do_GET(self)
        super().do_GET()

    def do_POST(self):
        if urlsplit(self.path).path != API:
            return self.reply(404, {'erro': 'Rota não encontrada.'})
        port = self.server.server_port
        host = self.headers.get('Host', '').lower()
        origin = self.headers.get('Origin')
        if host not in (f'127.0.0.1:{port}', f'localhost:{port}') or origin != 'http://' + host:
            return self.reply(403, {'erro': 'Origem local inválida.'})
        super().do_POST()


def local_server(port=8765):
    return ThreadingHTTPServer(('127.0.0.1', port), partial(Local, directory=str(PUBLIC)))


if __name__ == '__main__':
    with local_server() as server:
        server.serve_forever()
