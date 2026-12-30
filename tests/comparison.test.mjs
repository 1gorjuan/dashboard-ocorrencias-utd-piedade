import test from 'node:test';
import assert from 'node:assert/strict';
import { comparePeriods, variation } from '../public/comparison.js';
import { monthCoverage, coverageHeader } from '../public/coverage.js';
import { overview } from '../public/charts.js';
import { mandatory } from '../public/ui.js';

const confirmed = day => ({mes:day.slice(0,7),confirmedThrough:day});
const event = (day,chi=100,duration=1) => [day,0,duration,chi,'PTZ-01','K1','TRAFO',day+' 23:59:59','INCENDIO'];

function render(comparison,changes=[]) {
  const html = overview(comparison.current.rows,comparison,changes,mandatory,()=>0,'');
  assert.doesNotMatch(html,/NaN|Infinity|∞|undefined/);
  const [cards,plots] = html.split('<div class="plots">');
  const table = plots.slice(plots.indexOf('class="panel performance"'));
  return {cards,table};
}

function assertNoVariation(cards) {
  // Concentração e conclusão são percentuais do período, independentes da variação.
  const withoutDetails = cards.replace(/<span class="note kpiDetail">[^<]*<\/span>/g,'');
  assert.doesNotMatch(withoutDetails,/\d%/);
}

test('confirmações explícitas respeitam a competência e a véspera da extração',()=>{
  const imports = [
    {...confirmed('2024-02-15'),referencia:'2024-02-15'},
    {...confirmed('2024-02-20'),referencia:'2024-02-19'},
    {...confirmed('2024-02-30'),referencia:'2024-03-01'},
    {...confirmed('2024-03-01'),mes:'2024-02'}
  ];
  assert.equal(monthCoverage('2024-02',imports).confirmedThrough,null);
  imports.push(confirmed('2024-02-15'),confirmed('2024-02-10'));
  assert.match(coverageHeader('2024-02',imports),/Confirmada até 15\/02\/2024/);
  assert.equal(comparePeriods({month:'2024-02',imports,rows:[]}).current.end,'2024-02-15');
});

test('cobertura parcial escolhe o mesmo período em dezembro e inclui o dia de corte inteiro',()=>{
  const imports = ['2025-01-15','2024-12-31'].map(confirmed);
  const rows = [
    event('2025-01-01',110,4),event('2025-01-15',190,8),event('2025-01-16',500),
    event('2024-12-15',150,3),event('2024-12-16',750),event('2024-11-30')
  ];
  const result = comparePeriods({month:'2025-01',imports,rows});
  const {current,base} = result;
  assert.equal(result.mode,'samePeriod');
  assert.deepEqual([current.start,current.end,base.start,base.end],
    ['2025-01-01','2025-01-15','2024-12-01','2024-12-15']);
  assert.deepEqual([current.count,current.chi,current.average,current.required],[2,300,6,2]);
  assert.deepEqual([base.count,base.chi,base.average,base.required],[1,150,3,1]);
  assert.equal(result.unequal,false);
  assert.equal(variation(result,current.chi,base.chi),1);

  const {cards,table} = render(result,[
    ['2025-01-20',event('2025-01-15',210),rows[1]],['2025-01-20',event('2025-01-16',700),rows[2]]
  ]);
  for (const section of [cards,table]) {
    assert.match(section,/01\/01\/2025 a 15\/01\/2025/);
    assert.match(section,/01\/12\/2024 a 15\/12\/2024/);
  }
  assert.match(cards,/<strong>300<\/strong>/);
  assert.match(cards,/100,0%<\/b> Base 150/);
  assert.match(cards,/100,0%<\/b> Base 1\b/);
  assert.match(cards,/data-recurrences[^]*?Base zero/);
  assert.match(cards,/data-status="pending"[^]*?Ver análises/);
  assert.match(table,/Reduções brutas<\/dt><dd>20<\/dd>/);
  assert.match(table,/Saldo de CHI<\/dt><dd>20<\/dd>/);
  assert.match(table,/data-label="CHI">300<[^]*data-label="CHI">150</);
  assert.doesNotMatch(table,/Recortes desiguais/);
});

