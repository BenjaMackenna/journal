import { h } from './dom.js';
import { Autosave } from './autosave.js';
import { InkPage, PAGE, SHEET_HEIGHT, newDrawing, screenColor } from './ink.js';
import { loadImage } from './pdf.js';
import { exportButton } from './share.js';
import { AREAS, FREE } from './templates.js';
import { isCivilDate } from './dates.js';
import { SCHEMA_VERSION } from './repository.js';

const COLORS = { Tinta: '#24323A', Petróleo: '#176F73', Terracota: '#B4532A', Ocre: '#C99A2E' };
const SIZES = { Fino: 2, Medio: 3.5, Grueso: 6 };
const TOOLS = { pen: 'Pluma', pencil: 'Lápiz', highlighter: 'Destacador', eraser: 'Borrador' };
export const PAPERS = { lines: 'Rayas', dots: 'Puntos', blank: 'Blanco' };
const PROMPT_HEIGHT = 420;
const PHOTO_MAX = 2000;
const STATES = { saved: 'Guardado', saving: 'Guardando…', error: 'No se pudo guardar · Reintentar' };

export const parseTags = (s) => [...new Set(s.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean))];

export function newEntry(localDate, timezoneId, templateId = null) {
  const now = new Date().toISOString();
  return {
    entry: {
      id: crypto.randomUUID(), localDate, createdAt: now, updatedAt: now, timezoneId, title: '',
      templateId, tags: [], isArchived: false, deletedAt: null, schemaVersion: SCHEMA_VERSION,
    },
    blocks: [],
    drawings: new Map(),
    photos: new Map(),
  };
}

export class Editor {
  constructor(repo, data, { tools, start = [], paper = 'lines', exportPdf, onTools, onDelete, onArchive, onFirstSave }) {
    Object.assign(this, { repo, ...data, tools, paper, exportPdf, onTools, onDelete, onArchive, onFirstSave, stored: !start.length, pages: new Map(), syncers: new Map(), elements: new Map(), undone: [], done: [] });
    this.free = this.entry.templateId === FREE;
    this.dirtyBlocks = new Set();
    this.dirtyDrawings = new Set();
    this.dirtyPhotos = new Set();
    this.removed = new Set();
    this.autosave = new Autosave(() => this.#save(), { onState: (s) => this.#showState(s) });
    this.#build();
    for (const b of [...this.blocks]) this.#mount(b);
    for (const s of start) this.#add(s, false);
  }

  async #save() {
    const blocks = [...this.dirtyBlocks], drawings = [...this.dirtyDrawings], photos = [...this.dirtyPhotos], removedBlocks = [...this.removed];
    this.dirtyBlocks.clear(); this.dirtyDrawings.clear(); this.dirtyPhotos.clear(); this.removed.clear();
    this.entry.updatedAt = new Date().toISOString();
    try {
      await this.repo.save({ entry: this.entry, blocks, drawings, photos, removedBlocks });
    } catch (e) {
      for (const b of blocks) if (this.blocks.includes(b)) this.dirtyBlocks.add(b);
      for (const d of drawings) if (this.drawings.has(d.id)) this.dirtyDrawings.add(d);
      for (const p of photos) if (this.photos.has(p.id)) this.dirtyPhotos.add(p);
      for (const b of removedBlocks) this.removed.add(b);
      throw e;
    }
    if (!this.stored) { this.stored = true; this.onFirstSave(this.entry.id); }
  }

