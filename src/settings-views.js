// Ajustes y editor de plantillas.
import { h } from './dom.js';
import { Autosave } from './autosave.js';
import { createBackup, readBackup } from './backup.js';
import { createPdf } from './pdf.js';
import { exportButton, reminderIcs } from './share.js';
import { DEFAULT_TEMPLATES } from './templates.js';
import { PAPERS } from './editor.js';
import { entryCard } from './journal-views.js';
import { DEFAULT_TZ, civilDate, isCivilDate } from './dates.js';

export async function showSettings({ repo, prefs, savePrefs, templates, route, main }) {
  const message = h('p', { role: 'status', class: 'notice' });
  const say = (t) => { message.textContent = t; if (t) message.scrollIntoView({ block: 'nearest' }); };
  const persisted = await navigator.storage?.persisted?.() ?? false;
  const trash = await repo.list({ deleted: true });
  const last = await repo.getSetting('lastBackup');
  const today = civilDate(prefs.timezone);
  const attempt = (fn) => async () => { try { await fn(); } catch { say('No se pudo guardar el cambio.'); } };

  const choice = (label, key, options) => {
    const select = h('select', { onchange: attempt(() => savePrefs({ [key]: select.value })) },
      Object.entries(options).map(([v, name]) => h('option', { value: v }, name)));
    select.value = prefs[key];
    return h('label', { class: 'field' }, label, select);
  };
  const zones = [...new Set([DEFAULT_TZ, prefs.timezone, ...(Intl.supportedValuesOf?.('timeZone') ?? [])])];

  const input = h('input', { type: 'file', accept: '.zip,.json,application/zip,application/json', onchange: async () => {
    const [file] = input.files;
    if (!file) return;
    try {
      const c = await repo.merge(await readBackup(new Uint8Array(await file.arrayBuffer())));
      await route();
      main.querySelector('.notice').textContent = `Restaurado: ${c.added} nuevas, ${c.updated} actualizadas, ${c.skipped} sin cambios.`;
    } catch (e) { say(e.message || 'No se pudo restaurar.'); }
    input.value = '';
  } });

  const from = h('input', { type: 'date', value: `${today.slice(0, 7)}-01` });
  const to = h('input', { type: 'date', value: today });
  const makePdf = async () => {
    if (!isCivilDate(from.value) || !isCivilDate(to.value) || from.value > to.value) { say('Revisa las fechas.'); return null; }
    const list = (await repo.list()).filter(({ entry }) => entry.localDate >= from.value && entry.localDate <= to.value).reverse();
    if (!list.length) { say('No hay entradas entre esas fechas.'); return null; }
    const blob = await createPdf(list.map((x) => x.entry.id), (id) => repo.load(id));
    return new File([blob], `journal-${from.value}-a-${to.value}.pdf`, { type: 'application/pdf' });
  };

  const time = h('input', { type: 'time', value: '21:30' });

  const restore = (x) => h('button', { type: 'button', onclick: async () => { await repo.setDeleted(x.entry.id, false); route(); } }, 'Recuperar');
  const purge = (x) => h('button', { type: 'button', class: 'danger', onclick: async () => {
    if (!confirm('¿Eliminar esta entrada para siempre?')) return;
    await repo.purge(x.entry.id); route();
  } }, 'Eliminar para siempre');

  return h('div', { class: 'settings' }, h('h1', {}, 'Ajustes'), message,
    h('h2', {}, 'Respaldo'),
    h('p', {}, 'Tus entradas viven solo en este dispositivo. Si borras la app o los datos de Safari, se pierden. Respalda con frecuencia.'),
    h('p', { class: 'meta' }, last ? `Último respaldo: ${new Date(last).toLocaleString('es-CL', { timeZone: prefs.timezone })}` : 'Aún no has hecho un respaldo.'),
    exportButton('Preparar respaldo', 'Guardar en Archivos', async () => new File([await createBackup(await repo.dump())],
      `journal-respaldo-${today}.zip`, { type: 'application/zip' }), {
      say, onSaved: async () => { await repo.setSetting('lastBackup', new Date().toISOString()); say('Comprueba en Archivos que el respaldo quedó guardado.'); },
    }),
    h('p', {}, 'El archivo no está cifrado: cualquiera que lo abra puede leer tu diario.'),
    h('label', { class: 'field' }, 'Restaurar desde un respaldo', input),

    h('h2', {}, 'Exportar a PDF'),
    h('div', { class: 'row' }, h('label', { class: 'field' }, 'Desde', from), h('label', { class: 'field' }, 'Hasta', to)),
    h('div', { class: 'row spaced' }, exportButton('Preparar PDF', 'Guardar PDF', makePdf, { say })),

    h('h2', {}, 'Plantillas'),
    h('p', {}, 'Cambia, reordena o desactiva las preguntas. Las entradas que ya escribiste no cambian.'),
    h('div', { class: 'row' }, (await templates()).map((t) => h('a', { class: 'button', href: `#/plantilla/${t.id}` },
      `${t.title || 'Sin nombre'}${t.enabled ? '' : ' (desactivada)'}`)),
    h('a', { class: 'button', href: `#/plantilla/${crypto.randomUUID()}` }, '+ Nueva plantilla')),

    h('h2', {}, 'Apariencia'),
    h('div', { class: 'row' },
      choice('Tema', 'theme', { auto: 'Automático', light: 'Claro', dark: 'Oscuro' }),
      choice('Letra', 'font', { serif: 'Con serifa', sans: 'Sin serifa' }),
      choice('Tamaño del texto', 'textSize', { normal: 'Normal', large: 'Grande' }),
      choice('Papel inicial', 'paper', PAPERS)),

    h('h2', {}, 'Recordatorio opcional'),
    h('p', {}, 'Crea un evento diario para tu app Calendario. Para cambiarlo o apagarlo, edita o borra ese evento.'),
    h('div', { class: 'row' }, h('label', { class: 'field' }, 'Hora', time)),
    h('div', { class: 'row spaced' }, exportButton('Preparar recordatorio', 'Agregar a Calendario', async () => {
      if (!time.value) { say('Elige una hora.'); return null; }
      return new File([reminderIcs(time.value, today)], 'recordatorio-journal.ics', { type: 'text/calendar' });
    }, { say })),

    h('h2', {}, 'Zona horaria'), h('p', {}, 'Define cuándo empieza un nuevo día. No cambia la fecha de entradas existentes.'),
    choice('Zona', 'timezone', Object.fromEntries(zones.map((z) => [z, z.replaceAll('_', ' ')]))),

    h('h2', {}, 'Almacenamiento'),
    h('p', {}, persisted ? 'Protegido: el sistema no debería borrar tus datos por falta de espacio.'
      : 'Sin protección: el sistema podría borrar tus datos por falta de espacio. Instala la app en la pantalla de inicio.'),

    h('h2', {}, 'Papelera'),
    trash.length ? h('div', { class: 'cards' }, trash.map((x) => entryCard(repo, x, h('div', { class: 'row' }, restore(x), purge(x)))))
      : h('p', { class: 'empty' }, 'La papelera está vacía.'));
}

