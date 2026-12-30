import test from 'node:test';
import assert from 'node:assert/strict';
import { chartSettings, overview } from '../public/charts.js';
import { comparePeriods } from '../public/comparison.js';
import { mandatory } from '../public/ui.js';

const month = '2026-11';
function event(id,day,feeder='PTZ-01',code='K1',chi=10) {
  return [id,0,1,chi,feeder,code,'TRAFO',`${month}-${day} 12:00:00`,'INCENDIO'];
}

function render(rows,{through='05',reviewed=[]}={}) {
  const imports = through ? [{mes:month,confirmedThrough:month+'-'+through}] : [];
  const comparison = comparePeriods({rows,month,imports});
  const filters = [];
  const drill = (label,test)=>filters.push({label,test})-1;
  const pending = r=>mandatory(r) && !reviewed.includes(r[0]);
  const html = overview(rows,comparison,[],pending,drill,'');
  assert.doesNotMatch(html,/NaN|Infinity|∞|undefined/);
  const cards = [...html.matchAll(/<button class="panel kpi (\w+)"[^]*?<\/button>/g)];
  const byColor = Object.fromEntries(cards.map(([card,color])=>[color,card]));
  const bars = html.split('<div class="bars">')[1].split('</section>')[0];
  return {...byColor,bars,filters};
}

test('ranking e lista preservam o par alimentador e código por CHI e por volume',t=>{
  const original = {...chartSettings};
  t.after(()=>Object.assign(chartSettings,original));
  chartSettings.dimension = '5';
  const rows = [
    event('1','01'),event('2','02','PTZ-02','K1',50),event('3','03'),
    event('4','04','PTZ-01','K2',5)
  ];
  for (const [measure,expected] of [
    ['3',[['K1 · PTZ-02',50,['2']],['K1 · PTZ-01',20,['1','3']],['K2 · PTZ-01',5,['4']]]],
    ['count',[['K1 · PTZ-01',2,['1','3']],['K1 · PTZ-02',1,['2']],['K2 · PTZ-01',1,['4']]]]
  ]) {
    chartSettings.measure = measure;
    const {bars,filters,purple} = render(rows);
    const buttons = [...bars.matchAll(/data-drill="(\d+)"[^]*?<strong>(\d+)<\/strong>/g)];
    assert.deepEqual(buttons.map(([,id,n])=>{
      const {label,test} = filters[id];
      return [label,Number(n),rows.filter(test).map(r=>r[0])];
    }),expected);
    assert.match(bars,/K1<small>PTZ-01<\/small>/);
    assert.match(bars,/K1<small>PTZ-02<\/small>/);
    assert.match(purple,/<strong>1<\/strong>[^]*1 evento excedente/);
  }
});

function checkSeries(card,expected) {
  const counts = [...card.matchAll(/<title>\d\d\/11 · (\d+) equipamento/g)].map(([,n])=>Number(n));
  assert.deepEqual(counts,expected);
  assert.equal(counts.reduce((sum,n)=>sum+n,0),Number(card.match(/<strong>(\d+)<\/strong>/)[1]));
}

test('três eventos fora de ordem contam um equipamento só no segundo dia de ocorrência e dois excedentes',()=>{
  const {purple} = render([event('3','05'),event('1','01'),event('2','03')]);
  assert.match(purple,/data-recurrences/);
  assert.match(purple,/Equipamentos reincidentes[^]*<strong>1<\/strong>[^]*2 eventos excedentes/);
  checkSeries(purple,[0,0,1,0,0]);
});

test('a série soma os equipamentos que atingem a segunda ocorrência juntos e respeita o corte',()=>{
  const {purple} = render([
    event('1','01'),event('2','03'),event('3','03','PTZ-02'),event('4','03','PTZ-02'),
    event('5','04','PTZ-01','K2'),event('6','05','PTZ-01','K2'),
    event('7','01','PTZ-03'),event('8','06','PTZ-03')
  ]);
  checkSeries(purple,[0,0,2,0,1]);
  assert.match(purple,/3 eventos excedentes/);
  checkSeries(render([event('1','01'),event('2','01'),event('3','01')],{through:'01'}).purple,[1]);
});

test('média inclui dias cobertos sem eventos e só as obrigatórias entram na conclusão',()=>{
  const rows = [
    event('1','01','A','K1',100),event('2','01','B','K1',101),
    event('3','03','C','K1',150),event('4','06','D','K1',200)
  ];
  const {blue,orange} = render(rows,{reviewed:['1','2','4']});
  assert.match(blue,/0,6 por dia coberto/);
  assert.match(orange,/data-status="pending"[^]*<strong>1<\/strong>[^]*50,0% das obrigatórias concluídas/);
  assert.match(render(rows,{through:null}).blue,/Média diária indisponível/);
  assert.match(render([]).blue,/0 por dia coberto/);
});

test('sem análises obrigatórias ou CHI positivo não há percentual fictício',()=>{
  const {green,orange} = render([event('1','02','A','K1',0)],{reviewed:['1']});
  assert.match(orange,/<strong>0<\/strong>[^]*Sem análises obrigatórias/);
  assert.match(green,/Concentração de CHI indisponível/);
  assert.doesNotMatch(green+orange,/\d%/);
});

test('concentração soma o CHI dos cinco maiores alimentadores dentro do período',()=>{
  const rows = [10,20,20,20,20,5].map((chi,i)=>event(String(i),'02','A'+i,'K1',chi));
  rows.push(event('6','01','A5','K2',5),event('7','06','A6','K1',300));
  const {green} = render(rows);
  assert.match(green,/<strong>100<\/strong>[^]*90,0% nos 5 maiores alimentadores/);
});

test('dias sem cobertura não ganham zeros nem segmentos de CHI e o pós-corte fica identificado',()=>{
  const rows = [event('1','01'),event('2','05')];
  const imports = [{mes:month,confirmedThrough:month+'-03'}];
  const html = overview(rows,comparePeriods({month,rows,imports}),[],mandatory,()=>0,'');
  const daily = html.split('class="panel evolution"')[1].split('</section>')[0];
  assert.equal((daily.match(/class="point"/g)||[]).length,4);
  assert.equal((daily.match(/disabled aria-label/g)||[]).length,26);
  assert.match(daily,/02\/11, 0 ocorrências, CHI 0/);
  assert.match(daily,/04\/11 · Sem cobertura confirmada/);
  assert.match(daily,/05\/11, 1 ocorrência, CHI 10 · Pós-corte/);
  const curve = daily.match(/<path d="(M[^"]+)" stroke="var\(--green\)"/)[1];
  assert.equal((curve.match(/C/g)||[]).length,2);
  assert.equal(html.split('1 ocorrência após o corte').length-1,1);
  assert.doesNotMatch(html,/1 ocorrências/);
});

test('base sem cobertura mostra medições isoladas em vez de ligar dias desconhecidos',()=>{
  const rows = [event('1','02'),event('2','08')];
  const html = overview(rows,comparePeriods({month,rows,imports:[]}),[],mandatory,()=>0,'');
  const daily = html.split('class="panel evolution"')[1].split('</section>')[0];
  assert.equal((daily.match(/class="point"/g)||[]).length,2);
  assert.doesNotMatch(daily,/class="line"|Pós-corte/);
  assert.match(daily,/Cobertura desconhecida/);
});
