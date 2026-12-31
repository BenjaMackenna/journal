// Pantallas Hoy, Diario y Reflexiones.
import { h } from './dom.js';
import { Autosave } from './autosave.js';
import { drawPage, PAGE } from './ink.js';
import { AREAS, FREE, FREE_LABEL, REVIEW_PROMPTS } from './templates.js';
import { addDays, civilDate, formatCivil, monthGrid, period, shiftMonth } from './dates.js';

const plain = (s) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const SHORT = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' };

const labels = (entry) => (entry.templateId === FREE ? [FREE_LABEL, ...entry.tags] : entry.tags);

export function entryCard(repo, { entry, blocks }, actions) {
  const text = blocks.map((b) => (b.text ?? b.alt ?? '').trim()).filter(Boolean).join(' ');
  const ink = blocks.filter((b) => b.type === 'drawing' && b.inked !== false);
  const photos = blocks.filter((b) => b.type === 'photo');
  const info = h('div', { class: 'card-text' },
    h('span', { class: 'meta' }, formatCivil(entry.localDate, SHORT)),
    h('strong', {}, entry.title || 'Sin título'),
    text && h('span', { class: 'excerpt' }, text.slice(0, 160)),
    h('span', { class: 'meta' }, [
      ink.length && plural(ink.length, 'página manuscrita', 'páginas manuscritas'),
      photos.length && plural(photos.length, 'foto', 'fotos'),
      entry.templateId === FREE && 'Texto libre',
      ...entry.tags.map((t) => `#${t}`)].filter(Boolean).join(' · ')));
  const link = h('a', { class: 'card-link', href: entry.deletedAt ? null : `#/entrada/${entry.id}` }, info);
  if (ink.length) {
    const canvas = h('canvas', { class: 'thumb', width: 150, height: 210, 'aria-hidden': 'true' });
    link.prepend(canvas);
    // La miniatura se dibuja solo cuando se acerca a la pantalla.
    const seen = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting) return;
      seen.disconnect();
      const all = await Promise.all(ink.slice(0, 6).map((b) => repo.get('drawings', b.drawingAssetId)));
      const drawing = all.find((d) => d?.strokes.length) ?? all[0];
      if (!drawing) return;
      const ctx = canvas.getContext('2d');
      ctx.scale(150 / PAGE.width, 150 / PAGE.width);
      drawPage(ctx, drawing);
    }, { rootMargin: '300px' });
    seen.observe(canvas);
  }
  return h('div', { class: 'card' }, link, actions);
}

const cards = (repo, list) => h('div', { class: 'cards' }, list.map((x) => entryCard(repo, x)));
const active = ({ entry }) => !entry.isArchived;

export function chips(label, options, selected, onSelect) {
  return h('div', { class: 'chips', role: 'group', 'aria-label': label }, options.map((o) => h('button', {
    type: 'button', 'aria-pressed': String(selected === o), onclick: () => onSelect(selected === o ? null : o),
  }, o)));
}

export async function showToday({ repo, prefs, templates }) {
  const today = civilDate(prefs.timezone);
  const all = (await repo.list()).filter(active);
  const todays = all.filter((x) => x.entry.localDate === today);
  const recent = all.filter((x) => x.entry.localDate !== today).slice(0, 3);
  const enabled = (await templates()).filter((t) => t.enabled && t.orderedPrompts.length);
  return h('div', { class: 'today' },
    h('h1', {}, formatCivil(today, { weekday: 'long', day: 'numeric', month: 'long' })),
    h('div', { class: 'row' },
      todays.length
        ? h('a', { class: 'primary', href: `#/entrada/${todays[0].entry.id}` }, 'Continuar escribiendo')
        : h('a', { class: 'primary', href: '#/nueva/drawing' }, 'Escribir hoy'),
      todays.length > 0 && h('a', { class: 'button', href: '#/nueva/drawing' }, 'Nueva entrada'),
      h('a', { class: 'button', href: '#/nueva/text' }, 'Usar teclado')),
    [h('h2', {}, 'Elige cómo escribir'), h('div', { class: 'row' },
      h('a', { class: 'button', href: `#/nueva/${FREE}` }, 'Texto libre'),
      enabled.map((t) => h('a', { class: 'button', href: `#/nueva/t:${t.id}` }, t.title || 'Sin nombre')))],
    todays.length > 0 && [h('h2', {}, 'Hoy'), cards(repo, todays)],
    recent.length > 0 && [h('h2', {}, 'Recientes'), cards(repo, recent)]);
}

