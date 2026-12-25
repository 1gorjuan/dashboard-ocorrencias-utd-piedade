import test from 'node:test';
import assert from 'node:assert/strict';
import { chiTotals, revisionSummary, revisionsPanel, occurrenceHistory } from '../public/revisions.js';
import { comparePeriods } from '../public/comparison.js';
import { overview } from '../public/charts.js';
import { durationLabel, averageDurationLabel, mandatory } from '../public/ui.js';

function row(chi,id='001',day='2026-11-10',duration=2.5) {
  return [id,0,duration,chi,'PTZ-01','K1','TRAFO',day+' 23:59:59','INCENDIO'];
}
const changes = [
  ['2026-12-03',row(60),row(80)],
  ['2026-11-20',row(100),row(60)],
  ['2026-11-11',null,row(100)]
];

test('100 → 60 → 80 acumula redução bruta 40, aumento 20 e saldo 20 sem alterar o histórico',()=>{
  const original = structuredClone(changes);
  const expected = {reductions:40,increases:20,balance:20};
  assert.deepEqual(chiTotals(changes),expected);
  assert.deepEqual(chiTotals([...changes].reverse()),expected);
  const panel = revisionsPanel(changes);
  assert.match(panel,/Reduções brutas<\/dt><dd>40</);
  assert.match(panel,/Aumentos<\/dt><dd>20</);
  assert.match(panel,/Saldo de CHI<\/dt><dd>20</);
  assert.match(panel,/Saldo = reduções brutas − aumentos/);
  assert.equal(panel.match(/data-id="001"/g).length,2);
  assert.doesNotMatch(panel,/Primeira importação|11\/11\/2026/);
  assert.deepEqual(changes,original);
});

test('novas ocorrências e alterações sem mudança de CHI têm impacto zero',()=>{
  const first = ['2026-11-11',null,row(500)];
  const metadata = ['2026-11-12',row(500),row(500,'001','2026-11-10',9)];
  for (const history of [[],[first],[first,metadata]]) {
    assert.deepEqual(chiTotals(history),{reductions:0,increases:0,balance:0});
  }
  assert.match(revisionsPanel([first]),/Nenhuma revisão nesta seleção/);
  assert.match(revisionsPanel([metadata]),/CHI inalterado/);
  assert.match(occurrenceHistory([first],'001'),/Primeira importação/);
  assert.doesNotMatch(occurrenceHistory([first],'001'),/Saldo de CHI/);
  assert.match(occurrenceHistory([],'001'),/Registro da base inicial/);
});

test('CHI anterior zero é válido e o saldo pode ser negativo e fracionário',()=>{
  const history = [
    ['2026-11-20',row(0),row(7.75)],
    ['2026-11-20',row(2.25,'002'),row(0,'002')]
  ];
  assert.deepEqual(chiTotals(history),{reductions:2.25,increases:7.75,balance:-5.5});
  assert.match(revisionSummary(history),/Saldo de CHI<\/dt><dd>-5,5</);
});

test('compensações fracionárias exibem saldo zero e preservam reduções pequenas',()=>{
  const history = [
    ['2026-11-11',row(0.3),row(0)],
    ['2026-11-12',row(0),row(0.1)],
    ['2026-11-13',row(0,'002'),row(0.2,'002')]
  ];
  assert.match(revisionSummary(history),/Saldo de CHI<\/dt><dd>0</);
  const small = [0.0004,0.0004,0.0004].map((n,i)=>['2026-11-14',row(n,i),row(0,i)]);
  assert.match(revisionSummary(small),/Saldo de CHI<\/dt><dd>0,001</);
});

test('detalhes preservam datas, ordem, primeira importação e valores por ID',()=>{
  const other = ['2026-12-04',row(0,'<002>'),row(333,'<002>')];
  const history = occurrenceHistory([other,...changes],'001');
  assert.match(history,/03\/12\/2026 · CHI 60 → 80 · Aumento de 20[^]*20\/11\/2026 · CHI 100 → 60 · Redução de 40[^]*11\/11\/2026 · Primeira importação/);
  assert.match(history,/Saldo de CHI<\/dt><dd>20</);
  assert.doesNotMatch(history,/333/);
  assert.match(revisionsPanel([other]),/data-id="&lt;002&gt;"/);
});

test('desempenho usa o início revisado no período atual, inclusive em cargas posteriores',()=>{
  const rows = [row(80),row(50,'002','2026-11-11'),row(500,'003','2026-11-05',0)];
  const imports = [{mes:'2026-11',referencia:'2026-12-03',confirmedThrough:'2026-11-10',salvo:999}];
  const all = [
    ...changes,
    ['2026-11-17',row(80,'002'),rows[1]],
    ['2026-11-18',null,rows[2]],
    ['2026-11-19',row(0,'004','2026-10-31'),row(300,'004','2026-10-31')]
  ];
  const comparison = comparePeriods({month:'2026-11',imports,rows});
  const html = overview(rows,comparison,all,mandatory,()=>0,'');
  assert.ok(html.includes(revisionSummary(changes)));
  assert.doesNotMatch(html,/CHI salvo/);
  assert.equal(imports[0].salvo,999);
  assert.equal(durationLabel,'Duração (unidade desconhecida)');
  assert.equal(averageDurationLabel,'Duração média (unidade desconhecida)');
  assert.ok(html.includes(`<th>${averageDurationLabel}</th>`));
  assert.ok(html.includes(`data-label="${averageDurationLabel}">1,25</td>`));
});
