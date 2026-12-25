import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('a entrada e seus imports relativos evitam cópias antigas do cache',async()=>{
  const root = new URL('../public/',import.meta.url);
  const html = await readFile(new URL('index.html',root),'utf8');
  const {imports} = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
  const entry = html.match(/import\(['"]([^'"]+)['"]\)/)[1];
  const origin = 'http://localhost:8765';
  const version = new URL(imports[entry],origin).searchParams.get('v');
  assert.ok(version);

  // O navegador resolve cada import relativo sem herdar a query do módulo pai.
  const paths = new Set([entry]);
  for (const path of paths) {
    assert.ok(imports[path],`Módulo sem versão no mapa de imports: ${path}`);
    const url = new URL(imports[path],origin);
    assert.equal(url.searchParams.get('v'),version,path);
    const source = await readFile(new URL(url.pathname.slice(1),root),'utf8');
    for (const [,specifier] of source.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) {
      paths.add(new URL(specifier,url).pathname);
    }
  }
  assert.ok(paths.has('/ui.js'));
});
