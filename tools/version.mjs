// Deriva la versión del service worker del contenido de los archivos que guarda.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const VERSION_LINE = /const VERSION = '([^']*)';/;

export function versions() {
  const sw = readFileSync(new URL('sw.js', root), 'utf8');
  const files = [...sw.match(/FILES = \[([\s\S]*?)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const hash = createHash('sha256').update(sw.replace(VERSION_LINE, ''));
  for (const f of files) hash.update(f).update(readFileSync(new URL(f === './' ? 'index.html' : f, root)));
  return { sw, files, current: sw.match(VERSION_LINE)[1], expected: hash.digest('hex').slice(0, 12) };
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes('--write')) {
  const { sw, expected } = versions();
  writeFileSync(new URL('sw.js', root), sw.replace(VERSION_LINE, `const VERSION = '${expected}';`));
  console.log(expected);
}
