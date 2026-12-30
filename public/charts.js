import {esc, icon, fmt, options, date, cause, total, group, averageDurationLabel, countLabel, percent} from './ui.js';
import { inPeriod, variation } from './comparison.js';
import { monthEnd } from './coverage.js';
import { equipmentKey, excessEvents, recurrentEquipment } from './recurrences.js';
import { revisionSummary } from './revisions.js';

export const chartSettings = { chi:true, volume:true, dimension:'4', interval:'hours', measure:'3', comparison:'' };
const rankingLimit = 5;
const pad = n => String(n).padStart(2,'0');
const metric = n => n===null ? '—' : fmt(n);
const rangeLabel = period => date(period.start)+' a '+date(period.end);
const modes = [
  ['samePeriod','Mesmo período do mês anterior'],
  ['fullMonth','Mês anterior completo'],
  ['previousYear','Mesmo período do ano anterior']
];

function comparisonNotice({current,base,unequal,covered}) {
  const notes = [];
  if (unequal) notes.push(`Recortes desiguais (${current.days} e ${base.days} dias).`);
  if (base.count===null) notes.push('Sem dados na base para esta seleção.');
  else if (current.count===null) notes.push('Sem dados no período atual.');
  else if (!current.confirmedThrough || !base.confirmedThrough) {
    const where = current.confirmedThrough ? 'na base' : base.confirmedThrough ? 'no período atual' : 'nos dois períodos';
    notes.push(`Cobertura desconhecida ${where}.`);
  }
  if (base.end<base.requestedEnd) notes.push(`A cobertura da base não alcança ${date(base.requestedEnd)}.`);
  if (!covered) notes.push('Variação indisponível.');
  return notes.length ? `<p class="comparisonNotice">${icon('info')}${notes.join(' ')}</p>` : '';
}
function comparisonControl({mode,current,base},notice) {
  return `<div class="comparison">
    <label for="comparison">Comparar com<span class="select"><select id="comparison" aria-describedby="periods">${options(modes,mode)}</select></span></label>
    <div id="periods" role="status"><span>Indicadores <b>${rangeLabel(current)}</b></span>
      <span>Base <b>${rangeLabel(base)}</b></span>${notice}</div>
  </div>`;
}

