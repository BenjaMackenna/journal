// Categoría Texto libre: hoja continua, trazos que cruzan el borde, teclado y PDF.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { launch, stroke, wave, dump, saved, shot, step, finish, url, dir } from './lib.mjs';

// Cuenta píxeles de tinta oscura en una franja de la hoja n (coordenadas de página).
const ink = (page, n, y, height, canvas = 0) => page.evaluate(([n, y, height, canvas]) => {
  const c = document.querySelectorAll('.ink-page')[n].querySelectorAll('canvas')[canvas];
  const k = c.width / 1000;
  const { data } = c.getContext('2d').getImageData(0, Math.round(y * k), c.width, Math.round(height * k));
  let count = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200 && data[i] < 90) count++;
  return count;
}, [n, y, height, canvas]);
const settle = async (page) => { await page.waitForTimeout(500); await saved(page); };
const crossing = [[0.3, 1.35], [0.32, 1.4], [0.34, 1.45], [0.36, 1.5]];

await finish(async () => {
  const { ctx, page } = await launch('f');

  await step('abre una hoja limpia, sin bloques ni áreas', async () => {
    await page.click('text=Texto libre');
    await page.waitForSelector('.free .ink-page');
    assert.equal(await page.locator('.block-tools, .chips, .add').count(), 0);
    await page.click('.back');
    await page.waitForSelector('.calendar');
    assert.equal((await dump(page)).entries.length, 0);
    await page.goto(`${url}#/nueva/libre`);
    await page.waitForSelector('.free .ink-page');
  });

  await step('la hoja crece sola y sin separación', async () => {
    await stroke(page, wave(0.1));
    assert.equal(await page.locator('.ink-page').count(), 1);
    await stroke(page, wave(0.6));
    assert.equal(await page.locator('.ink-page').count(), 2);
    const gap = await page.evaluate(() => {
      const [a, b] = [...document.querySelectorAll('.ink-page')].map((e) => e.getBoundingClientRect());
      return Math.abs(b.top - a.bottom);
    });
    assert.ok(gap < 1, `separación de ${gap}px`);
  });

  await step('un trazo que cruza el borde se ve completo, mientras se escribe y después', async () => {
    await page.evaluate(() => document.querySelectorAll('.ink-page')[1].scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(150);
    assert.equal(await ink(page, 1, 0, 100), 0);
    await stroke(page, crossing, { end: 'pointermove' });
    await page.waitForTimeout(60);
    assert.ok(await ink(page, 1, 0, 60, 1) > 0, 'en curso');
    await page.evaluate(() => document.querySelector('.ink-page').dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, pointerType: 'pen' })));
    await page.waitForTimeout(60);
    assert.equal(await ink(page, 1, 0, 60, 1), 0, 'la capa en curso queda limpia');
    assert.ok(await ink(page, 1, 0, 60) > 0, 'terminado');
    await settle(page);
    await shot(page, 'libre-union');
  });

  await step('borrar la parte que cruzó elimina el trazo, y deshacer lo devuelve', async () => {
    const count = async () => (await dump(page)).drawings.map((d) => d.strokes.length).sort().join();
    assert.equal(await count(), '0,3');
    await page.click('.toolbar >> text=Borrador');
    await page.evaluate(() => {
      const el = document.querySelectorAll('.ink-page')[1], r = el.getBoundingClientRect();
      for (const t of ['pointerdown', 'pointerup']) el.dispatchEvent(new PointerEvent(t, { pointerId: 9, pointerType: 'pen', cancelable: true, clientX: r.left + 0.34 * r.width, clientY: r.top + 0.042 * r.width }));
    });
    await settle(page);
    assert.equal(await count(), '0,2');
    assert.equal(await ink(page, 1, 0, 60), 0);
    await page.click('[aria-label=Deshacer]');
    await settle(page);
    assert.equal(await count(), '0,3');
    assert.ok(await ink(page, 1, 0, 60) > 0);
  });

  await step('sobrevive recargar y el papel cambia en toda la hoja', async () => {
    await page.selectOption('[aria-label="Fondo de papel"]', 'lines');
    await settle(page);
    await page.reload();
    await page.waitForSelector('.free .ink-page');
    assert.equal(await page.locator('.ink-page').count(), 2);
    assert.deepEqual((await dump(page)).drawings.map((d) => d.paperStyle), ['lines', 'lines']);
    await page.waitForTimeout(150);
    await shot(page, 'libre');
  });

  await step('PDF incluye lo que cruzó a la hoja siguiente', async () => {
    await page.evaluate(() => { navigator.canShare = () => false; });
    await page.click('text=Exportar PDF');
    const [d] = await Promise.all([page.waitForEvent('download'), page.click('text=Guardar PDF')]);
    const path = join(dir, 'libre.pdf');
    await d.saveAs(path);
    assert.match(execFileSync('pdfinfo', [path], { encoding: 'utf8' }), /Pages:\s+2/);
  });

  await step('con teclado: un solo texto continuo', async () => {
    await page.goto(`${url}#/nueva/libre`);
    await page.waitForFunction(() => document.querySelectorAll('.ink-page').length === 1);
    await page.click('text=Usar teclado');
    await page.fill('textarea', 'Escribo sin pausas.\n\nY sigo.');
    await saved(page);
    assert.equal(await page.isVisible('text=Usar lápiz'), false);
    const d = await dump(page);
    assert.equal(d.blocks.filter((b) => b.type === 'text').length, 1);
    assert.equal(d.drawings.length, 2, 'sin dibujos huérfanos');
  });

  await step('es una categoría que se puede filtrar en Diario', async () => {
    await page.goto(`${url}#/nueva/text`);
    await page.fill('textarea', 'Otra entrada');
    await saved(page);
    await page.click('.back');
    await page.waitForSelector('.calendar');
    assert.equal(await page.locator('.card').count(), 3);
    await page.click('.chips >> text=texto libre');
    assert.equal(await page.locator('.card').count(), 2);
    await page.click('nav >> text=Hoy');
    await page.waitForSelector('.today');
    await shot(page, 'libre-hoy');
  });
  await ctx.close();
});
