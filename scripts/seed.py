"""Importa a base inicial preservando ocorrências já cadastradas."""
import json
import os
from pathlib import Path

import psycopg
from psycopg.types.json import Jsonb

if __name__ == '__main__':
    rows = json.loads((Path(__file__).resolve().parents[1] / 'api/base.json').read_text(encoding='utf-8'))
    with psycopg.connect(os.environ['DATABASE_URL'], connect_timeout=10) as db, db.cursor() as cursor:
        cursor.executemany(
            'INSERT INTO utd_piedade.eventos (id,dados) VALUES (%s,%s) ON CONFLICT (id) DO NOTHING',
            [(row[0], Jsonb(row)) for row in rows],
        )
