import io
import json
import threading
from email.message import Message
from http.client import HTTPConnection
from pathlib import Path

import pytest

from api import dashboard as api
from serve import local_server
from test_workbook import ROW, REF, xlsx


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    for key in ('DATABASE_URL', 'SUPABASE_URL', 'VERCEL', 'IMPORT_TOKEN'):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setattr(api, 'PG', False)
    monkeypatch.setattr(api, 'ROOT', tmp_path / 'api')
    api.ROOT.mkdir()


def test_batches_preserve_review_and_validate_month():
    raw = xlsx(ROW)
    first = api.ingest(raw, REF)
    assert first['novas'] == 1 and 'salvo' not in first
    assert api.ingest(raw, REF) == first
    assert api.review(b'{"id":"0001","analisada":true,"extra":1}') == (200, {'id':'0001','analisada':True})
    updated = ROW.copy()
    updated[3] = 500
    assert api.ingest(xlsx(updated), '2024-03-01')['alteradas'] == 1
    assert api.ingest(xlsx(updated), '2024-03-02')['inalteradas'] == 1
    with pytest.raises(api.ValidationError, match='recente'):
        api.ingest(xlsx(updated), REF)
    updated[7] = '2024-03-01'
    with pytest.raises(api.ValidationError, match='outra competência'):
        api.ingest(xlsx(['0002', *updated[1:]], updated), '2024-03-02')
    data = api.dashboard_data({})
    assert len(data['rows']) == 1 and data['rows'][0][3] == 500
    assert len(data['changes']) == 2 and len(data['imports']) == 3
    assert data['analisadas'] == ['0001']
    assert not data['managed']


def test_utf8_seed_and_paging(monkeypatch):
    items = [[str(i), *ROW[1:]] for i in range(5)]
    (api.ROOT/'base.json').write_text(json.dumps(items, ensure_ascii=False), encoding='utf-8')
    monkeypatch.setattr(api, 'PAGE_SIZE', 2)
    assert api.dashboard_data({'mes':['indice']})['meses'] == ['2024-02']
    pages = [api.dashboard_data({'mes':['2024-02'],'pagina':[str(i)]}) for i in range(3)]
    assert [p['mais'] for p in pages] == [True, True, False]
    assert sum((p['rows'] for p in pages), []) == items
    assert not api.dashboard_data({'mes':['2024-01']})['rows']


@pytest.mark.parametrize('url', [None,'http://example.test','file:///private','https://','https://a@b','https://a/path'])
def test_invalid_remote_config(url):
    with pytest.raises(RuntimeError):
        api.remote_page(url, None, 0)


def test_auth_rate_limit_and_payload(monkeypatch):
    monkeypatch.setenv('IMPORT_TOKEN', 'teste')
    assert api.authorized('bEaReR teste') and not api.authorized('Bearer TESTE')
    assert not api.authorized('teste')
    monkeypatch.setattr(api.time, 'monotonic', lambda: 0)
    assert all(api.allowed_read('test') for _ in range(120))
    assert not api.allowed_read('test')
    monkeypatch.setattr(api.time, 'monotonic', lambda: 61)
    assert api.allowed_read('test')
    req = object.__new__(api.handler)
    req.headers = Message()
    req.headers['Content-Length'] = '8'
    req.rfile = io.BytesIO(b'abc')
    with pytest.raises(api.ValidationError, match='incompleto'):
        req.read_body(8192)


@pytest.fixture()
def http():
    with local_server(0) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()

        def call(path, body=None, **headers):
            conn = HTTPConnection('127.0.0.1', server.server_port, timeout=5)
            headers.setdefault('Origin', f'http://127.0.0.1:{server.server_port}')
            conn.request('GET' if body is None else 'POST', path, body, headers)
            res = conn.getresponse()
            raw = res.read()
            conn.close()
            return res.status, res.headers, raw

        try:
            yield call
        finally:
            server.shutdown()
            thread.join()


def test_routes_and_headers(http, monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    configured = json.loads((Path(__file__).resolve().parents[1]/'vercel.json').read_text(encoding='utf-8'))
    for path in ('/', '/app.js', '/api/dashboard?mes=indice'):
        status, headers, _ = http(path)
        assert status == 200
        for h in configured['headers'][0]['headers']:
            assert headers[h['key']] == h['value']
    assert http('/fonts/')[0] == http('/api/dashboard-other')[0] == http('/other', b'')[0] == 404
    assert http('/api/dashboard?pagina=-1')[0] == http('/api/dashboard?mes=2024-15')[0] == 400


def test_local_http_import_and_analysis(http, monkeypatch):
    url = '/api/dashboard?acao=analise'
    data = b'{"id":"0001","analisada":true,"extra":"descartar"}'
    mime = {'Content-Type':'application/json; charset=utf-8'}
    assert http(url, data, Origin='null', **mime)[0] == 403
    assert http(url, data, Host='localhost:9999', **mime)[0] == 403
    assert http(url, data, **{'Content-Type':'text/plain'})[0] == 415
    assert http(url, b'{"privado":', **mime)[0] == 400
    assert http(url, data, **mime)[0] == 404
    upload = '/api/dashboard?ref='+REF
    assert http(upload, xlsx(ROW), **{'Content-Type':api.XLSX})[0] == 200
    status, _, body = http(url, data, **mime)
    assert status == 200 and json.loads(body) == {'id':'0001','analisada':True}
    monkeypatch.setenv('VERCEL', '1')
    assert http(url, data, **mime)[0] == 403
    assert http('/api/dashboard')[0] == 503


def test_cache_only_complete_public_responses(http, monkeypatch):
    monkeypatch.setenv('VERCEL', '1')
    monkeypatch.setattr(api, 'remote_page', lambda url, month, page: {'mais': month == '2024-12'})
    status, headers, _ = http('/api/dashboard?mes=2024-11')
    assert status == 200 and headers['Vercel-CDN-Cache-Control'] == 'public, s-maxage=15'
    for query in ('mes=2024-11&atualizar=1', 'mes=2024-12', 'pagina=1', 'pagina=-1'):
        _, headers, _ = http('/api/dashboard?'+query)
        assert headers['Cache-Control'] == 'no-store' and 'Vercel-CDN-Cache-Control' not in headers
