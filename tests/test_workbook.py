import datetime as dt
import io
import zipfile

import pytest

from api import _workbook as workbook
from api._workbook import HEAD, ValidationError, parse, validate_reference
from openpyxl import Workbook

REF = '2024-02-29'
ROW = ['0001', 1, 2, 103.5, 'PTZ-01C5', 'CH-101', 'CH', '2024-02-20 15:00:00', 'INCÊNDIO']


def xlsx(*rows, header=True):
    book = Workbook()
    if header:
        book.active.append(HEAD)
    for row in rows:
        book.active.append(row)
    raw = io.BytesIO()
    book.save(raw)
    book.close()
    return raw.getvalue()


def archive(*entries):
    raw = io.BytesIO()
    with zipfile.ZipFile(raw, 'w', zipfile.ZIP_DEFLATED) as output:
        for name, data in entries:
            output.writestr(name, data)
    return raw.getvalue()


def test_reference_is_canonical_and_limited_to_tomorrow():
    today = dt.datetime.now(workbook.BRASILIA).date()
    tomorrow = (today + dt.timedelta(days=1)).isoformat()
    assert validate_reference(tomorrow) == tomorrow
    assert validate_reference(REF) == REF
    for ref in (None, '', '20240229', '2024-W09-4', '2024-02-30', REF + ' ',
                (today + dt.timedelta(days=2)).isoformat()):
        with pytest.raises(ValidationError):
            validate_reference(ref)


def test_reordered_headers_initial_blank_lines_and_locale():
    row = [12345.0, '2,5', '1.50', '1.234,56', *ROW[4:7], '22/02/2024 16:45', ROW[8]]
    raw = xlsx(['DEC FEC'], [], HEAD[::-1], [], row[::-1], header=False)
    assert parse(raw, REF) == ('2024-02', {
        '12345': ['12345', 2.5, 1.5, 1234.56, *ROW[4:7], '2024-02-22 16:45:00', ROW[8]],
    })


@pytest.mark.parametrize(('start', 'expected'), [
    ('29/02/2024', '2024-02-29 00:00:00'),
    (dt.date(2024, 2, 1), '2024-02-01 00:00:00'),
    (dt.datetime(2024, 2, 20, 7, 15), '2024-02-20 07:15:00'),
    ('2024-03-01T02:59:59Z', '2024-02-29 23:59:59'),
    ('2024-02-20T16:00:00+01:00', '2024-02-20 12:00:00'),
])
def test_dates_and_brasilia_time(start, expected):
    row = ROW.copy()
    row[7] = start
    month, rows = parse(xlsx(row), REF)
    assert month == '2024-02'
    assert rows['0001'][7] == expected


@pytest.mark.parametrize(('position', 'invalid', 'reason'), [
    (0, None, 'campo vazio'),
    (1, -0.1, 'valor numérico inválido'),
    (2, 'inf', 'valor numérico inválido'),
    (3, 'nan', 'valor numérico inválido'),
    (3, '123.45,67', 'valor numérico inválido'),
    (7, '31/02/2024', 'data de início inválida'),
    (7, '2024-03-01', 'início posterior à referência'),
    (8, '  ', 'campo vazio'),
])
def test_bad_cells_report_row_and_safe_reason(position, invalid, reason):
    row = ROW.copy()
    row[position] = invalid
    with pytest.raises(ValidationError, match='Linha 2: ' + reason):
        parse(xlsx(row), REF)


def test_reject_invalid_workbooks_without_exposing_content():
    other_month = ['0002', *ROW[1:7], '2024-01-01', ROW[8]]
    for raw, reason in [
        (b'private', 'inválida ou danificada'),
        (archive(('private', 'test')), 'inválida ou danificada'),
        (xlsx(), 'competência'),
        (xlsx(ROW, ROW), 'Linha 3: OC_ID duplicado'),
        (xlsx(ROW, other_month), 'competência'),
        (xlsx(HEAD + ['CHI'], ROW, header=False), 'Cabeçalho'),
        (xlsx(*([['título']] * 10), HEAD, ROW, header=False), 'Cabeçalho'),
    ]:
        with pytest.raises(ValidationError, match=reason) as error:
            parse(raw, REF)
        assert 'private' not in str(error.value)


def test_missing_active_sheet(monkeypatch):
    class NoSheet:
        active = None

        def close(self):
            self.closed = True

    book = NoSheet()
    monkeypatch.setattr(workbook, 'load_workbook', lambda *args, **kwargs: book)
    with pytest.raises(ValidationError, match='aba ativa'):
        parse(xlsx(ROW), REF)
    assert book.closed


def test_refuse_unsafe_xml_configuration(monkeypatch):
    monkeypatch.setattr(workbook.xml, 'DEFUSEDXML', False)
    with pytest.raises(RuntimeError, match='XML seguro'):
        parse(xlsx(ROW), REF)


def test_archive_limits(monkeypatch):
    monkeypatch.setattr(workbook, 'MAX_MEMBERS', 2)
    monkeypatch.setattr(workbook, 'MAX_EXPANDED', 15)
    monkeypatch.setattr(workbook, 'MAX_STRINGS', 5)
    for raw, reason in [
        (archive(('a', '1'), ('b', '2'), ('c', '3')), 'arquivos internos'),
        (archive(('a', '12345678'), ('b', 'abcdefgh')), 'limite de leitura'),
        (archive(('xl/sharedStrings.xml', '123456')), 'limite de leitura'),
        (archive(('a', '1'), ('A', '2')), 'não suportado'),
    ]:
        with pytest.raises(ValidationError, match=reason):
            parse(raw, REF)
    monkeypatch.setattr(workbook, 'MAX_EXPANDED', 100_000)
    with pytest.raises(ValidationError, match='limite de leitura'):
        parse(archive(('sheet', '1' * 80_000)), REF)
    monkeypatch.setattr(workbook, 'MAX_UPLOAD', 2)
    with pytest.raises(ValidationError, match='4 MB'):
        parse(b'123', REF)


def test_expansion_checked_even_if_declared_size_is_low(monkeypatch):
    raw = archive(('sheet.xml', '1'))
    monkeypatch.setattr(workbook, 'MAX_EXPANDED', 5)
    monkeypatch.setattr(zipfile.ZipExtFile, 'read', lambda self, n: b'123456')
    with pytest.raises(ValidationError, match='limite de leitura'):
        parse(raw, REF)


def test_manifest_cannot_rename_shared_strings_to_skip_limit(monkeypatch):
    monkeypatch.setattr(workbook, 'MAX_STRINGS', 5)
    part = f'<Override PartName="/xl/tabela.xml" ContentType="{workbook.SHARED_STRINGS}"/>'
    raw = archive(('[Content_Types].xml', f'<Types>{part}</Types>'), ('xl/tabela.xml', '123456'))
    with pytest.raises(ValidationError, match='limite de leitura'):
        parse(raw, REF)


def test_refuse_dtd_in_manifest():
    raw = archive(('[Content_Types].xml', '<!DOCTYPE Types><Types/>'))
    with pytest.raises(ValidationError, match='inválida ou danificada') as error:
        parse(raw, REF)
    assert isinstance(error.value.__cause__, workbook.DefusedXmlException)


def test_row_limit(monkeypatch):
    monkeypatch.setattr(workbook, 'MAX_ROW', 2)
    with pytest.raises(ValidationError, match='limites do Excel'):
        parse(xlsx([], ROW), REF)
