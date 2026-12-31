// PDF A4 sin dependencias. Cada página se dibuja en un canvas, así acentos,
// emojis y tinta salen igual que en pantalla (el texto no queda seleccionable).
import { drawPrintPage, spillsDown, PAGE } from './ink.js';
import { formatCivil } from './dates.js';

const W = 1240, H = 1754, MARGIN = 80, SCALE = 1.5;
const BODY = W - MARGIN * 2;

export function wrap(text, width, measure) {
  const lines = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (let word of paragraph.split(' ')) {
      const joined = line ? `${line} ${word}` : word;
      if (measure(joined) <= width) { line = joined; continue; }
      if (line) lines.push(line);
      while (measure(word) > width) { // palabra más larga que la línea
        const chars = [...word];
        let n = 1;
        while (n < chars.length && measure(chars.slice(0, n + 1).join('')) <= width) n++;
        lines.push(chars.slice(0, n).join(''));
        word = chars.slice(n).join('');
      }
      line = word;
    }
    lines.push(line);
  }
  return lines;
}

export function assemblePdf(pages) {
  const parts = [], offsets = [];
  let size = 0;
  const add = (x) => { const b = typeof x === 'string' ? new TextEncoder().encode(x) : x; parts.push(b); size += b.length; };
  const object = (id, ...body) => { offsets[id] = size; add(`${id} 0 obj\n`); body.forEach(add); add('\nendobj\n'); };
  add('%PDF-1.4\n');
  object(1, '<</Type/Catalog/Pages 2 0 R>>');
  object(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`);
  const draw = 'q 595 0 0 842 0 0 cm /I Do Q';
  pages.forEach((jpeg, i) => {
    const id = 3 + i * 3;
    object(id, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</XObject<</I ${id + 1} 0 R>>>>/Contents ${id + 2} 0 R>>`);
    object(id + 1, `<</Type/XObject/Subtype/Image/Width ${W * SCALE}/Height ${H * SCALE}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpeg.length}>>\nstream\n`, jpeg, '\nendstream');
    object(id + 2, `<</Length ${draw.length}>>\nstream\n${draw}\nendstream`);
  });
  const xref = size;
  add(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (const o of offsets.slice(1)) add(`${String(o).padStart(10, '0')} 00000 n \n`);
  add(`trailer\n<</Size ${offsets.length}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}

export function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Imagen no compatible')); };
    img.src = url;
  });
}

// load(id) entrega cada entrada recién cuando se necesita, para no llenar la memoria.
export async function createPdf(ids, load) {
  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE; canvas.height = H * SCALE;
  const ctx = canvas.getContext('2d');
  const pages = [];
  let y = 0, open = false;

  const close = async () => {
    if (!open) return;
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.88));
    pages.push(new Uint8Array(await blob.arrayBuffer()));
    open = false;
  };
  const start = async () => {
    await close();
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    ctx.fillStyle = '#FFF'; ctx.fillRect(0, 0, W, H);
    y = MARGIN; open = true;
  };
  const text = async (value, { font, color = '#24323A', line, after = 0 }) => {
    ctx.font = font;
    for (const l of wrap(value, BODY, (s) => ctx.measureText(s).width)) {
      if (y + line > H - MARGIN) { await start(); }
      ctx.font = font; ctx.fillStyle = color; ctx.textBaseline = 'top';
      ctx.fillText(l, MARGIN, y);
      y += line;
    }
    y += after;
  };
  // Reduce un poco la imagen antes que dejar una página casi vacía; nunca la corta.
  const place = async (width, height, draw) => {
    let k = Math.min(BODY / width, (H - MARGIN * 2) / height);
    const room = H - MARGIN - y;
    if (height * k > room) {
      if (room >= height * k * 0.7) k = room / height; else await start();
    }
    ctx.save();
    ctx.translate(MARGIN, y); ctx.scale(k, k);
    draw();
    ctx.restore();
    y += height * k + 24;
  };

  for (const id of ids) {
    const data = await load(id);
    if (!data) continue;
    const { entry, blocks, drawings, photos } = data;
    await start();
    await text(formatCivil(entry.localDate), { font: '24px system-ui, sans-serif', color: '#586972', line: 34 });
    if (entry.title) await text(entry.title, { font: '44px Georgia, serif', line: 56 });
    if (entry.tags.length) await text(entry.tags.map((t) => `#${t}`).join('  '), { font: '22px system-ui, sans-serif', color: '#176F73', line: 32 });
    y += 16;
    for (const [i, b] of blocks.entries()) {
      const drawing = drawings.get(b.drawingAssetId), photo = photos.get(b.photoAssetId);
      const sheet = (block) => { const d = drawings.get(block?.drawingAssetId); return d?.continuous ? d : null; };
      const near = drawing?.continuous ? { prev: sheet(blocks[i - 1]), next: sheet(blocks[i + 1]) } : {};
      const continued = near.prev && spillsDown(near.prev);
      if (!b.text?.trim() && !drawing?.strokes.length && !photo && !continued) continue;
      if (b.prompt) {
        // La pregunta no debe quedar sola al pie de la página.
        if (y > H - MARGIN - 160) await start();
        await text(b.prompt, { font: '600 26px system-ui, sans-serif', color: '#176F73', line: 38, after: 4 });
      }
      if (b.type === 'text') await text(b.text.trimEnd(), { font: '27px Georgia, serif', line: 42, after: 24 });
      else if (drawing) {
        await place(PAGE.width, drawing.height, () => {
          ctx.beginPath(); ctx.rect(0, 0, PAGE.width, drawing.height); ctx.clip();
          drawPrintPage(ctx, drawing, near);
        });
      } else {
        const img = await loadImage(new Blob([photo.data], { type: 'image/jpeg' }));
        await place(photo.width, photo.height, () => ctx.drawImage(img, 0, 0, photo.width, photo.height));
      }
    }
  }
  await close();
  canvas.width = 0;
  return pages.length ? assemblePdf(pages) : null;
}
