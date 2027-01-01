export const el = id => document.getElementById(id);
export const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[char]);
const number = new Intl.NumberFormat('pt-BR', {maximumFractionDigits:3});
export const fmt = n => number.format(n);
const percentage = new Intl.NumberFormat('pt-BR', {style:'percent',minimumFractionDigits:1,maximumFractionDigits:1});
export const percent = fraction => percentage.format(fraction);
export const countLabel = (n,singular='ocorrência',plural=singular+'s') => fmt(n)+' '+(n===1?singular:plural);
export function onSearch(input,update) {
  let timer;
  input.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(()=>{ if (input.isConnected) update(input.value); },150);
  };
}
export function preference(key,value) {
  try {
    if (value===undefined) return localStorage.getItem(key);
    localStorage.setItem(key,value);
  } catch {
    // O painel continua utilizável quando o navegador bloqueia a persistência.
    return null;
  }
}
// O modelo DEC FEC traz apenas "DURAÇÃO", sem unidade ou conversão.
const durationUnit = 'unidade desconhecida';
export const durationLabel = `Duração (${durationUnit})`;
export const averageDurationLabel = `Duração média (${durationUnit})`;
export const monthName = key => new Intl.DateTimeFormat('pt-BR', {month:'long',year:'numeric'})
  .format(new Date(key+'-15T12:00:00')).replace(/^./, s => s.toUpperCase());
export const date = s => s.slice(0,10).split('-').reverse().join('/');
export const start = row => date(row[7]).slice(0,5)+' · '+row[7].slice(11,16);
export const normalize = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
export const mandatory = row => row[3] > 100;
export const total = (rows, i=3) => rows.reduce((sum,r) => sum + r[i], 0);
export function group(rows, field, amount=()=>1) {
  const keyOf = typeof field==='function' ? field : row=>row[field];
  const values = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    values.set(key, (values.get(key) || 0) + amount(row));
  }
  return [...values].sort((a,b) => b[1]-a[1]);
}
const causes = {
  'ARVORE SOBRE A REDE DE DISTRIBUICAO':'Árvore sobre a rede de distribuição',
  'DESCARGA ATMOSFERICA':'Descarga atmosférica',
  'FALHA EM CONEXAO':'Falha em conexão', 'INCENDIO':'Incêndio',
  'INTERFERENCIA DE TERCEIROS':'Interferência de terceiros',
  'DETERIORACAO DE MATERIAL - ENVELHECIMENTO':'Deterioração de material (envelhecimento)',
  'DESLIGAMENTO PARA CONSTRUCAO':'Desligamento para construção',
  'CORROSAO / OXIDACAO / FUNDIDO':'Corrosão / oxidação / fundido'
};
export function cause(value) {
  const s = String(value ?? '').trim();
  if (!s) return 'Não informada';
  const key = normalize(s).toUpperCase();
  return causes[key] || (s===s.toUpperCase() ? s[0]+s.slice(1).toLowerCase() : s);
}
const paths = {
  geral:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  ocorrencias:'M4 3h16v18H4zM4 9h16M4 15h16M10 9v12',
  analises:'M9 5H6a2 2 0 0 0-2 2v13a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V7a2 2 0 0 0-2-2h-3M9 3h6v4H9zM8 14l3 3 5-6',
  revisoes:'M3 5v5h5 M3 10a9 9 0 1 1 1 7M12 7v5l3 2',
  importacoes:'M4 9v11h16V9M12 3v12m-4-4 4 4 4-4',
  calculadora:'M5 2h14v20H5zM8 6h8v3H8zM8 13h1m3 0h1m3 0h1M8 17h1m3 0h1m3 0h1',
  search:'M17 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0M16 16l5 5',
  menu:'M4 3h16q2 0 2 2v14q0 2-2 2H4q-2 0-2-2V5q0-2 2-2M9 3v18',
  moon:'M21 14A9 9 0 0 1 10 3a9 9 0 1 0 11 11z',
  x:'M6 6l12 12M18 6 6 18', right:'M9 6l6 6-6 6',left:'M15 6l-6 6 6 6',
  arrow:'M4 12h16m-6-6 6 6-6 6', down:'M6 9l6 6 6-6',
  calendar:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M3 10h18M8 3v4m8-4v4',
  network:'M9 3h6v5H9zM2 16h6v5H2zM16 16h6v5h-6zM12 8v4m-7 4v-4h14v4',
  station:'M5 21 10 3h4l5 18M4 8h16M2 14h20M7 14l10 7M17 14 7 21M4 8v2m16-2v2M2 14v2m20-2v2',
  upload:'M12 16V3 M7 8l5-5 5 5 M4 15v5h16v-5',
  bolt:'M14 2 4 14h7l-1 8 10-13h-7z',
  pulse:'M2 12h5l3-9 4 18 3-9h5',
  repeat:'M16 2l4 4-4 4M20 6H8a5 5 0 0 0-5 5M8 22l-4-4 4-4m-4 4h12a5 5 0 0 0 5-5',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  sort:'M8 19V5L4 9m12-4v14l4-4', up:'M12 20V4l-6 6m6-6 6 6',
  check:'M4 12l5 5L20 6', info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v5m0-9v.5'
};
export const icon = key => Object.hasOwn(paths,key) ? `<svg aria-hidden="true" class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${paths[key]}"/></svg>` : '';
export function options(items, value) {
  return items.map(([key,label]) => `<option value="${esc(key)}" ${key===value?'selected':''}>${esc(label)}</option>`).join('');
}
