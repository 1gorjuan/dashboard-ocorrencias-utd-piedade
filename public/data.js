import {normalize, date, cause} from './ui.js';
import {monthEnd} from './coverage.js';

export async function request(url,init={}) {
  const controller = new AbortController();
  const timeout = setTimeout(()=>controller.abort(),init.method==='POST' ? 60000 : 20000);
  try {
    const res = await fetch(url,{...init,signal:controller.signal});
    if (!/^application\/json\b/i.test(res.headers.get('Content-Type') || '')) {
      throw Error(`Resposta inesperada do servidor (HTTP ${res.status}). Tente novamente.`);
    }
    const data = await res.json();
    if (!res.ok) throw Error(data?.erro || `Falha na solicitação (HTTP ${res.status}).`);
    return data;
  } catch (error) {
    if (controller.signal.aborted) throw Error('O servidor demorou a responder. Confira os dados antes de tentar novamente.');
    if (error instanceof SyntaxError) throw Error('Resposta inválida do servidor. Tente novamente.');
    if (error instanceof TypeError) throw Error('Falha de conexão. Verifique sua rede e tente novamente.');
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export const matches = (row,term) => !term || searchKeys.get(row)?.includes(term);
const searchKeys = new WeakMap();
const byDate = (a,b) => b[7].localeCompare(a[7]) || a[0].localeCompare(b[0]);
async function readMonth(month,fresh) {
  const result = {rows:[],imports:[],changes:[],analisadas:[]};
  for (let page=0; ; page++) {
    const data = await request(`/api/dashboard?mes=${month}&pagina=${page}${fresh}`);
    for (const key of Object.keys(result)) result[key].push(...data[key]);
    if (!data.mais) break;
  }
  for (const row of result.rows) {
    searchKeys.set(row,normalize([...row,date(row[7]),cause(row[8])].join(' ')));
  }
  result.rows.sort(byDate);
  return result;
}

// A busca global completa o histórico sob demanda. Nunca publica páginas parciais.
export async function dashboard(refresh=false) {
  const fresh = refresh ? '&atualizar=1' : '';
  const {meses,managed} = await request('/api/dashboard?mes=indice'+fresh);
  if (!Array.isArray(meses) || !meses.every(monthEnd)) throw Error('Índice de competências inválido.');
  const cache = new Map();
  const reviewed = new Set();
  async function ensure(month) {
    if (!meses.includes(month)) return;
    if (!cache.has(month)) {
      const promise = readMonth(month,fresh).then(data=>{
        for (const id of data.analisadas) reviewed.add(id);
        return data;
      }).catch(error=>{cache.delete(month); throw error;});
      cache.set(month,promise);
    }
    return cache.get(month);
  }
  async function select(month) {
    const [year,number] = month.split('-').map(Number);
    const previous = new Date(Date.UTC(year,number-2,1)).toISOString().slice(0,7);
    const period = [month,previous,`${year-1}${month.slice(4)}`];
    const parts = (await Promise.all(period.map(ensure))).filter(Boolean);
    return {
      rows:parts.flatMap(data=>data.rows),
      imports:parts.flatMap(data=>data.imports),
      changes:parts[0]?.changes || []
    };
  }
  async function all() {
    const parts = [];
    for (const month of meses) parts.push(await ensure(month));
    return {rows:parts.flatMap(data=>data.rows),changes:parts.flatMap(data=>data.changes)};
  }
  return {months:meses,managed,reviewed,select,all};
}
