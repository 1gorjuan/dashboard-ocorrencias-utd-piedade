import { test as base, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';

const test = base.extend({
  fixture: async ({},use)=>{
    const child = spawn(process.env.PYTHON || 'python',['tests/serve_fixture.py'],{stdio:['pipe','pipe','inherit'],windowsHide:true});
    const exit = once(child,'exit');
    try {
      const output = createInterface({input:child.stdout});
      const [line] = await Promise.race([once(output,'line'),exit.then(()=>{throw Error('Falha no servidor de teste');})]);
      await use(JSON.parse(line));
    } finally {
      child.stdin.end();
      await exit;
    }
  },
  panel: async ({page,fixture},use)=>{
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',msg=>{ if(msg.type()==='error') errors.push(msg.text()); });
    await page.goto(fixture.base);
    await expect(page.locator('.kpi')).toHaveCount(4);
    await use(page);
    expect(errors).toEqual([]);
  }
});

for (const [width,height] of [[1920,1080],[1366,768],[1280,800],[768,1024],[390,844],[360,800]]) {
  test(`KPIs, ranking e evolução em ${width}×${height}`,async ({panel:page,browserName},info)=>{
    await page.setViewportSize({width,height});
    await page.evaluate(()=>document.fonts.ready);
    await expect(page.locator('.green .metric strong')).toHaveText('23.763,24');
    await expect(page.locator('.days button:disabled')).toHaveCount(10);
    const layout = await page.evaluate(()=>{
      const metrics = [...document.querySelectorAll('.metric strong')];
      return {
        overflow:document.documentElement.scrollWidth-innerWidth,
        fits:metrics.every(n=>n.scrollWidth<=n.clientWidth+1 && n.clientHeight<=parseFloat(getComputedStyle(n).lineHeight)+1 &&
          n.getBoundingClientRect().right<=n.closest('.kpi').getBoundingClientRect().right),
        aligned:Math.abs(metrics[0].getBoundingClientRect().top-metrics[1].getBoundingClientRect().top)<2,
        gap:Math.min(...[...document.querySelectorAll('.bars strong')].map(n=>n.nextElementSibling.getBoundingClientRect().left-n.getBoundingClientRect().right)),
        target:document.querySelector('.days button').getBoundingClientRect().width
      };
    });
    expect(layout.overflow).toBe(0);
    expect(layout.fits).toBe(true);
    expect(layout.aligned).toBe(true);
    expect(layout.gap).toBeGreaterThan(3);
    expect(layout.target).toBeGreaterThanOrEqual(width<=680?43.9:23.9);
    await expect(page.locator('.column').first()).toBeVisible();
    await expect(page.locator('.bars .track i').first()).toBeVisible();
    // A captura do Playwright injeta um <style> no WebKit, bloqueado pela CSP.
    if (browserName!=='webkit') await page.screenshot({path:info.outputPath('painel.png'),fullPage:true});
    const day = page.locator('.days button').nth(19);
    await day.focus();
    await day.press('ArrowRight');
    await expect(page.locator('.days button').nth(20)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.tip:visible')).toHaveCount(0);
  });
}

test('recorte, filtros, busca global, histórico e análise',async ({panel:page})=>{
  const pending = page.locator('#pendingCount');
  await expect(pending).toHaveText('15');
  await page.locator('.kpi.blue').click();
  await expect(page.locator('#found')).toHaveText('82');
  await expect(pending).toHaveText('15');
  await page.locator('[data-remove-period]').click();
  await expect(page.locator('#found')).toHaveText('85');
  await expect(page.locator('.scopeNote')).toContainText('3 ocorrências após o corte');
  await expect(page.locator('.afterCutoff')).toHaveCount(3);
  await page.locator('#query').fill('sem resultados');
  await page.locator('[data-reset]').click();
  await expect(page.locator('#query')).toBeFocused();
  await page.locator('[href="#reincidentes"]').click();
  await page.locator('#repeatQuery').fill('ptz-01c5');
  await expect(page.locator('.station')).toHaveCount(1);
  await page.locator('.equipmentCode button').first().click();
  await expect(page.locator('#modalTitle')).toContainText('Equipamento');
  await page.keyboard.press('Escape');
  await page.locator('[href="#analises"]').click();
  await page.locator('#size').selectOption('10');
  await page.locator('.pendingLink').click();
  await expect(page.locator('#size')).toHaveValue('10');
  await page.locator('#statusFilter').selectOption('');
  await page.locator('[data-sort="0"]').click();
  await page.locator('[data-review="OC-000"]').click();
  await page.locator('#reviewState').selectOption('1');
  await page.locator('#reviewForm button').click();
  await expect(pending).toHaveText('14');
  await expect(page.locator('[data-review="OC-000"]')).toBeFocused();
  for (const hash of ['revisoes','importacoes']) {
    await page.locator(`[href="#${hash}"]`).click();
    await expect(page.locator('.historyTable tbody tr')).toHaveCount(25);
    await page.locator('[data-history-page="1"]').click();
    await expect(page.locator('.historyTable tbody tr')).toHaveCount(2);
  }
  await page.keyboard.press('/');
  await page.locator('#globalQuery').fill('antiga');
  await page.locator('[data-match="ANTIGA"]').click();
  await expect(page.locator('#modalTitle')).toContainText('ANTIGA');
  await page.locator('[data-back]').click();
  await expect(page.locator('#globalQuery')).toHaveValue('antiga');
  await page.keyboard.press('Escape');
  await page.locator('#month').selectOption('2024-06');
  await expect(page.locator('#coverage')).toContainText('Desconhecida');
});

test('upload válido e validação local do limite de 4 MB',async ({panel:page,fixture})=>{
  await page.locator('#upload').click();
  const audit = await new AxeBuilder({page}).include('#modal').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  expect(audit.violations.map(v=>[v.id,v.nodes.map(n=>n.target)])).toEqual([]);
  await page.locator('#file').setInputFiles({name:'grande.xlsx',mimeType:'application/octet-stream',buffer:Buffer.alloc(4000001)});
  await expect(page.locator('#form .primary')).toBeDisabled();
  await page.locator('#file').setInputFiles(fixture.file);
  await page.locator('#ref').fill('2024-11-10');
  await page.locator('#form .primary').click();
  await expect(page.locator('#month')).toHaveValue('2024-11');
  await expect(page.locator('#notice')).toContainText('1 nova, 0 alteradas');
});

test('storage bloqueado, proxy HTML, repetição e base vazia',async ({page,fixture})=>{
  await page.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw Error('bloqueado');}}));
  await page.route('**/api/dashboard?*',route=>route.fulfill({status:503,contentType:'text/html',body:'<p>indisponível</p>'}),{times:1});
  await page.goto(fixture.base);
  await expect(page.locator('#content')).toContainText('HTTP 503');
  await expect(page.locator('#content')).toHaveAttribute('aria-busy','false');
  await page.route('**/api/dashboard?*',route=>route.fulfill({json:{meses:[],managed:false}}),{times:1});
  await page.locator('[data-retry]').click();
  await expect(page.locator('#search')).toBeDisabled();
  await expect(page.locator('#month option')).toHaveText('Competência');
  await page.locator('[data-upload]').click();
  await page.locator('[data-cancel]').click();
  await page.locator('#theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await page.reload();
  await expect(page.locator('.kpi')).toHaveCount(4);
});

