import test from 'node:test';
import assert from 'node:assert/strict';
import {dashboard, matches, request} from '../public/data.js';
import {cause, countLabel, icon, percent} from '../public/ui.js';
import {monthEnd} from '../public/coverage.js';
import {comparePeriods} from '../public/comparison.js';

test('paginação, comparações e pesquisa histórica sob demanda com cache',async t=>{
  const months = ['2024-12','2024-11','2024-06','2023-12'];
  const calls = [];
  t.mock.method(globalThis,'fetch',async url=>{
    const params = new URL(url,'http://localhost').searchParams;
    const month = params.get('mes');
    if (month==='indice') return Response.json({meses:months,managed:true});
    const page = Number(params.get('pagina'));
    calls.push([month,page]);
    const id = month+'-'+page;
    return Response.json({
      rows:[[id,1,2,300,'PTZ-01','CH-1','CH',month+'-01 12:00:00','INCENDIO']],
      analisadas:[id],imports:[],changes:[],mais:month==='2024-12' && !page
    });
  });
  const source = await dashboard();
  const current = await source.select(months[0]);
  assert.equal(current.rows.length,4);
  assert.equal(calls.some(([month])=>month==='2024-06'),false);
  assert.ok(matches(current.rows[0],'incendio'));
  assert.ok(matches(current.rows[0],'01/12/2024'));
  source.reviewed.delete('2024-12-0');
  assert.equal((await source.all()).rows.length,5);
  await source.select(months[0]);
  assert.equal(calls.length,5);
  assert.equal(source.reviewed.has('2024-12-0'),false);
  assert.equal(source.reviewed.has('2024-12-1'),true);
});

test('uma página com erro não publica resultados parciais nem impede nova tentativa',async t=>{
  let failed = false;
  t.mock.method(globalThis,'fetch',async url=>{
    if (url.includes('indice')) return Response.json({meses:['2024-12']});
    if (!failed && url.includes('pagina=1')) {
      failed = true;
      return Response.json({erro:'Indisponível'},{status:503});
    }
    return Response.json({rows:[],analisadas:['abc'],imports:[],changes:[],mais:url.includes('pagina=0')});
  });
  const source = await dashboard();
  await assert.rejects(()=>source.all(),/Indisponível/);
  assert.equal(source.reviewed.size,0);
  await source.all();
  assert.equal(source.reviewed.size,1);
});

test('expiração cancela a consulta pendente',async t=>{
  t.mock.method(globalThis,'fetch',async (_url,{signal})=>new Promise((_,reject)=>{
    signal.addEventListener('abort',()=>reject(signal.reason));
  }));
  t.mock.method(globalThis,'setTimeout',callback=>queueMicrotask(callback));
  await assert.rejects(()=>request('/api/dashboard'),/demorou/);
});

test('formatos, rótulos e competência ausente',()=>{
  assert.equal(monthEnd(''),null);
  assert.equal(monthEnd('2024-13'),null);
  assert.equal(comparePeriods({month:''}),null);
  assert.equal(cause(''),'Não informada');
  assert.equal(cause('ARVORE SOBRE A REDE DE DISTRIBUICAO'),'Árvore sobre a rede de distribuição');
  assert.equal(icon('inexistente'),'');
  assert.equal(percent(.08),'8,0%');
  assert.equal(countLabel(1),'1 ocorrência');
  assert.equal(countLabel(0),'0 ocorrências');
});