const diary = { month: null, day: null, query: '', tag: null, archived: false };

export async function showDiary({ repo, prefs }) {
  const everything = await repo.list();
  const today = civilDate(prefs.timezone);
  diary.month ??= today.slice(0, 7);
  const calendar = h('div', { class: 'calendar' });
  const filters = h('div');
  const results = h('div');
  const shown = () => everything.filter(({ entry }) => entry.isArchived === diary.archived);
  const update = () => { drawCalendar(); drawFilters(); drawResults(); };

  const drawCalendar = () => {
    const dates = new Set(shown().map((x) => x.entry.localDate));
    const move = (n) => () => { diary.month = shiftMonth(diary.month, n); drawCalendar(); };
    calendar.replaceChildren(
      h('div', { class: 'row month' },
        h('button', { type: 'button', 'aria-label': 'Mes anterior', onclick: move(-1) }, '‹'),
        h('h2', {}, formatCivil(`${diary.month}-01`, { month: 'long', year: 'numeric' })),
        h('button', { type: 'button', 'aria-label': 'Mes siguiente', onclick: move(1) }, '›')),
      h('div', { class: 'grid' },
        ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d) => h('span', { class: 'weekday', 'aria-hidden': 'true' }, d)),
        monthGrid(diary.month).map((d) => (d ? h('button', {
          type: 'button', class: `day${dates.has(d) ? ' has' : ''}${d === today ? ' is-today' : ''}`,
          'aria-label': formatCivil(d) + (dates.has(d) ? ', con entradas' : ''), 'aria-pressed': String(diary.day === d),
          onclick: () => { diary.day = diary.day === d ? null : d; drawCalendar(); drawResults(); },
        }, String(Number(d.slice(8)))) : h('span')))));
  };

  const drawFilters = () => {
    const tags = [...new Set(shown().flatMap((x) => labels(x.entry)))].sort((a, b) => a.localeCompare(b, 'es'));
    if (!tags.includes(diary.tag)) diary.tag = null;
    const some = everything.some((x) => x.entry.isArchived);
    if (!some && diary.archived) { diary.archived = false; update(); return; }
    filters.replaceChildren(
      tags.length ? chips('Etiquetas', tags, diary.tag, (t) => { diary.tag = t; drawFilters(); drawResults(); }) : '',
      some ? h('button', { type: 'button', class: 'quiet', onclick: () => { diary.archived = !diary.archived; update(); } },
        diary.archived ? 'Volver al diario' : 'Ver archivadas') : '');
  };

  const drawResults = () => {
    const words = plain(diary.query).split(/\s+/).filter(Boolean);
    const found = shown().filter(({ entry, blocks }) => {
      if (diary.day && entry.localDate !== diary.day) return false;
      if (diary.tag && !labels(entry).includes(diary.tag)) return false;
      const hay = plain([entry.title, ...labels(entry), ...blocks.flatMap((b) => [b.text ?? '', b.alt ?? ''])].join(' '));
      return words.every((w) => hay.includes(w));
    });
    results.replaceChildren(
      diary.day ? h('div', { class: 'row' }, h('h2', {}, formatCivil(diary.day)),
        h('a', { class: 'button', href: `#/nueva/drawing/${diary.day}` }, 'Escribir en este día')) : '',
      found.length ? cards(repo, found)
        : h('p', { class: 'empty' }, everything.length ? 'No hay entradas que coincidan.' : 'Aquí aparecerán tus entradas.'));
  };

  const search = h('input', {
    type: 'search', value: diary.query, placeholder: 'Buscar en títulos, texto y etiquetas', 'aria-label': 'Buscar',
    oninput: () => { diary.query = search.value; drawResults(); },
  });
  update();
  return h('div', { class: 'diary' }, h('h1', {}, 'Diario'),
    h('div', { class: 'diary-cols' }, calendar, h('div', {}, search, filters, results)));
}

const reflect = { kind: 'week', date: null, area: null };

