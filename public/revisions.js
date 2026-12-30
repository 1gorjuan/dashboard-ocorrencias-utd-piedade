import { date, esc, fmt, countLabel, icon } from './ui.js';

const chiReduction = (before,after) => before[3]-after[3];

// Cada par antes/depois é uma revisão, mesmo quando o ID se repete em outro lote.
export function chiTotals(changes) {
  let reductions = 0, increases = 0;
  for (const [,before,after] of changes) {
    if (!before) continue;
    const difference = chiReduction(before,after);
    if (difference>0) reductions += difference;
    else increases += Math.abs(difference);
  }
  return {reductions,increases,balance:reductions-increases};
}

export function revisionSummary(changes) {
  const {reductions,increases,balance} = chiTotals(changes);
  // Normalize apenas o zero arredondado, sem perder precisão ao somar as revisões.
  const displayedBalance = fmt(balance).replace(/^-0$/,'0');
  return `<dl class="chiTotals">
    <div><dt>Reduções brutas</dt><dd>${fmt(reductions)}</dd></div>
    <div><dt>Aumentos</dt><dd>${fmt(increases)}</dd></div>
    <div class="${displayedBalance==='0'?'':balance>0?'reduction':'increase'}"><dt>Saldo de CHI</dt><dd>${displayedBalance}</dd></div>
  </dl><p class="chiRule">Saldo = reduções brutas − aumentos. Novas ocorrências ficam fora do cálculo.</p>`;
}

function historyLine([reference,before,after]) {
  const when = esc(date(reference));
  if (!before) return when+' · Primeira importação';
  const difference = chiReduction(before,after);
  const movement = difference===0 ? 'CHI inalterado' :
    (difference>0 ? 'Redução de ' : 'Aumento de ')+fmt(Math.abs(difference));
  return `${when} · CHI ${fmt(before[3])} → ${fmt(after[3])} · ${movement}`;
}

const pageSize = 25;
function historyTable(title,headers,items,page,renderRow,empty) {
  const offset = page*pageSize;
  const rows = items.slice(offset,offset+pageSize);
  if (!rows.length) return `<p class="empty">${empty}</p>`;
  return `<div class="historyTable"><table aria-label="${title}"><thead><tr>
    ${headers.map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row=>`<tr>${renderRow(row).map((value,i)=>
      `<td data-label="${headers[i]}">${value}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    ${items.length>pageSize ? `<div class="pager">
      <span>${offset+1}–${offset+rows.length} de ${fmt(items.length)}</span>
      <button data-history-page="${page-1}" aria-label="Página anterior" ${page?'':'disabled'}>${icon('left')}</button>
      <button data-history-page="${page+1}" aria-label="Próxima página" ${offset+rows.length<items.length?'':'disabled'}>${icon('right')}</button>
    </div>` : ''}`;
}

export function revisionsPanel(changes,page=0) {
  const revisions = changes.filter(([,before])=>before);
  const logs = historyTable('Revisões de CHI',['Ocorrência','Extração','CHI anterior','CHI atual','Movimento'],revisions,page,
    ([reference,before,after])=>{
      const id = esc(after[0]);
      const delta = chiReduction(before,after);
      const movement = delta===0 ? 'CHI inalterado' :
        `<span class="${delta>0?'reduction':'increase'}">${delta>0?'Redução':'Aumento'} de ${fmt(Math.abs(delta))}</span>`;
      return [`<button class="link" data-id="${id}">${id}</button>`,esc(date(reference)),fmt(before[3]),fmt(after[3]),movement];
    },'Nenhuma revisão nesta seleção. As mudanças aparecem após importar uma atualização.');
  return `<section class="panel"><h2 id="historyTitle" tabindex="-1">Histórico de revisões</h2>${revisionSummary(revisions)}${logs}</section>`;
}

export function importsPanel(logs,base,page=0) {
  const table = historyTable('Cargas da competência',['Extração','Novas','Alteradas','Inalteradas'],logs,page,
    log=>[esc(date(log.referencia)),fmt(log.novas),fmt(log.alteradas),fmt(log.inalteradas)],
    'Nenhuma planilha importada nesta competência.');
  return `<section class="panel"><h2 id="historyTitle" tabindex="-1">Cargas da competência</h2>
    ${table}${base ? `<p class="log">Base inicial · ${countLabel(base)}</p>` : ''}</section>`;
}

export function occurrenceHistory(changes,id) {
  const history = changes.filter(([,,after])=>after[0]===id);
  if (!history.length) return '<p>Registro da base inicial.</p>';
  const summary = history.some(([,before])=>before) ? revisionSummary(history) : '';
  return summary+history.map(change=>`<p>${historyLine(change)}</p>`).join('');
}
