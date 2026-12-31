import { h } from './dom.js';
import { JournalRepository } from './repository.js';
import { Editor, newEntry } from './editor.js';
import { setInkTheme } from './ink.js';
import { createPdf } from './pdf.js';
import { FREE, mergeTemplates } from './templates.js';
import { DEFAULT_TZ, civilDate, isCivilDate } from './dates.js';
import { showToday, showDiary, showReflections } from './journal-views.js';
import { showSettings, showTemplate } from './settings-views.js';

const repo = new JournalRepository();
const main = document.getElementById('main');
const nav = document.getElementById('nav');
const tools = { tool: 'pen', color: '#24323A', size: 3.5, finger: false };
const prefs = { timezone: DEFAULT_TZ, theme: 'auto', font: 'serif', textSize: 'normal', paper: 'lines' };
const systemDark = matchMedia('(prefers-color-scheme: dark)');
// Pantalla abierta con cambios que guardar: { el, flush, destroy } o el editor.
let active = null;
let shownHash = null;
let routing = Promise.resolve();

const go = (hash) => { location.hash = hash; };
const templates = async () => mergeTemplates(await repo.all('templates'));

function applyPrefs() {
  const dark = prefs.theme === 'dark' || (prefs.theme === 'auto' && systemDark.matches);
  Object.assign(document.documentElement.dataset, { theme: dark ? 'dark' : 'light', font: prefs.font, size: prefs.textSize });
  document.querySelector('meta[name=theme-color]').content = dark ? '#161C1F' : '#FAF8F3';
  setInkTheme(dark);
  active?.repaint?.();
}

async function savePrefs(change) {
  await repo.setSetting('prefs', { ...prefs, ...change });
  Object.assign(prefs, change);
  applyPrefs();
}

const ctx = { repo, prefs, savePrefs, templates, go, main, route: () => route() };

function openEditor(data, start) {
  // Sin await: pedir protección no debe demorar la escritura.
  navigator.storage?.persist?.().catch(() => {});
  const leaveWith = (action) => async (ed) => {
    if (!await ed.flush()) return;
    if (await repo.load(ed.entry.id)) await action(ed.entry);
    go('#/diario');
  };
  return new Editor(repo, data, {
    tools, start, paper: prefs.paper,
    onTools: (t) => repo.setSetting('tools', { ...t }).catch(() => {}),
    onArchive: leaveWith((entry) => repo.setArchived(entry.id, !entry.isArchived)),
    onDelete: (ed) => confirm('¿Mover esta entrada a la papelera?') && leaveWith((entry) => repo.setDeleted(entry.id, true))(ed),
    exportPdf: async (ed) => {
      if (!await ed.flush()) throw new Error('Sin guardar');
      const blob = await createPdf([ed.entry.id], () => ed);
      return new File([blob], `journal-${ed.entry.localDate}.pdf`, { type: 'application/pdf' });
    },
    // Si iPadOS recarga la app, vuelve a esta entrada y no a una página en blanco.
    onFirstSave: (id) => {
      if (location.hash !== shownHash) return;
      shownHash = `#/entrada/${id}`;
      history.replaceState(null, '', shownHash);
    },
  });
}

async function openNew(kind, date) {
  const day = isCivilDate(date) ? date : civilDate(prefs.timezone);
  if (kind === FREE) return openEditor(newEntry(day, prefs.timezone, FREE), [{ type: 'drawing' }]);
  if (kind?.startsWith('t:')) {
    const t = (await templates()).find((x) => x.id === kind.slice(2));
    const prompts = t?.orderedPrompts.map((p) => p.trim()).filter(Boolean) ?? [];
    if (prompts.length) {
      return openEditor(newEntry(day, prefs.timezone, t.id), prompts.map((prompt) => ({ type: 'drawing', prompt })));
    }
  }
  return openEditor(newEntry(day, prefs.timezone), [{ type: kind === 'text' ? 'text' : 'drawing' }]);
}

// Devuelve un elemento, o un objeto con `el` si la pantalla tiene cambios que guardar.
async function render(hash) {
  const [, view, a, b] = hash.split('/');
  if (view === 'nueva') return openNew(a, b);
  if (view === 'entrada') {
    const data = await repo.load(a);
    return data && !data.entry.deletedAt ? openEditor(data) : h('p', { class: 'empty' }, 'Esta entrada ya no está en el diario.');
  }
  if (view === 'diario') return showDiary(ctx);
  if (view === 'reflexiones') return showReflections(ctx);
  if (view === 'ajustes') return showSettings(ctx);
  if (view === 'plantilla') return showTemplate(ctx, a);
  return showToday(ctx);
}

async function navigate() {
  const hash = location.hash || '#/hoy';
  if (active) {
    if (active instanceof Editor && hash === shownHash) return;
    if (!await active.flush() && !confirm('No se pudo guardar. ¿Salir y perder los últimos cambios?')) {
      history.replaceState(null, '', shownHash);
      return;
    }
    active.destroy();
    active = null;
  }
  let view;
  try { view = await render(hash); } catch (e) {
    console.error('No se pudo abrir la pantalla', e?.name);
    view = h('div', { class: 'empty' }, h('p', {}, 'No se pudo abrir el diario. Tus datos no se han modificado.'),
      h('button', { type: 'button', onclick: () => route() }, 'Reintentar'));
  }
  const sameView = shownHash === hash;
  shownHash = hash;
  if (!(view instanceof Element)) { active = view; view = view.el; }
  main.replaceChildren(view);
  document.body.classList.toggle('writing', active instanceof Editor);
  for (const link of nav.querySelectorAll('a')) {
    if (hash.startsWith(link.getAttribute('href'))) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (!sameView) window.scrollTo(0, 0);
  active?.focusOnMount?.focus();
}

// Las navegaciones se procesan en orden, una a la vez.
function route() { routing = routing.then(navigate, navigate); return routing; }

window.addEventListener('hashchange', route);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) active?.flush();
  else if (!active && shownHash === '#/hoy') route();
});
window.addEventListener('pagehide', () => active?.flush());
systemDark.addEventListener('change', () => { applyPrefs(); if (!active) route(); });
document.addEventListener('keydown', (e) => {
  if (!(active instanceof Editor) || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || e.target.matches('input, textarea')) return;
  e.preventDefault();
  if (e.shiftKey) active.redo(); else active.undo();
});

try {
  prefs.timezone = await repo.getSetting('timezone', DEFAULT_TZ); // clave de la primera versión
  Object.assign(prefs, await repo.getSetting('prefs', {}));
  Object.assign(tools, await repo.getSetting('tools', {}));
} catch { /* navigate() muestra el error y permite reintentar */ }
applyPrefs();
route();

if (navigator.serviceWorker) {
  // Al llegar una versión nueva se recarga, pero solo desde Hoy: nunca al escribir.
  const updating = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (updating && !active && location.hash === shownHash && shownHash === '#/hoy') location.reload();
  });
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