export async function showTemplate({ repo, templates, go }, id) {
  const original = DEFAULT_TEMPLATES.find((t) => t.id === id);
  const template = (await templates()).find((t) => t.id === id)
    ?? { id, title: '', orderedPrompts: [], enabled: true, updatedAt: '' };
  const status = h('button', { class: 'status', type: 'button', 'aria-live': 'polite', onclick: () => autosave.flush() });
  const autosave = new Autosave(() => { template.updatedAt = new Date().toISOString(); return repo.put('templates', template); }, {
    onState: (s) => { status.dataset.state = s; status.textContent = { saving: 'Guardando…', saved: 'Guardado', error: 'No se pudo guardar · Reintentar' }[s]; },
  });
  const title = h('input', { class: 'title', type: 'text', value: template.title, placeholder: 'Nombre de la plantilla', 'aria-label': 'Nombre',
    oninput: () => { template.title = title.value; autosave.markDirty(); } });
  const list = h('ol', { class: 'prompt-list' });
  const draw = () => {
    const p = template.orderedPrompts;
    const change = (fn) => () => { fn(); draw(); autosave.markDirty(); };
    list.replaceChildren(...p.map((text, i) => {
      const field = h('input', { type: 'text', value: text, 'aria-label': `Pregunta ${i + 1}`, oninput: () => { p[i] = field.value; autosave.markDirty(); } });
      return h('li', { class: 'row' }, field,
        h('button', { type: 'button', 'aria-label': 'Subir', disabled: i === 0, onclick: change(() => p.splice(i - 1, 0, ...p.splice(i, 1))) }, '↑'),
        h('button', { type: 'button', 'aria-label': 'Bajar', disabled: i === p.length - 1, onclick: change(() => p.splice(i + 1, 0, ...p.splice(i, 1))) }, '↓'),
        h('button', { type: 'button', 'aria-label': 'Quitar pregunta', onclick: change(() => p.splice(i, 1)) }, '✕'));
    }));
  };
  draw();
  const enabled = h('input', { type: 'checkbox', onchange: () => { template.enabled = enabled.checked; autosave.markDirty(); } });
  enabled.checked = template.enabled;
  const reset = async () => {
    if (!confirm(original ? '¿Volver a las preguntas originales?' : '¿Eliminar esta plantilla? Tus entradas no cambian.')) return;
    clearTimeout(autosave.timer);
    autosave.dirty = false;
    await autosave.running;
    await repo.delete('templates', id);
    go('#/ajustes');
  };
  const el = h('div', { class: 'template' },
    h('div', { class: 'row' }, h('a', { class: 'back', href: '#/ajustes' }, '‹ Ajustes'), status),
    title, list,
    h('button', { type: 'button', onclick: () => {
      template.orderedPrompts.push(''); draw(); list.lastChild.querySelector('input').focus();
    } }, '+ Pregunta'),
    h('label', { class: 'row check' }, enabled, 'Mostrar en Hoy'),
    h('button', { type: 'button', class: 'danger', onclick: reset }, original ? 'Restaurar original' : 'Eliminar plantilla'));
  return { el, flush: () => autosave.flush(), destroy: () => clearTimeout(autosave.timer) };
}
