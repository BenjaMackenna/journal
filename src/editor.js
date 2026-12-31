import { h } from './dom.js';
import { Autosave } from './autosave.js';
import { InkPage, PAGE, FORMAT_VERSION } from './ink.js';
import { isCivilDate } from './dates.js';
import { SCHEMA_VERSION } from './repository.js';

const COLORS = { Tinta: '#24323A', Petróleo: '#176F73', Terracota: '#B4532A', Ocre: '#C99A2E' };
const SIZES = { Fino: 2, Medio: 3.5, Grueso: 6 };
const TOOLS = { pen: 'Pluma', pencil: 'Lápiz', highlighter: 'Destacador', eraser: 'Borrador' };
const PAPERS = { lines: 'Rayas', dots: 'Puntos', blank: 'Blanco' };
const STATES = { saved: 'Guardado', saving: 'Guardando…', error: 'No se pudo guardar · Reintentar' };

export const parseTags = (s) => [...new Set(s.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean))];

export function newEntry(localDate, timezoneId) {
  const now = new Date().toISOString();
  return {
    entry: {
      id: crypto.randomUUID(), localDate, createdAt: now, updatedAt: now, timezoneId, title: '',
      templateId: null, tags: [], isArchived: false, deletedAt: null, schemaVersion: SCHEMA_VERSION,
    },
    blocks: [],
    drawings: new Map(),
  };
}

