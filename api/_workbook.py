"""Validação de planilhas DEC FEC antes de qualquer acesso ao banco."""
import datetime as dt
import io
import math
import os
import re
import zipfile
import zlib
from xml.etree.ElementTree import ParseError

from defusedxml import ElementTree
from defusedxml.common import DefusedXmlException

# O openpyxl escolhe o parser durante o primeiro import. Se lxml estiver
# instalado, precisamos desativá-lo para usar defusedxml também em fromstring.
os.environ['OPENPYXL_LXML'] = 'False'
from openpyxl import load_workbook, xml
from openpyxl.utils.exceptions import InvalidFileException
from openpyxl.xml import functions
from openpyxl.xml.constants import SHARED_STRINGS

HEAD = ['OC_ID', 'DEC_OC', 'DURAÇÃO', 'CHI', 'ALIMENTADOR', 'EQUIPAMENTO', 'TIPO', 'INÍCIO', 'CAUSA']
BRASILIA = dt.timezone(dt.timedelta(hours=-3))
MAX_UPLOAD = 4_000_000
MAX_EXPANDED = 32_000_000
MAX_STRINGS = 8_000_000
MAX_MEMBERS = 256
MAX_RATIO = 200
MAX_ROW = 1_048_576


class ValidationError(ValueError):
    """Mensagem de validação que pode ser apresentada ao responsável."""


def validate_reference(ref):
    if not isinstance(ref, str) or not re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}', ref):
        raise ValidationError('Informe a referência no formato AAAA-MM-DD.')
    try:
        day = dt.date.fromisoformat(ref)
    except ValueError as exc:
        raise ValidationError('Data de referência inválida.') from exc
    if day > dt.datetime.now(BRASILIA).date() + dt.timedelta(days=1):
        raise ValidationError('A referência não pode ser posterior a amanhã.')
    return day.isoformat()


def _checked_archive(raw):
    if not 0 < len(raw) <= MAX_UPLOAD:
        raise ValidationError('Selecione um XLSX de até 4 MB.')
    # Somente os bytes contados são repassados ao openpyxl. Não reabrimos o
    # ZIP de origem, cujos cabeçalhos de tamanho podem ser inconsistentes.
    checked = io.BytesIO()
    total = 0
    names = set()
    with zipfile.ZipFile(io.BytesIO(raw)) as source, zipfile.ZipFile(checked, 'w') as target:
        if len(source.infolist()) > MAX_MEMBERS:
            raise ValidationError('A planilha contém arquivos internos demais.')
        for member in source.infolist():
            name = member.filename.casefold()
            if (name in names or member.flag_bits & 1 or
                    member.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)):
                raise ValidationError('Formato de planilha não suportado.')
            names.add(name)
            limit = min(MAX_EXPANDED - total, MAX_RATIO * member.compress_size)
            if name == 'xl/sharedstrings.xml':
                limit = min(limit, MAX_STRINGS)
            if member.file_size > limit:
                raise ValidationError('Planilha excede o limite de leitura.')
            size = 0
            with source.open(member) as reader, target.open(member.filename, 'w') as writer:
                while chunk := reader.read(65536):
                    size += len(chunk)
                    if size > limit:
                        raise ValidationError('Planilha excede o limite de leitura.')
                    writer.write(chunk)
            if size != member.file_size:
                raise ValidationError('Tamanho de arquivo interno inconsistente.')
            total += size
    # O manifesto também pode indicar outro nome para a tabela de strings.
    # Aqui os tamanhos são do ZIP regravado, calculados a partir dos bytes lidos.
    with zipfile.ZipFile(checked) as archive, archive.open('[Content_Types].xml') as manifest:
        for _, part in ElementTree.iterparse(manifest, forbid_dtd=True):
            if part.get('ContentType') == SHARED_STRINGS:
                path = part.get('PartName', '')[1:]
                if archive.getinfo(path).file_size > MAX_STRINGS:
                    raise ValidationError('Planilha excede o limite de leitura.')
            part.clear()
    checked.seek(0)
    return checked


