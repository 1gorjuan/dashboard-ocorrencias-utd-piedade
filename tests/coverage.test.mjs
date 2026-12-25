import test from 'node:test';
import assert from 'node:assert/strict';
import { monthCoverage, coverageHeader } from '../public/coverage.js';

test('base inicial sem lote não usa a última ocorrência como referência ou cobertura',()=>{
  const month = '2026-11';
  assert.deepEqual(monthCoverage(month,[]),{reference:null,cutoff:null,confirmedThrough:null});
  const header = coverageHeader(month,[],'2026-11-30 21:15:00');
  assert.match(header,/Base inicial sem lote/);
  assert.match(header,/Desconhecida/);
  assert.match(header,/30\/11\/2026 às 21:15/);
  assert.doesNotMatch(header,/Corte da referência|Confirmada até/);
});

test('escolhe a maior referência da competência mesmo com lotes fora de ordem',()=>{
  const imports = [
    {mes:'2026-11',referencia:'2026-11-10'},
    {mes:'2026-12',referencia:'2026-12-15'},
    {mes:'2026-11',referencia:'2026-11-24'},
    {mes:'2026-11',referencia:'2026-11-19'}
  ];
  assert.deepEqual(monthCoverage('2026-11',imports),{
    reference:'2026-11-24',cutoff:'2026-11-24',confirmedThrough:'2026-11-23'
  });
  assert.equal(monthCoverage('2026-10',imports).reference,null);
});

test('carga posterior preserva a extração e limita a cobertura ao fim da competência',()=>{
  for (const [mes,referencia,end] of [
    ['2024-02','2024-03-03','2024-02-29'],
    ['2026-02','2026-03-01','2026-02-28'],
    ['2026-11','2026-12-05','2026-11-30'],
    ['2026-12','2027-01-02','2026-12-31']
  ]) {
    assert.deepEqual(monthCoverage(mes,[{mes,referencia}]),{
      reference:referencia,cutoff:end,confirmedThrough:end
    });
  }
  const header = coverageHeader('2024-02',[{mes:'2024-02',referencia:'2024-03-03'}],'2024-02-20 09:00:00');
  assert.match(header,/03\/03\/2024/);
  assert.match(header,/Corte da referência.*29\/02\/2024/);
  assert.match(header,/Confirmada até 29\/02\/2024/);
});

test('alimentador sem eventos recentes muda somente a última ocorrência exibida',()=>{
  const imports = [{mes:'2026-11',referencia:'2026-11-28'}];
  const header = last => coverageHeader('2026-11',imports,last);
  const all = header('2026-11-27 18:30:00');
  assert.match(all,/28\/11\/2026/);
  assert.match(all,/Confirmada até 27\/11\/2026/);
  assert.match(all,/27\/11\/2026 às 18:30/);
  assert.equal(header('2026-11-02 07:05:00'),all.replace('27/11/2026 às 18:30','02/11/2026 às 07:05'));
  assert.equal(header(undefined),all.replace('27/11/2026 às 18:30','Nenhuma'));
});

test('extração no primeiro dia ainda não cobre a própria competência',()=>{
  const imports = [{mes:'2026-12',referencia:'2026-12-01'}];
  assert.deepEqual(monthCoverage('2026-12',imports),{
    reference:'2026-12-01',cutoff:'2026-12-01',confirmedThrough:null
  });
  imports.push({mes:'2026-12',referencia:'2026-12-02',confirmedThrough:null});
  assert.equal(monthCoverage('2026-12',imports).confirmedThrough,'2026-12-01');
});

test('datas inválidas ou anteriores à competência não criam cobertura nem apagam lotes válidos',()=>{
  const imports = [null,'','2026-01-31','2026-02-29','2026-02-30','2026-13-01','2026-2-15']
    .map(referencia=>({mes:'2026-02',referencia}));
  assert.deepEqual(monthCoverage('2026-02',imports),{reference:null,cutoff:null,confirmedThrough:null});
  imports.push({mes:'2026-02',referencia:'2026-02-20'});
  assert.equal(monthCoverage('2026-02',imports).confirmedThrough,'2026-02-19');
});
