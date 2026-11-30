from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from api.dashboard import handler
class Local(SimpleHTTPRequestHandler):
    reply=handler.reply
    def do_GET(self):
        if self.path.startswith('/api/dashboard'): return handler.do_GET(self)
        super().do_GET()
    do_POST=handler.do_POST
if __name__=='__main__':
    ThreadingHTTPServer(('127.0.0.1',8765),partial(Local,directory='public')).serve_forever()
