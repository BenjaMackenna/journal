import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { civilDate, isCivilDate, monthGrid, shiftMonth } from '../src/dates.js';
import { Autosave } from '../src/autosave.js';
import { createBackup, readBackup } from '../src/backup.js';
import { strokeHit } from '../src/ink.js';
import { versions } from '../tools/version.mjs';

const TZ = 'America/Santiago';

test('el día cambia a medianoche de Chile, en verano (UTC-3) e invierno (UTC-4)', () => {
  assert.equal(civilDate(TZ, new Date('2026-12-31T02:59:59Z')), '2026-12-30');
  assert.equal(civilDate(TZ, new Date('2026-12-31T03:00:00Z')), '2026-12-31');
  assert.equal(civilDate(TZ, new Date('2026-07-01T03:59:59Z')), '2026-06-30');
  assert.equal(civilDate(TZ, new Date('2026-07-01T04:00:00Z')), '2026-07-01');
});

test('fechas civiles y calendario', () => {
  assert.ok(isCivilDate('2028-02-29'));
  assert.ok(!isCivilDate('2027-02-29'));
  assert.ok(!isCivilDate('hola'));
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  const g = monthGrid('2026-12'); // el 1 fue martes
  assert.deepEqual(g.slice(0, 2), [null, '2026-12-01']);
  assert.equal(g.at(-1), '2026-12-31');
});

test('autosave agrupa cambios y guarda lo que llega durante un guardado', async () => {
  let saves = 0, release;
  const a = new Autosave(() => { saves++; return new Promise((r) => { release = r; }); }, { delay: 5 });
  a.markDirty(); a.markDirty();
  const p = a.flush();
  a.markDirty();
  release(); await new Promise((r) => setTimeout(r, 0));
  assert.equal(saves, 2);
  release();
  assert.equal(await p, true);
  clearTimeout(a.timer);
});

test('autosave conserva el cambio si falla y lo guarda al reintentar', async (t) => {
  t.mock.method(console, 'error', () => {});
  let fail = true; const states = [];
  const a = new Autosave(async () => { if (fail) throw new Error('x'); }, { onState: (s) => states.push(s) });
  a.markDirty();
  assert.equal(await a.flush(), false);
  assert.equal(a.dirty, true);
  fail = false;
  assert.equal(await a.flush(), true);
  assert.deepEqual(states, ['saving', 'error', 'saved']);
});

const sample = () => ({
  entries: [{ id: 'e', localDate: '2026-12-31', createdAt: '1', updatedAt: '1', tags: ['ñandú'] }],
  blocks: [{ id: 'b', entryId: 'e', type: 'drawing', drawingAssetId: 'd' }],
  drawings: [{ id: 'd', strokes: [{ points: [1, 2, 0.5, 1, 0, 0] }] }],
});

test('el respaldo se lee igual y rechaza archivos dañados o inconsistentes', async () => {
  const text = await createBackup(sample());
  assert.deepEqual(await readBackup(text), sample());
  await assert.rejects(readBackup(text.replace('ñandú', 'nandu')), /dañado/);
  await assert.rejects(readBackup(text.slice(0, 50)), /incompleto/);
  await assert.rejects(readBackup('{"a":1}'), /no es un respaldo/);
  await assert.rejects(readBackup(await createBackup({ ...sample(), drawings: [] })), /inconsistentes/);
});

test('el borrador detecta el trazo entre dos puntos', () => {
  const s = { tool: 'pen', size: 2, points: [0, 0, 0.5, 1, 0, 0, 100, 0, 0.5, 1, 0, 9] };
  assert.ok(strokeHit(s, 50, 5, 10));
  assert.ok(!strokeHit(s, 50, 40, 10));
});

test('el service worker incluye todos los módulos y su versión está al día', () => {
  const { files, current, expected } = versions();
  for (const f of readdirSync(new URL('../src/', import.meta.url))) assert.ok(files.includes(`src/${f}`), f);
  for (const f of files) assert.ok(existsSync(new URL(`../${f}`, import.meta.url)), f);
  assert.equal(current, expected, 'ejecuta npm run version-sw');
});