  #touchBlock(block) {
    block.updatedAt = new Date().toISOString();
    this.dirtyBlocks.add(block);
    this.autosave.markDirty();
  }

  #showState(state) {
    this.status.textContent = STATES[state];
    this.status.dataset.state = state;
  }

  #build() {
    this.status = h('button', { class: 'status', type: 'button', 'aria-live': 'polite', onclick: () => this.autosave.flush() });
    const date = h('input', {
      type: 'date', value: this.entry.localDate, 'aria-label': 'Fecha de la entrada',
      onchange: () => {
        if (!isCivilDate(date.value)) { date.value = this.entry.localDate; return; }
        this.entry.localDate = date.value;
        this.autosave.markDirty();
      },
    });
    const title = h('input', {
      class: 'title', type: 'text', value: this.entry.title, placeholder: 'Título (opcional)', 'aria-label': 'Título',
      oninput: () => { this.entry.title = title.value; this.autosave.markDirty(); },
    });
    const tags = h('input', {
      type: 'text', value: this.entry.tags.join(', '), placeholder: 'Etiquetas, separadas por coma', 'aria-label': 'Etiquetas',
      oninput: () => { this.entry.tags = parseTags(tags.value); syncAreas(); this.autosave.markDirty(); },
    });
    const areas = h('div', { class: 'chips', role: 'group', 'aria-label': 'Áreas' }, AREAS.map((area) => h('button', {
      type: 'button', 'data-area': area,
      onclick: () => {
        const has = this.entry.tags.includes(area);
        this.entry.tags = has ? this.entry.tags.filter((t) => t !== area) : [...this.entry.tags, area];
        tags.value = this.entry.tags.join(', ');
        syncAreas();
        this.autosave.markDirty();
      },
    }, area)));
    const syncAreas = () => areas.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(this.entry.tags.includes(b.dataset.area))));
    syncAreas();
    this.photoInput = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => this.#addPhoto() });
    this.notice = h('p', { class: 'notice', role: 'status' });
    const say = (t) => { this.notice.textContent = t; };
    this.list = h('div', { class: 'blocks' });
    this.toolbar = this.#buildToolbar();
    this.el = h('div', { class: this.free ? 'editor free' : 'editor' },
      h('header', { class: 'editor-bar' },
        h('div', { class: 'row' }, h('a', { class: 'back', href: '#/diario' }, '‹ Diario'), date, this.free && this.#buildFreeControls(), this.status),
        this.toolbar),
      title, this.list,
      !this.free && h('div', { class: 'row add' },
        h('button', { type: 'button', onclick: () => this.#add({ type: 'drawing' }) }, '+ Página manuscrita'),
        h('button', { type: 'button', onclick: () => this.#add({ type: 'text' }) }, '+ Texto'),
        h('button', { type: 'button', onclick: () => this.photoInput.click() }, '+ Foto'), this.photoInput),
      !this.free && [areas, h('div', { class: 'row' }, tags)], this.notice,
      h('div', { class: 'row end' },
        exportButton('Exportar PDF', 'Guardar PDF', () => this.exportPdf(this), { say }),
        h('button', { type: 'button', onclick: () => this.onArchive(this) }, this.entry.isArchived ? 'Desarchivar' : 'Archivar'),
        h('button', { type: 'button', class: 'danger', onclick: () => this.onDelete(this) }, 'Mover a papelera')));
  }

  #buildFreeControls() {
    this.freePaper = h('select', { 'aria-label': 'Fondo de papel', onchange: () => {
      for (const p of this.pages.values()) {
        p.drawing.paperStyle = this.freePaper.value;
        this.dirtyDrawings.add(p.drawing);
        p.redraw();
      }
      if (this.stored) this.autosave.markDirty();
    } }, Object.entries(PAPERS).map(([v, name]) => h('option', { value: v }, name)));
    this.freeSwitch = h('button', { type: 'button', onclick: () => {
      for (const b of this.blocks.slice(1)) {
        this.blocks.splice(this.blocks.indexOf(b), 1);
        this.#discard(b, this.elements.get(b.id));
      }
      this.#switch(this.blocks[0], this.elements.get(this.blocks[0].id));
    } });
    return [this.freePaper, this.freeSwitch];
  }

  // Une las hojas vecinas y agrega otra al final antes de que falte espacio.
  #syncSheets() {
    if (!this.free) return;
    const pages = this.blocks.map((b) => this.pages.get(b.id)).filter(Boolean);
    pages.forEach((p, i) => { p.prev = pages[i - 1] ?? null; p.next = pages[i + 1] ?? null; });
    const typing = this.blocks[0]?.type === 'text';
    this.freeSwitch.hidden = !this.blocks.every((b) => this.#isEmpty(b));
    this.freeSwitch.textContent = typing ? 'Usar lápiz' : 'Usar teclado';
    this.freePaper.hidden = typing;
    if (pages.length) this.freePaper.value = pages[0].drawing.paperStyle;
    // Al abrir, las hojas se montan de a una: solo cuenta la última de la entrada.
    const last = this.pages.get(this.blocks.at(-1)?.id)?.drawing;
    if (last?.strokes.some((s) => s.points.some((n, i) => i % 6 === 1 && n > SHEET_HEIGHT / 3))) {
      const block = this.#create({ type: 'drawing' }, this.blocks.at(-1).position + 1);
      this.blocks.push(block);
      this.#mount(block);
    }
  }

  #buildToolbar() {
    const group = (label, options, key, render) => {
      const buttons = Object.entries(options).map(([a, b]) => {
        const [value, name] = key === 'tool' ? [a, b] : [b, a];
        const btn = h('button', {
          type: 'button', 'aria-label': name, title: name,
          onclick: () => { this.tools[key] = value; sync(); this.onTools(this.tools); },
        }, render(value, name));
        btn.sync = () => btn.setAttribute('aria-pressed', String(this.tools[key] === value));
        return btn;
      });
      return h('div', { class: `group ${key}`, role: 'group', 'aria-label': label }, buttons);
    };
    const swatch = (value) => { const s = h('span', { class: 'swatch' }); s.paint = () => { s.style.background = screenColor(value); }; s.paint(); return s; };
    const dot = (value) => {
      const s = h('span', { class: 'dot' });
      s.style.width = s.style.height = `${value * 2.4}px`;
      return s;
    };
    this.undoBtn = h('button', { type: 'button', 'aria-label': 'Deshacer', onclick: () => this.undo() }, '↺');
    this.redoBtn = h('button', { type: 'button', 'aria-label': 'Rehacer', onclick: () => this.redo() }, '↻');
    const finger = h('button', {
      type: 'button', onclick: () => { this.tools.finger = !this.tools.finger; sync(); this.onTools(this.tools); },
    }, 'Dibujar con dedo');
    finger.sync = () => finger.setAttribute('aria-pressed', String(this.tools.finger));
    const bar = h('div', { class: 'toolbar', role: 'toolbar', 'aria-label': 'Herramientas de dibujo' },
      h('div', { class: 'group' }, this.undoBtn, this.redoBtn),
      group('Herramienta', TOOLS, 'tool', (_, name) => name),
      group('Color', COLORS, 'color', swatch),
      group('Grosor', SIZES, 'size', dot),
      h('div', { class: 'group' }, finger));
    const sync = () => bar.querySelectorAll('button').forEach((b) => b.sync?.());
    sync();
    return bar;
  }

  // El modo oscuro puede cambiar con la entrada abierta.
  repaint() {
    for (const p of this.pages.values()) p.redraw();
    this.toolbar.querySelectorAll('.swatch').forEach((s) => s.paint());
  }

  #syncTools() {
    this.toolbar.hidden = !this.pages.size;
    this.undoBtn.disabled = !this.done.length;
    this.redoBtn.disabled = !this.undone.length;
  }

  // Con persist=false el bloque inicial se guarda recién con el primer cambio real,
  // así abrir y salir no deja entradas vacías.
  #add(spec, persist = true) {
    const block = this.#create(spec, (this.blocks.at(-1)?.position ?? -1) + 1);
    this.blocks.push(block);
    const el = this.#mount(block);
    const area = el.querySelector('textarea');
    if (!persist) { if (this.blocks.length === 1) this.focusOnMount = area; return; }
    this.autosave.markDirty();
    el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    area?.focus({ preventScroll: true });
  }

  #create({ type, prompt, photo }, position) {
    const now = new Date().toISOString();
    const block = { id: crypto.randomUUID(), entryId: this.entry.id, type, createdAt: now, updatedAt: now, position };
    if (prompt) block.prompt = prompt;
    if (type === 'text') block.text = '';
    else if (type === 'photo') {
      block.photoAssetId = photo.id;
      this.photos.set(photo.id, photo);
      this.dirtyPhotos.add(photo);
    } else {
      const last = [...this.drawings.values()].at(-1);
      const drawing = newDrawing(last?.paperStyle ?? (this.free ? 'blank' : this.paper),
        this.free ? SHEET_HEIGHT : prompt ? PROMPT_HEIGHT : PAGE.height);
      if (this.free) drawing.continuous = true;
      block.drawingAssetId = drawing.id;
      block.inked = false;
      this.drawings.set(drawing.id, drawing);
      this.dirtyDrawings.add(drawing);
    }
    this.dirtyBlocks.add(block);
    return block;
  }

  // Volver a codificar la foto la reduce y elimina la ubicación que trae la cámara.
  async #addPhoto() {
    const [file] = this.photoInput.files;
    this.photoInput.value = '';
    if (!file) return;
    try {
      const img = await loadImage(file);
      const k = Math.min(1, PHOTO_MAX / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = h('canvas');
      canvas.width = Math.round(img.naturalWidth * k);
      canvas.height = Math.round(img.naturalHeight * k);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
      const photo = { id: crypto.randomUUID(), width: canvas.width, height: canvas.height, data: await blob.arrayBuffer() };
      this.#add({ type: 'photo', photo });
    } catch { this.notice.textContent = 'No se pudo agregar esa imagen.'; }
  }

  #isEmpty(block) {
    if (block.type === 'text') return !block.text.trim();
    return block.type === 'drawing' && !this.drawings.get(block.drawingAssetId).strokes.length;
  }

  #mount(block, before = null) {
    const remove = h('button', { type: 'button', class: 'quiet', onclick: () => this.#remove(block, el) }, 'Quitar');
    let body, extra = [];
    if (block.type === 'text') {
      body = h('textarea', {
        rows: block.prompt ? 2 : 3, value: block.text, placeholder: 'Escribe…', 'aria-label': block.prompt ?? 'Texto', lang: 'es',
        oninput: () => { block.text = body.value; grow(); sync(); this.#touchBlock(block); },
      });
      const grow = () => { body.style.height = 'auto'; body.style.height = `${body.scrollHeight}px`; };
      new ResizeObserver(() => {
        if (!body.isConnected) return;
        if (body.clientWidth !== body.lastWidth) { body.lastWidth = body.clientWidth; grow(); }
      }).observe(body);
    } else if (block.type === 'drawing') {
      const drawing = this.drawings.get(block.drawingAssetId);
      const page = new InkPage(drawing, {
        tools: this.tools,
        onChange: (op) => {
          this.done.push(op); this.undone = [];
          this.#opChanged(op);
        },
      });
      this.pages.set(block.id, page);
      body = page.el;
      if (block.prompt) body.setAttribute('aria-label', `Respuesta manuscrita: ${block.prompt}`);
      const paper = h('select', {
        'aria-label': 'Fondo de papel',
        onchange: () => { drawing.paperStyle = paper.value; page.redraw(); this.#inkChanged(block); },
      }, Object.entries(PAPERS).map(([v, name]) => h('option', { value: v }, name)));
      paper.value = drawing.paperStyle;
      extra = [paper];
      if (drawing.height < PAGE.height) {
        const more = h('button', { type: 'button', class: 'quiet', onclick: () => {
          page.extend(300);
          more.hidden = drawing.height >= PAGE.height;
          this.#inkChanged(block);
        } }, '+ Más espacio');
        extra.push(more);
      }
    } else {
      const photo = this.photos.get(block.photoAssetId);
      const url = URL.createObjectURL(new Blob([photo.data], { type: 'image/jpeg' }));
      body = h('img', { class: 'photo', src: url, alt: block.alt || 'Foto', width: photo.width, height: photo.height, onload: () => URL.revokeObjectURL(url) });
    }
    if (block.type !== 'text') {
      const alt = h('input', {
        class: 'alt', type: 'text', value: block.alt ?? '', placeholder: 'Descripción para buscar (opcional)', 'aria-label': 'Descripción',
        oninput: () => { block.alt = alt.value; this.#touchBlock(block); },
      });
      extra.unshift(alt);
    }
    const change = block.prompt && h('button', { type: 'button', class: 'quiet', onclick: () => this.#switch(block, el) },
      block.type === 'text' ? 'Usar lápiz' : 'Usar teclado');
    const el = h('section', { class: `block ${block.type}` }, block.prompt && h('h2', { class: 'prompt' }, block.prompt),
      body, !this.free && h('div', { class: 'row block-tools' }, extra, change, remove));
    this.elements.set(block.id, el);
    // Solo se cambia de lápiz a teclado mientras no haya nada escrito.
    const sync = () => { if (this.free) this.#syncSheets(); if (change) change.hidden = !this.#isEmpty(block); };
    if (block.type === 'drawing') this.syncers.set(block.id, sync);
    this.list.insertBefore(el, before);
    sync();
    this.#syncTools();
    return el;
  }

  #switch(block, el) {
    const next = this.#create({ type: block.type === 'text' ? 'drawing' : 'text', prompt: block.prompt }, block.position);
    this.blocks.splice(this.blocks.indexOf(block), 1, next);
    const mounted = this.#mount(next, el);
    this.#discard(block, el);
    this.#syncSheets();
    if (this.stored) this.autosave.markDirty();
    mounted.querySelector('textarea')?.focus({ preventScroll: true });
  }

  // Borrar cerca del borde puede cambiar también la hoja vecina.
  #opChanged(op) {
    const pages = new Set([op.page, ...(op.removed ?? []).map((r) => r.page)]);
    for (const b of [...this.blocks]) if (pages.has(this.pages.get(b.id))) this.#inkChanged(b);
  }

  #inkChanged(block) {
    block.inked = !this.#isEmpty(block);
    this.dirtyDrawings.add(this.drawings.get(block.drawingAssetId));
    this.syncers.get(block.id)?.();
    this.#touchBlock(block);
    this.#syncTools();
  }

  #remove(block, el) {
    if (!this.#isEmpty(block) && !confirm('¿Quitar este bloque? Esta acción no se puede deshacer.')) return;
    this.blocks.splice(this.blocks.indexOf(block), 1);
    this.#discard(block, el);
    this.autosave.markDirty();
  }

  #discard(block, el) {
    const page = this.pages.get(block.id);
    if (page) {
      page.destroy();
      this.pages.delete(block.id);
      this.done = this.done.filter((o) => o.page !== page);
      this.undone = this.undone.filter((o) => o.page !== page);
      this.dirtyDrawings.delete(page.drawing);
      this.drawings.delete(page.drawing.id);
    }
    if (block.photoAssetId) {
      this.dirtyPhotos.delete(this.photos.get(block.photoAssetId));
      this.photos.delete(block.photoAssetId);
    }
    this.syncers.delete(block.id);
    this.elements.delete(block.id);
    this.dirtyBlocks.delete(block);
    this.removed.add(block);
    el.remove();
    this.#syncTools();
  }

  #step(from, to, undo) {
    const op = from.pop();
    if (!op) return;
    op.page.apply(op, undo);
    to.push(op);
    this.#opChanged(op);
    op.page.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  undo() { this.#step(this.done, this.undone, true); }
  redo() { this.#step(this.undone, this.done, false); }

  // Termina un trazo a medias y guarda lo pendiente.
  flush() {
    for (const p of this.pages.values()) p.finish();
    return this.autosave.flush();
  }

  destroy() {
    clearTimeout(this.autosave.timer);
    for (const p of this.pages.values()) p.destroy();
  }
}
