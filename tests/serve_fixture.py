"""Servidor privado para o Playwright, com banco e planilha sintéticos."""
import json
import os
import sys
import tempfile
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
for key in ('DATABASE_URL', 'SUPABASE_URL', 'VERCEL', 'IMPORT_TOKEN'):
    os.environ.pop(key, None)

from api import dashboard as api
from api._workbook import HEAD
from openpyxl import Workbook
from serve import Local, local_server


def seed():
    rows = []
    causes = ['INCENDIO', 'DESCARGA ATMOSFERICA', 'FALHA EM CONEXAO', 'ARVORE SOBRE A REDE DE DISTRIBUICAO', 'OUTRA']
    for i in range(85):
        day = 21 if i >= 82 else 1+i%20
        chi = 13392.44 if i == 0 else 810.8 if i == 1 else 900 if i < 12 or i >= 82 else 8
        rows.append([f'OC-{i:03}', 1, 2.5, chi, 'PTZ-01C5' if i%2 else 'SBL-02',
                     f'CH-{i%8}', 'CH', f'2024-12-{day:02} 14:00:00', causes[i%5]])
    rows.append(['ANTIGA', *rows[1][1:7], '2024-06-01 15:00:00', 'OUTRA'])
    (api.ROOT/'base.json').write_text(json.dumps(rows, ensure_ascii=False), encoding='utf-8')
    with api.database() as db:
        for i in range(27):
            summary = dict(mes='2024-12',referencia='2024-12-21',novas=0,alteradas=1,inalteradas=84)
            db.execute('INSERT INTO lotes (id,mes,referencia,resumo) VALUES (?,?,?,?)',
                       (str(i),summary['mes'],summary['referencia'],json.dumps(summary)))
            db.execute('INSERT INTO revisoes (lote,id,antes,depois) VALUES (?,?,?,?)',
                       (str(i),rows[0][0],json.dumps(rows[0]),json.dumps(rows[0])))


with tempfile.TemporaryDirectory() as directory:
    # O Playwright já registra as falhas. Evite enviar cada acesso bem-sucedido a stderr.
    Local.log_request = lambda self, *args: None
    api.ROOT = Path(directory)/'api'
    api.ROOT.mkdir()
    seed()
    path = Path(directory)/'fixture.xlsx'
    book = Workbook()
    book.active.append(HEAD)
    book.active.append(['NOVA',1,2,300,'PTZ-01C5','CH-3','CH','2024-11-05','INCENDIO'])
    book.save(path)
    with local_server(0) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        print(json.dumps({'base':f'http://127.0.0.1:{server.server_port}', 'file':str(path)}), flush=True)
        sys.stdin.read()
        server.shutdown()
