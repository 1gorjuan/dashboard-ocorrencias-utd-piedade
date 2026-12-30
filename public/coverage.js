import { date, esc } from './ui.js';

export function monthEnd(month) {
  if (typeof month!=='string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null;
  const [year, monthNumber] = month.split('-').map(Number);
  return new Date(Date.UTC(year,monthNumber,0)).toISOString().slice(0,10);
}

// A extração DEC FEC cobre dias inteiros até a véspera, inclusive nos lotes antigos.
function previousDay(reference) {
  if (typeof reference!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(reference)) return null;
  const day = new Date(reference+'T00:00:00Z');
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0,10)!==reference) return null;
  day.setUTCDate(day.getUTCDate()-1);
  return day.toISOString().slice(0,10);
}

export function monthCoverage(month, imports) {
  const start = month+'-01';
  const end = monthEnd(month);
  if (!end) return {reference:null,cutoff:null,confirmedThrough:null};
  let reference = null, confirmedThrough = null;
  for (const {mes, referencia, confirmedThrough:explicit} of imports) {
    if (mes!==month) continue;
    const previous = previousDay(referencia);
    if (referencia!=null && (!previous || referencia<start)) continue;
    if (referencia && (!reference || referencia>reference)) reference = referencia;
    const limit = previous && previous<end ? previous : end;
    const through = explicit ?? (previous && limit);
    if (typeof through==='string' && /^\d{4}-\d{2}-\d{2}$/.test(through) &&
        through>=start && through<=limit &&
        (!confirmedThrough || through>confirmedThrough)) confirmedThrough = through;
  }
  const cutoff = reference && reference>end ? end : reference;
  return {reference, cutoff, confirmedThrough};
}

export function coverageHeader(month, imports, lastStart) {
  const {reference, cutoff, confirmedThrough} = monthCoverage(month,imports);
  const last = lastStart ? date(lastStart)+' às '+lastStart.slice(11,16) : 'Nenhuma';
  return `<div><dt>Última referência de importação</dt><dd>${reference ? esc(date(reference)) : 'Base inicial sem lote'}</dd></div>
    ${cutoff!==reference ? `<div><dt>Corte da referência</dt><dd>${date(cutoff)}</dd></div>` : ''}
    <div><dt>Cobertura da competência</dt>${confirmedThrough ? `<dd>Confirmada até ${date(confirmedThrough)}</dd>` : '<dd class="unknown">Desconhecida</dd>'}</div>
    <div><dt>Última ocorrência na seleção</dt><dd>${esc(last)}</dd></div>`;
}
