// Contact sheets: a grid of frames with their timestamps, drawn by the
// browser, so a whole transition can be read in one image.
import fs from 'node:fs';
import path from 'node:path';

export async function contactSheet(browser, items, outFile, { cols = 6, width = 320 } = {}) {
  const page = await browser.newPage({ viewport: { width: cols * (width + 8) + 8, height: 400 } });
  const cells = items.map(({ file, label }) => {
    const b64 = fs.readFileSync(file).toString('base64');
    const mime = file.endsWith('.png') ? 'image/png' : 'image/jpeg';
    return `<figure><img src="data:${mime};base64,${b64}"><figcaption>${label}</figcaption></figure>`;
  }).join('');
  await page.setContent(`<style>body{margin:0;padding:8px;background:#111;color:#ddd;font:12px monospace;display:grid;grid-template-columns:repeat(${cols},${width}px);gap:8px}figure{margin:0}img{width:${width}px;display:block}figcaption{padding:2px 0}</style>${cells}`);
  await page.waitForLoadState('load');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  await page.screenshot({ path: outFile, fullPage: true });
  await page.close();
}
