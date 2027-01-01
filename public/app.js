import { el, esc, fmt, icon, options, monthName, date, start, cause, normalize, mandatory, durationLabel, countLabel, percent, preference, onSearch } from './ui.js';
import { overview, chartSettings, bindChartEvents, syncDayChart } from './charts.js';
import { dashboard, request, matches } from './data.js';
import { coverageHeader, monthCoverage } from './coverage.js';
import { comparePeriods } from './comparison.js';
import { substation, renderRecurrences } from './recurrences.js';
import { revisionsPanel, importsPanel, occurrenceHistory } from './revisions.js';
import { setupCalculator } from './calculator.js';

const pages = {
  geral:'Visão geral', ocorrencias:'Ocorrências', reincidentes:'Reincidentes', analises:'Análises',
  calculadora:'Calculadora de carregamento', revisoes:'Revisões', importacoes:'Importações'
};
const sections = { Monitoramento:['geral','ocorrencias','reincidentes','analises','calculadora'], Gestão:['revisoes','importacoes'] };
const mobile = matchMedia('(max-width: 850px)');
const tables = { ocorrencias:tableState(), analises:tableState() };
function tableState() {
  return { page:0, size:15, term:'', status:'', sort:null, direction:-1, filter:null };
}
let db, source, reviewed, view, selection, filters, cardFilter, confirmedThrough;
let historyPage = 0;
let searchData;
const afterCutoff = row => confirmedThrough && row[7].slice(0,10)>confirmedThrough;
const marker = row => afterCutoff(row) ? '<span class="afterCutoff">Pós-corte</span>' : '';
const pending = r => mandatory(r) && !reviewed.has(r[0]);
const statuses = [
  ['', 'Todas'], ['pending','Pendentes'], ['required','Obrigatórias'], ['done','Analisadas'], ['optional','Opcionais sem análise']
];
function status(r) {
  if (reviewed.has(r[0])) return 'done';
  return mandatory(r) ? 'pending' : 'optional';
}
function badge(r) {
  return `<span class="badge ${status(r)}">${{pending:'Pendente',done:'Analisada',optional:'Opcional'}[status(r)]}</span>`;
}
document.querySelectorAll('[data-icon]').forEach(item => item.innerHTML = icon(item.dataset.icon));
bindChartEvents(el('content'));
const nav = document.querySelector('nav');
nav.innerHTML = Object.entries(sections).map(([section,keys]) =>
  `<h2>${section}</h2>`+keys.map(key => `<a href="#${key}" title="${pages[key]}" aria-label="${pages[key]}">
    ${icon(key==='reincidentes'?'repeat':key)}<span>${pages[key]}</span>${key==='analises'?' <b id="pendingCount" hidden></b>':''}</a>`).join('')
).join('');
function menu(open) {
  const drawer = mobile.matches;
  document.body.classList.toggle('compact', !drawer && !open);
  document.body.classList.toggle('drawer', drawer && open);
  el('shade').hidden = !(drawer && open);
  el('sidebar').inert = drawer && !open;
  document.querySelector('main').inert = drawer && open;
  const label = open ? 'Recolher menu' : 'Abrir menu';
  el('toggle').title = label;
  el('toggle').setAttribute('aria-label', label);
  el('toggle').setAttribute('aria-expanded', String(open));
  if (drawer && open) el('closeMenu').focus();
}
const initMenu = () => menu(!mobile.matches && preference('utd-menu') !== 'compact');
initMenu();
mobile.onchange = initMenu;
el('toggle').onclick = () => {
  const open = el('toggle').getAttribute('aria-expanded') !== 'true';
  menu(open);
  if (!mobile.matches) preference('utd-menu',open?'open':'compact');
};
function closeDrawer() {
  if (document.body.classList.contains('drawer')) {
    menu(false);
    el('toggle').focus();
  }
}
el('closeMenu').onclick = el('shade').onclick = closeDrawer;
function theme(dark) {
  document.documentElement.dataset.theme = dark?'dark':'light';
  el('theme').title = dark?'Ativar modo claro':'Ativar modo escuro';
  el('theme').setAttribute('aria-pressed', String(dark));
}
theme(preference('utd-theme')==='dark');
el('theme').onclick = () => {
  theme(document.documentElement.dataset.theme !== 'dark');
  preference('utd-theme',document.documentElement.dataset.theme);
};

