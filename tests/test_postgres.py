"""Teste opcional com um cluster descartável. Não usa o DATABASE_URL do ambiente."""
import secrets
import shutil
import socket
import subprocess
from pathlib import Path

import pytest

from api import dashboard as api
from test_workbook import xlsx, ROW, REF


def test_migrations_rpc_and_importer(tmp_path, monkeypatch):
    psycopg = pytest.importorskip('psycopg')
    initdb = shutil.which('initdb')
    ctl = shutil.which('pg_ctl')
    if not initdb or not ctl:
        pytest.skip('Adicione initdb e pg_ctl ao PATH para validar o PostgreSQL local')
    data = tmp_path / 'pg'
    password = secrets.token_urlsafe()
    pwfile = tmp_path / 'pw'
    pwfile.write_text(password, encoding='ascii')
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    subprocess.run([initdb, '-D', data, '-U', 'qa', '--auth=scram-sha-256', '--encoding=UTF8',
                    '--locale=C', '--pwfile', pwfile], check=True)
    subprocess.run([ctl, '-D', data, '-l', tmp_path/'pg.log', '-o', f'-h 127.0.0.1 -p {port}', '-w', 'start'], check=True)
    try:
        dsn = psycopg.conninfo.make_conninfo(host='127.0.0.1', port=port, dbname='postgres', user='qa',
                                             password=password, connect_timeout=5)
        with psycopg.connect(dsn, autocommit=True) as db:
            db.execute('create role anon; create role authenticated')
            migrations = sorted((Path(__file__).resolve().parents[1]/'supabase/migrations').glob('*.sql'))
            final = next(path for path in migrations if path.name.endswith('_finalizar_paginacao_jsonb_utd_piedade.sql'))
            for path in migrations:
                if path >= final:
                    break
                db.execute(path.read_text(encoding='utf-8'))
            db.execute("set role anon")
            assert not db.execute("select has_column_privilege('utd_piedade.lotes','original','select')").fetchone()[0]
            assert not db.execute("select has_table_privilege('utd_piedade.eventos','update')").fetchone()[0]
            db.execute('reset role')
            db.execute("alter role utd_piedade_importador login")
            db.execute(psycopg.sql.SQL("alter role utd_piedade_importador password {}").format(psycopg.sql.Literal(password)))
            monkeypatch.setenv('DATABASE_URL', psycopg.conninfo.make_conninfo(dsn, user='utd_piedade_importador'))
            monkeypatch.setattr(api, 'PG', True)
            rows = [[f'{i:04}', *ROW[1:]] for i in range(501)]
            raw = xlsx(*rows)
            assert api.ingest(raw, REF)['novas'] == 501
            assert api.ingest(raw, REF)['novas'] == 501
            assert api.review(b'{"id":"0001","analisada":true}')[0] == 200
            rows[1][3] = 200
            stats = api.ingest(xlsx(*rows), '2024-03-01')
            assert stats['alteradas'] == 1 and stats['inalteradas'] == 500
            with api.database() as conn:
                assert api.local_page(conn, 'indice', 0)['meses'] == ['2024-02']
            db.execute('set role anon')
            first = db.execute("select public.utd_piedade_dashboard('2024-02',0)").fetchone()[0]
            second = db.execute("select public.utd_piedade_dashboard('2024-02',1)").fetchone()[0]
            assert len(first['rows']) == 500 and first['mais'] and not second['mais']
            assert second['rows'] == [rows[500]]
            assert first['analisadas'] == ['0001']
            assert first['rows'][1][3] == 200
            assert first['changes'][0][1][3] == ROW[3]
            assert len(second['changes']) == 2 and len(first['imports']) == 2
            assert db.execute("select public.utd_piedade_dashboard('2024-03',0)").fetchone()[0]['rows'] == []
            assert db.execute("select public.utd_piedade_dashboard('todos',0)").fetchone()[0] == first
            assert len(db.execute("select public.utd_piedade_dashboard()").fetchone()[0]['rows']) == 501
            db.execute('reset role')
            db.execute(final.read_text(encoding='utf-8'))
            assert db.execute("""select count(*) from information_schema.columns
                where table_schema='utd_piedade' and data_type='jsonb'
                  and column_name in ('dados','resumo','antes','depois')""").fetchone()[0] == 4
            assert db.execute("select to_regprocedure('public.utd_piedade_dashboard()') is null").fetchone()[0]
            assert db.execute("""select convalidated from pg_constraint
                where conrelid='utd_piedade.revisoes'::regclass and conname='revisoes_lote_fk'""").fetchone()[0]
            assert not db.execute("select 1 from pg_policies where schemaname='utd_piedade' and cmd in ('ALL','DELETE')").fetchall()
            db.execute('set role anon')
            assert db.execute("select public.utd_piedade_dashboard('2024-02',0)").fetchone()[0] == first
            assert api.ingest(raw, REF)['novas'] == 501
            assert api.ingest(xlsx(*rows), '2024-03-02')['inalteradas'] == 501
            rows[1][3] = 75
            assert api.ingest(xlsx(*rows), '2024-03-03')['alteradas'] == 1
            page = db.execute("select public.utd_piedade_dashboard('2024-02',0)").fetchone()[0]
            assert page['analisadas'] == ['0001']
            assert page['changes'][0][1][3] == 200 and page['changes'][0][2][3] == 75
            db.execute('reset role')
            for path in migrations:
                if path > final:
                    db.execute(path.read_text(encoding='utf-8'))
    finally:
        subprocess.run([ctl, '-D', data, '-m', 'fast', '-w', 'stop'], check=True)
