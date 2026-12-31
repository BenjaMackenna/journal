// Regenera los íconos PNG. Requiere Playwright (ver README).
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const b = await chromium.launch();
for (const s of [180, 192, 512]) {
  const p = await b.newPage({ viewport: { width: s, height: s } });
  await p.setContent(`<style>body{margin:0}</style><svg width="${s}" height="${s}" viewBox="0 0 100 100" style="display:block">
    <rect width="100" height="100" fill="#176F73"/><rect x="25" y="19" width="50" height="62" rx="4" fill="#FAF8F3"/>
    <path d="M34 36h32M34 66h20" stroke="#D6E0DF" stroke-width="2.5"/>
    <path d="M34 52c5-10 9-10 8-2s5 5 8-1 6-4 6 0 5 2 10-2" fill="none" stroke="#24323A" stroke-width="3.5" stroke-linecap="round"/></svg>`);
  await p.screenshot({ path: fileURLToPath(new URL(`../icons/icon-${s}.png`, import.meta.url)) });
}
await b.close();
