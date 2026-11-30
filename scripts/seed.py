"""Importa a base inicial preservando ocorrências já cadastradas."""
import json
import os
from pathlib import Path

import psycopg

if __name__ == '__main__':
    rows = json.loads((Path(__file__).resolve().parents[1] / 'api/base.json').read_text())
    with psycopg.connect(os.environ['DATABASE_URL']) as db, db.cursor() as cursor:
        cursor.executemany(
            'INSERT INTO utd_piedade.eventos (id,dados) VALUES (%s,%s) ON CONFLICT (id) DO NOTHING',
            [(row[0], json.dumps(row, ensure_ascii=False)) for row in rows],
        )
