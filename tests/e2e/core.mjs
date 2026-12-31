// Escritura, guardado, uso sin conexión y respaldo. Lápiz simulado en Chromium.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { launch, stroke, wave, dump, saved, strokes, shot, step, finish, server, url, dir } from './lib.mjs';

await finish(async () => {
  let { ctx, page } = await launch('a');

  await step('abrir y salir sin escribir no crea entradas', async () => {
    await page.click('text=Escribir hoy');
    await page.waitForSelector('.ink-page');
    await page.click('.back');
    await page.waitForSelector('.calendar');
    assert.equal((await dump(page)).entries.length, 0);
    await page.click('nav >> text=Hoy');
  });

  await step('un toque desde Hoy hasta escribir, y se guarda solo', async () => {
    await page.click('text=Escribir hoy');
    await page.waitForSelector('.ink-page');
    for (const y of [0.13, 0.22, 0.31]) await stroke(page, wave(y));
    await saved(page);
    const s = await strokes(page);
    assert.equal(s.length, 3);
    assert.equal(s[0].points.length, 50 * 6);
    assert.equal(s[0].points[3], 0.9);
  });

  await step('el dedo no dibuja salvo que se active', async () => {
    await page.waitForTimeout(600);
    await stroke(page, wave(0.5), { type: 'touch' });
    assert.equal(await page.isEnabled('[aria-label=Deshacer]'), true);
    await saved(page);
    assert.equal((await strokes(page)).length, 3);
    await page.click('text=Dibujar con dedo');
    await page.waitForTimeout(600);
    await stroke(page, wave(0.5), { type: 'touch' });
    await page.waitForTimeout(600); await saved(page);
    assert.equal((await strokes(page)).length, 4);
    await page.click('text=Dibujar con dedo');
  });

  await step('deshacer, rehacer y borrar', async () => {
    await page.click('[aria-label=Deshacer]');
    await page.waitForTimeout(600);
    assert.equal((await strokes(page)).length, 3);
    await page.click('[aria-label=Rehacer]');
    await page.click('.toolbar >> text=Borrador');
    await stroke(page, [[0.5, 0.45], [0.5, 0.55]]);
    await page.waitForTimeout(600);
    assert.equal((await strokes(page)).length, 3);
    await page.click('[aria-label=Deshacer]');
    await page.waitForTimeout(600);
    assert.equal((await strokes(page)).length, 4);
    await page.click('text=Pluma');
  });

  await step('un trazo de lápiz cancelado por el sistema se conserva', async () => {
    await stroke(page, wave(0.6), { end: 'pointercancel' });
    await page.waitForTimeout(600);
    assert.equal((await strokes(page)).length, 5);
  });

  await step('si falla el guardado avisa, y reintentar no pierde nada', async () => {
    await page.evaluate(() => {
      window.realPut = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = () => { throw new DOMException('lleno', 'QuotaExceededError'); };
    });
    await stroke(page, wave(0.7));
    await page.waitForSelector('.status[data-state=error]');
    assert.equal((await strokes(page)).length, 5);
    await page.evaluate(() => { IDBObjectStore.prototype.put = window.realPut; });
    await page.click('.status');
    await saved(page);
    assert.equal((await strokes(page)).length, 6);
  });

  await step('texto, título y etiquetas en español', async () => {
    await page.fill('.title', 'Día de ñandúes');
    await page.fill('[aria-label=Etiquetas]', 'viajes, ideas');
    await page.click('text=+ Texto');
    await page.fill('textarea', '¿Qué aprendí? Que la acción calma.');
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(700);
    await shot(page, 'editor');
  });

  await step('si iPadOS recarga la app, vuelve a la misma entrada', async () => {
    await page.reload();
    await page.waitForSelector('.ink-page');
    assert.equal(await page.inputValue('.title'), 'Día de ñandúes');
  });

  await step('salir justo después de escribir también guarda', async () => {
    await stroke(page, wave(0.8));
    await page.click('.back');
    await page.waitForSelector('.calendar');
    assert.equal((await strokes(page)).length, 7);
  });

  await step('buscar sin tildes', async () => {
    await page.fill('[type=search]', 'nandues accion');
    assert.equal(await page.locator('.card').count(), 1);
    await page.waitForTimeout(300);
    await shot(page, 'diario');
    await page.fill('[type=search]', 'zzz');
    assert.equal(await page.locator('.card').count(), 0);
  });

  const before = await dump(page);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}));
  await ctx.close();
  ({ ctx, page } = await launch('a'));

  await step('todo sobrevive cerrar y volver a abrir', async () => {
    assert.deepEqual(await dump(page), before);
    await shot(page, 'hoy');
  });

  await step('funciona sin conexión', async () => {
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await new Promise((r) => { server.close(r); server.closeAllConnections(); });
    await ctx.setOffline(true);
    await page.reload();
    await page.click('text=Continuar escribiendo');
    await page.waitForSelector('.ink-page');
    await stroke(page, wave(0.9));
    await saved(page);
    assert.equal((await strokes(page)).length, 8);
    await ctx.setOffline(false);
    await new Promise((r) => server.listen(new URL(url).port, r));
  });

  let backup;
  await step('exporta un respaldo', async () => {
    await page.goto(`${url}#/ajustes`);
    await page.evaluate(() => { navigator.canShare = () => false; });
    await page.click('text=Preparar respaldo');
    const [d] = await Promise.all([page.waitForEvent('download'), page.click('text=Guardar en Archivos')]);
    backup = join(dir, 'respaldo.zip');
    await d.saveAs(backup);
    await shot(page, 'ajustes');
  });

  await step('restaurar en otro dispositivo conserva trazos y no duplica', async () => {
    const other = await launch('b');
    await other.page.goto(`${url}#/ajustes`);
    for (const expected of ['1 nuevas', '0 nuevas']) {
      await other.page.setInputFiles('input[type=file]', backup);
      await other.page.waitForSelector(`text=${expected}`);
    }
    assert.deepEqual(await dump(other.page), await dump(page));
    await other.ctx.close();
  });

  await step('papelera: mover, recuperar y eliminar para siempre', async () => {
    const id = before.entries[0].id;
    for (const action of ['Recuperar', 'Eliminar para siempre']) {
      await page.goto(`${url}#/entrada/${id}`);
      await page.click('text=Mover a papelera');
      await page.waitForSelector('.calendar');
      assert.equal(await page.locator('.card').count(), 0);
      await page.goto(`${url}#/ajustes`);
      await page.click(`text=${action}`);
      await page.waitForSelector('text=La papelera está vacía');
    }
    assert.deepEqual(await dump(page), { entries: [], blocks: [], drawings: [], photos: [], templates: [], reviews: [] });
  });

  await step('sin desbordes horizontales en iPad y iPhone', async () => {
    for (const [w, hgt] of [[820, 1180], [390, 844]]) {
      await page.setViewportSize({ width: w, height: hgt });
      for (const v of ['hoy', 'diario', 'reflexiones', 'ajustes', 'plantilla/diaria', 'nueva/t:diaria', 'nueva/drawing']) {
        await page.goto(`${url}#/${v}`);
        await page.waitForTimeout(150);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${v} a ${w}px`);
      }
      await shot(page, `editor-${w}`);
    }
  });

  await ctx.close();
});
