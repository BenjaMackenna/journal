import { h } from './dom.js';
import { JournalRepository } from './repository.js';
import { Editor, newEntry } from './editor.js';
import { drawPage, PAGE } from './ink.js';
import { createBackup, readBackup } from './backup.js';
import { DEFAULT_TZ, civilDate, formatCivil, monthGrid, shiftMonth } from './dates.js';

const repo = new JournalRepository();
const main = document.getElementById('main');
const nav = document.getElementById('nav');
const tools = { tool: 'pen', color: '#24323A', size: 3.5, finger: false };
let timezone = DEFAULT_TZ;
let editor = null;
let shownHash = null;
let routing = Promise.resolve();
const diary = { month: null, day: null, query: '' };

const plain = (s) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const go = (hash) => { location.hash = hash; };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function entryCard({ entry, blocks }, actions) {
  const text = blocks.filter((b) => b.text?.trim()).map((b) => b.text.trim()).join(' ');
  const ink = blocks.filter((b) => b.type === 'drawing');
  const body = [
    h('span', { class: 'meta' }, formatCivil(entry.localDate, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })),
    h('strong', {}, entry.title || 'Sin título'),
    text && h('span', { class: 'excerpt' }, text.slice(0, 160)),
    h('span', { class: 'meta' }, [ink.length && plural(ink.length, 'página manuscrita', 'páginas manuscritas'),
      ...entry.tags.map((t) => `#${t}`)].filter(Boolean).join(' · ')),
  ];
  const card = h(actions ? 'div' : 'a', { class: 'card', href: actions ? null : `#/entrada/${entry.id}` },
    h('div', { class: 'card-text' }, body, actions));
  if (ink.length) {
    const canvas = h('canvas', { class: 'thumb', width: 150, height: 210, 'aria-hidden': 'true' });
    card.prepend(canvas);
    // La miniatura se dibuja solo cuando se acerca a la pantalla.
    const seen = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting) return;
      seen.disconnect();
      const drawing = await repo.drawing(ink[0].drawingAssetId);
      const ctx = canvas.getContext('2d');
      ctx.scale(150 / PAGE.width, 150 / PAGE.width);
      if (drawing) drawPage(ctx, drawing);
    }, { rootMargin: '300px' });
    seen.observe(canvas);
  }
  return card;
}

async function showToday() {
  const today = civilDate(timezone);
  const all = await repo.list();
  const todays = all.filter((x) => x.entry.localDate === today);
  const recent = all.filter((x) => x.entry.localDate !== today).slice(0, 3);
  return h('div', { class: 'today' },
    h('h1', {}, formatCivil(today, { weekday: 'long', day: 'numeric', month: 'long' })),
    h('div', { class: 'row' },
      todays.length
        ? h('a', { class: 'primary', href: `#/entrada/${todays[0].entry.id}` }, 'Continuar escribiendo')
        : h('a', { class: 'primary', href: '#/nueva/drawing' }, 'Escribir hoy'),
      todays.length > 0 && h('a', { class: 'button', href: '#/nueva/drawing' }, 'Nueva entrada'),
      h('a', { class: 'button', href: '#/nueva/text' }, 'Usar teclado')),
    todays.length > 0 && [h('h2', {}, 'Hoy'), h('div', { class: 'cards' }, todays.map((x) => entryCard(x)))],
    recent.length > 0 && [h('h2', {}, 'Recientes'), h('div', { class: 'cards' }, recent.map((x) => entryCard(x)))]);
}

