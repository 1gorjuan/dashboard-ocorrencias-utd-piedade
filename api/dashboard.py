"""API do painel. O SQLite local e o PostgreSQL usam o mesmo contrato de páginas."""
import hashlib
import hmac
import json
import logging
import os
import re
import sqlite3
import time
from collections import OrderedDict, deque
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from threading import Lock
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from api._workbook import MAX_UPLOAD, ValidationError, parse, validate_reference

ROOT = Path(__file__).resolve().parent
PG = bool(os.getenv('DATABASE_URL'))
PAGE_SIZE = 500
LOG = logging.getLogger(__name__)
HEADERS = {
    "Content-Security-Policy": "default-src 'self'; script-src 'self' 'sha256-YxWy7xiM5FcD5JsoR3HsZbd4p6j7oxTIa+V1EOyyzMY='; style-src 'self'; style-src-attr 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()"
}
XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'


def sql(statement):
    return statement.replace('?', '%s') if PG else statement


def encode(value):
    if PG:
        from psycopg.types.json import Jsonb
        return Jsonb(value)
    return json.dumps(value, ensure_ascii=False)


def decode(value):
    return json.loads(value) if isinstance(value, str) else value


def setup_local(db):
    db.execute('PRAGMA foreign_keys=ON')
    db.execute('BEGIN IMMEDIATE')
    db.execute('CREATE TABLE IF NOT EXISTS eventos(id TEXT PRIMARY KEY, dados TEXT NOT NULL, analisada BOOLEAN NOT NULL DEFAULT FALSE)')
    db.execute('CREATE TABLE IF NOT EXISTS lotes(id TEXT PRIMARY KEY, mes TEXT, referencia TEXT, resumo TEXT, original BLOB)')
    db.execute('CREATE TABLE IF NOT EXISTS revisoes(lote TEXT REFERENCES lotes(id), id TEXT, antes TEXT, depois TEXT, PRIMARY KEY(lote,id))')
    if 'analisada' not in {r[1] for r in db.execute('PRAGMA table_info(eventos)')}:
        db.execute('ALTER TABLE eventos ADD COLUMN analisada BOOLEAN NOT NULL DEFAULT FALSE')
    db.execute('CREATE INDEX IF NOT EXISTS lotes_mes ON lotes(mes, referencia DESC, id DESC)')
    db.execute("CREATE INDEX IF NOT EXISTS eventos_mes ON eventos(substr(json_extract(dados,'$[7]'),1,7),id)")
    seed = ROOT / 'base.json'
    if seed.is_file() and not db.execute('SELECT 1 FROM eventos LIMIT 1').fetchone():
        rows = json.loads(seed.read_text(encoding='utf-8'))
        db.executemany('INSERT INTO eventos (id,dados) VALUES (?,?)', [(r[0], encode(r)) for r in rows])


@contextmanager
def database():
    if PG:
        import psycopg
        db = psycopg.connect(os.environ['DATABASE_URL'], prepare_threshold=None, connect_timeout=10)
    else:
        if os.getenv('VERCEL') or os.getenv('SUPABASE_URL'):
            raise RuntimeError('Conexão PostgreSQL ausente.')
        db = sqlite3.connect(ROOT.parent / '.painel.sqlite', timeout=10)
    try:
        if PG:
            db.execute('SET LOCAL search_path TO utd_piedade')
        else:
            setup_local(db)
        yield db
        db.commit()
    finally:
        db.close()


def existing_events(db, codes):
    if PG:
        return dict(db.execute('SELECT id, dados FROM eventos WHERE id = ANY(%s)', (codes,)))
    result = {}
    for start in range(0, len(codes), 500):
        batch = codes[start:start+500]
        marks = ','.join('?' for _ in batch)
        result.update(db.execute(f'SELECT id, dados FROM eventos WHERE id IN ({marks})', batch))
    return result


def insert_batch(db, statement, rows):
    """Em PostgreSQL, cada bloco gera apenas um comando INSERT."""
    if not PG:
        db.executemany(statement.format(values='('+','.join('?' for _ in rows[0])+')'), rows)
        return
    group = '(' + ','.join('%s' for _ in rows[0]) + ')'
    for start in range(0, len(rows), 500):
        batch = rows[start:start+500]
        placeholders = ','.join([group]*len(batch))
        db.execute(statement.format(values=placeholders), [v for row in batch for v in row])


