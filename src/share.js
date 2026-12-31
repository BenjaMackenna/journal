import { h } from './dom.js';

async function shareFile(file) {
  if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] });
  const url = URL.createObjectURL(file);
  h('a', { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// Compartir exige un toque inmediato, por eso preparar y guardar son dos pasos.
export function exportButton(label, saveLabel, make, { say, onSaved } = {}) {
  const slot = h('span', { class: 'row' });
  const button = h('button', { type: 'button', onclick: async () => {
    button.disabled = true;
    button.textContent = 'Preparando…';
    try {
      const file = await make();
      if (file) {
        slot.replaceChildren(h('button', { type: 'button', class: 'primary', onclick: async () => {
          try {
            await shareFile(file);
            await onSaved?.();
          } catch (e) {
            say(e.name === 'AbortError' ? 'No se guardó el archivo.' : 'No se pudo compartir el archivo.');
          }
        } }, saveLabel));
        say('Archivo listo. Toca el botón para guardarlo.');
      }
    } catch (e) {
      console.error('Exportación fallida', e?.name);
      say('No se pudo preparar el archivo.');
    }
    button.textContent = label;
    button.disabled = false;
  } }, label);
  return h('span', { class: 'row' }, button, slot);
}

// Evento diario con aviso. Hora "flotante": suena a esa hora local donde estés.
export function reminderIcs(time, startDate, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Journal//ES', 'BEGIN:VEVENT',
    `UID:${crypto.randomUUID()}`, `DTSTAMP:${stamp}`,
    `DTSTART:${startDate.replaceAll('-', '')}T${time.replace(':', '')}00`, 'DURATION:PT10M',
    'RRULE:FREQ=DAILY', 'SUMMARY:Un momento para escribir\\, si quieres', 'TRANSP:TRANSPARENT',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Journal', 'TRIGGER:PT0M', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}
