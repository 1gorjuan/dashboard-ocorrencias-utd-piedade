import {el, esc, icon, fmt, options, monthName, cause, total, group, mandatory} from './ui.js';

export const chartSettings = { chi:true, volume:true, dimension:'4', interval:'hours', measure:'3' };
const pct = fraction => (100*fraction).toLocaleString('pt-BR',{maximumFractionDigits:1})+'%';
const pad = n => String(n).padStart(2,'0');
const repeated = rows => group(rows,5).filter(([,count])=>count>1).length;
function dailyRows(rows,month) {
  const [y,m] = month.split('-').map(Number);
  const days = Array.from({length:new Date(y,m,0).getDate()},()=>[]);
  rows.forEach(r=>days[Number(r[7].slice(8,10))-1].push(r));
  return days;
}
function spark(values,key) {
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
function indicators(rows,days,previous,past,pending,drill) {
  const counts = new Map(group(rows,5));
  const cards = [
    ['CHI total','bolt','green',total(rows),total(past),d=>total(d),'data-all'],
    ['Ocorrências','pulse','blue',rows.length,past.length,d=>d.length,'data-all'],
    ['Reincidentes','repeat','purple',repeated(rows),repeated(past),d=>d.filter(r=>counts.get(r[5])>1).length,
      `data-drill="${drill('Equipamentos com 2 ou mais ocorrências',r=>counts.get(r[5])>1)}"`],
    ['Análises pendentes','clock','orange',rows.filter(pending).length,null,d=>d.filter(pending).length,'data-status="pending"']
  ];
  return '<div class="kpis">'+cards.map(([label,glyph,color,n,prior,series,action])=>{
    const delta = prior ? (n-prior)/prior : null;
    const compare = delta===null ? 'Sem comparação' : `<b class="${delta>0?'rise':delta<0?'drop':''}">${delta===0?'':icon('up')}${pct(Math.abs(delta))}</b> vs. ${monthName(previous).split(' ')[0].toLowerCase()}`;
    const note = prior===null ? `<span class="link">Ver análises ${icon('arrow')}</span>` : compare;
    return `<button class="panel kpi ${color}" ${action} ${color==='purple'?'title="Equipamentos com duas ou mais ocorrências. O gráfico mostra os eventos desses equipamentos por dia."':''}>
      <span class="kpiLabel"><i>${icon(glyph)}</i>${label}</span>
      <span class="metric"><strong>${fmt(n)}</strong>${spark(days.map(series),color)}</span>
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
function evolution(days,month,drill) {
  const {chi,volume} = chartSettings;
  const values = days.map(d=>total(d));
  const left = axis(values);
  const right = axis(days.map(d=>d.length));
  const x = i=>100*(i+.5)/days.length;
  const y = i=>100-100*values[i]/left.max;
  const path = days.map((_,i)=>{
    if (!i) return `M${x(i)} ${y(i)}`;
    const mid = (x(i-1)+x(i))/2;
    return `C${mid} ${y(i-1)} ${mid} ${y(i)} ${x(i)} ${y(i)}`;
  }).join('');
  const line = `<svg class="line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="area" x2="0" y2="1"><stop stop-color="var(--green)" stop-opacity=".18"/><stop offset="1" stop-color="var(--green)" stop-opacity=".02"/></linearGradient></defs>
    <path d="${path}V100H${x(0)}Z" fill="url(#area)"/>
    <path d="${path}" stroke="var(--green)" fill="none" stroke-width="2.6" vector-effect="non-scaling-stroke"/></svg>`;
  const controls = [['chi','CHI'],['volume','Ocorrências']].map(([key,label])=>
    `<button data-series="${key}" aria-pressed="${chartSettings[key]}" title="Exibir ou ocultar ${label}"><i></i>${label}</button>`).join('');
  const buttons = days.map((day,i)=>{
    const label = pad(i+1)+'/'+month.slice(5);
    const peak = day.reduce((best,r)=>!best || best[3]<r[3]?r:best,null);
    const tooltip = `<span class="tip" style="${i<days.length/2?'right':'left'}:0"><b>${label} · ${day.length} ocorrências</b>
      <strong>CHI ${fmt(values[i])}</strong>${peak?`<span>Maior impacto · ${esc(peak[0])} (${fmt(peak[3])} CHI)</span><span>${esc(peak[4])} · ${esc(cause(peak[8]))}</span>`:''}</span>`;
    return `<button data-drill="${drill('Dia '+label,r=>r[7].slice(8,10)===pad(i+1))}" aria-label="${label}, ${day.length} ocorrências, CHI ${fmt(values[i])}">
      ${volume?`<i class="column" style="height:${day.length/right.max*100}%"></i>`:''}
      ${chi?`<i class="point" style="left:${x(i)}%;top:${y(i)}%"></i>`:''}${tooltip}</button>`;
  }).join('');
  const ticks = [1,5,10,15,20,25,days.length].map(d=>`<span style="left:${x(d-1)}%">${pad(d)}</span>`).join('');
  return `<section class="panel evolution"><div class="panelHead"><h2>Evolução diária</h2><div class="legend">${controls}</div></div>
    <div class="plot">${chi?left.labels:''}<div class="graph">
      ${'<div class="gridLine"></div>'.repeat(6)}
      ${chi?line:''}<div class="days">${buttons}</div><div class="ticks">${ticks}</div></div>${volume?right.labels:''}</div></section>`;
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
    labels.push(`<button data-slice="${i}" data-drill="${index}" data-count="${n}" title="${esc(label)} · ${n} ocorrências">
      <i style="background:var(--slice${i})"></i><span>${esc(label)}</span><b>${pct(fraction)}</b></button>`);
  });
  return `<section class="panel causes"><div class="panelHead"><h2>Ocorrências por causa</h2></div>
    <div class="breakdown"><div class="donut"><svg viewBox="0 0 100 100" aria-hidden="true">${slices.join('')}</svg>
    <div><strong>${fmt(rows.length)}</strong><small>Ocorrências</small></div></div>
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
  section.querySelectorAll('[data-slice]').forEach(item=>item.classList.toggle('dim',!!label && item.dataset.slice!==index));
}
for (const name of ['pointerover','focusin']) document.addEventListener(name,e=>highlightSlice(e.target));
for (const name of ['pointerout','focusout']) document.addEventListener(name,e=>highlightSlice(e.target.closest('.causes')));

function ranking(rows,drill) {
  const dim = +chartSettings.dimension;
  const chi = chartSettings.measure==='3';
  const sum = chi?total(rows):rows.length;
  const data = group(rows,dim,r=>chi?r[3]:1).slice(0,5);
  const fields = [['4','Alimentador'],['8','Causa'],['5','Equipamento']];
  return `<section class="panel ranking"><div class="panelHead"><h2>Ranking de
    <label class="select"><select id="measure" aria-label="Indicador do ranking">${options([['3','CHI'],['count','ocorrências']],chartSettings.measure)}</select></label></h2>
    <label class="select"><select id="dimension" aria-label="Agrupar ranking">${options(fields,chartSettings.dimension)}</select></label></div>
    <div class="bars">${data.map(([key,n])=>{
      const label = dim===8 ? cause(key) : key;
      return `<button data-drill="${drill(label,r=>r[dim]===key)}" title="${esc(label)} · ${pct(n/(sum||1))} do total">
        <span>${esc(label)}</span><i class="track"><i style="width:${100*n/(data[0][1]||1)}%"></i></i>
        <strong>${fmt(n)}</strong><small>${pct(n/(sum||1))}</small></button>`;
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
      return `<button data-drill="${drill(label,r=>index(r)===i)}" title="${label} · ${n} ocorrências" aria-label="${label}, ${n} ocorrências">
        <b>${n}</b><i style="height:${n/peak*74}%"></i><span>${hours?pad(i*3)+'h':week[i]}</span></button>`;
    }).join('')}</div></section>`;
}
function performance(month,rows,previous,past,changes) {
  const saved = changes.reduce((n,[,a,b])=>n+(a?Math.max(0,a[3]-b[3]):0),0);
  return `<section class="panel performance"><div class="panelHead"><h2>Desempenho operacional</h2><strong>CHI salvo · ${fmt(saved)}</strong></div>
    <div class="tablewrap"><table><thead><tr><th>Competência</th><th>Ocorrências</th><th>CHI</th><th>Duração média</th><th>Análises obrigatórias</th></tr></thead>
    <tbody>${[[month,rows],...(past.length?[[previous,past]]:[])].map(([m,list])=>
      `<tr><td>${monthName(m)}</td><td data-label="Ocorrências">${fmt(list.length)}</td><td data-label="CHI">${fmt(total(list))}</td><td data-label="Duração média">${fmt(total(list,2)/list.length)}</td><td data-label="Análises obrigatórias">${list.filter(mandatory).length}</td></tr>`
    ).join('')}</tbody></table></div>
    <p>${!past.length?'Sem dados do mês anterior nesta seleção. ':''}Meses em andamento podem ter dados parciais. A duração usa a unidade registrada na planilha.</p></section>`;
}
export function overview(rows,all,changes,pending,drill,recent) {
  const month = el('month').value;
  const feeder = el('feeder').value;
  const prev = new Date(month+'-15T12:00:00Z');
  prev.setUTCMonth(prev.getUTCMonth()-1);
  const previous = prev.toISOString().slice(0,7);
  const past = all.filter(r=>r[7].startsWith(previous)&&(!feeder||r[4]===feeder));
  const days = dailyRows(rows,month);
  return indicators(rows,days,previous,past,pending,drill)+
    `<div class="plots">${evolution(days,month,drill)}${donut(rows,drill)}${ranking(rows,drill)}${distribution(rows,drill)}</div>`+
    recent+performance(month,rows,previous,past,changes);
}
