// node --experimental-default-type=module --test tests/recurrences.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { substation, recurrentEquipment } from '../public/recurrences.js';

function event(id,feeder,code,day,reason='INCENDIO') {
  return [id,0,0,0,feeder,code,'TRAFO',`2026-11-${day} 12:00:00`,reason];
}

test('identifica a subestação pelas letras iniciais do alimentador',()=>{
  assert.equal(substation('SBL-01S7'),'SBL');
  assert.equal(substation(' ptz01C6'),'PTZ');
  assert.equal(substation('PZR 01P4'),'PZR');
  assert.equal(substation('01S7'),'Não identificada');
});

test('mantém a primeira ocorrência no histórico e conta apenas os motivos das seguintes',()=>{
  const rows = [
    event('4','SBL-01S7','K1','23','FALHA EM CONEXAO'),
    event('3','SBL-01S7','K1','18'),
    event('1','SBL-01S7','K1','01','SOBRECARGA'),
    event('2','SBL-01S7','K1','06')
  ];
  const [item] = recurrentEquipment(rows);
  assert.deepEqual(item.events.map(r=>r[0]),['1','2','3','4']);
  assert.deepEqual(item.reasons,[['Incêndio',2],['Falha em conexão',1]]);
});

test('separa o mesmo código por alimentador e exclui ocorrências únicas',()=>{
  const items = recurrentEquipment([
    event('1','PTZ-01C5','K1','01'),event('2','PTZ-01C6','K1','02'),
    event('3','SBL-01S7','K1','03'),event('4','PTZ-01C5','K1','04'),
    event('5','PTZ-01C6','K1','05'),event('6','PTZ-01C6','K2','06')
  ]);
  assert.deepEqual(items.map(i=>[i.feeder,i.code,i.events.length]),[
    ['PTZ-01C5','K1',2],['PTZ-01C6','K1',2]
  ]);
  assert.deepEqual(recurrentEquipment([]),[]);
});