def ingest(raw, ref):
    ref = validate_reference(ref)
    month, rows = parse(raw, ref)
    key = hashlib.sha256(ref.encode()+raw).hexdigest()
    with database() as db:
        if PG:
            db.execute('SELECT pg_advisory_xact_lock(7132992)')
        prior = db.execute(sql('SELECT resumo FROM lotes WHERE id=?'), (key,)).fetchone()
        if prior:
            return decode(prior[0])
        latest = db.execute(sql('SELECT MAX(referencia) FROM lotes WHERE mes=?'), (month,)).fetchone()[0]
        if latest and ref < latest:
            raise ValidationError('Já existe uma carga mais recente nesta competência.')
        stats = dict(mes=month, referencia=ref, novas=0, alteradas=0, inalteradas=0)
        existing = existing_events(db, list(rows))
        events, changes = [], []
        for code, row in rows.items():
            before = decode(existing.get(code))
            if before == row:
                stats['inalteradas'] += 1
                continue
            if before and before[7][:7] != month:
                raise ValidationError('Há um OC_ID já cadastrado em outra competência.')
            data = encode(row)
            events.append((code, data))
            changes.append((key, code, encode(before) if before else None, data))
            stats['alteradas' if before else 'novas'] += 1
        # O lote precisa existir antes de suas revisões. A transação preserva a atomicidade.
        db.execute(sql('INSERT INTO lotes (id,mes,referencia,resumo,original) VALUES (?,?,?,?,?)'),
                   (key, month, ref, encode(stats), raw))
        if events:
            insert_batch(db, 'INSERT INTO eventos (id,dados) VALUES {values} '
                             'ON CONFLICT(id) DO UPDATE SET dados=excluded.dados', events)
            insert_batch(db, 'INSERT INTO revisoes (lote,id,antes,depois) VALUES {values}', changes)
        return stats


def local_page(db, month, page):
    if PG:
        return db.execute('SELECT public.utd_piedade_dashboard(%s,%s)', (month, page)).fetchone()[0]
    field = "substr(json_extract(dados,'$[7]'),1,7)"
    if month == 'indice':
        return {'meses': [row[0] for row in db.execute(f'SELECT DISTINCT {field} FROM eventos ORDER BY 1 DESC')]}
    args = ((month,) if month else ()) + (PAGE_SIZE+1, page*PAGE_SIZE)
    events = db.execute('SELECT id,dados,analisada FROM eventos ' +
                        (f'WHERE {field}=? ' if month else '') + 'ORDER BY id LIMIT ? OFFSET ?', args).fetchall()
    batches = db.execute('SELECT resumo FROM lotes ' + ('WHERE mes=? ' if month else '') +
                         'ORDER BY referencia DESC,id DESC LIMIT ? OFFSET ?', args).fetchall()
    revisions = db.execute('SELECT l.referencia,r.antes,r.depois FROM revisoes r JOIN lotes l ON l.id=r.lote ' +
                           ('WHERE l.mes=? ' if month else '') +
                           'ORDER BY l.referencia DESC,l.id DESC,r.id LIMIT ? OFFSET ?', args).fetchall()
    return dict(rows=[decode(r[1]) for r in events[:PAGE_SIZE]],
                analisadas=[r[0] for r in events[:PAGE_SIZE] if r[2]],
                imports=[decode(r[0]) for r in batches[:PAGE_SIZE]],
                changes=[[ref, decode(a), decode(b)] for ref, a, b in revisions[:PAGE_SIZE]],
                mais=max(len(events), len(batches), len(revisions)) > PAGE_SIZE)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        # A chave do projeto não deve acompanhar redirecionamentos.
        return None


def remote_page(url, month, page):
    parts = urlsplit(url or '')
    if (parts.scheme != 'https' or not parts.hostname or parts.username is not None or
            parts.query or parts.fragment or parts.path not in ('', '/')):
        raise RuntimeError('Configuração do Supabase inválida.')
    params = {'p_mes': month or 'todos', 'p_pagina': page}
    endpoint = f'https://{parts.netloc}/rest/v1/rpc/utd_piedade_dashboard?{urlencode(params)}'
    req = Request(endpoint, headers={'apikey': os.environ['SUPABASE_PUBLISHABLE_KEY']})
    with build_opener(NoRedirect()).open(req, timeout=15) as response:
        return json.load(response)


def dashboard_data(params):
    page = params.get('pagina', ['0'])[0]
    month = params.get('mes', [None])[0]
    if not re.fullmatch('[0-9]{1,4}', page) or (month not in (None, 'indice') and
            not re.fullmatch(r'[0-9]{4}-(?:0[1-9]|1[0-2])', month)):
        raise ValidationError('Competência ou página inválida.')
    url = os.getenv('SUPABASE_URL')
    if url or os.getenv('VERCEL'):
        data = remote_page(url, month, int(page))
    else:
        with database() as db:
            data = local_page(db, month, int(page))
    return {**data, 'managed': bool(PG or url or os.getenv('VERCEL'))}