export class Editor {
  constructor(repo, data, { tools, start, onTools, onDelete }) {
    Object.assign(this, { repo, ...data, tools, onTools, onDelete, pages: new Map(), undone: [], done: [] });
    this.dirtyBlocks = new Set();
    this.dirtyDrawings = new Set();
    this.removed = new Set();
    this.autosave = new Autosave(() => this.#save(), { onState: (s) => this.#showState(s) });
    this.#build();
    for (const b of this.blocks) this.#mount(b);
    if (start) this.#add(start, false);
  }

  async #save() {
    const blocks = [...this.dirtyBlocks], drawings = [...this.dirtyDrawings], removedBlocks = [...this.removed];
    this.dirtyBlocks.clear(); this.dirtyDrawings.clear(); this.removed.clear();
    this.entry.updatedAt = new Date().toISOString();
    try {
      await this.repo.save({ entry: this.entry, blocks, drawings, removedBlocks });
    } catch (e) {
      for (const b of blocks) if (this.blocks.includes(b)) this.dirtyBlocks.add(b);
      for (const d of drawings) if (this.drawings.has(d.id)) this.dirtyDrawings.add(d);
      for (const b of removedBlocks) this.removed.add(b);
      throw e;
    }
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
      oninput: () => { this.entry.tags = parseTags(tags.value); this.autosave.markDirty(); },
    });
    this.list = h('div', { class: 'blocks' });
    this.toolbar = this.#buildToolbar();
    this.el = h('div', { class: 'editor' },
      h('header', { class: 'editor-bar' },
        h('div', { class: 'row' }, h('a', { class: 'back', href: '#/diario' }, '‹ Diario'), date, this.status),
        this.toolbar),
      title, this.list,
      h('div', { class: 'row add' },
        h('button', { type: 'button', onclick: () => this.#add('drawing') }, '+ Página manuscrita'),
        h('button', { type: 'button', onclick: () => this.#add('text') }, '+ Texto')),
      h('div', { class: 'row' }, tags,
        h('button', { type: 'button', class: 'danger', onclick: () => this.onDelete(this) }, 'Mover a papelera')));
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
    const swatch = (value) => { const s = h('span', { class: 'swatch' }); s.style.background = value; return s; };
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

  #syncTools() {
    this.toolbar.hidden = !this.pages.size;
    this.undoBtn.disabled = !this.done.length;
    this.redoBtn.disabled = !this.undone.length;
  }

  // Con persist=false el bloque inicial se guarda recién con el primer cambio real,
  // así abrir y salir no deja entradas vacías.
  #add(type, persist = true) {
    const now = new Date().toISOString();
    const block = {
      id: crypto.randomUUID(), entryId: this.entry.id, type, createdAt: now, updatedAt: now,
      position: (this.blocks.at(-1)?.position ?? -1) + 1,
    };
    if (type === 'text') block.text = '';
    else {
      const last = [...this.drawings.values()].at(-1);
      const drawing = {
        id: crypto.randomUUID(), formatVersion: FORMAT_VERSION, ...PAGE,
        paperStyle: last?.paperStyle ?? 'lines', strokes: [],
      };
      block.drawingAssetId = drawing.id;
      this.drawings.set(drawing.id, drawing);
      this.dirtyDrawings.add(drawing);
    }
    this.blocks.push(block);
    this.dirtyBlocks.add(block);
    const el = this.#mount(block);
    if (persist) {
      this.autosave.markDirty();
      el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    if (type === 'text') this.focusOnMount = el.querySelector('textarea');
    if (persist) this.focusOnMount?.focus({ preventScroll: true });
  }

  #mount(block) {
    const remove = h('button', { type: 'button', class: 'quiet', onclick: () => this.#remove(block, el) }, 'Quitar');
    let body, extra;
    if (block.type === 'text') {
      body = h('textarea', {
        rows: 3, value: block.text, placeholder: 'Escribe…', 'aria-label': 'Texto', lang: 'es',
        oninput: () => { block.text = body.value; grow(); this.#touchBlock(block); },
      });
      const grow = () => { body.style.height = 'auto'; body.style.height = `${body.scrollHeight}px`; };
      new ResizeObserver(() => {
        if (!body.isConnected) return;
        if (body.clientWidth !== body.lastWidth) { body.lastWidth = body.clientWidth; grow(); }
      }).observe(body);
    } else {
      const drawing = this.drawings.get(block.drawingAssetId);
      const page = new InkPage(drawing, {
        tools: this.tools,
        onChange: (op) => {
          this.done.push(op); this.undone = [];
          this.#inkChanged(block);
        },
      });
      this.pages.set(block.id, page);
      body = page.el;
      extra = h('select', {
        'aria-label': 'Fondo de papel',
        onchange: () => { drawing.paperStyle = extra.value; page.redraw(); this.#inkChanged(block); },
      }, Object.entries(PAPERS).map(([v, name]) => h('option', { value: v }, name)));
      extra.value = drawing.paperStyle;
    }
    const el = h('section', { class: `block ${block.type}` }, body, h('div', { class: 'row block-tools' }, extra, remove));
    this.list.append(el);
    this.#syncTools();
    return el;
  }

  #inkChanged(block) {
    this.dirtyDrawings.add(this.drawings.get(block.drawingAssetId));
    this.#touchBlock(block);
    this.#syncTools();
  }

  #remove(block, el) {
    const empty = block.type === 'text' ? !block.text.trim() : !this.drawings.get(block.drawingAssetId).strokes.length;
    if (!empty && !confirm('¿Quitar este bloque? Esta acción no se puede deshacer.')) return;
    const page = this.pages.get(block.id);
    if (page) {
      page.destroy();
      this.pages.delete(block.id);
      this.done = this.done.filter((o) => o.page !== page);
      this.undone = this.undone.filter((o) => o.page !== page);
      this.dirtyDrawings.delete(page.drawing);
      this.drawings.delete(page.drawing.id);
    }
    this.blocks.splice(this.blocks.indexOf(block), 1);
    this.dirtyBlocks.delete(block);
    this.removed.add(block);
    el.remove();
    this.#syncTools();
    this.autosave.markDirty();
  }

  #step(from, to, undo) {
    const op = from.pop();
    if (!op) return;
    op.page.apply(op, undo);
    to.push(op);
    const block = this.blocks.find((b) => this.pages.get(b.id) === op.page);
    this.#inkChanged(block);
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
