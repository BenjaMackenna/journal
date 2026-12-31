import { isCivilDate } from './dates.js';
import { zip, unzip } from './zip.js';

export const BACKUP_VERSION = 2;
const encode = (value) => new TextEncoder().encode(JSON.stringify(value));
const decode = (bytes) => JSON.parse(new TextDecoder().decode(bytes));

async function sha256(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// manifest.json + data.json + drawings/<id>.json + photos/<id>.jpg
export async function createBackup(data, now = new Date()) {
  const { drawings, photos, ...rest } = data;
  const files = [
    { path: 'data.json', bytes: encode({ ...rest, photos: photos.map(({ data: _, ...meta }) => meta) }) },
    ...drawings.map((d) => ({ path: `drawings/${d.id}.json`, bytes: encode(d) })),
    ...photos.map((p) => ({ path: `photos/${p.id}.jpg`, bytes: new Uint8Array(p.data) })),
  ];
  const manifest = {
    format: 'journal-backup', version: BACKUP_VERSION, exportedAt: now.toISOString(), encrypted: false,
    counts: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v.length])),
    files: await Promise.all(files.map(async (f) => ({ path: f.path, size: f.bytes.length, sha256: await sha256(f.bytes) }))),
  };
  return new Blob(zip([{ path: 'manifest.json', bytes: encode(manifest) }, ...files]), { type: 'application/zip' });
}

const damaged = () => new Error('El respaldo está dañado: no coincide su verificación.');
const foreign = () => new Error('El archivo no es un respaldo de Journal.');
const unknown = () => new Error('El respaldo es de una versión que esta app no conoce.');

// Respaldos de la primera versión de la app: un único archivo JSON.
async function readV1(bytes) {
  let file;
  try { file = decode(bytes); } catch { throw new Error('El archivo está incompleto o no es un respaldo.'); }
  if (file?.format !== 'journal-backup' || typeof file.payload !== 'string') throw foreign();
  if (file.version !== 1) throw unknown();
  if (await sha256(new TextEncoder().encode(file.payload)) !== file.sha256) throw damaged();
  return { photos: [], templates: [], reviews: [], ...JSON.parse(file.payload) };
}

async function readV2(bytes) {
  let files;
  try { files = await unzip(bytes); } catch { throw new Error('El respaldo está incompleto o dañado.'); }
  if (!files.has('manifest.json')) throw foreign();
  const manifest = decode(files.get('manifest.json'));
  if (manifest.format !== 'journal-backup') throw foreign();
  if (manifest.version !== BACKUP_VERSION) throw unknown();
  for (const f of manifest.files) {
    if (!files.has(f.path) || await sha256(files.get(f.path)) !== f.sha256) throw damaged();
  }
  const listed = manifest.files.map((f) => f.path);
  const data = decode(files.get('data.json'));
  data.drawings = listed.filter((p) => p.startsWith('drawings/')).map((p) => decode(files.get(p)));
  data.photos = data.photos.map((p) => {
    const body = files.get(`photos/${p.id}.jpg`);
    if (!body) throw damaged();
    return { ...p, data: body.slice().buffer };
  });
  return data;
}

// Valida todo antes de tocar la base de datos; lanza Error con mensaje legible.
export async function readBackup(bytes) {
  const data = bytes[0] === 0x50 && bytes[1] === 0x4B ? await readV2(bytes) : await readV1(bytes);
  const { entries, blocks, drawings, photos, templates, reviews } = data;
  const ids = (list) => new Set(list.map((x) => x.id));
  const ok = [entries, blocks, drawings, photos, templates, reviews].every(Array.isArray)
    && entries.every((e) => e.id && isCivilDate(e.localDate) && e.updatedAt && e.createdAt && Array.isArray(e.tags))
    && drawings.every((d) => d.id && Array.isArray(d.strokes))
    && templates.every((t) => t.id && t.updatedAt && Array.isArray(t.orderedPrompts))
    && reviews.every((r) => r.id && r.updatedAt && isCivilDate(r.periodStart));
  const valid = ok && (() => {
    const e = ids(entries), d = ids(drawings), p = ids(photos);
    return blocks.every((b) => b.id && e.has(b.entryId)
      && (b.type === 'text' || (b.type === 'drawing' && d.has(b.drawingAssetId)) || (b.type === 'photo' && p.has(b.photoAssetId))));
  })();
  if (!valid) throw new Error('El respaldo tiene datos inconsistentes.');
  return data;
}
