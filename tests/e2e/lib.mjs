// Prueba la app en Chromium con lápiz simulado. No reemplaza probar en un iPad real.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');

const root = fileURLToPath(new URL('../../', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname.replace(/^\/journal\//, '') || 'index.html';
  try {
    const body = readFileSync(join(root, path));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, r));
export const url = `http://localhost:${server.address().port}/journal/`;
export const dir = mkdtempSync(join(tmpdir(), 'journal-'));
const shots = process.env.SHOTS;
export const errors = [], foreign = [];

export async function launch(name, before) {
  const ctx = await chromium.launchPersistentContext(join(dir, name), {
    viewport: { width: 1180, height: 820 }, hasTouch: true, deviceScaleFactor: 2, acceptDownloads: true,
  });
  const page = ctx.pages()[0];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  page.on('request', (r) => { if (!r.url().startsWith(url) && !r.url().startsWith('blob:')) foreign.push(r.url()); });
  await before?.(page);
  await page.goto(url);
  await page.waitForSelector('h1');
  return { ctx, page };
}

// Puntos en coordenadas relativas a la página manuscrita.
export const stroke = (page, points, { type = 'pen', end = 'pointerup' } = {}) => page.evaluate(({ points, type, end }) => {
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
export const wave = (y) => Array.from({ length: 50 }, (_, i) => [0.1 + i * 0.014, y + 0.02 * Math.sin(i / 2), 0.2 + 0.5 * Math.abs(Math.sin(i / 5))]);

export const dump = (page) => page.evaluate(async () => {
  const { JournalRepository } = await import('./src/repository.js');
  return new JournalRepository().dump();
});
export const saved = (page) => page.waitForSelector('.status[data-state=saved]');
export const strokes = async (page) => (await dump(page)).drawings.flatMap((d) => d.strokes);
export const shot = (page, name) => shots && page.screenshot({ path: join(shots, `${name}.png`) });
export const step = async (name, fn) => { await fn(); console.log('✓', name); };
export { server };
export async function finish(run) {
  try {
    await run();
    assert.deepEqual(errors, []);
    assert.deepEqual(foreign, [], 'no debe contactar otros servidores');
  } finally {
    server.close(); server.closeAllConnections();
    rmSync(dir, { recursive: true, force: true });
  }
  process.exit(0);
}

