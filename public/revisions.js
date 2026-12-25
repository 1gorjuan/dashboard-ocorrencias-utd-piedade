import { date, esc, fmt } from './ui.js';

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
    <div><dt>Saldo de CHI</dt><dd>${displayedBalance}</dd></div>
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

export function revisionsPanel(changes) {
  const revisions = changes.filter(([,before])=>before);
  const logs = revisions.map(change=>{
    const id = esc(change[2][0]);
    return `<p class="log"><button class="link" data-id="${id}">${id}</button> ${historyLine(change)}</p>`;
  }).join('');
  return `<section class="panel"><h2>Histórico de revisões</h2>${revisionSummary(revisions)}
    ${logs || '<p class="empty">Nenhuma revisão nesta seleção. As mudanças aparecem após importar uma atualização.</p>'}</section>`;
}

export function occurrenceHistory(changes,id) {
  const history = changes.filter(([,,after])=>after[0]===id);
  if (!history.length) return '<p>Registro da base inicial.</p>';
  const summary = history.some(([,before])=>before) ? revisionSummary(history) : '';
  return summary+history.map(change=>`<p>${historyLine(change)}</p>`).join('');
}