test('menu, ordenação e filtros no celular',async ({panel:page})=>{
  await page.setViewportSize({width:360,height:800});
  await page.locator('#toggle').click();
  await expect(page.locator('#closeMenu')).toBeFocused();
  await expect(page.locator('kbd')).toBeHidden();
  await page.locator('nav [href="#ocorrencias"]').click();
  await expect(page.locator('#title')).toBeFocused();
  await page.locator('#mobileSort').selectOption('3:-1');
  await expect(page.locator('[data-id] .link').first()).toHaveText('OC-000');
  await page.locator('#feeder').selectOption('PTZ-01C5');
  await expect(page.locator('#found')).toHaveText('42');
  for (const view of ['analises','reincidentes','revisoes','importacoes','geral']) {
    await page.locator('#toggle').click();
    await page.locator(`nav [href="#${view}"]`).click();
    await expect(page.locator('#title')).toBeFocused();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),view).toBe(0);
  }
  await page.locator('#measure').selectOption('count');
  await page.locator('#dimension').selectOption('5');
  await page.locator('.bars button').first().click();
  await page.locator('[data-remove]').click();
  await expect(page.locator('#query')).toBeFocused();
});

test('acessibilidade nos dois temas e nas seis rotas',async ({panel:page})=>{
  const issues = [];
  for (const theme of ['light','dark']) {
    if (theme==='dark') await page.locator('#theme').click();
    for (const view of ['geral','ocorrencias','analises','reincidentes','revisoes','importacoes']) {
      await page.locator(`nav [href="#${view}"]`).click();
      await expect(page.locator(`nav [href="#${view}"]`)).toHaveAttribute('aria-current','page');
      const result = await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
      for (const v of result.violations) issues.push([theme,view,v.id,v.nodes.map(n=>n.target),v.nodes[0].failureSummary]);
    }
  }
  expect(issues).toEqual([]);
});
