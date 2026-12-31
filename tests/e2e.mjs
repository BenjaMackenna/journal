// Prueba la app en Chromium con lápiz simulado. No reemplaza probar en un iPad real.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');

const root = fileURLToPath(new URL('../', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname.replace(/^\/journal\//, '') || 'index.html';
  try {
    const body = readFileSync(join(root, path));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, r));
const url = `http://localhost:${server.address().port}/journal/`;
const dir = mkdtempSync(join(tmpdir(), 'journal-'));
const shots = process.env.SHOTS;
const errors = [], foreign = [];

async function launch(name) {
  const ctx = await chromium.launchPersistentContext(join(dir, name), {
    viewport: { width: 1180, height: 820 }, hasTouch: true, deviceScaleFactor: 2, acceptDownloads: true,
  });
  const page = ctx.pages()[0];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  page.on('request', (r) => { if (!r.url().startsWith(url) && !r.url().startsWith('blob:')) foreign.push(r.url()); });
  await page.goto(url);
  await page.waitForSelector('h1');
  return { ctx, page };
}

// Puntos en coordenadas relativas a la página manuscrita.
const stroke = (page, points, { type = 'pen', end = 'pointerup' } = {}) => page.evaluate(({ points, type, end }) => {
  const el = document.querySelector('.ink-page');
  const r = el.getBoundingClientRect();
  const fire = (name, [x, y, pressure = 0.4]) => el.dispatchEvent(new PointerEvent(name, {
    pointerId: 7, pointerType: type, bubbles: true, cancelable: true, button: 0, pressure,
    clientX: r.left + x * r.width, clientY: r.top + y * r.width, altitudeAngle: 0.9, azimuthAngle: 1,
  }));
  fire('pointerdown', points[0]);
  points.slice(1).forEach((p) => fire('pointermove', p));
  fire(end, points.at(-1));
}, { points, type, end });
const wave = (y) => Array.from({ length: 50 }, (_, i) => [0.1 + i * 0.014, y + 0.02 * Math.sin(i / 2), 0.2 + 0.5 * Math.abs(Math.sin(i / 5))]);

const dump = (page) => page.evaluate(async () => {
  const { JournalRepository } = await import('./src/repository.js');
  return new JournalRepository().dump();
});
const saved = (page) => page.waitForSelector('.status[data-state=saved]');
const strokes = async (page) => (await dump(page)).drawings.flatMap((d) => d.strokes);
const shot = (page, name) => shots && page.screenshot({ path: join(shots, `${name}.png`) });
const step = async (name, fn) => { await fn(); console.log('✓', name); };

try {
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
    await page.click('text=Borrador');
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
    backup = join(dir, 'respaldo.json');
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
    assert.deepEqual(await dump(page), { entries: [], blocks: [], drawings: [] });
  });

  await step('sin desbordes horizontales en iPad y iPhone', async () => {
    for (const [w, hgt] of [[820, 1180], [390, 844]]) {
      await page.setViewportSize({ width: w, height: hgt });
      for (const v of ['hoy', 'diario', 'ajustes', 'nueva/drawing']) {
        await page.goto(`${url}#/${v}`);
        await page.waitForTimeout(150);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${v} a ${w}px`);
      }
      await shot(page, `editor-${w}`);
    }
  });

  assert.deepEqual(errors, []);
  assert.deepEqual(foreign, [], 'no debe contactar otros servidores');
  console.log('✓ sin errores ni conexiones externas');
  await ctx.close();
} finally {
  server.close(); server.closeAllConnections();
  rmSync(dir, { recursive: true, force: true });
}
process.exit(0);