def _number(value):
    text = str(value).strip()
    if ',' in text:
        if not re.fullmatch(r'(?:[0-9]+|[0-9]{1,3}(?:\.[0-9]{3})+),[0-9]+', text):
            raise ValidationError('valor numérico inválido')
        text = text.replace('.', '').replace(',', '.')
    try:
        number = float(text)
    except ValueError as exc:
        raise ValidationError('valor numérico inválido') from exc
    if not math.isfinite(number) or number < 0:
        raise ValidationError('valor numérico inválido')
    return number


def _start(value):
    text = str(value).strip()
    try:
        if '/' in text:
            day, month, year = text[:10].split('/')
            text = f'{year}-{month}-{day}' + text[10:]
        start = dt.datetime.fromisoformat(text.replace('Z', '+00:00'))
        if start.tzinfo:
            start = start.astimezone(BRASILIA).replace(tzinfo=None)
        return start
    except (ValueError, OverflowError) as exc:
        raise ValidationError('data de início inválida') from exc


def _read_rows(sheet, ref):
    if sheet is None or not hasattr(sheet, 'iter_rows'):
        raise ValidationError('Selecione uma aba ativa com as ocorrências.')
    # Evita expandir as dimensões declaradas até linhas/colunas sem dados.
    sheet.reset_dimensions()
    lines = sheet.iter_rows(values_only=True)
    for n, row in enumerate(lines, 1):
        labels = [str(v).strip().upper() for v in row]
        if all(labels.count(k) == 1 for k in HEAD):
            break
        if n >= 10:
            raise ValidationError('Cabeçalho incompatível com o modelo DEC FEC.')
    else:
        raise ValidationError('Cabeçalho ausente.')
    positions = [labels.index(k) for k in HEAD]
    result = {}
    months = set()
    text_size = 0
    for i, row in enumerate(lines, n + 1):
        if i > MAX_ROW:
            raise ValidationError('Linha fora dos limites do Excel.')
        if all(v is None for v in row):
            continue
        try:
            if len(row) <= max(positions):
                raise ValidationError('campo vazio')
            values = [row[p] for p in positions]
            # Cada referência a uma string compartilhada gera uma cópia no JSON.
            text_size += sum(len(v) for v in values if isinstance(v, str))
            if text_size > MAX_EXPANDED:
                raise ValidationError('texto da planilha excede o limite de leitura')
            if any(v is None or not str(v).strip() for v in values):
                raise ValidationError('campo vazio')
            for p in (0, 4, 5, 6, 8):
                v = values[p]
                values[p] = str(int(v)) if isinstance(v, float) and v.is_integer() else str(v).strip()
            for p in (1, 2, 3):
                values[p] = _number(values[p])
            start = _start(values[7])
            if start.date() > ref:
                raise ValidationError('início posterior à referência')
            values[7] = start.isoformat(sep=' ', timespec='seconds')
            months.add(values[7][:7])
            if values[0] in result:
                raise ValidationError('OC_ID duplicado')
            result[values[0]] = values
        except ValidationError as exc:
            raise ValidationError(f'Linha {i}: {exc}') from exc
    if len(months) != 1:
        raise ValidationError('Envie uma competência por arquivo, com pelo menos uma ocorrência.')
    return months.pop(), result


def parse(raw, ref):
    day = dt.date.fromisoformat(validate_reference(ref))
    if (not xml.DEFUSEDXML or functions.fromstring is not ElementTree.fromstring or
            functions.iterparse is not ElementTree.iterparse):
        raise RuntimeError('O leitor XML seguro não está ativo.')
    try:
        book = load_workbook(_checked_archive(raw), read_only=True, data_only=True, keep_links=False)
        try:
            return _read_rows(book.active, day)
        finally:
            book.close()
    except ValidationError:
        raise
    except (zipfile.BadZipFile, zlib.error, InvalidFileException, DefusedXmlException, EOFError, NotImplementedError,
            ParseError, OSError, KeyError, IndexError, TypeError, ValueError, OverflowError) as exc:
        raise ValidationError('Planilha XLSX inválida ou danificada.') from exc
