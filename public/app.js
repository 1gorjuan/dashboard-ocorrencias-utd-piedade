const el=id=>document.getElementById(id), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),fmt=n=>n.toLocaleString('pt-BR',{maximumFractionDigits:3}),monthName=s=>new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric'}).format(new Date(s+'-15T12:00:00'));
const paths=['M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z','M3 7h18 M3 12h18 M3 17h18','M3 6v5h5 M4 10a8 8 0 1 1 0 5','M12 16V3 M7 8l5-5 5 5 M4 15v5h16v-5','M13 2L5 14h6l-1 8 9-13h-7z','M3 16l5-6 4 3 8-9','M3 6l6 6 4-3 7 7 M15 16h5v-5'];
const icon=i=>'<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[i]+'"/></svg>';
const pages=['Visão geral','Ocorrências','Revisões','Importações','Análises'],sub=['Acompanhe o impacto e a recorrência das ocorrências na rede.','Consulte os eventos e o histórico de cada dispositivo.','Confira as alterações registradas nas cargas diárias.','Acompanhe o processamento das planilhas da competência.','Registre a análise das ocorrências. O CHI acima de 100 exige análise.'];
let reviewed=new Set(), pendingOnly=false;
let db,view=0,page=0,term='',dimension=4;
function nav(v){view=v;page=0;term='';el('title').textContent=el('crumb').textContent=pages[v];el('subtitle').textContent=sub[v];document.querySelector('nav').innerHTML=pages.map((p,i)=>'<button data-nav="'+i+'" class="'+(i===v?'active':'')+'">'+icon(i)+p+'</button>').join('');render()}
async function load(){const res=await fetch('/api/dashboard');if(!res.ok)throw Error('Não foi possível carregar a base.');db=await res.json();reviewed=new Set(db.analisadas);const months=[...new Set(db.rows.map(r=>r[7].slice(0,7)))].sort().reverse(),old=el('month').value;el('month').innerHTML=months.map(m=>'<option value="'+m+'">'+monthName(m)+'</option>').join('');if(months.includes(old))el('month').value=old;feeders();nav(view)}
function feeders(){const old=el('feeder').value,items=[...new Set(db.rows.filter(r=>r[7].startsWith(el('month').value)).map(r=>r[4]))].sort();el('feeder').innerHTML='<option value="">Todos</option>'+items.map(f=>'<option>'+esc(f)+'</option>').join('');if(items.includes(old))el('feeder').value=old}
function filtered(r){return r[7].startsWith(el('month').value)&&(!el('feeder').value||el('feeder').value===r[4])}
function group(rows,index,amount){let m=new Map();for(const r of rows)m.set(r[index],(m.get(r[index])||0)+amount(r));return [...m].sort((a,b)=>b[1]-a[1])}
function daily(rows) {
    if (!rows.length) return '<p class="empty">Sem ocorrências na seleção.</p>';
    const [year, month] = el('month').value.split('-').map(Number);
    const count = new Date(year, month, 0).getDate();
    const days = Array.from({length: count}, () => ({total: 0, top: null}));
    for (const row of rows) {
        const day = days[Number(row[7].slice(8, 10)) - 1];
        day.total += row[3];
        if (!day.top || row[3] > day.top[3]) day.top = row;
    }
    const peak = Math.max(...days.map(day => day.total));
    const scale = peak || 1;
    const x = index => 100 * (index + 0.5) / count;
    const points = days.map((day, i) => x(i) + ',' + (100 - 96 * day.total / scale)).join(' ');
    const buttons = days.map(({total, top}, i) => {
        const details = top ? '<span>Ocorrência de maior impacto: <b>' + esc(top[0]) + '</b> (' +
            fmt(top[3]) + ' CHI)</span><span>Alimentador: ' + esc(top[4]) + '</span><span>Causa: ' +
            esc(top[8]) + '</span>' : '<span>Sem ocorrências neste dia.</span>';
        const position = i < count / 2 ? 'right:0' : 'left:0';
        return '<button class="chi-day" aria-label="Dia '+(i+1)+', CHI '+fmt(total)+'" aria-describedby="chi-tip-'+i+
            '"><span role="tooltip" class="chi-tip" id="chi-tip-'+i+'" style="'+position+'"><strong>Dia '+
            (i+1)+' · CHI total '+fmt(total)+'</strong>'+details+'</span></button>';
    }).join('');
    const ticks = [1,5,10,15,20,25,count].map(d => '<span style="left:'+x(d-1)+'%">'+d+'</span>').join('');
    return '<figure class="chi-figure" aria-label="CHI por dia"><div class="chi-scale"><span>'+fmt(scale)+'</span><span>'+
        fmt(scale/2)+'</span><span>0</span></div><div class="chi-plot"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">'+
        '<defs><linearGradient id="shade" x2="0" y2="1"><stop stop-color="var(--green)" stop-opacity=".55"/><stop offset="1" stop-color="var(--green)" stop-opacity=".08"/></linearGradient></defs>'+
        '<path d="M0 4H100 M0 52H100 M0 100H100" stroke="var(--line)" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>'+
        '<polygon points="'+x(0)+',100 '+points+' '+x(count-1)+',100" fill="url(#shade)"/><polyline points="'+points+
        '" fill="none" stroke="var(--green)" stroke-width="3" vector-effect="non-scaling-stroke"/></svg><div class="chi-days">'+buttons+
        '</div></div><div class="chi-dates">'+ticks+'</div></figure><small>Maior CHI diário: '+fmt(peak)+' · dia '+
        (days.findIndex(day=>day.total===peak)+1)+'</small>';
}
function events(rows){let found=rows.filter(r=>!term||r.join(' ').toLocaleLowerCase().includes(term.toLocaleLowerCase()));const limit=view===0?5:25;return '<div class="tablewrap"><table><thead><tr>'+['Ocorrência','Início','Alimentador','Equipamento','Causa','CHI'].map(s=>'<th>'+s+'</th>').join('')+'</tr></thead><tbody>'+found.slice(page*limit,page*limit+limit).map(r=>'<tr data-id="'+esc(r[0])+'"><td><button class="link">'+esc(r[0])+'</button></td>'+[r[7].slice(8,10)+'/'+r[7].slice(5,7)+' '+r[7].slice(11,16),r[4],r[5],r[8],fmt(r[3])].map(s=>'<td>'+esc(s)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'+(!found.length?'<p class="empty">Nenhuma ocorrência encontrada.</p>':'')+(view===1?'<div class="pager"><button class="more" data-page="-1" '+(!page?'disabled':'')+'>Anterior</button>'+ (page+1)+' / '+Math.max(1,Math.ceil(found.length/limit))+'<button class="more" data-page="1" '+((page+1)*limit>=found.length?'disabled':'')+'>Próxima</button></div>':'')}
function rank(rows,idx,fn){const total=rows.reduce((sum,r)=>sum+fn(r),0);const data=group(rows,idx,fn).slice(0,5);return '<div class="bars">'+data.map(([k,v])=>'<button class="rank" data-search="'+esc(k)+'"><span>'+esc(k)+'<b>'+fmt(v)+' · '+fmt(Math.round(100*v/(total||1)))+'% do total</b></span><div class="track"><div class="fill" style="width:'+100*v/(data[0][1]||1)+'%"></div></div></button>').join('')+'</div>'}
function render(){if(!db)return;let rows=db.rows.filter(filtered).sort((a,b)=>b[7].localeCompare(a[7])),changes=db.changes.filter(c=>filtered(c[2])),out='';
if(view===0){const counts=group(rows,5,()=>1);out='<div class="kpis">'+[['CHI total',rows.reduce((n,r)=>n+r[3],0),'Impacto na competência',4],['Ocorrências',rows.length,'Eventos registrados',1],['Reincidentes',counts.filter(c=>c[1]>1).length,'Dispositivos com 2+ eventos',2],['CHI salvo',changes.reduce((n,[,a,b])=>n+(a?Math.max(0,a[3]-b[3]):0),0),'Reduções registradas',6]].map(([k,v,s,i])=>'<div class="card"><div class="cardhead">'+k+'<i>'+icon(i)+'</i></div><strong class="value">'+fmt(v)+'</strong><small>'+s+'</small></div>').join('')+'</div><div class="plots"><div class="panel"><h2>Evolução do CHI</h2><small>Impacto diário na competência</small>'+daily(rows)+'</div><div class="panel"><div class="cardhead"><h2>Ranking de CHI</h2><select id="dimension" aria-label="Agrupar ranking">'+[[4,'Alimentador'],[8,'Causa'],[5,'Dispositivo']].map(([k,s])=>'<option value="'+k+'" '+(dimension===k?'selected':'')+'>'+s+'</option>').join('')+'</select></div>'+rank(rows,dimension,r=>r[3])+'</div></div><div class="panel"><div class="cardhead"><h2>Ocorrências recentes</h2><button class="more" data-nav="1">Ver todas</button></div>'+events(rows)+'</div><div class="panel" style="margin-top:16px"><h2>Atuações por equipamento</h2><small>Dispositivos com mais ocorrências no período</small>'+rank(rows,5,()=>1)+'</div>'}
if(view===0)out=reviewSummary(rows)+out+(el('month').value?insights(rows):'');
if(view===4)out=reviewPanel(rows);
if(view===1)out='<div class="panel"><input id="query" aria-label="Buscar ocorrências" placeholder="Buscar ocorrência, causa ou equipamento" style="width:360px"><div id="results">'+events(rows)+'</div></div>';
if(view===2)out='<div class="panel"><h2>Histórico de revisões</h2>'+ (changes.some(c=>c[1])?changes.filter(c=>c[1]).map(([d,a,b])=>'<p><button class="link" data-id="'+esc(b[0])+'">'+esc(b[0])+'</button> · '+esc(d)+' · CHI '+fmt(a[3])+' → '+fmt(b[3])+'</p>').join(''):'<p class="empty">Nenhuma revisão nesta seleção. As mudanças aparecem após importar uma atualização.</p>')+'</div>';
if(view===3){let logs=db.imports.filter(l=>l.mes===el('month').value);out='<div class="panel"><h2>Cargas da competência</h2>'+logs.map(l=>'<p class="empty"><b>'+esc(l.referencia)+'</b> · '+l.novas+' novas · '+l.alteradas+' alteradas · '+l.inalteradas+' inalteradas</p>').join('')+'<p class="empty">Base inicial · '+db.rows.filter(r=>r[7].startsWith(el('month').value)&&!db.changes.some(c=>!c[1]&&c[2][0]===r[0])).length+' ocorrências</p></div>'}
el('content').innerHTML=out;if(el('query')){el('query').value=term;el('query').oninput=e=>{term=e.target.value;page=0;el('results').innerHTML=events(rows)}}if(el('dimension'))el('dimension').onchange=e=>{dimension=Number(e.target.value);render()}}
document.onclick=e=>{let b=e.target.closest('button,[data-id]');if(!b)return;if(b.dataset.review!==undefined){openReview(b.dataset.review);return}let tr=b.closest('[data-id]');if(tr){let r=db.rows.find(r=>r[0]===tr.dataset.id);el('modalBody').innerHTML='<h2>Ocorrência '+esc(r[0])+'</h2><dl class="details">'+['Identificador','DEC','Duração','CHI','Alimentador','Equipamento','Tipo','Início','Causa'].map((k,i)=>'<dt>'+k+'</dt><dd>'+esc(r[i])+'</dd>').join('')+'</dl><h3>Histórico</h3>'+ (db.changes.filter(c=>c[2][0]===r[0]).map(([ref,a,b])=>'<p>'+esc(ref)+' · '+(a?'CHI '+fmt(a[3])+' → '+fmt(b[3]):'Primeira importação')+'</p>').join('')||'<p>Registro da base inicial.</p>');el('modal').showModal()}else if(b.dataset.nav!==undefined)nav(+b.dataset.nav);else if(b.dataset.page){page+=+b.dataset.page;render()}else if(b.dataset.search){nav(1);term=b.dataset.search;render()}};
el('month').onchange=()=>{feeders();page=0;render()};el('feeder').onchange=()=>{page=0;render()};document.querySelector('.close').onclick=()=>el('modal').close();
el('upload').onclick=()=>{el('modalBody').innerHTML='<h2>Importar planilha</h2><p>Envie uma competência no modelo DEC FEC.</p><form id="form"><label>Arquivo Excel (.xlsx, até 4 MB)<input id="file" required type="file" accept=".xlsx"></label><label>Data da extração<input id="ref" required type="date"></label>'+(db?.managed!==false?'<label>Código do responsável<input id="token" required type="password" autocomplete="off"></label>':'')+'<button class="primary">Importar</button><p id="status" role="status"></p></form>';el('ref').value=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);el('modal').showModal();el('form').onsubmit=async e=>{e.preventDefault();const btn=e.target.querySelector('button');btn.disabled=true;el('status').textContent='Validando planilha…';try{const res=await fetch('/api/dashboard?ref='+el('ref').value,{method:'POST',headers:el('token')?{Authorization:'Bearer '+el('token').value}:{},body:el('file').files[0]}),l=await res.json();if(!res.ok)throw Error(l.erro);await load();el('month').value=l.mes;feeders();nav(3);el('status').textContent='Carga concluída. '+l.novas+' novas, '+l.alteradas+' alteradas, '+l.inalteradas+' inalteradas.'}catch(err){el('status').textContent=err.message}finally{btn.disabled=false}}};
load().catch(e=>el('content').textContent=e.message)

function insights(rows){
    const month=el('month').value, feeder=el('feeder').value;
    const prev=new Date(month+'-15T12:00:00Z');
    prev.setUTCMonth(prev.getUTCMonth()-1);
    const key=prev.toISOString().slice(0,7);
    const baseline=db.rows.filter(r=>r[7].startsWith(key));
    const past=baseline.filter(r=>!feeder||r[4]===feeder);
    const total=(items,index)=>items.reduce((acc,r)=>acc+r[index],0);
    const mean=items=>items.length?fmt(total(items,2)/items.length):'—';
    const hours=[0,6,12,18].map(h=>rows.filter(r=>{const hour=Number(r[7].slice(11,13));return hour>=h && hour<h+6}).length);
    const max=Math.max(1,...hours);
    return '<section class="panel insights"><h2>Desempenho operacional</h2><p>Comparativo das ocorrências disponíveis em cada competência. Meses em andamento podem ter cobertura parcial.</p><div class="tablewrap"><table><thead><tr><th>Período</th><th>Ocorrências</th><th>CHI</th><th>Duração média registrada¹</th></tr></thead><tbody>'+
        [[month,rows],...(baseline.length?[[key,past]]:[])].map(([m,list])=>'<tr><td>'+monthName(m)+'</td><td>'+fmt(list.length)+'</td><td>'+fmt(total(list,3))+'</td><td>'+mean(list)+'</td></tr>').join('')+'</tbody></table></div>'+
        (baseline.length?'':'<small>Sem base do mês anterior para comparação.</small>')+
        '<h3>Volume por horário de início</h3>'+hours.map((count,i)=>'<div class="rank"><span>'+String(i*6).padStart(2,'0')+'h a '+String(i*6+5).padStart(2,'0')+'h59 <b>'+fmt(count)+'</b></span><div class="track"><div class="fill" style="width:'+100*count/max+'%"></div></div></div>').join('')+
        '<p>¹ Média da coluna DURAÇÃO, na unidade da origem. As planilhas não informam técnico, status, chegada ou encerramento. Produtividade individual, pendências e tempo de atendimento não podem ser medidos.</p></section>';
}

const mandatory = row => row[3] > 100;
function reviewSummary(rows) {
    const required = rows.filter(mandatory);
    const done = required.filter(row => reviewed.has(row[0])).length;
    return '<section class="panel review-summary"><div class="cardhead"><h2>Análises obrigatórias</h2>' +
        (view === 0 ? '<button class="more" data-nav="4">Abrir análises</button>' : '') +
        '</div><p><strong>' + done + ' de ' + required.length + '</strong> analisadas · ' +
        (required.length - done) + ' pendentes</p><small>Ocorrências com CHI acima de 100 na seleção.</small></section>';
}

function reviewPanel(rows) {
    const pending = row => mandatory(row) && !reviewed.has(row[0]);
    const list = rows.filter(row => !pendingOnly || pending(row))
        .sort((a,b) => Number(pending(b)) - Number(pending(a)) || b[3] - a[3]);
    const size = 25;
    const pages = Math.max(1, Math.ceil(list.length / size));
    page = Math.min(page, pages - 1);
    const lines = list.slice(page * size, (page + 1) * size).map(row =>
        '<tr><td><button class="link" data-id="'+esc(row[0])+'">'+esc(row[0])+'</button></td><td>'+esc(row[4])+
        '</td><td>'+fmt(row[3])+'</td><td>'+(mandatory(row)?'<span class="required">Obrigatória</span>':'Opcional')+
        '</td><td>'+(reviewed.has(row[0])?'Analisada':'Não analisada')+'</td><td><button class="more" data-review="'+
        esc(row[0])+'">Alterar situação</button></td></tr>').join('');
    return reviewSummary(rows)+'<section class="panel"><div class="cardhead"><h2>Fila de análise</h2><label class="review-options"><input type="checkbox" id="pendingOnly" '+
        (pendingOnly?'checked':'')+'> Pendências obrigatórias</label></div><div class="tablewrap"><table><thead><tr>'+
        ['Ocorrência','Alimentador','CHI','Análise','Situação','Ação'].map(title=>'<th>'+title+'</th>').join('')+
        '</tr></thead><tbody>'+lines+'</tbody></table></div>'+(lines?'':'<p class="empty">Nenhuma ocorrência nesta seleção.</p>')+
        '<div class="pager"><button class="more" data-page="-1" '+(page===0?'disabled':'')+'>Anterior</button>'+
        (page+1)+' / '+pages+'<button class="more" data-page="1" '+(page+1>=pages?'disabled':'')+'>Próxima</button></div></section>';
}

document.addEventListener('change', e => {
    if (e.target.id === 'pendingOnly') {
        pendingOnly = e.target.checked;
        page = 0;
        render();
    }
});

function openReview(id) {
    const done = reviewed.has(id);
    el('modalBody').innerHTML = '<h2>Análise da ocorrência '+esc(id)+'</h2><form id="reviewForm"><label>Situação <select id="reviewState">'+
        '<option value="0">Não analisada</option><option value="1">Analisada</option></select></label>'+
        (db.managed?'<label>Código do responsável<input required type="password" autocomplete="off" id="reviewToken"></label>':'')+
        '<button class="primary">Salvar análise</button><p role="status"></p></form>';
    el('reviewState').value = done?'1':'0';
    el('modal').showModal();
    el('reviewForm').onsubmit = async e => {
        e.preventDefault();
        const form = e.target;
        const button = form.querySelector('button');
        const analisada = el('reviewState').value === '1';
        const headers = {'Content-Type':'application/json'};
        if (db.managed) headers.Authorization = 'Bearer '+el('reviewToken').value;
        button.disabled = true;
        try {
            const res = await fetch('/api/dashboard?acao=analise',{method:'POST',headers,body:JSON.stringify({id,analisada})});
            if (!res.ok) throw Error((await res.json()).erro);
            if (analisada) reviewed.add(id);
            else reviewed.delete(id);
            render();
            if (form.isConnected) el('modal').close();
        } catch (err) {
            form.querySelector('[role=status]').textContent = err.message;
        } finally {
            button.disabled = false;
        }
    };
}

function applyTheme(dark) {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    el('theme').setAttribute('aria-pressed', String(dark));
    el('theme').textContent = dark ? 'Modo claro' : 'Modo escuro';
}
applyTheme(localStorage.getItem('utd-theme') === 'dark');
el('theme').onclick = () => {
    applyTheme(document.documentElement.dataset.theme !== 'dark');
    localStorage.setItem('utd-theme', document.documentElement.dataset.theme);
};
