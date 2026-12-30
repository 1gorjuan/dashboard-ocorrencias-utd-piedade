import { el, esc, fmt, icon, group, cause, normalize, start, onSearch } from './ui.js';

export const substation = feeder => feeder.trim().match(/^[a-z]+/i)?.[0].toUpperCase() || 'Não identificada';
const compare = new Intl.Collator('pt-BR',{numeric:true}).compare;

export const equipmentKey = row => JSON.stringify([row[4],row[5]]);
export const excessEvents = items => items.reduce((sum,item)=>sum+item.events.length-1,0);

// As linhas são da mesma competência. A primeira ocorrência fica só no histórico.
export function recurrentEquipment(rows) {
  const equipment = new Map();
  for (const row of rows) {
    const feeder = row[4], code = row[5];
    const key = equipmentKey(row);
    if (!equipment.has(key)) equipment.set(key,{feeder,code,events:[]});
    equipment.get(key).events.push(row);
  }
  const items = [...equipment.values()].filter(item=>item.events.length>1);
  for (const item of items) {
    item.events.sort((a,b)=>a[7].localeCompare(b[7]) || compare(a[0],b[0]));
    item.station = substation(item.feeder);
    item.reasons = group(item.events.slice(1),8).map(([reason,n])=>[cause(reason),n]);
  }
  return items.sort((a,b)=>compare(a.station,b.station) || compare(a.feeder,b.feeder) ||
    b.events.length-a.events.length || compare(a.code,b.code));
}

function history(item,modal,marker) {
  modal('Equipamento '+esc(item.code),`<p>Subestação ${esc(item.station)} · Alimentador ${esc(item.feeder)}</p>
    <div class="eventList">${item.events.map((row,index)=>`
      <button data-id="${esc(row[0])}"><span>
        <strong>${index ? fmt(index)+'ª reincidência' : 'Primeira ocorrência'}</strong> · ${start(row)} ${marker(row)}
        <small>${esc(row[0])} · ${esc(cause(row[8]))}</small></span>${icon('right')}</button>`).join('')}</div>`);
}

function equipmentRow({feeder,code,events,reasons},index,marker) {
  return `<tr data-equipment="${index}">
    <td class="feederCode">${esc(feeder)} ${marker(events.at(-1))}</td>
    <td class="equipmentCode"><button class="link" aria-label="Ver histórico de ${esc(code)} em ${esc(feeder)}">${esc(code)}</button></td>
    <td class="eventCount" data-label="Ocorrências">${fmt(events.length)}</td>
    <td class="repeatCount" data-label="Reincidências"><strong>${fmt(events.length-1)}</strong></td>
    <td class="reasons" data-label="Motivos das reincidências">${reasons.map(([reason,n])=>
      `<div><b>${fmt(n)}×</b> ${esc(reason)}</div>`).join('')}</td>
    <td class="viewEvents">${icon('right')}</td></tr>`;
}

const equipmentCount = n => fmt(n)+(n===1?' equipamento':' equipamentos');
const repeatCount = n => fmt(n)+(n===1?' reincidência':' reincidências');

function stationPanels(items,marker) {
  const stations = new Map();
  items.forEach((item,index)=>{
    if (!stations.has(item.station)) stations.set(item.station,{rows:[],total:0});
    const station = stations.get(item.station);
    station.rows.push(equipmentRow(item,index,marker));
    station.total += item.events.length-1;
  });
  return [...stations].map(([station,{rows,total}])=>`
    <section class="panel tablePanel station">
      <div class="toolbar"><h2>${icon('station')}Subestação ${esc(station)}</h2>
        <span>${equipmentCount(rows.length)} · ${repeatCount(total)}</span></div>
      <table aria-label="Equipamentos reincidentes da subestação ${esc(station)}">
        <thead><tr><th>Alimentador</th><th>Equipamento</th><th>Ocorrências</th><th>Reincidências</th>
          <th>Motivos das reincidências</th><th aria-label="Histórico"></th></tr></thead>
        <tbody>${rows.join('')}</tbody>
      </table>
    </section>`).join('');
}

export function renderRecurrences(content,rows,modal,marker=()=>'') {
  const equipment = recurrentEquipment(rows);
  for (const item of equipment) {
    item.search = normalize([item.code,item.feeder,item.station,...item.reasons.map(([reason])=>reason)].join(' '));
  }
  content.innerHTML = `<section class="panel recurrenceSummary">
    <div id="repeatTotals" aria-live="polite"></div>
    <label class="input">${icon('search')}<input type="search" id="repeatQuery" aria-label="Buscar equipamento, alimentador, subestação ou motivo" placeholder="Equipamento, alimentador ou motivo"></label>
    <p>A contagem de reincidências começa na segunda ocorrência do equipamento no mesmo alimentador e mês.</p>
    </section><div id="stations"></div>`;
  const query = el('repeatQuery');
  const panels = el('stations');
  function update() {
    const term = normalize(query.value);
    const items = equipment.filter(item=>!term || item.search.includes(term));
    const total = excessEvents(items);
    el('repeatTotals').innerHTML = `<span class="kpiLabel green"><i>${icon('network')}</i>
      <strong>${fmt(items.length)}</strong> ${items.length===1?'equipamento':'equipamentos'}</span>
      <span class="kpiLabel purple"><i>${icon('repeat')}</i>
      <strong>${fmt(total)}</strong> ${total===1?'reincidência':'reincidências'}</span>`;
    panels.innerHTML = items.length ? stationPanels(items,marker) :
      `<div class="panel empty">${term?'Nenhum equipamento corresponde à busca.':'Nenhum equipamento reincidente nesta seleção.'}</div>`;
    panels.onclick = e=>{
      const row = e.target.closest('[data-equipment]');
      if (row) history(items[row.dataset.equipment],modal,marker);
    };
  }
  onSearch(query,update);
  update();
}