test('mês anterior completo usa todos os dias disponíveis e sinaliza a diferença',()=>{
  const args = {
    month:'2024-03',imports:['2024-03-12','2024-02-29'].map(confirmed),
    rows:[event('2024-03-12'),event('2024-02-12'),event('2024-02-29')]
  };
  assert.equal(comparePeriods(args).base.count,1);
  const result = comparePeriods({...args,mode:'fullMonth'});
  assert.equal(result.current.end,'2024-03-12');
  assert.equal(result.base.end,'2024-02-29');
  assert.equal(result.base.count,2);
  assert.equal(result.unequal,true);
  const {cards,table} = render(result);
  for (const section of [cards,table]) assert.match(section,/Recortes desiguais \(12 e 29 dias\)/);
});

test('os quatro cartões abrem o mesmo recorte quando há registros após o corte',()=>{
  const rows = [event('2024-03-01',150),event('2024-03-02',250)];
  const result = comparePeriods({month:'2024-03',imports:[confirmed('2024-03-01')],rows});
  const filters = [];
  const drill = (label,test) => filters.push({label,test})-1;
  const html = overview(rows,result,[],mandatory,drill,'');
  const ids = [...html.matchAll(/data-period="(\d+)"/g)].map(match=>match[1]);
  assert.equal(ids.length,4);
  for (const id of ids) {
    assert.equal(filters[id].label,'01/03/2024 a 01/03/2024');
    assert.deepEqual(rows.filter(filters[id].test),[rows[0]]);
  }
  assert.doesNotMatch(render(result).cards,/data-period=/);
});

test('limita o dia ao calendário de fevereiro e respeita meses com 30 e 31 dias',()=>{
  for (const [day,mode,end] of [
    ['2024-03-30','samePeriod','2024-02-29'],
    ['2025-03-31','samePeriod','2025-02-28'],
    ['2024-02-29','previousYear','2023-02-28'],
    ['2025-02-28','previousYear','2024-02-28'],
    ['2024-02-11','previousYear','2023-02-11'],
    ['2024-05-31','samePeriod','2024-04-30'],
    ['2024-04-30','samePeriod','2024-03-30'],
    ['2024-04-30',undefined,'2024-03-31']
  ]) {
    const result = comparePeriods({month:day.slice(0,7),imports:[confirmed(day)],rows:[],mode});
    assert.equal(result.base.end,end);
    assert.equal(result.unequal,day.slice(8)!==end.slice(8));
    assert.equal(result.mode,mode || 'fullMonth');
  }
});

test('sem extração ou confirmação em um dos períodos a variação permanece indisponível',()=>{
  const rows = [event('2024-03-09',60),event('2024-02-01',30)];
  for (const imports of [
    [],[{mes:'2024-02',referencia:'2024-03-01'}],
    [{mes:'2024-03',referencia:'2024-04-01'}]
  ]) {
    const result = comparePeriods({month:'2024-03',imports,rows});
    assert.equal(result.mode,'fullMonth');
    assert.equal(result.current.end,'2024-03-31');
    assert.equal(result.base.chi,30);
    assert.equal(variation(result,60,30),null);
    const {cards,table} = render(result);
    assert.match(cards,/Base 30/);
    assertNoVariation(cards);
    assert.match(table,/Cobertura desconhecida/);
  }
});

test('base com cobertura insuficiente mostra o recorte efetivo e omite a variação',()=>{
  const args = {
    month:'2024-03',imports:['2024-03-16','2024-02-10'].map(confirmed),
    rows:[event('2024-03-12'),event('2024-02-10'),event('2024-02-11')]
  };
  const result = comparePeriods(args);
  assert.equal(result.base.end,'2024-02-10');
  assert.equal(result.base.count,1);
  assert.equal(result.covered,false);
  const {cards,table} = render(result);
  assertNoVariation(cards);
  assert.match(table,/01\/02\/2024 a 10\/02\/2024/);
  assert.match(table,/não alcança 16\/02\/2024/);
  const shorter = comparePeriods({...args,imports:[confirmed('2024-03-08'),args.imports[1]]});
  assert.equal(shorter.covered,true);
  assert.equal(shorter.base.end,'2024-02-08');
});

