import datetime as dt
import hmac
from urllib.request import Request, urlopen
import hashlib
import io
import json
import math
import os
import sqlite3
import zipfile
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlsplit, parse_qs

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parent
HEAD = ['OC_ID','DEC_OC','DURAÇÃO','CHI','ALIMENTADOR','EQUIPAMENTO','TIPO','INÍCIO','CAUSA']
PG = bool(os.getenv('DATABASE_URL'))

@contextmanager
def database():
    if PG:
        import psycopg
        db = psycopg.connect(os.environ['DATABASE_URL'], prepare_threshold=None)
    else:
        if os.getenv('VERCEL'):
            raise RuntimeError('Configure DATABASE_URL para publicar o painel.')
        db = sqlite3.connect(ROOT.parent / '.painel.sqlite', timeout=30)
    try:
        def query(sql, args=()):
            return db.execute(sql.replace('?', '%s') if PG else sql, args)
        if PG:
            query('SET LOCAL search_path TO utd_piedade')
            query('SELECT pg_advisory_xact_lock(7132992)')
            yield query
            db.commit()
            return
        else:
            query('BEGIN IMMEDIATE')
        query('CREATE TABLE IF NOT EXISTS eventos(id TEXT PRIMARY KEY, dados TEXT NOT NULL)')
        query('CREATE TABLE IF NOT EXISTS lotes(id TEXT PRIMARY KEY, mes TEXT, referencia TEXT, resumo TEXT, original BYTEA)')
        query('CREATE TABLE IF NOT EXISTS revisoes(lote TEXT, id TEXT, antes TEXT, depois TEXT, PRIMARY KEY(lote,id))')
        if 'analisada' not in {r[1] for r in query('PRAGMA table_info(eventos)')}:
            query('ALTER TABLE eventos ADD COLUMN analisada BOOLEAN NOT NULL DEFAULT FALSE')
        if (ROOT/'base.json').is_file() and not query('SELECT 1 FROM eventos LIMIT 1').fetchone():
            rows=json.loads((ROOT/'base.json').read_text())
            db.cursor().executemany(('INSERT INTO eventos (id,dados) VALUES (%s,%s)' if PG else 'INSERT INTO eventos (id,dados) VALUES (?,?)'),[(r[0],json.dumps(r)) for r in rows])
        yield query
        db.commit()
    finally:
        db.close()

def parse(raw, ref):
    ref=dt.date.fromisoformat(ref)
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        if sum(f.file_size for f in z.infolist()) > 32_000_000:
            raise ValueError('Planilha excede o limite de leitura.')
    book=load_workbook(io.BytesIO(raw),read_only=True,data_only=True)
    try:
        lines=iter(book.active.values)
        for n, row in enumerate(lines,1):
            labels=[str(v).strip().upper() for v in row]
            if all(labels.count(k)==1 for k in HEAD): break
            if n>=10: raise ValueError('Cabeçalho incompatível com o modelo DEC FEC.')
        else: raise ValueError('Cabeçalho ausente.')
        positions=[labels.index(k) for k in HEAD]
        result={}
        months=set()
        for i,row in enumerate(lines,n+1):
            if all(v is None for v in row): continue
            try:
                a=[row[p] for p in positions]
                if any(v is None or not str(v).strip() for v in a): raise ValueError('campo vazio')
                for p in (0,4,5,6,8): a[p]=str(a[p]).strip()
                for p in (1,2,3):
                    a[p]=float(str(a[p]).replace(',','.'))
                    if not math.isfinite(a[p]) or a[p]<0: raise ValueError('valor numérico inválido')
                start=dt.datetime.fromisoformat(str(a[7]))
                if start.date()>ref: raise ValueError('início posterior à referência')
                a[7]=start.isoformat(sep=' ',timespec='seconds')
                months.add(a[7][:7])
                if a[0] in result: raise ValueError('OC_ID duplicado')
                result[a[0]]=a
            except (ValueError,IndexError) as e: raise ValueError(f'Linha {i}: {e}') from e
        if len(months)!=1: raise ValueError('Envie uma competência por arquivo, com pelo menos uma ocorrência.')
        return months.pop(),result
    finally: book.close()