def review(payload):
    try:
        record = json.loads(payload.decode('utf-8'))
    except (ValueError, RecursionError) as exc:
        raise ValidationError('Registro de análise inválido.') from exc
    if (not isinstance(record, dict) or not isinstance(record.get('id'), str)
            or not record['id'].strip() or type(record.get('analisada')) is not bool):
        raise ValidationError('Informe a ocorrência e a situação da análise.')
    with database() as db:
        changed = db.execute(sql('UPDATE eventos SET analisada=? WHERE id=?'), (record['analisada'], record['id']))
        if not changed.rowcount:
            return 404, {'erro': 'Ocorrência não encontrada.'}
    return 200, {'id': record['id'], 'analisada': record['analisada']}


def authorized(header):
    scheme, _, token = header.partition(' ')
    secret = os.getenv('IMPORT_TOKEN')
    return bool(secret and scheme.lower() == 'bearer' and hmac.compare_digest(token.encode(), secret.encode()))


# Limite local à instância. O limite distribuído deve ser aplicado também na borda.
_requests = OrderedDict()
_rate_lock = Lock()


def allowed_read(client):
    now = time.monotonic()
    with _rate_lock:
        times = _requests.setdefault(client, deque())
        _requests.move_to_end(client)
        if len(_requests) > 2048:
            _requests.popitem(last=False)
        while times and times[0] <= now-60:
            times.popleft()
        if len(times) >= 120:
            return False
        times.append(now)
        return True


class handler(BaseHTTPRequestHandler):
    def end_headers(self):
        for key, value in HEADERS.items():
            self.send_header(key, value)
        super().end_headers()

    def reply(self, status, data, cache=False):
        raw = json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(raw)))
        self.send_header('Cache-Control', 'public, max-age=0, must-revalidate' if cache else 'no-store')
        if cache:
            self.send_header('Vercel-CDN-Cache-Control', 'public, s-maxage=15')
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if os.getenv('VERCEL') and not allowed_read(self.headers.get('X-Vercel-Forwarded-For', self.client_address[0])):
            return self.reply(429, {'erro': 'Consultas demais. Tente novamente em um minuto.'})
        try:
            params = parse_qs(urlsplit(self.path).query, keep_blank_values=True)
            data = dashboard_data(params)
        except ValidationError as exc:
            return self.reply(400, {'erro': str(exc)})
        except Exception as exc:
            LOG.error('Falha ao consultar a base (%s)', type(exc).__name__)
            return self.reply(503, {'erro': 'Base indisponível. Verifique a conexão do servidor.'})
        # Páginas sucessivas não devem combinar cópias de diferentes cargas na CDN.
        cache = (bool(os.getenv('VERCEL')) and 'atualizar' not in params and
                 not data.get('mais') and params.get('pagina', ['0']) == ['0'])
        self.reply(200, data, cache=cache)

    def read_body(self, limit):
        size = self.headers.get('Content-Length', '')
        if self.headers.get('Transfer-Encoding') or len(self.headers.get_all('Content-Length', [])) != 1 or not re.fullmatch('[0-9]{1,10}', size):
            raise ValidationError('Tamanho da requisição inválido.')
        size = int(size)
        if not 0 < size <= limit:
            raise ValidationError('Selecione um XLSX de até 4 MB.' if limit == MAX_UPLOAD else 'Registro de análise inválido.')
        payload = self.rfile.read(size)
        if len(payload) != size:
            raise ValidationError('Envio incompleto. Tente novamente.')
        return payload

    def do_POST(self):
        try:
            if os.getenv('VERCEL') or PG or os.getenv('SUPABASE_URL'):
                if not authorized(self.headers.get('Authorization', '')):
                    return self.reply(403, {'erro': 'Código do responsável inválido.'})
                if not PG:
                    return self.reply(503, {'erro': 'Gravação indisponível. Verifique a conexão do servidor.'})
            params = parse_qs(urlsplit(self.path).query, keep_blank_values=True)
            mime = self.headers.get_content_type()
            if params.get('acao') == ['analise']:
                if mime != 'application/json':
                    return self.reply(415, {'erro': 'Envie a análise em JSON.'})
                status, data = review(self.read_body(8192))
            elif 'acao' not in params and len(params.get('ref', [])) == 1:
                if mime not in (XLSX, 'application/octet-stream'):
                    return self.reply(415, {'erro': 'Envie uma planilha XLSX.'})
                status, data = 200, ingest(self.read_body(MAX_UPLOAD), params['ref'][0])
            else:
                raise ValidationError('Operação ou referência inválida.')
        except ValidationError as exc:
            return self.reply(400, {'erro': str(exc)})
        except Exception as exc:
            LOG.error('Falha ao gravar no painel (%s)', type(exc).__name__)
            return self.reply(500, {'erro': 'Não foi possível salvar os dados.'})
        self.reply(status, data)
