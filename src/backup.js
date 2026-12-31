import { isCivilDate } from './dates.js';

export const BACKUP_VERSION = 1;

async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const countsOf = (d) => ({ entries: d.entries.length, blocks: d.blocks.length, drawings: d.drawings.length });

export async function createBackup(data, now = new Date()) {
  const payload = JSON.stringify(data);
  return JSON.stringify({
    format: 'journal-backup', version: BACKUP_VERSION, exportedAt: now.toISOString(),
    encrypted: false, counts: countsOf(data), sha256: await sha256(payload), payload,
  });
}

// Valida todo antes de tocar la base de datos; lanza Error con mensaje legible.
export async function readBackup(text) {
  let file;
  try { file = JSON.parse(text); } catch { throw new Error('El archivo está incompleto o no es un respaldo.'); }
  if (file?.format !== 'journal-backup' || typeof file.payload !== 'string') throw new Error('El archivo no es un respaldo de Journal.');
  if (file.version !== BACKUP_VERSION) throw new Error('El respaldo es de una versión que esta app no conoce.');
  if (await sha256(file.payload) !== file.sha256) throw new Error('El respaldo está dañado: no coincide su verificación.');
  const data = JSON.parse(file.payload);
  const bad = () => { throw new Error('El respaldo tiene datos inconsistentes.'); };
  if (![data.entries, data.blocks, data.drawings].every(Array.isArray)) bad();
  const entries = new Set(data.entries.map((e) => e.id));
  const drawings = new Set(data.drawings.map((d) => d.id));
  if (data.entries.some((e) => !e.id || !isCivilDate(e.localDate) || !e.updatedAt || !e.createdAt || !Array.isArray(e.tags))) bad();
  if (data.blocks.some((b) => !b.id || !entries.has(b.entryId) || (b.type === 'drawing' && !drawings.has(b.drawingAssetId)))) bad();
  if (data.drawings.some((d) => !d.id || !Array.isArray(d.strokes))) bad();
  return data;
}
