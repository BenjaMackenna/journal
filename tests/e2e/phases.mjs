// Migración, plantillas, reflexiones, archivo, fotos, PDF y tema oscuro.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import { launch, stroke, wave, dump, saved, shot, step, finish, url, dir } from './lib.mjs';

const old = {
  entries: [{ id: 'e1', localDate: '2026-12-30', createdAt: '2026-12-30T12:00:00.000Z', updatedAt: '2026-12-30T12:00:00.000Z', timezoneId: 'America/Santiago', title: 'Entrada antigua', templateId: null, tags: ['ideas'], isArchived: false, deletedAt: null, schemaVersion: 1 }],
  blocks: [{ id: 'b1', entryId: 'e1', type: 'drawing', position: 0, drawingAssetId: 'd1', createdAt: '1', updatedAt: '1' }],
  drawings: [{ id: 'd1', formatVersion: 1, width: 1000, height: 1400, paperStyle: 'lines', strokes: [{ id: 's', tool: 'pen', color: '#24323A', size: 3.5, points: [100, 200, 0.5, 1, 0, 0, 700, 300, 0.5, 1, 0, 9] }] }],
};
const none = { photos: [], templates: [], reviews: [] };
// Crea la base tal como la dejó la primera versión publicada.
const installV1 = async (page) => {
  await page.goto(`${url}icons/icon-192.png`);
  await page.evaluate((data) => new Promise((resolve, reject) => {
    const req = indexedDB.open('journal', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('entries', { keyPath: 'id' });
      db.createObjectStore('blocks', { keyPath: 'id' }).createIndex('entryId', 'entryId');
      db.createObjectStore('drawings', { keyPath: 'id' });
      db.createObjectStore('settings', { keyPath: 'key' });
      for (const [store, list] of Object.entries(data)) for (const x of list) req.transaction.objectStore(store).put(x);
      req.transaction.objectStore('settings').put({ key: 'timezone', value: 'America/Punta_Arenas' });
    };
    req.onsuccess = () => { req.result.close(); resolve(); };
    req.onerror = () => reject(req.error);
  }), old);
};

const download = async (page, prepare, save) => {
  await page.evaluate(() => { navigator.canShare = () => false; });
  await page.click(`text=${prepare}`);
  const [d] = await Promise.all([page.waitForEvent('download'), page.click(`text=${save}`)]);
  const path = join(dir, d.suggestedFilename());
  await d.saveAs(path);
  return path;
};