async function showDiary() {
  const all = await repo.list();
  const today = civilDate(timezone);
  diary.month ??= today.slice(0, 7);
  const dates = new Set(all.map((x) => x.entry.localDate));
  const calendar = h('div', { class: 'calendar' });
  const results = h('div');

  const drawCalendar = () => calendar.replaceChildren(
    h('div', { class: 'row month' },
      h('button', { type: 'button', 'aria-label': 'Mes anterior', onclick: () => { diary.month = shiftMonth(diary.month, -1); drawCalendar(); } }, '‹'),
      h('h2', {}, formatCivil(`${diary.month}-01`, { month: 'long', year: 'numeric' })),
      h('button', { type: 'button', 'aria-label': 'Mes siguiente', onclick: () => { diary.month = shiftMonth(diary.month, 1); drawCalendar(); } }, '›')),
    h('div', { class: 'grid' },
      ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d) => h('span', { class: 'weekday', 'aria-hidden': 'true' }, d)),
      monthGrid(diary.month).map((d) => (d ? h('button', {
        type: 'button', class: `day${dates.has(d) ? ' has' : ''}${d === today ? ' is-today' : ''}`,
        'aria-label': formatCivil(d) + (dates.has(d) ? ', con entradas' : ''), 'aria-pressed': String(diary.day === d),
        onclick: () => { diary.day = diary.day === d ? null : d; drawCalendar(); drawResults(); },
      }, String(Number(d.slice(8)))) : h('span')))));

  const drawResults = () => {
    const words = plain(diary.query).split(/\s+/).filter(Boolean);
    const found = all.filter(({ entry, blocks }) => {
      if (diary.day && entry.localDate !== diary.day) return false;
      const hay = plain([entry.title, ...entry.tags, ...blocks.map((b) => b.text ?? '')].join(' '));
      return words.every((w) => hay.includes(w));
    });
    results.replaceChildren(
      diary.day ? h('div', { class: 'row' }, h('h2', {}, formatCivil(diary.day)),
        h('a', { class: 'button', href: `#/nueva/drawing/${diary.day}` }, 'Escribir en este día')) : '',
      found.length ? h('div', { class: 'cards' }, found.map((x) => entryCard(x)))
        : h('p', { class: 'empty' }, all.length ? 'No hay entradas que coincidan.' : 'Aquí aparecerán tus entradas.'));
  };

  const search = h('input', {
    type: 'search', value: diary.query, placeholder: 'Buscar en títulos, texto y etiquetas', 'aria-label': 'Buscar',
    oninput: () => { diary.query = search.value; drawResults(); },
  });
  drawCalendar(); drawResults();
  return h('div', { class: 'diary' }, h('h1', {}, 'Diario'), h('div', { class: 'diary-cols' }, calendar, h('div', {}, search, results)));
}

async function showSettings() {
  const message = h('p', { role: 'status', class: 'notice' });
  const say = (t) => { message.textContent = t; };
  const persisted = await navigator.storage?.persisted?.() ?? false;
  const trash = await repo.list({ deleted: true });
  const last = await repo.getSetting('lastBackup');

  const zones = Intl.supportedValuesOf?.('timeZone') ?? [];
  const zone = h('select', {
    'aria-label': 'Zona horaria',
    onchange: async () => { timezone = zone.value; await repo.setSetting('timezone', timezone); say('Zona horaria actualizada.'); },
  }, [...new Set([DEFAULT_TZ, timezone, ...zones])].map((z) => h('option', { value: z }, z.replaceAll('_', ' '))));
  zone.value = timezone;

  // Compartir exige un toque inmediato, por eso preparar y guardar son dos pasos.
  const slot = h('div', { class: 'row' });
  const prepare = h('button', { type: 'button', onclick: async () => {
    prepare.disabled = true;
    try {
      const text = await createBackup(await repo.dump());
      const file = new File([text], `journal-respaldo-${civilDate(timezone)}.json`, { type: 'application/json' });
      slot.replaceChildren(h('button', { type: 'button', class: 'primary', onclick: () => saveFile(file) }, 'Guardar en Archivos'));
      say('Respaldo listo. Guárdalo en Archivos.');
    } catch { say('No se pudo preparar el respaldo.'); }
    prepare.disabled = false;
  } }, 'Preparar respaldo');

  const saveFile = async (file) => {
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
      else {
        const url = URL.createObjectURL(file);
        h('a', { href: url, download: file.name }).click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
      await repo.setSetting('lastBackup', new Date().toISOString());
      say('Comprueba en Archivos que el respaldo quedó guardado.');
    } catch (e) {
      say(e.name === 'AbortError' ? 'No se guardó el respaldo.' : 'No se pudo compartir el archivo.');
    }
  };

  const input = h('input', { type: 'file', accept: '.json,application/json', 'aria-label': 'Restaurar respaldo', onchange: async () => {
    const [file] = input.files;
    if (!file) return;
    try {
      const data = await readBackup(await file.text());
      const c = await repo.merge(data);
      await route();
      main.querySelector('.notice').textContent = `Restaurado: ${c.added} nuevas, ${c.updated} actualizadas, ${c.skipped} sin cambios.`;
    } catch (e) { say(e.message || 'No se pudo restaurar.'); }
    input.value = '';
  } });

  return h('div', { class: 'settings' }, h('h1', {}, 'Ajustes'), message,
    h('h2', {}, 'Respaldo'),
    h('p', {}, 'Tus entradas viven solo en este dispositivo. Si borras la app o los datos de Safari, se pierden. Respalda con frecuencia.'),
    h('p', { class: 'meta' }, last ? `Último respaldo: ${new Date(last).toLocaleString('es-CL', { timeZone: timezone })}` : 'Aún no has hecho un respaldo.'),
    h('div', { class: 'row' }, prepare, slot),
    h('p', {}, 'El archivo no está cifrado: cualquiera que lo abra puede leer tu diario.'),
    h('label', { class: 'field' }, 'Restaurar desde un respaldo', input),
    h('h2', {}, 'Almacenamiento'),
    h('p', {}, persisted ? 'Protegido: el sistema no debería borrar tus datos por falta de espacio.'
      : 'Sin protección: el sistema podría borrar tus datos por falta de espacio. Instala la app en la pantalla de inicio.'),
    h('h2', {}, 'Zona horaria'), h('p', {}, 'Define cuándo empieza un nuevo día. No cambia la fecha de entradas existentes.'), zone,
    h('h2', {}, 'Papelera'),
    trash.length ? h('div', { class: 'cards' }, trash.map((x) => entryCard(x, h('div', { class: 'row' },
      h('button', { type: 'button', onclick: async () => { await repo.setDeleted(x.entry.id, false); route(); } }, 'Recuperar'),
      h('button', { type: 'button', class: 'danger', onclick: async () => {
        if (!confirm('¿Eliminar esta entrada para siempre?')) return;
        await repo.purge(x.entry.id); route();
      } }, 'Eliminar para siempre'))))) : h('p', { class: 'empty' }, 'La papelera está vacía.'));
}