// Devuelve también el autoguardado, para guardar las notas antes de cambiar de pantalla.
export async function showReflections({ repo, prefs, route }) {
  reflect.date ??= civilDate(prefs.timezone);
  const { start, end } = period(reflect.kind, reflect.date);
  const all = (await repo.list()).filter((x) => active(x) && x.entry.localDate >= start && x.entry.localDate <= end);
  const id = `${reflect.kind}-${start}`;
  const review = await repo.get('reviews', id)
    ?? { id, kind: reflect.kind, periodStart: start, periodEnd: end, notes: '', linkedEntryIds: [], updatedAt: '' };

  const status = h('button', { class: 'status', type: 'button', 'aria-live': 'polite', onclick: () => autosave.flush() });
  const autosave = new Autosave(() => { review.updatedAt = new Date().toISOString(); return repo.put('reviews', review); }, {
    onState: (s) => { status.dataset.state = s; status.textContent = { saving: 'Guardando…', saved: 'Guardado', error: 'No se pudo guardar · Reintentar' }[s]; },
  });
  const notes = h('textarea', {
    class: 'notes', rows: 8, value: review.notes, placeholder: 'Escribe solo lo que quieras conservar…', 'aria-label': 'Notas de la revisión',
    oninput: () => { review.notes = notes.value; autosave.markDirty(); },
  });

  const list = h('div');
  const drawList = () => {
    const areas = AREAS.filter((a) => all.some((x) => x.entry.tags.includes(a)));
    const found = all.filter((x) => !reflect.area || x.entry.tags.includes(reflect.area));
    const isLinked = (x) => review.linkedEntryIds.includes(x.entry.id);
    found.sort((a, b) => isLinked(b) - isLinked(a));
    list.replaceChildren(
      areas.length ? chips('Áreas', areas, reflect.area, (a) => { reflect.area = a; drawList(); }) : '',
      found.length ? h('div', { class: 'cards' }, found.map((x) => {
        const linked = isLinked(x);
        return entryCard(repo, x, h('button', {
          type: 'button', 'aria-pressed': String(linked), class: 'link-entry',
          onclick: () => {
            review.linkedEntryIds = linked ? review.linkedEntryIds.filter((i) => i !== x.entry.id) : [...review.linkedEntryIds, x.entry.id];
            autosave.markDirty(); drawList();
          },
        }, linked ? '★ Destacada' : '☆ Destacar'));
      })) : h('p', { class: 'empty' }, 'No hay entradas en este período.'));
  };
  drawList();

  // Cambiar de período vuelve a dibujar la pantalla; route() guarda antes las notas.
  const show = (kind, date) => { Object.assign(reflect, { kind, date, area: null }); route(); };
  const step = (n) => () => show(reflect.kind, n < 0 ? addDays(start, -1) : addDays(end, 1));
  const DAY = { day: 'numeric', month: 'short' };
  const label = reflect.kind === 'month' ? formatCivil(start, { month: 'long', year: 'numeric' })
    : `${formatCivil(start, DAY)} – ${formatCivil(end, { ...DAY, year: 'numeric' })}`;
  const el = h('div', { class: 'reflections' }, h('h1', {}, 'Reflexiones'),
    h('div', { class: 'row' },
      [['week', 'Semana'], ['month', 'Mes']].map(([k, name]) => h('button', {
        type: 'button', 'aria-pressed': String(reflect.kind === k), onclick: () => show(k, reflect.date),
      }, name)),
      h('button', { type: 'button', 'aria-label': 'Período anterior', onclick: step(-1) }, '‹'),
      h('strong', { class: 'period' }, label),
      h('button', { type: 'button', 'aria-label': 'Período siguiente', onclick: step(1) }, '›')),
    h('p', { class: 'meta' }, plural(all.length, 'entrada', 'entradas')),
    h('div', { class: 'review' },
      h('section', {}, h('div', { class: 'row' }, h('h2', {}, 'Mirar atrás'), status),
        h('ul', { class: 'prompts' }, REVIEW_PROMPTS[reflect.kind].map((p) => h('li', {}, p))), notes),
      h('section', {}, h('h2', {}, 'Lo que escribiste'), list)));
  return { el, flush: () => autosave.flush(), destroy: () => clearTimeout(autosave.timer) };
}
