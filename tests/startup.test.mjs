import { createHash } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('a entrada e seus imports relativos evitam cópias antigas do cache',async()=>{
  const root = new URL('../public/',import.meta.url);
  const html = await readFile(new URL('index.html',root),'utf8');
  const {imports} = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
  const boot = await readFile(new URL('boot.js',root),'utf8');
  const entry = boot.match(/import\(['"]([^'"]+)['"]\)/)[1];
  const origin = 'http://localhost:8765';
  const version = new URL(imports[entry],origin).searchParams.get('v');
  assert.ok(version);
  assert.ok(html.includes('src="/boot.js?v='+version+'"'));
  const map = html.replaceAll('\r','').match(/<script type="importmap">([\s\S]*?)<\/script>/)[1];
  const hash = createHash('sha256').update(map).digest('base64');
  const vercel = JSON.parse(await readFile(new URL('../vercel.json',root),'utf8'));
  const csp = vercel.headers[0].headers.find(h=>h.key==='Content-Security-Policy').value;
  assert.ok(csp.includes(`'sha256-${hash}'`));
  assert.doesNotMatch(csp,/script-src[^;]*unsafe-inline/);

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
