// Única puerta a los datos. Todo vive en IndexedDB, en este dispositivo.
export const SCHEMA_VERSION = 1;
const STORES = ['entries', 'blocks', 'drawings', 'settings'];

const result = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

export class JournalRepository {
  constructor(name = 'journal') { this.name = name; this.opening = null; }

  #open() {
    this.opening ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(this.name, SCHEMA_VERSION);
      req.onupgradeneeded = (e) => {
        const db = req.result;
        if (e.oldVersion < 1) {
          db.createObjectStore('entries', { keyPath: 'id' });
          db.createObjectStore('blocks', { keyPath: 'id' }).createIndex('entryId', 'entryId');
          db.createObjectStore('drawings', { keyPath: 'id' });
          db.createObjectStore('settings', { keyPath: 'key' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => { this.opening = null; };
        db.onversionchange = () => { db.close(); this.opening = null; };
        resolve(db);
      };
      req.onerror = () => reject(req.error);
    }).catch((e) => { this.opening = null; throw e; });
    return this.opening;
  }

  // Una transacción: o se guarda todo o nada. Safari puede perder la conexión
  // tras pasar a segundo plano, por eso se reabre y se reintenta una vez.
  async #tx(mode, work) {
    for (let attempt = 0; ; attempt++) {
      try {
        const db = await this.#open();
        const tx = db.transaction(STORES, mode, { durability: 'strict' });
        const done = new Promise((resolve, reject) => {
          tx.oncomplete = resolve;
          tx.onabort = () => reject(tx.error ?? new DOMException('Transacción cancelada', 'AbortError'));
        });
        done.catch(() => {});
        let value;
        try {
          value = await work((s) => tx.objectStore(s));
        } catch (e) {
          try { tx.abort(); } catch { /* ya había terminado */ }
          throw e;
        }
        await done;
        return value;
      } catch (e) {
        const lost = ['InvalidStateError', 'UnknownError'].includes(e?.name);
        if (!lost || attempt) throw e;
        const old = this.opening;
        this.opening = null;
        old?.then((db) => db.close(), () => {});
      }
    }
  }

  save({ entry, blocks = [], drawings = [], removedBlocks = [] }) {
    return this.#tx('readwrite', async (s) => {
      s('entries').put(entry);
      for (const d of drawings) s('drawings').put(d);
      for (const b of blocks) s('blocks').put(b);
      for (const b of removedBlocks) {
        s('blocks').delete(b.id);
        if (b.drawingAssetId) s('drawings').delete(b.drawingAssetId);
      }
    });
  }

  load(id) {
    return this.#tx('readonly', async (s) => {
      const entry = await result(s('entries').get(id));
      if (!entry) return null;
      const blocks = await result(s('blocks').index('entryId').getAll(id));
      blocks.sort((a, b) => a.position - b.position);
      const drawings = new Map();
      for (const b of blocks) {
        if (b.drawingAssetId) drawings.set(b.drawingAssetId, await result(s('drawings').get(b.drawingAssetId)));
      }
      return { entry, blocks, drawings };
    });
  }

  // Entradas con sus bloques, sin cargar los trazos.
  list({ deleted = false } = {}) {
    return this.#tx('readonly', async (s) => {
      const entries = await result(s('entries').getAll());
      const blocks = await result(s('blocks').getAll());
      const byEntry = Map.groupBy ? Map.groupBy(blocks, (b) => b.entryId) : blocks.reduce(
        (m, b) => m.set(b.entryId, [...(m.get(b.entryId) ?? []), b]), new Map());
      return entries
        .filter((e) => Boolean(e.deletedAt) === deleted)
        .map((entry) => ({ entry, blocks: (byEntry.get(entry.id) ?? []).sort((a, b) => a.position - b.position) }))
        .sort((a, b) => b.entry.localDate.localeCompare(a.entry.localDate)
          || b.entry.createdAt.localeCompare(a.entry.createdAt));
    });
  }

  drawing(id) { return this.#tx('readonly', (s) => result(s('drawings').get(id))); }

  setDeleted(id, deleted) {
    return this.#tx('readwrite', async (s) => {
      const entry = await result(s('entries').get(id));
      const now = new Date().toISOString();
      s('entries').put({ ...entry, deletedAt: deleted ? now : null, updatedAt: now });
    });
  }

  purge(id) { return this.#tx('readwrite', (s) => this.#purge(s, id)); }

  async #purge(s, id) {
    for (const b of await result(s('blocks').index('entryId').getAll(id))) {
      s('blocks').delete(b.id);
      if (b.drawingAssetId) s('drawings').delete(b.drawingAssetId);
    }
    s('entries').delete(id);
  }

  dump() {
    return this.#tx('readonly', async (s) => ({
      entries: await result(s('entries').getAll()),
      blocks: await result(s('blocks').getAll()),
      drawings: await result(s('drawings').getAll()),
    }));
  }

  // Combina un respaldo ya validado. Si la entrada existe, gana la más reciente.
  merge(data) {
    return this.#tx('readwrite', async (s) => {
      const counts = { added: 0, updated: 0, skipped: 0 };
      const drawings = new Map(data.drawings.map((d) => [d.id, d]));
      for (const entry of data.entries) {
        const current = await result(s('entries').get(entry.id));
        if (current && current.updatedAt >= entry.updatedAt) { counts.skipped++; continue; }
        if (current) await this.#purge(s, entry.id);
        s('entries').put(entry);
        for (const b of data.blocks.filter((x) => x.entryId === entry.id)) {
          s('blocks').put(b);
          if (b.drawingAssetId) s('drawings').put(drawings.get(b.drawingAssetId));
        }
        counts[current ? 'updated' : 'added']++;
      }
      return counts;
    });
  }

  async getSetting(key, fallback) {
    return (await this.#tx('readonly', (s) => result(s('settings').get(key))))?.value ?? fallback;
  }

  setSetting(key, value) { return this.#tx('readwrite', async (s) => { s('settings').put({ key, value }); }); }
}