function openEditor(data, start) {
  // Sin await: pedir protección no debe demorar la escritura.
  navigator.storage?.persist?.().catch(() => {});
  editor = new Editor(repo, data, {
    tools, start,
    onTools: (t) => repo.setSetting('tools', { ...t }).catch(() => {}),
    onDelete: async (ed) => {
      if (!confirm('¿Mover esta entrada a la papelera?')) return;
      if (!await ed.flush()) return;
      if (await repo.load(ed.entry.id)) await repo.setDeleted(ed.entry.id, true);
      go('#/diario');
    },
  });
  return editor.el;
}

async function render(hash) {
  const [, view, a, b] = hash.split('/');
  if (view === 'nueva') return openEditor(newEntry(b ?? civilDate(timezone), timezone), a === 'text' ? 'text' : 'drawing');
  if (view === 'entrada') {
    const data = await repo.load(a);
    return data && !data.entry.deletedAt ? openEditor(data) : h('p', { class: 'empty' }, 'Esta entrada ya no está en el diario.');
  }
  if (view === 'diario') return showDiary();
  if (view === 'ajustes') return showSettings();
  return showToday();
}

async function navigate() {
  const hash = location.hash || '#/hoy';
  if (editor) {
    if (hash === shownHash) return;
    if (!await editor.flush() && !confirm('No se pudo guardar. ¿Salir y perder los últimos cambios?')) {
      history.replaceState(null, '', shownHash);
      return;
    }
    editor.destroy();
    editor = null;
  }
  let view;
  try { view = await render(hash); } catch {
    view = h('div', { class: 'empty' }, h('p', {}, 'No se pudo abrir el diario. Tus datos no se han modificado.'),
      h('button', { type: 'button', onclick: () => route() }, 'Reintentar'));
  }
  shownHash = hash;
  main.replaceChildren(view);
  document.body.classList.toggle('writing', Boolean(editor));
  for (const link of nav.querySelectorAll('a')) {
    if (hash.startsWith(link.getAttribute('href'))) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  window.scrollTo(0, 0);
  editor?.focusOnMount?.focus();
}

// Las navegaciones se procesan en orden, una a la vez.
function route() { routing = routing.then(navigate, navigate); return routing; }

window.addEventListener('hashchange', route);
document.addEventListener('visibilitychange', () => { if (document.hidden) editor?.flush(); else if (!editor && shownHash === '#/hoy') route(); });
window.addEventListener('pagehide', () => editor?.flush());
document.addEventListener('keydown', (e) => {
  if (!editor || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || e.target.matches('input, textarea')) return;
  e.preventDefault();
  if (e.shiftKey) editor.redo(); else editor.undo();
});

try {
  timezone = await repo.getSetting('timezone', DEFAULT_TZ);
  Object.assign(tools, await repo.getSetting('tools', {}));
} catch { /* navigate() muestra el error y permite reintentar */ }
route();
navigator.serviceWorker?.register('sw.js').catch(() => {});
