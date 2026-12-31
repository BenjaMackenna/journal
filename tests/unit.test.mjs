import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { addDays, civilDate, isCivilDate, monthGrid, period, shiftMonth } from '../src/dates.js';
import { Autosave } from '../src/autosave.js';
import { createBackup, readBackup } from '../src/backup.js';
import { strokeHit } from '../src/ink.js';
import { wrap } from '../src/pdf.js';
import { mergeTemplates, DEFAULT_TEMPLATES } from '../src/templates.js';
import { crc32, zip, unzip } from '../src/zip.js';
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
  blocks: [{ id: 'b', entryId: 'e', type: 'drawing', drawingAssetId: 'd' }, { id: 'c', entryId: 'e', type: 'photo', photoAssetId: 'p' }],
  drawings: [{ id: 'd', strokes: [{ points: [1, 2, 0.5, 1, 0, 0] }] }],
  photos: [{ id: 'p', width: 1, height: 1, data: new Uint8Array([1, 2, 3]).buffer }],
  templates: [], reviews: [],
});
const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());

test('el respaldo se lee igual y rechaza archivos dañados o inconsistentes', async () => {
  const bytes = await bytesOf(await createBackup(sample()));
  assert.deepEqual(await readBackup(bytes), sample());
  const flipped = bytes.slice();
  flipped[Buffer.from(bytes).indexOf('ñandú')] ^= 1;
  await assert.rejects(readBackup(flipped), /dañado/);
  await assert.rejects(readBackup(bytes.slice(0, 200)), /incompleto/);
  await assert.rejects(readBackup(new TextEncoder().encode('{"a":1}')), /no es un respaldo/);
  await assert.rejects(readBackup(await bytesOf(await createBackup({ ...sample(), drawings: [] }))), /inconsistentes/);
});

test('zip: ida y vuelta, con CRC conocido', async () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xCBF43926);
  const files = await unzip(await bytesOf(new Blob(zip([{ path: 'ñ/a.txt', bytes: new Uint8Array([7, 8]) }, { path: 'b', bytes: new Uint8Array() }]))));
  assert.deepEqual([...files], [['ñ/a.txt', new Uint8Array([7, 8])], ['b', new Uint8Array()]]);
});

test('períodos de revisión', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.deepEqual(period('week', '2026-12-31'), { start: '2026-12-28', end: '2027-01-03' });
  assert.deepEqual(period('week', '2027-01-03'), { start: '2026-12-28', end: '2027-01-03' });
  assert.deepEqual(period('month', '2028-02-10'), { start: '2028-02-01', end: '2028-02-29' });
});

test('el PDF ajusta líneas sin perder caracteres', () => {
  const lines = wrap('hola mundo extraordinariamente\n\nfin', 10, (s) => s.length);
  assert.deepEqual(lines, ['hola mundo', 'extraordin', 'ariamente', '', 'fin']);
});

test('las plantillas guardadas reemplazan a las originales y se agregan las propias', () => {
  const all = mergeTemplates([{ id: 'diaria', title: 'Mía' }, { id: 'x', title: 'Nueva' }]);
  assert.equal(all.length, DEFAULT_TEMPLATES.length + 1);
  assert.equal(all[0].title, 'Mía');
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