const dayIndex = row => Number(row[7].slice(8,10))-1;
function dailyRows(rows,month) {
  const days = Array.from({length:Number(monthEnd(month).slice(8))},()=>[]);
  rows.forEach(r=>days[dayIndex(r)].push(r));
  return days;
}
function spark(values,key) {
  if (values.length<2) return '';
  const peak = Math.max(...values,1);
  const points = values.map((n,i)=>[100*i/(values.length-1), 31-28*n/peak]);
  const path = points.map(([x,y],i) => {
    if (!i) return `M0 ${y}`;
    const [px,py] = points[i-1];
    return `C${(px+x)/2} ${py} ${(px+x)/2} ${y} ${x} ${y}`;
  }).join('');
  return `<svg class="spark" viewBox="0 0 100 38" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="${key}" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".24"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
    <path d="${path}V38H0Z" fill="url(#${key})"/><path d="${path}" fill="none" stroke="currentColor" stroke-width="1.7" vector-effect="non-scaling-stroke"/></svg>`;
}
function comparisonNote(comparison,n,prior) {
  if (prior===null) return 'Sem dados na base';
  if (prior===0) return 'Base zero';
  const delta = variation(comparison,n,prior);
  if (delta===null) return `Base ${fmt(prior)}`;
  const direction = delta>0?'rise':delta<0?'drop':'';
  return `<b class="${direction}">${delta===0?'':icon('up')}${percent(delta)}</b> Base ${fmt(prior)}`;
}
function recurrenceSpark(equipment,period) {
  const counts = Array(period.days).fill(0);
  for (const {events} of equipment) counts[dayIndex(events[1])]++;
  const peak = Math.max(1,...counts);
  const labels = counts.map((n,i)=>`${pad(i+1)}/${period.month.slice(5)} · ${fmt(n)}`);
  const summary = labels.filter((_,i)=>counts[i]).join(', ') || 'Nenhum';
  return `<svg class="spark" viewBox="0 0 ${counts.length} 38" preserveAspectRatio="none" role="img"
    aria-label="Equipamentos que atingiram a segunda ocorrência por dia. ${summary}">
    ${counts.map((n,i)=>`<g><title>${labels[i]} ${n===1?'equipamento':'equipamentos'} com segunda ocorrência</title>
      <rect x="${i}" width="1" height="38" fill="transparent"/>
      <rect x="${i+.12}" y="${35-32*n/peak}" width=".76" height="${32*n/peak}" fill="currentColor"/></g>`).join('')}
    <path d="M0 35H${counts.length}" stroke="currentColor" opacity=".4"/></svg>`;
}
function concentration({rows,chi}) {
  if (!chi) return 'Concentração de CHI indisponível';
  const leaders = group(rows,4,r=>r[3]).slice(0,rankingLimit);
  const share = percent(total(leaders,1)/chi);
  return leaders.length===1 ? `${share} em 1 alimentador` : `${share} nos ${leaders.length} maiores alimentadores`;
}
function indicators(comparison,days,pending,periodFilter) {
  const {current,base} = comparison;
  const equipment = recurrentEquipment(current.rows);
  const repeats = current.count===null ? null : equipment.length;
  const excess = excessEvents(equipment);
  const previousRepeats = base.count===null ? null : recurrentEquipment(base.rows).length;
  const pendingCount = current.count===null ? null : current.rows.filter(pending).length;
  const completion = current.required===null ? 'Sem dados de análises' : current.required===0
    ? 'Sem análises obrigatórias'
    : `${percent((current.required-pendingCount)/current.required)} das obrigatórias concluídas`;
  const cards = [
    {label:'CHI total',glyph:'bolt',color:'green',value:current.chi,action:'data-all',
      detail:concentration(current),note:comparisonNote(comparison,current.chi,base.chi),
      series:()=>spark(days.map(d=>total(d)),'green')},
    {label:'Ocorrências',glyph:'pulse',color:'blue',value:current.count,action:'data-all',
      detail:current.confirmedThrough ? `Média de ${fmt(current.count/current.days)} por dia coberto` : 'Média diária indisponível',
      title:current.confirmedThrough ? '' : 'A média diária exige ao menos um dia completo de cobertura. Confira a data da extração em Importações.',
      note:comparisonNote(comparison,current.count,base.count),series:()=>spark(days.map(d=>d.length),'blue')},
    {label:'Equipamentos reincidentes',glyph:'repeat',color:'purple',value:repeats,action:'data-recurrences',
      title:'Cada equipamento é contado no dia da segunda ocorrência no mesmo alimentador. Os eventos excedentes incluem a segunda ocorrência e as seguintes.',
      detail:repeats===null ? '—' : fmt(excess)+(excess===1?' evento excedente':' eventos excedentes'),
      note:comparisonNote(comparison,repeats,previousRepeats),series:()=>recurrenceSpark(equipment,current)},
    {label:'Análises pendentes',glyph:'clock',color:'orange',value:pendingCount,action:'data-status="pending"',
      detail:completion,note:`<span class="link">Ver análises ${icon('arrow')}</span>`,
      series:()=>spark(days.map(d=>d.filter(pending).length),'orange')}
  ];
  return '<div class="kpis">'+cards.map(({label,glyph,color,value,action,title,detail,note,series})=>{
    const number = metric(value);
    return `<button class="panel kpi ${color}" ${action} ${periodFilter} aria-describedby="periods" ${title?`title="${esc(title)}"`:''}>
      <span class="kpiLabel"><i>${icon(glyph)}</i>${label}</span>
      <span class="metric" style="--digits:${number.length}"><strong>${number}</strong>${value===null?'':series()}</span>
      <span class="note kpiDetail">${detail}</span>
      <span class="note">${note}</span></button>`;
  }).join('')+'</div>';
}