function route() {
  const initial = !view;
  historyPage = 0;
  const key = location.hash.slice(1);
  view = Object.hasOwn(pages,key) ? key : 'geral';
  if (cardFilter?.view!==view) cardFilter = null;
  el('title').textContent = view==='reincidentes' ? 'Equipamentos reincidentes' : pages[view];
  const calculator = view === 'calculadora';
  el('calculator').hidden = !calculator;
  el('content').hidden = calculator;
  document.querySelector('.filters').hidden = calculator;
  if (calculator) el('title').textContent = sections.Monitoramento.indexOf(view) + 1 + '. ' + pages[view];
  el('crumb').textContent = pages[view];
  el('section').textContent = sections.Gestão.includes(view) ? 'Gestão' : 'Monitoramento';
  el('feederLabel').hidden = view === 'importacoes';
  el('stationLabel').hidden = view !== 'reincidentes';
  if (view!=='reincidentes' && el('station').value) {
    el('station').value = '';
    feeders();
  }
  document.title = el('title').textContent+' · UTD Piedade';
  for (const link of nav.querySelectorAll('a')) {
    if (link.hash === '#'+view) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  closeDrawer();
  render();
  if (!initial) el('title').focus({preventScroll:true});
  window.scrollTo(0,0);
}
function go(key,period) {
  if (period) cardFilter = {view:key,...period};
  if (location.hash === '#'+key) route();
  else location.hash = key;
}
window.onhashchange = route;
el('sidebar').addEventListener('click', e => {
  if (e.target.closest('a')?.hash === location.hash) route();
});
function feeders() {
  const items = [...new Set(db.rows.filter(r=>r[7].startsWith(el('month').value)).map(r=>r[4]))].sort();
  const stations = [...new Set(items.map(substation))].sort();
  el('station').innerHTML = options([['','Todas as subestações'],...stations.map(s=>[s,s])],el('station').value);
  const station = el('station').value;
  const available = items.filter(f=>!station || substation(f)===station);
  el('feeder').innerHTML = options([['','Todos os alimentadores'],...available.map(f=>[f,f])],el('feeder').value);
}
function resetTables() {
  historyPage = 0;
  cardFilter = null;
  for (const state of Object.values(tables)) {
    state.page = 0;
    state.filter = null;
  }
}
el('station').onchange = () => { feeders(); resetTables(); render(); };
el('feeder').onchange = () => { resetTables(); render(); };
function loading(active) {
  el('content').setAttribute('aria-busy',String(active));
  for (const id of ['month','feeder','station','search']) el(id).disabled = active || !db?.rows.length;
  el('upload').disabled = active;
}
el('month').onchange = async () => {
  const month = el('month').value;
  loading(true);
  // Durante a troca, mantenha o mês exibido coerente com as linhas em memória.
  el('month').value = db.month;
  try {
    await load(month,source);
  } catch (error) {
    notify(error.message);
  } finally {
    loading(false);
  }
};
async function load(month,existing) {
  const next = existing || await dashboard(Boolean(source));
  if (!next.months.includes(month)) month = next.months[0];
  const data = month ? await next.select(month) : {rows:[],imports:[],changes:[]};
  source = next;
  reviewed = source.reviewed;
  db = {...data,month,managed:source.managed};
  if (!existing) searchData = null;
  el('month').innerHTML = month ? options(source.months.map(m=>[m,monthName(m)]),month) : '<option value="">Competência</option>';
  chartSettings.comparison = '';
  if (month) feeders();
  resetTables();
  render();
}
function render() {
  if (!db) return;
  const content = el('content');
  const month = el('month').value;
  const feeder = el('feeder').value;
  const inFeeder = r => !feeder || r[4]===feeder;
  const rows = feeder ? db.rows.filter(inFeeder) : db.rows;
  selection = rows.filter(r=>r[7].startsWith(month));
  const count = selection.filter(pending).length;
  confirmedThrough = monthCoverage(month,db.imports).confirmedThrough;
  if (cardFilter) selection = selection.filter(cardFilter.test);
  const changes = db.changes.filter(([,,r])=>inFeeder(r) && r[7].startsWith(month));
  el('pendingCount').hidden = !count;
  el('pendingCount').textContent = fmt(count);
  const label = countLabel(count,'análise obrigatória pendente','análises obrigatórias pendentes')+' na competência, sem o filtro de período';
  el('pendingCount').title = label;
  el('pendingCount').parentElement.setAttribute('aria-label',count ? 'Análises '+countLabel(count,'pendente')+' na competência' : 'Análises');
  const coverage = el('coverage');
  coverage.hidden = !db.rows.length || view === 'calculadora';
  if (view === 'calculadora') return;
  if (!db.rows.length) {
    content.innerHTML = '<div class="panel empty">Importe uma planilha para visualizar as ocorrências. <button class="link" data-upload>Importar planilha</button></div>';
    return;
  }
  const station = el('station').value;
  let visible = selection;
  if (view==='importacoes') visible = db.rows.filter(r=>r[7].startsWith(month));
  else if (station) visible = selection.filter(r=>substation(r[4])===station);
  // Os filtros preservam a ordem decrescente de início definida em load().
  const summary = coverageHeader(month,db.imports,visible[0]?.[7]);
  if (coverage.innerHTML!==summary) coverage.innerHTML = summary;
  if (view==='geral') {
    filters = [];
    const drill = (label,test) => filters.push({label,test})-1;
    const comparison = comparePeriods({month,imports:db.imports,rows,mode:chartSettings.comparison});
    content.innerHTML = overview(selection,comparison,changes,pending,drill,recent(selection));
    syncDayChart(content);
  } else if (view==='reincidentes') {
    renderRecurrences(content,visible,modal,marker);
  } else if (tables[view]) {
    content.innerHTML = tablePanel();
    onSearch(el('query'),term=>{
      Object.assign(tables[view],{term,page:0});
      updateTable();
    });
    updateTable();
  } else if (view==='revisoes') {
    content.innerHTML = revisionsPanel(changes,historyPage);
  } else {
    const logs = db.imports.filter(l=>l.mes===month);
    const added = new Set(db.changes.filter(c=>!c[1]).map(c=>c[2][0]));
    const base = visible.filter(r=>!added.has(r[0])).length;
    content.innerHTML = importsPanel(logs,base,historyPage);
  }
  const extra = visible.filter(afterCutoff).length;
  if (extra && ['ocorrencias','analises','reincidentes'].includes(view)) {
    content.insertAdjacentHTML('afterbegin',`<p class="scopeNote" role="note">${icon('info')}A seleção da competência inclui ${countLabel(extra)} após o corte de ${date(confirmedThrough)}.</p>`);
  }
  if (cardFilter) content.insertAdjacentHTML('afterbegin',
    `<button class="chip" data-remove-period title="Remover filtro de período">${esc(cardFilter.label)} ${icon('x')}</button>`);
}

function reviewSummary() {
  const required = selection.filter(mandatory);
  const left = required.filter(pending).length;
  const done = required.length-left;
  const fraction = required.length ? done/required.length : 0;
  return `<section class="panel summary">
    <div><h2>Análises obrigatórias</h2><p>Ocorrências com CHI acima de 100</p></div>
    <div class="progress"><strong>${done} de ${required.length} ${required.length===1?'concluída':'concluídas'}</strong><span>${required.length?percent(fraction):'—'}</span>
      <div class="track"><div style="width:${100*fraction}%"></div></div></div>
    <button class="pendingLink" data-status="pending">${icon('clock')}${countLabel(left,'pendente')} ${icon('right')}</button></section>`;
}
function tablePanel() {
  const state = tables[view];
  return `${view==='analises'?reviewSummary():''}<section class="panel tablePanel" id="list">
    <div class="toolbar"><h2>${view==='analises'?'Fila de análise':'Todas as ocorrências'} <span id="found" aria-live="polite"></span></h2>
      <label class="input">${icon('search')}<input type="search" id="query" aria-label="Buscar nesta lista" placeholder="ID, causa ou equipamento" value="${esc(state.term)}"></label>
      <label class="select"><select id="statusFilter" aria-label="Situação da análise">${options(statuses.map(([id,label])=>[id,id?label:'Todas as situações']),state.status)}</select></label>
    </div><div id="results"></div></section>`;
}
const fields = {0:'Ocorrência',7:'Início',4:'Alimentador',5:'Equipamento',8:'Causa',2:durationLabel,3:'CHI',9:'Análise',10:'Ação'};
const collator = new Intl.Collator('pt-BR',{numeric:true});
function mobileSort(state,columns) {
  const sortOptions = [['',view==='analises'?'Pendentes primeiro':'Mais recentes']];
  for (const i of columns.filter(i=>i!==10)) {
    const labels = i===7 ? ['Mais antigas','Mais recentes'] : i===3 ? ['Menor CHI','Maior CHI'] :
      i===2 ? ['Menor duração','Maior duração'] : [fields[i]+' ↑',fields[i]+' ↓'];
    sortOptions.push([i+':1',labels[0]]);
    if (i!==7 || view==='analises') sortOptions.push([i+':-1',labels[1]]);
  }
  return `<label class="mobileSort">${icon('sort')} Ordenar por
    <select id="mobileSort">${options(sortOptions,state.sort===null?'':state.sort+':'+state.direction)}</select></label>`;
}
function table(rows, state) {
  const review = view==='analises';
  const columns = review ? [0,7,4,8,2,3,9,10] : [0,7,4,5,8,2,3,9];
  return `${state?mobileSort(state,columns):''}<div class="tablewrap"><table><thead><tr>${columns.map(i=>{
    const active = state?.sort===i;
    const desc = active && state.direction===-1;
    const heading = i===2 ? '<span title="'+durationLabel+'">Duração*</span>' : fields[i];
    return `<th scope="col" data-col="${i}" ${active?'aria-sort="'+(desc?'descending':'ascending')+'"':''}>
      ${!state || i===10 ? heading : `<button data-sort="${i}">${heading}${icon(active?'up':'sort')}</button>`}</th>`;
  }).join('')}</tr></thead><tbody>${rows.map(r=>{
    const cells = {
      0:`<button class="link">${esc(r[0])}</button>`,7:start(r)+marker(r),4:esc(r[4]),5:esc(r[5]),
      8:esc(cause(r[8])),2:fmt(r[2]),3:`<strong>${fmt(r[3])}</strong>`,9:badge(r),
      10:`<button class="edit" data-review="${esc(r[0])}">${reviewed.has(r[0])?'Editar':'Analisar'}${icon('right')}</button>`
    };
    return `<tr data-id="${esc(r[0])}">${columns.map(i=>`<td data-col="${i}" data-label="${fields[i]}">${cells[i]}</td>`).join('')}</tr>`;
  }).join('')}</tbody></table></div><p class="durationNote">* A planilha não informa a unidade de duração.</p>`;
}
function recent(rows) {
  return `<section class="panel tablePanel"><div class="toolbar"><h2>Ocorrências recentes</h2>
    <button class="link" data-all>Ver todas ${icon('arrow')}</button></div>${table(rows.slice(0,5))}</section>`;
}
function updateTable() {
  const state = tables[view];
  const {filter,sort,direction,size} = state;
  const term = normalize(state.term);
  const inStatus = r => state.status==='required' ? mandatory(r) : !state.status || status(r)===state.status;
  const list = selection.filter(r=>(!filter || filter.test(r)) && inStatus(r) && matches(r,term));
  const value = r => sort===9 ? status(r) : r[sort];
  if (sort!==null) {
    list.sort((a,b)=>direction*([1,2,3].includes(sort)?a[sort]-b[sort]:collator.compare(value(a),value(b))));
  } else if (view==='analises') list.sort((a,b)=>Number(pending(b))-Number(pending(a)) || b[3]-a[3]);
  const pages = Math.ceil(list.length/size);
  state.page = Math.max(0,Math.min(state.page,pages-1));
  const offset = state.page*size;
  el('found').textContent = fmt(list.length);
  el('results').innerHTML = (filter ? `<button class="chip" data-remove title="Remover filtro">${esc(filter.label)} ${icon('x')}</button>` : '') +
    (list.length ? table(list.slice(offset,offset+size),state)+`
    <div class="pager"><label>Por página <select id="size">${options([10,15,25,50].map(n=>[n,n]),size)}</select></label>
      <span>${offset+1}–${Math.min(offset+size,list.length)} de ${fmt(list.length)}</span>
      <button data-page="-1" aria-label="Página anterior" ${state.page?'':'disabled'}>${icon('left')}</button>
      <button data-page="1" aria-label="Próxima página" ${state.page+1>=pages?'disabled':''}>${icon('right')}</button></div>`
      : '<div class="empty">Nenhuma ocorrência encontrada. <button class="link" data-reset>Limpar filtros da lista</button></div>');
}

let opener;
function modal(title, body) {
  if (!el('modal').open) opener = document.activeElement;
  el('modalBody').innerHTML = `<h2 id="modalTitle">${title}</h2>${body}`;
  if (!el('modal').open) el('modal').showModal();
  el('modal').scrollTop=0;
  (el('modalBody').querySelector('input,select') || el('modal').querySelector('.close')).focus();
}
el('modal').querySelector('.close').onclick = () => el('modal').close();
el('modal').onclose = () => { if (!el('modal').open) el('modalBody').replaceChildren(); };
function details(id, fromSearch=false) {
  const records = fromSearch ? searchData : db;
  const r = records?.rows.find(row=>row[0]===id);
  if (!r) return notify('Ocorrência não encontrada.');
  const data = [r[1].toLocaleString('pt-BR',{maximumFractionDigits:12}),fmt(r[2]),fmt(r[3]),r[4],r[5],r[6],date(r[7])+' '+r[7].slice(11),cause(r[8])];
  modal('Ocorrência '+esc(id),`${badge(r)}<dl class="details">
    ${['DEC',durationLabel,'CHI','Alimentador','Equipamento','Tipo','Início','Causa'].map((key,i)=>`<dt>${key}</dt><dd>${esc(data[i])}</dd>`).join('')}
    </dl><h3>Histórico</h3>${occurrenceHistory(records.changes,id)}
    <div class="actions">${fromSearch?'<button class="link" data-back>Voltar à busca</button>':''}
      <button class="primary" data-review="${esc(id)}">Alterar situação da análise</button></div>`);
}
let lastSearch = '';
async function search(term='') {
  closeDrawer();
  modal('Buscar ocorrências',`<label class="input">${icon('search')}<input type="search" aria-label="Pesquisar em todas as competências" id="globalQuery" value="${esc(term)}" placeholder="ID, alimentador, equipamento ou causa"></label>
    <p id="matchCount" role="status"></p><div id="matches" class="eventList"></div>`);
  const input = el('globalQuery');
  el('matchCount').textContent = 'Consultando todas as competências…';
  try {
    const all = searchData || await source.all();
    if (!input.isConnected) return;
    searchData = all;
  } catch (error) {
    if (input.isConnected) el('matchCount').textContent = error.message;
    return;
  }
  let limit = 30;
  function find() {
    lastSearch = el('globalQuery').value;
    const term = normalize(lastSearch);
    const rows = searchData.rows.filter(r=>matches(r,term));
    el('matchCount').textContent = term ? fmt(rows.length)+(rows.length===1?' resultado':' resultados')+' em todas as competências' : 'Mais recentes em todas as competências';
    el('matches').innerHTML = rows.slice(0,limit).map(r=>`<button data-match="${esc(r[0])}"><span>
        <strong>${esc(r[0])}</strong> · ${esc(r[4])} · ${esc(r[5])}
        <small>${date(r[7])} · ${esc(cause(r[8]))}</small></span>${icon('right')}</button>`).join('')+
        (rows.length>limit?'<button class="link" id="showMore">Mostrar mais ocorrências</button>':'');
    if (el('showMore')) el('showMore').onclick = () => {
      const first = limit;
      limit += 30;
      find();
      el('matches').children[first]?.focus();
    };
  }
  onSearch(input,()=>{ limit = 30; find(); });
  find();
}
el('search').onclick = () => { if (db?.rows.length) search(); };
document.onkeydown = e => {
  if (el('modal').open) {
    if (e.key==='Escape' && el('globalQuery')) {
      e.preventDefault();
      el('modal').close();
    }
    return;
  }
  if (e.key==='Escape') closeDrawer();
  if (!el('search').disabled && e.key==='/' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.target.matches('input,select,textarea')) {
    e.preventDefault();
    search();
  }
};

document.addEventListener('change',e=>{
  const {id,value} = e.target;
  if (id==='mobileSort') {
    const [sort,direction] = value.split(':');
    Object.assign(tables[view],{page:0,sort:sort?+sort:null,direction:+direction || -1});
    updateTable();
    el(id)?.focus({preventScroll:true});
  } else if (id==='size' || id==='statusFilter') {
    Object.assign(tables[view],{page:0,...(id==='size'?{size:+value}:{status:value})});
    updateTable();
    el(id)?.focus({preventScroll:true});
  } else if (Object.hasOwn(chartSettings,id)) {
    chartSettings[id] = value;
    render();
    el(id)?.focus({preventScroll:true});
  }
});
document.addEventListener('click',e=>{
  const button = e.target.closest('button,[data-id],[data-drill]');
  if (!button) return;
  const d = button.dataset;
  if ('review' in d) return openReview(d.review,button);
  if ('match' in d) return details(d.match,true);
  if ('back' in d) return search(lastSearch);
  if ('retry' in d) return startApp();
  if ('upload' in d) return el('upload').click();
  if ('cancel' in d) return el('modal').close();
  if ('historyPage' in d) {
    historyPage = Number(d.historyPage);
    render();
    el('historyTitle')?.focus();
    return;
  }
  if ('removePeriod' in d) {
    cardFilter = null;
    render();
    (el('query') || el('repeatQuery') || el('title')).focus();
    return;
  }
  const period = filters?.[d.period];
  if ('recurrences' in d) return go('reincidentes',period);
  const row = button.closest('[data-id]');
  if (row) return details(row.dataset.id);
  if ('drill' in d || 'all' in d) {
    tables.ocorrencias = {...tableState(),filter:filters[d.drill]};
    return go('ocorrencias',period);
  }
  if ('status' in d) {
    if (view==='analises') {
      Object.assign(tables.analises,{status:d.status,page:0});
      el('statusFilter').value = d.status;
      updateTable();
      el('statusFilter').focus();
      return;
    }
    tables.analises = {...tableState(),status:d.status};
    return go('analises',period);
  }
  if ('series' in d) {
    const key = d.series;
    chartSettings[key] = !chartSettings[key];
    if (!chartSettings.chi && !chartSettings.volume) chartSettings[key==='chi'?'volume':'chi'] = true;
    render();
    document.querySelector(`[data-series="${key}"]`).focus({preventScroll:true});
    return;
  }
  const state = tables[view];
  if (!state) return;
  if ('sort' in d) {
    const col = +d.sort;
    state.direction = state.sort===col ? -state.direction : [3,7].includes(col)?-1:1;
    state.sort = col;
    state.page = 0;
    updateTable();
    document.querySelector(`[data-sort="${col}"]`).focus({preventScroll:true});
  } else if ('page' in d) {
    state.page += +d.page;
    updateTable();
    el('list').scrollIntoView({block:'start'});
    el('results').querySelector('.link')?.focus({preventScroll:true});
  } else if ('remove' in d) {
    state.filter = null;
    state.page = 0;
    updateTable();
    el('query')?.focus();
  } else if ('reset' in d) {
    tables[view] = tableState();
    cardFilter = null;
    render();
    el('query')?.focus();
  }
});

let noticeTimer;
function notify(message) {
  el('notice').textContent = message;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(()=>el('notice').textContent='',4000);
}
function tokenField() {
  return db?.managed===false ? '' : '<label>Código do responsável<input id="token" type="password" required autocomplete="off"></label>';
}
async function submit(form,url,body,headers={}) {
  const button = form.querySelector('.primary');
  const message = form.querySelector('[role=status]');
  const token = form.querySelector('#token');
  if (token) headers.Authorization = 'Bearer '+token.value;
  button.disabled = true;
  message.textContent = 'Processando…';
  try {
    return await request('/api/dashboard?'+url,{method:'POST',headers,body});
  } catch(err) {
    message.textContent = err.message;
    if (!form.isConnected) notify(err.message);
  } finally {
    button.disabled = false;
  }
}
function openReview(id,trigger) {
  const row = (searchData || db)?.rows.find(r=>r[0]===id);
  if (!row) return notify('Ocorrência não encontrada.');
  modal('Análise da ocorrência '+esc(id),`<p>${esc(row[4])} · ${esc(row[5])} · CHI ${fmt(row[3])}</p>
    <p>${esc(cause(row[8]))} · Análise ${mandatory(row)?'obrigatória':'opcional'}</p>
    <form id="reviewForm"><label>Situação<select id="reviewState">
    ${options([['0','Não analisada'],['1','Analisada']],reviewed.has(id)?'1':'0')}</select></label>
    ${tokenField()}<button class="primary">Salvar análise</button><p role="status"></p></form>`);
  el('reviewForm').onsubmit = async e=>{
    e.preventDefault();
    const form = e.target;
    const analisada = el('reviewState').value==='1';
    const saved = await submit(form,'acao=analise',JSON.stringify({id,analisada}),{'Content-Type':'application/json'});
    if (!saved) return;
    if (analisada) reviewed.add(id);
    else reviewed.delete(id);
    const restore = form.isConnected && el('modal').open;
    if (restore) el('modal').close();
    render();
    if (restore) {
      const code = CSS.escape(id);
      const target = (!trigger.closest('dialog') && document.querySelector(`[data-review="${code}"]`)) ||
        (opener?.isConnected && opener!==document.body && opener) ||
        el('content').querySelector(`button[data-id="${code}"], tr[data-id="${code}"] .link`);
      (target || el('query') || el('repeatQuery') || el('title')).focus();
    }
    notify('Análise de '+id+' atualizada.');
  };
}
el('upload').onclick = () => {
  modal('Importar planilha',`<p>Envie uma competência no modelo DEC FEC e informe a data real da extração. A cobertura é automática, do dia 1º até a véspera da extração, limitada ao fim do mês.</p><form id="form">
    <label>Arquivo Excel (.xlsx, até 4 MB)
      <span class="filePicker"><span>Escolher arquivo</span><span id="filename">Nenhum arquivo selecionado</span>
      <input id="file" aria-label="Planilha Excel de até 4 MB" required type="file" accept=".xlsx"></span></label>
    <label>Data da extração<input id="ref" required type="date" aria-describedby="refHint"><small id="refHint"></small></label>${tokenField()}
    <div class="actions"><button type="button" class="link" data-cancel>Cancelar</button>
    <button class="primary">Importar</button></div><p role="status"></p></form>`);
  const ref = el('ref');
  const brasilia = Date.now()-3*3600000;
  ref.value = new Date(brasilia).toISOString().slice(0,10);
  ref.max = new Date(brasilia+86400000).toISOString().slice(0,10);
  ref.oninput = () => el('refHint').textContent = ref.value ? 'Data selecionada em Brasília · '+date(ref.value) : 'Informe dia, mês e ano.';
  ref.oninput();
  const file = el('file');
  function validate() {
    const selected = file.files[0];
    el('filename').textContent = selected?.name || 'Nenhum arquivo selecionado';
    const error = selected && (!/\.xlsx$/i.test(selected.name) || !selected.size || selected.size>4000000);
    el('form').querySelector('[role=status]').textContent = error ? 'Selecione um arquivo .xlsx não vazio de até 4 MB.' : '';
    el('form').querySelector('.primary').disabled = Boolean(error);
    return selected && !error;
  }
  file.onchange = validate;
  el('form').onsubmit = async e=>{
    e.preventDefault();
    if (!validate()) return;
    const form = e.target;
    const info = await submit(form,'ref='+ref.value,file.files[0],{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    if (!info) return;
    if (form.isConnected) el('modal').close();
    loading(true);
    try {
      await load(info.mes);
      go('importacoes');
      notify(`Carga concluída. ${countLabel(info.novas,'nova')}, ${countLabel(info.alteradas,'alterada')} e ${countLabel(info.inalteradas,'inalterada')}.`);
    } catch {
      notify('Carga concluída. Recarregue a página para atualizar a base.');
    } finally {
      loading(false);
    }
  };
};
async function startApp() {
  loading(true);
  el('content').textContent = 'Carregando indicadores…';
  try {
    await load();
  } catch (error) {
    el('content').innerHTML = `<div class="panel empty" role="alert">${esc(error.message)} <button class="link" data-retry>Tentar novamente</button></div>`;
  } finally {
    loading(false);
  }
}
setupCalculator(el('calculator'));
route();
startApp();