await finish(async () => {
  const { ctx, page } = await launch('m', installV1);

  await step('actualizar desde la primera versión conserva todo', async () => {
    await page.waitForSelector('text=Entrada antigua');
    assert.deepEqual(await dump(page), { ...old, ...none });
    await page.goto(`${url}#/ajustes`);
    assert.equal(await page.locator('label:has-text("Zona") select').inputValue(), 'America/Punta_Arenas');
  });

  await step('restaura un respaldo JSON de la primera versión', async () => {
    const payload = JSON.stringify({ ...old, entries: [{ ...old.entries[0], id: 'e9' }], blocks: [{ ...old.blocks[0], id: 'b9', entryId: 'e9', drawingAssetId: 'd9' }], drawings: [{ ...old.drawings[0], id: 'd9' }] });
    const path = join(dir, 'v1.json');
    writeFileSync(path, JSON.stringify({ format: 'journal-backup', version: 1, sha256: createHash('sha256').update(payload).digest('hex'), payload }));
    await page.setInputFiles('input[type=file]', path);
    await page.waitForSelector('text=1 nuevas');
    assert.equal((await dump(page)).entries.length, 2);
  });

  await step('editar una plantilla y usarla', async () => {
    await page.click('a:has-text("Guiada diaria")');
    await page.fill('[aria-label="Pregunta 1"]', '¿Qué me sorprendió?');
    await page.click('[aria-label="Bajar"] >> nth=0');
    await page.click('.back');
    await page.waitForSelector('.settings');
    await page.click('nav >> text=Hoy');
    await page.click('text=Guiada diaria');
    await page.waitForSelector('.prompt');
    assert.deepEqual(await page.locator('.prompt').allTextContents(), ['¿Qué pasó?', '¿Qué me sorprendió?', '¿Qué sentí y por qué?', '¿Qué aprendí?', '¿Qué quiero recordar?', '¿Qué quiero intentar mañana?']);
    await page.click('text=Usar teclado >> nth=1');
    assert.equal((await dump(page)).entries.length, 2, 'aún no hay nada escrito');
    await stroke(page, wave(0.2));
    await page.fill('textarea', 'Que ñandú rima con bambú 🌿');
    await saved(page);
    assert.equal(await page.isVisible('.block >> nth=0 >> text=Usar teclado'), false);
    await page.click('text=+ Más espacio >> nth=0');
    await page.click('.chips >> text=aprendizaje');
    await page.fill('[aria-label=Descripción] >> nth=0', 'dibujo de olas');
    await page.waitForTimeout(600); await saved(page);
    await shot(page, 'guiada');
    const d = await dump(page);
    const entry = d.entries.find((e) => e.templateId === 'diaria');
    assert.deepEqual(entry.tags, ['aprendizaje']);
    const blocks = d.blocks.filter((b) => b.entryId === entry.id).sort((a, b) => a.position - b.position);
    assert.deepEqual(blocks.map((b) => b.type), ['drawing', 'text', 'drawing', 'drawing', 'drawing', 'drawing']);
    const first = d.drawings.find((x) => x.id === blocks[0].drawingAssetId);
    assert.equal(first.height, 720);
    assert.equal(first.strokes.length, 1);
    assert.equal(d.drawings.length, 2 + 5, 'sin dibujos huérfanos');
  });

  await step('agregar una foto', async () => {
    await page.setInputFiles('.editor input[type=file]', new URL('../../icons/icon-512.png', import.meta.url).pathname);
    await page.waitForSelector('img.photo');
    await saved(page);
    assert.equal(await page.evaluate(async () => {
      const { JournalRepository } = await import('./src/repository.js');
      const [p] = await new JournalRepository().all('photos');
      return `${p.width}:${new Uint8Array(p.data).slice(0, 2).join()}`;
    }), '512:255,216');
  });

  await step('exportar PDF: válido, sin páginas de más ni preguntas vacías', async () => {
    await page.fill('textarea', Array.from({ length: 70 }, (_, i) => `Línea ${i + 1} con acción y ñandú`).join('\n'));
    const path = await download(page, 'Exportar PDF', 'Guardar PDF');
    assert.equal(readFileSync(path).subarray(0, 5).toString(), '%PDF-');
    let info;
    try { info = execFileSync('pdfinfo', [path], { encoding: 'utf8' }); } catch { console.log('  (pdfinfo no disponible)'); return; }
    assert.match(info, /Pages:\s+3/);
    if (process.env.SHOTS) execFileSync('pdftoppm', ['-r', '45', '-png', path, join(process.env.SHOTS, 'pdf')]);
  });

  await step('buscar por la descripción de un dibujo', async () => {
    await page.click('.back');
    await page.fill('[type=search]', 'olas');
    assert.equal(await page.locator('.card').count(), 1);
    assert.match(await page.locator('.card').textContent(), /1 página manuscrita · 1 foto/);
    await page.fill('[type=search]', '');
    await page.click('.chips >> text=ideas');
    assert.equal(await page.locator('.card').count(), 2);
    await page.click('.chips >> text=ideas');
  });

  await step('archivar y desarchivar', async () => {
    await page.goto(`${url}#/entrada/e9`);
    await page.click('text=Archivar');
    await page.waitForSelector('.calendar');
    assert.equal(await page.locator('.card').count(), 2);
    await page.click('text=Ver archivadas');
    assert.equal(await page.locator('.card').count(), 1);
    await page.click('.card-link');
    await page.click('text=Desarchivar');
    await page.waitForSelector('.calendar');
    assert.equal((await dump(page)).entries.filter((e) => e.isArchived).length, 0);
  });

  await step('revisión semanal: notas y destacadas se guardan al salir', async () => {
    await page.click('nav >> text=Reflexiones');
    await page.waitForSelector('.review');
    await page.click('text=☆ Destacar >> nth=0');
    await page.fill('.notes', 'Buena semana.');
    await page.click('[aria-label="Período siguiente"]');
    await page.waitForFunction(() => document.querySelector('.notes').value === '');
    await page.click('[aria-label="Período anterior"]');
    await page.waitForFunction(() => document.querySelector('.notes').value === 'Buena semana.');
    assert.equal(await page.locator('text=★ Destacada').count(), 1);
    await page.waitForTimeout(200);
    await shot(page, 'reflexiones');
  });

  await step('tema oscuro cambia la vista, no los trazos', async () => {
    const before = (await dump(page)).drawings;
    await page.goto(`${url}#/ajustes`);
    await page.selectOption('label:has-text("Tema") select', 'dark');
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await shot(page, 'ajustes-oscuro');
    await page.goto(`${url}#/entrada/e1`);
    await page.waitForSelector('.ink-page');
    await page.waitForTimeout(200);
    await shot(page, 'editor-oscuro');
    assert.deepEqual((await dump(page)).drawings, before);
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  });

  await step('el respaldo ZIP conserva fotos, plantillas y revisiones', async () => {
    await page.goto(`${url}#/ajustes`);
    const path = await download(page, 'Preparar respaldo', 'Guardar en Archivos');
    execFileSync('python3', ['-I', '-c', 'import sys,zipfile; assert zipfile.ZipFile(sys.argv[1]).testzip() is None', path]);
    const other = await launch('n');
    await other.page.goto(`${url}#/ajustes`);
    await other.page.setInputFiles('input[type=file]', path);
    await other.page.waitForSelector('text=3 nuevas');
    const summary = async (p) => {
      const d = await p.evaluate(async () => {
        const { JournalRepository } = await import('./src/repository.js');
        const all = await new JournalRepository().dump();
        all.photos = all.photos.map((x) => ({ ...x, data: [...new Uint8Array(x.data)] }));
        return all;
      });
      return d;
    };
    const copy = await summary(other.page);
    assert.deepEqual(copy, await summary(page));
    assert.deepEqual([copy.photos.length, copy.templates.length, copy.reviews.length], [1, 1, 1]);
    await other.ctx.close();
  });

  await step('recordatorio para Calendario', async () => {
    const ics = readFileSync(await download(page, 'Preparar recordatorio', 'Agregar a Calendario'), 'utf8');
    assert.match(ics, /T213000\r\n[\s\S]*RRULE:FREQ=DAILY[\s\S]*BEGIN:VALARM/);
  });
  await ctx.close();
});