test('período ausente difere de uma seleção coberta sem ocorrências',()=>{
  const args = {month:'2024-03',imports:[confirmed('2024-03-10')],rows:[event('2024-03-02')]};
  const missing = comparePeriods(args);
  assert.equal(missing.base.count,null);
  assert.equal(missing.base.chi,null);
  const absent = render(missing);
  assert.match(absent.cards,/Sem dados na base/);
  assert.doesNotMatch(absent.cards,/Base zero/);
  assertNoVariation(absent.cards);
  assert.match(absent.table,/data-label="Ocorrências">—<[^]*data-label="CHI">—</);

  const empty = comparePeriods({...args,imports:[...args.imports,confirmed('2024-02-29')]});
  const {base} = empty;
  assert.deepEqual([base.count,base.chi,base.average,base.required],[0,0,null,0]);
  const {cards,table} = render(empty);
  assert.match(cards,/Base zero/);
  assert.doesNotMatch(cards,/Sem dados na base/);
  assertNoVariation(cards);
  assert.match(table,/data-label="Ocorrências">0<[^]*data-label="CHI">0<[^]*data-label="Duração média \(unidade desconhecida\)">—</);
});

test('base zero só impede o percentual do indicador afetado, inclusive em um único dia',()=>{
  const args = {month:'2024-03',imports:['2024-03-01','2024-02-01'].map(confirmed)};
  const result = comparePeriods({...args,rows:[event('2024-03-01',30),event('2024-02-01',0)]});
  assert.equal(variation(result,30,0),null);
  assert.equal(variation(result,0,0),null);
  assert.equal(variation(result,1,1e-308),null);
  assert.equal(variation(result,0,30),-1);
  assert.equal(variation(result,1,1),0);
  const {cards} = render(result);
  assert.match(cards,/CHI total[^]*?Base zero/);
  assert.match(cards,/0,0%<\/b> Base 1/);
  const zero = comparePeriods({...args,rows:[event('2024-02-01',30)]});
  assert.match(render(zero).cards,/-100,0%<\/b> Base 30/);
});

test('a véspera define automaticamente a média, a comparação e a lista dos cartões',()=>{
  const imports = [
    {mes:'2026-12',referencia:'2026-12-21'},
    {mes:'2026-11',referencia:'2026-12-03'}
  ];
  const rows = [
    event('2026-12-01',120),event('2026-12-20',80),event('2026-12-21',300),
    event('2026-11-20',150),event('2026-11-21',200)
  ];
  const result = comparePeriods({month:'2026-12',imports,rows});
  const {current,base} = result;
  assert.equal(result.mode,'samePeriod');
  assert.equal(result.covered,true);
  assert.deepEqual([current.end,current.days,current.count,current.chi],['2026-12-20',20,2,200]);
  assert.deepEqual([base.end,base.days,base.count,base.chi],['2026-11-20',20,1,150]);
  const filters = [];
  const monthRows = rows.slice(0,3);
  const html = overview(monthRows,result,[],mandatory,(label,test)=>filters.push(test)-1,'');
  assert.match(html,/Média de 0,1 por dia coberto/);
  assert.match(html,/1 ocorrência após o corte/);
  assert.deepEqual(monthRows.filter(filters[html.match(/data-period="(\d+)"/)[1]]),monthRows.slice(0,2));
});

test('extração no dia 1º mantém os registros disponíveis sem calcular média nem variação',()=>{
  const imports = [{mes:'2026-12',referencia:'2026-12-01'},{mes:'2026-11',referencia:'2026-12-01'}];
  const result = comparePeriods({month:'2026-12',imports,rows:[event('2026-12-01'),event('2026-11-01')]});
  assert.equal(result.current.count,1);
  const {cards} = render(result);
  assert.match(cards,/Média diária indisponível/);
  assertNoVariation(cards);
});