def ingest(raw, ref):
    month,rows=parse(raw,ref)
    key=hashlib.sha256(ref.encode()+raw).hexdigest()
    with database() as q:
        prior=q('SELECT resumo FROM lotes WHERE id=?',(key,)).fetchone()
        if prior: return json.loads(prior[0])
        latest=q('SELECT MAX(referencia) FROM lotes WHERE mes=?',(month,)).fetchone()[0]
        if latest and ref<latest: raise ValueError('Já existe uma carga mais recente nesta competência.')
        stats=dict(mes=month,referencia=ref,novas=0,alteradas=0,inalteradas=0,salvo=0)
        for code,a in rows.items():
            old=q('SELECT dados FROM eventos WHERE id=?',(code,)).fetchone()
            before=json.loads(old[0]) if old else None
            if before==a:
                stats['inalteradas']+=1
                continue
            if before and before[7][:7]!=month: raise ValueError(f'OC_ID {code} pertence a outra competência.')
            data=json.dumps(a)
            q('INSERT INTO eventos (id,dados) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET dados=excluded.dados',(code,data))
            q('INSERT INTO revisoes VALUES (?,?,?,?)',(key,code,old[0] if old else None,data))
            stats['alteradas' if old else 'novas']+=1
            if before: stats['salvo']+=max(0,before[3]-a[3])
        q('INSERT INTO lotes VALUES (?,?,?,?,?)',(key,month,ref,json.dumps(stats),raw))
        return stats

class handler(BaseHTTPRequestHandler):
    def reply(self,status,data):
        raw=json.dumps(data,ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type','application/json; charset=utf-8')
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        self.wfile.write(raw)
    def do_GET(self):
        try:
            url=os.getenv('SUPABASE_URL')
            if url or os.getenv('VERCEL'):
                req=Request(url.rstrip('/')+'/rest/v1/rpc/utd_piedade_dashboard',
                            headers={'apikey':os.environ['SUPABASE_PUBLISHABLE_KEY']})
                with urlopen(req,timeout=15) as response:
                    data=json.load(response)
                data['managed']=True
                return self.reply(200,data)
            with database() as q:
                self.reply(200,dict(managed=bool(PG),analisadas=[r[0] for r in q('SELECT id FROM eventos WHERE analisada')],rows=[json.loads(r[0]) for r in q('SELECT dados FROM eventos')],imports=[json.loads(r[0]) for r in q('SELECT resumo FROM lotes ORDER BY referencia DESC')],changes=[[ref,json.loads(a) if a else None,json.loads(b)] for ref,a,b in q('SELECT referencia,antes,depois FROM revisoes JOIN lotes ON lotes.id=revisoes.lote ORDER BY referencia DESC')]))
        except Exception: self.reply(503,{'erro':'Base indisponível. Verifique a conexão do servidor.'})
    def do_POST(self):
        try:
            if os.getenv('VERCEL') or PG or os.getenv('SUPABASE_URL'):
                secret=os.getenv('IMPORT_TOKEN')
                if not secret or not hmac.compare_digest(self.headers.get('Authorization','').encode(), ('Bearer '+secret).encode()):
                    return self.reply(403,{'erro':'Código do responsável inválido.'})
                if not PG:
                    return self.reply(503,{'erro':'Configure DATABASE_URL para importar no Supabase.'})
            size=int(self.headers.get('Content-Length',0))
            if parse_qs(urlsplit(self.path).query).get('acao') == ['analise']:
                if not 0 < size <= 8192:
                    raise ValueError('Registro de análise inválido.')
                record = json.loads(self.rfile.read(size))
                if not isinstance(record, dict) or not isinstance(record.get('id'), str) or type(record.get('analisada')) is not bool:
                    raise ValueError('Informe a ocorrência e a situação da análise.')
                with database() as q:
                    changed = q('UPDATE eventos SET analisada=? WHERE id=?', (record['analisada'], record['id']))
                    if not changed.rowcount:
                        return self.reply(404, {'erro': 'Ocorrência não encontrada.'})
                return self.reply(200, record)
            if not 0<size<=4_000_000: raise ValueError('Selecione um XLSX de até 4 MB.')
            self.reply(200,ingest(self.rfile.read(size),parse_qs(urlsplit(self.path).query).get('ref',[''])[0]))
        except (ValueError,zipfile.BadZipFile,KeyError) as e: self.reply(400,{'erro':str(e)})
        except Exception: self.reply(500,{'erro':'Não foi possível processar a planilha.'})