// Round each scale independently, keeping the same five intervals on both axes.
function axis(values) {
  const raw = Math.max(5,...values)/5;
  const base = 10**Math.floor(Math.log10(raw));
  const step = Math.ceil([1,1.2,1.5,2,2.5,3,4,5,6,8,10].find(v=>v*base>=raw)*base);
  return {max:step*5,labels:`<div class="scale">${[5,4,3,2,1,0].map(i=>`<span>${fmt(i*step)}</span>`).join('')}</div>`};
}
function evolution(days,{month,confirmedThrough},drill) {
  const {chi,volume} = chartSettings;
  // Só há zero confirmado até a data de corte. Fora dela, mostre apenas registros reais.
  const through = confirmedThrough ? Number(confirmedThrough.slice(8)) : 0;
  const values = days.map(d=>total(d));
  const left = axis(values);
  const right = axis(days.map(d=>d.length));
  const x = i=>100*(i+.5)/days.length;
  const y = i=>100-100*values[i]/left.max;
  const path = days.slice(0,through).map((_,i)=>{
    if (!i) return `M${x(i)} ${y(i)}`;
    const mid = (x(i-1)+x(i))/2;
    return `C${mid} ${y(i-1)} ${mid} ${y(i)} ${x(i)} ${y(i)}`;
  }).join('');
  const line = `<svg class="line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="area" x2="0" y2="1"><stop stop-color="var(--green)" stop-opacity=".18"/><stop offset="1" stop-color="var(--green)" stop-opacity=".02"/></linearGradient></defs>
    <path d="${path}V100H${x(0)}Z" fill="url(#area)"/>
    <path d="${path}" stroke="var(--surface)" fill="none" stroke-width="5" vector-effect="non-scaling-stroke"/>
    <path d="${path}" stroke="var(--green)" fill="none" stroke-width="2.6" vector-effect="non-scaling-stroke"/></svg>`;
  const controls = [['chi','CHI'],['volume','Ocorrências']].map(([key,label])=>
    `<button data-series="${key}" aria-pressed="${chartSettings[key]}" title="Exibir ou ocultar ${label}"><i></i>${label}</button>`).join('');
  const buttons = days.map((day,i)=>{
    const label = pad(i+1)+'/'+month.slice(5);
    const extra = i<through ? '' : confirmedThrough ? ' · Pós-corte' : ' · Cobertura desconhecida';
    if (!day.length && extra) {
      return `<button class="uncovered" disabled aria-label="${label} · Sem cobertura confirmada"></button>`;
    }
    const peak = day.reduce((best,r)=>!best || best[3]<r[3]?r:best,null);
    const tooltip = `<span class="tip"><b>${label} · ${countLabel(day.length)}${extra}</b>
      <strong>CHI ${fmt(values[i])}</strong>${peak?`<span>Maior impacto · ${esc(peak[0])} (${fmt(peak[3])} CHI)</span><span>${esc(peak[4])} · ${esc(cause(peak[8]))}</span>`:''}</span>`;
    return `<button ${extra?'class="uncovered"':''} data-drill="${drill('Dia '+label,r=>r[7].slice(8,10)===pad(i+1))}" aria-label="${label}, ${countLabel(day.length)}, CHI ${fmt(values[i])}${extra}">
      ${volume?`<i class="column" style="height:${day.length/right.max*100}%"></i>`:''}
      ${chi?`<i class="point" style="left:${x(i)}%;top:${y(i)}%"></i>`:''}${tooltip}</button>`;
  }).join('');
  const ticks = days.map((_,i)=>`<span style="left:${x(i)}%">${pad(i+1)}</span>`).join('');
  const note = through===days.length ? '' : `<p class="coverageKey">${through
    ? 'Dias após o corte de '+date(confirmedThrough).slice(0,5)
    : 'Cobertura desconhecida'} · Apenas registros disponíveis</p>`;
  return `<section class="panel evolution"><div class="panelHead"><h2>Evolução diária</h2><div class="legend">${controls}</div></div>
    ${note}<div class="plot">${chi?left.labels:''}<div class="dayWindow"><div class="graph" style="--days:${days.length}">
      ${'<div class="gridLine"></div>'.repeat(6)}
      ${chi && through>1?line:''}<div class="days">${buttons}</div><div class="ticks">${ticks}</div></div></div>${volume?right.labels:''}</div>
    <div class="dayNav" hidden>
      <button data-shift="-1" aria-label="Dias anteriores">${icon('left')}</button>
      <span></span>
      <button data-shift="1" aria-label="Próximos dias">${icon('right')}</button>
    </div></section>`;
}
function updateDayRange(viewport) {
  const nav = viewport.closest('.evolution').querySelector('.dayNav');
  const total = viewport.querySelector('.days').childElementCount;
  const width = viewport.scrollWidth/total;
  const first = Math.max(0,Math.round(viewport.scrollLeft/width));
  const last = Math.min(total,first+Math.round(viewport.clientWidth/width));
  nav.hidden = first===0 && last===total;
  const range = `Dias ${pad(first+1)} a ${pad(last)} de ${total}`;
  const label = nav.querySelector('span');
  if (label.textContent!==range) label.textContent = range;
  const focused = nav.contains(document.activeElement);
  nav.firstElementChild.disabled = first===0;
  nav.lastElementChild.disabled = last===total;
  if (focused && !nav.hidden && !nav.contains(document.activeElement)) {
    nav.querySelector('button:enabled')?.focus({preventScroll:true});
  }
}
export function syncDayChart(root) {
  const viewport = root.querySelector('.dayWindow');
  if (!viewport?.clientWidth) return;
  // Ajuste o gráfico a um número inteiro de dias, sem cortar o último rótulo.
  const minWidth = parseFloat(getComputedStyle(viewport).getPropertyValue('--day-width'));
  const visible = Math.max(1,Math.floor(viewport.clientWidth/minWidth));
  viewport.querySelector('.graph').style.setProperty('--cell',viewport.clientWidth/visible+'px');
  const day = viewport.querySelector('button:focus');
  if (day) {
    revealDay(day,viewport);
    positionDayTip(day);
  }
  updateDayRange(viewport);
}
function revealDay(day,viewport) {
  if (day.offsetLeft<viewport.scrollLeft-1 ||
      day.offsetLeft+day.offsetWidth>viewport.scrollLeft+viewport.clientWidth+1) {
    viewport.scrollLeft = day.offsetLeft-(viewport.clientWidth-day.offsetWidth)/2;
  }
}
function donut(rows,drill) {
  const data = group(rows,8);
  const items = data.slice(0,4);
  const rest = new Set(data.slice(4).map(([name])=>name));
  if (rest.size) items.push([null,data.slice(4).reduce((n,[,v])=>n+v,0)]);
  let offset = 0;
  const slices = [], labels = [];
  items.forEach(([key,n],i)=>{
    const label = key===null?'Outras causas':cause(key);
    const fraction = n/rows.length;
    const index = drill(label,r=>key===null?rest.has(r[8]):r[8]===key);
    const gap = items.length===1 ? 0 : Math.min(.65, fraction*20);
    slices.push(`<circle data-slice="${i}" data-drill="${index}" cx="50" cy="50" r="42" pathLength="100"
      stroke="var(--slice${i})" stroke-dasharray="${fraction*100-gap} 100" stroke-dashoffset="-${offset}" />`);
    offset += fraction*100;
    labels.push(`<button data-slice="${i}" data-drill="${index}" data-count="${n}" title="${esc(label)} · ${countLabel(n)}">
      <i style="background:var(--slice${i})"></i><span>${esc(label)}</span><b>${percent(fraction)}</b></button>`);
  });
  return `<section class="panel causes"><div class="panelHead"><h2>Ocorrências por causa</h2></div>
    <div class="breakdown"><div class="donut"><svg viewBox="0 0 100 100" aria-hidden="true">${slices.join('')}</svg>
    <div><strong>${fmt(rows.length)}</strong><small><span>${rows.length===1?'Ocorrência':'Ocorrências'}</span><br>na competência</small></div></div>
    <div class="categories">${labels.join('')}</div></div></section>`;
}
function highlightSlice(target) {
  const section = target?.closest('.causes');
  if (!section) return;
  const index = target.closest('[data-slice]')?.dataset.slice;
  const label = section.querySelector(`button[data-slice="${index}"]`);
  const center = section.querySelector('.donut strong');
  center.dataset.total ??= center.textContent;
  center.textContent = label ? fmt(+label.dataset.count) : center.dataset.total;
  section.querySelector('.donut small span').textContent = center.textContent==='1'?'Ocorrência':'Ocorrências';
  section.querySelectorAll('[data-slice]').forEach(item=>item.classList.toggle('dim',!!label && item.dataset.slice!==index));
}
export function bindChartEvents(root) {
  let lastWidth;
  new ResizeObserver(([entry])=>{
    if (entry.contentRect.width===lastWidth) return;
    lastWidth = entry.contentRect.width;
    requestAnimationFrame(()=>syncDayChart(root));
  }).observe(root);
  root.addEventListener('click',e=>{
    const move = e.target.closest('[data-shift]');
    if (move) {
      const viewport = move.closest('.evolution').querySelector('.dayWindow');
      viewport.scrollLeft += Number(move.dataset.shift)*viewport.clientWidth;
    }
  });
  for (const name of ['pointerover','focusin']) root.addEventListener(name,e=>{
    highlightSlice(e.target);
    const day = e.target.closest('.days button:enabled');
    if (day) {
      if (name==='focusin') revealDay(day,day.closest('.dayWindow'));
      day.querySelector('.tip').hidden = false;
      positionDayTip(day);
    }
  });
  for (const name of ['pointerout','focusout']) root.addEventListener(name,e=>highlightSlice(e.target.closest('.causes')));
  root.addEventListener('scroll',e=>{
    if (e.target.matches('.dayWindow')) {
      updateDayRange(e.target);
      const day = e.target.querySelector('button:is(:hover,:focus-visible):enabled');
      if (day) positionDayTip(day);
    }
  },true);
  root.addEventListener('keydown',e=>{
    if (e.key==='Escape') {
      for (const tip of root.querySelectorAll('.tip')) tip.hidden = true;
    }
    if (!e.target.matches('.days button') || !['ArrowLeft','ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const days = [...e.target.parentElement.querySelectorAll('button:enabled')];
    days[days.indexOf(e.target)+(e.key==='ArrowLeft'?-1:1)]?.focus({preventScroll:true});
  });
}
function positionDayTip(day) {
  // Mantenha a dica na parte visível do gráfico, inclusive após rolar pelo teclado.
  const viewport = day.closest('.dayWindow');
  const tip = day.querySelector('.tip');
  const left = viewport.scrollLeft;
  const right = left+viewport.clientWidth;
  const x = day.offsetLeft;
  tip.style.left = (x>(left+right)/2
    ? Math.max(left,x-tip.offsetWidth-6)
    : Math.min(right-tip.offsetWidth,x+day.offsetWidth+6))+'px';
}

function ranking(rows,drill) {
  const dim = +chartSettings.dimension;
  const chi = chartSettings.measure==='3';
  const sum = chi?total(rows):rows.length;
  const keyOf = dim===5 ? equipmentKey : r=>r[dim];
  const data = group(rows,keyOf,r=>chi?r[3]:1).slice(0,rankingLimit);
  const fields = [['4','Alimentador'],['8','Causa'],['5','Equipamento']];
  return `<section class="panel ranking"><div class="panelHead"><div class="rankTitle"><h2 aria-label="Ranking de ${chi?'CHI':'ocorrências'}">Ranking de</h2>
    <label class="select"><select id="measure" aria-label="Indicador do ranking">${options([['3','CHI'],['count','ocorrências']],chartSettings.measure)}</select></label></div>
    <label class="select"><select id="dimension" aria-label="Agrupar ranking">${options(fields,chartSettings.dimension)}</select></label></div>
    <div class="bars">${data.map(([key,n])=>{
      const [feeder,code] = dim===5 ? JSON.parse(key) : [];
      const label = dim===5 ? `${code} · ${feeder}` : dim===8 ? cause(key) : key;
      const name = dim===5 ? `<span class="rankEquipment">${esc(code)}<small>${esc(feeder)}</small></span>` : `<span>${esc(label)}</span>`;
      return `<button data-drill="${drill(label,r=>keyOf(r)===key)}" title="${esc(label)} · ${percent(n/(sum||1))} do total">
        ${name}<i class="track"><i style="width:${100*n/(data[0][1]||1)}%"></i></i>
        <strong>${fmt(n)}</strong><small>${percent(n/(sum||1))}</small></button>`;
    }).join('')}</div></section>`;
}
function distribution(rows,drill) {
  const hours = chartSettings.interval==='hours';
  const week = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
  const index = r=>hours?Math.floor(Number(r[7].slice(11,13))/3):new Date(r[7].slice(0,10)+'T12:00:00').getDay();
  const bins = Array(hours?8:7).fill(0);
  rows.forEach(r=>bins[index(r)]++);
  const peak = Math.max(1,...bins);
  return `<section class="panel distribution"><div class="panelHead"><h2>Ocorrências por ${hours?'horário':'dia'}</h2>
    <label class="select"><select id="interval" aria-label="Intervalo">${options([['hours','Horário'],['days','Dia da semana']],chartSettings.interval)}</select></label></div>
    <div class="histogram">${bins.map((n,i)=>{
      const label = hours ? pad(i*3)+'h – '+pad(i*3+2)+'h59' : week[i];
      return `<button data-drill="${drill(label,r=>index(r)===i)}" title="${label} · ${countLabel(n)}" aria-description="${label}, ${countLabel(n)}">
        <b>${n}</b><i style="--share:${n/peak*100}%"></i><span>${hours?pad(i*3)+'h':week[i]}</span></button>`;
    }).join('')}</div></section>`;
}
function performance({current,base},changes,notice) {
  const revisions = changes.filter(([,,after])=>inPeriod(after,current));
  return `<section class="panel performance"><div class="panelHead"><h2>Desempenho operacional</h2></div>
    <div class="tablewrap"><table><thead><tr><th>Período</th><th>Ocorrências</th><th>CHI</th><th>${averageDurationLabel}</th><th>Análises obrigatórias</th></tr></thead>
    <tbody>${[['Atual',current],['Base',base]].map(([label,p])=>
      `<tr><td>${label}<small>${rangeLabel(p)}</small></td>
        <td data-label="Ocorrências">${metric(p.count)}</td><td data-label="CHI">${metric(p.chi)}</td>
        <td data-label="${averageDurationLabel}">${metric(p.average)}</td><td data-label="Análises obrigatórias">${metric(p.required)}</td></tr>`
    ).join('')}</tbody></table></div>
    ${notice}<h3>Revisões de CHI no período atual</h3>${revisionSummary(revisions)}</section>`;
}
export function overview(rows,comparison,changes,pending,drill,recent) {
  const {current} = comparison;
  const month = current.month;
  const days = dailyRows(rows,month);
  const outside = rows.length-current.rows.length;
  const notice = comparisonNotice(comparison);
  const scope = outside ? `<p class="scopeNote">${icon('info')}Os gráficos e as listas incluem ${countLabel(outside)} após o corte de ${date(current.end).slice(0,5)}. Os indicadores e a comparação usam apenas o período confirmado.</p>` : '';
  const periodFilter = outside
    ? `data-period="${drill(rangeLabel(current),r=>inPeriod(r,current))}"` : '';
  return comparisonControl(comparison,notice)+indicators(comparison,days.slice(0,current.days),pending,periodFilter)+
    scope+`<div class="plots">${evolution(days,current,drill)}${donut(rows,drill)}${ranking(rows,drill)}${distribution(rows,drill)}</div>`+
    recent+performance(comparison,changes,notice);
}
