import { monthCoverage, monthEnd } from './coverage.js';
import { mandatory, total } from './ui.js';

export function inPeriod(row, period) {
  const day = row[7].slice(0,10);
  return day>=period.start && day<=period.end;
}

function period(month, requestedEnd, confirmedThrough, rows) {
  const end = confirmedThrough && confirmedThrough<requestedEnd ? confirmedThrough : requestedEnd;
  const range = {month,start:month+'-01',end,requestedEnd,days:Number(end.slice(8)),confirmedThrough};
  const events = rows.filter(row=>inPeriod(row,range));
  // Sem cobertura, uma seleção vazia não comprova que houve zero ocorrências.
  const available = !!confirmedThrough || events.length>0;
  return {
    ...range, rows:events,
    count:available ? events.length : null,
    chi:available ? total(events) : null,
    required:available ? events.filter(mandatory).length : null,
    average:events.length ? total(events,2)/events.length : null
  };
}

// As linhas já respeitam o alimentador. A cobertura é sempre da competência inteira.
export function comparePeriods({month,imports=[],rows=[],mode}) {
  if (!monthEnd(month)) return null;
  const {confirmedThrough} = monthCoverage(month,imports);
  const last = monthEnd(month);
  const current = period(month,confirmedThrough || last,confirmedThrough,rows);
  if (!mode) mode = current.end<last ? 'samePeriod' : 'fullMonth';

  const [year,number] = month.split('-').map(Number);
  const offset = mode==='previousYear' ? 12 : 1;
  const previous = new Date(Date.UTC(year,number-1-offset,1)).toISOString().slice(0,7);
  const limit = monthEnd(previous);
  const sameDay = previous+current.end.slice(7);
  const requestedEnd = mode==='fullMonth' || sameDay>limit ? limit : sameDay;
  const base = period(previous,requestedEnd,monthCoverage(previous,imports).confirmedThrough,rows);
  const covered = !!current.confirmedThrough && !!base.confirmedThrough && base.end===requestedEnd;
  return {mode,current,base,covered,unequal:current.days!==base.days};
}

export function variation(comparison,value,prior) {
  if (!comparison.covered || !Number.isFinite(value) || !Number.isFinite(prior) || prior===0) return null;
  const delta = (value-prior)/prior;
  return Number.isFinite(delta*100) ? delta : null;
}
