// Única puerta a los datos. Todo vive en IndexedDB, en este dispositivo.
export const SCHEMA_VERSION = 2;
const STORES = ['entries', 'blocks', 'drawings', 'photos', 'templates', 'reviews', 'settings'];

const deleteBlock = (s, b) => {
  s('blocks').delete(b.id);
  if (b.drawingAssetId) s('drawings').delete(b.drawingAssetId);
  if (b.photoAssetId) s('photos').delete(b.photoAssetId);
};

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
        // v2 solo agrega almacenes: no modifica lo ya escrito.
        if (e.oldVersion < 2) {
          for (const name of ['photos', 'templates', 'reviews']) db.createObjectStore(name, { keyPath: 'id' });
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

  save({ entry, blocks = [], drawings = [], photos = [], removedBlocks = [] }) {
    return this.#tx('readwrite', async (s) => {
      s('entries').put(entry);
      for (const d of drawings) s('drawings').put(d);
      for (const p of photos) s('photos').put(p);
      for (const b of blocks) s('blocks').put(b);
      for (const b of removedBlocks) deleteBlock(s, b);
    });
  }

  load(id) {
    return this.#tx('readonly', async (s) => {
      const entry = await result(s('entries').get(id));
      if (!entry) return null;
      const blocks = await result(s('blocks').index('entryId').getAll(id));
      blocks.sort((a, b) => a.position - b.position);
      const drawings = new Map(), photos = new Map();
      for (const b of blocks) {
        if (b.photoAssetId) photos.set(b.photoAssetId, await result(s('photos').get(b.photoAssetId)));
        if (b.drawingAssetId) drawings.set(b.drawingAssetId, await result(s('drawings').get(b.drawingAssetId)));
      }
      return { entry, blocks, drawings, photos };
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

  setDeleted(id, deleted) { return this.#patch(id, () => ({ deletedAt: deleted ? new Date().toISOString() : null })); }

  setArchived(id, isArchived) { return this.#patch(id, () => ({ isArchived })); }

  #patch(id, change) {
    return this.#tx('readwrite', async (s) => {
      const entry = await result(s('entries').get(id));
      s('entries').put({ ...entry, ...change(), updatedAt: new Date().toISOString() });
    });
  }

  purge(id) { return this.#tx('readwrite', (s) => this.#purge(s, id)); }

  async #purge(s, id) {
    for (const b of await result(s('blocks').index('entryId').getAll(id))) {
      deleteBlock(s, b);
    }
    s('entries').delete(id);
  }

  dump() {
    return this.#tx('readonly', async (s) => {
      const data = {};
      for (const name of STORES) if (name !== 'settings') data[name] = await result(s(name).getAll());
      return data;
    });
  }

  // Combina un respaldo ya validado. Si la entrada existe, gana la más reciente.
  merge(data) {
    return this.#tx('readwrite', async (s) => {
      const counts = { added: 0, updated: 0, skipped: 0 };
      const drawings = new Map(data.drawings.map((d) => [d.id, d]));
      const photos = new Map(data.photos.map((p) => [p.id, p]));
      for (const entry of data.entries) {
        const current = await result(s('entries').get(entry.id));
        if (current && current.updatedAt >= entry.updatedAt) { counts.skipped++; continue; }
        if (current) await this.#purge(s, entry.id);
        s('entries').put(entry);
        for (const b of data.blocks.filter((x) => x.entryId === entry.id)) {
          s('blocks').put(b);
          if (b.drawingAssetId) s('drawings').put(drawings.get(b.drawingAssetId));
          if (b.photoAssetId) s('photos').put(photos.get(b.photoAssetId));
        }
        counts[current ? 'updated' : 'added']++;
      }
      for (const name of ['templates', 'reviews']) {
        for (const item of data[name]) {
          const current = await result(s(name).get(item.id));
          if (!current || current.updatedAt < item.updatedAt) s(name).put(item);
        }
      }
      return counts;
    });
  }

  all(store) { return this.#tx('readonly', (s) => result(s(store).getAll())); }
  get(store, id) { return this.#tx('readonly', (s) => result(s(store).get(id))); }
  put(store, value) { return this.#tx('readwrite', async (s) => { s(store).put(value); }); }
  delete(store, id) { return this.#tx('readwrite', async (s) => { s(store).delete(id); }); }

  async getSetting(key, fallback) {
    return (await this.#tx('readonly', (s) => result(s('settings').get(key))))?.value ?? fallback;
  }

  setSetting(key, value) { return this.#tx('readwrite', async (s) => { s('settings').put({ key, value }); }); }
}
