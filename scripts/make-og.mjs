// Generate the Open Graph share image (public/og.png, 1200×630) from an inline
// HTML template using the pre-installed Chromium (same resolver as screenshot.mjs).
// Run when the landing title/branding changes:  pnpm og
//
// The PNG is a committed static asset (served by nginx, referenced by og:image in
// app.vue). Regenerate + commit when you edit the template below. Issue #4.
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { resolveChromium } from './lib/chromium.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const OUT = join(ROOT, 'public', 'og.png')
const WIDTH = 1200
const HEIGHT = 630

// NB: the card text below is intentionally standalone — it is NOT derived from
// app/utils/landing.ts (the explicit line break and shorter subtitle are tuned
// for the 1200×630 card). Re-sync by hand when the landing title/branding changes.
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  * { margin: 0; box-sizing: border-box; }
  body { width: ${WIDTH}px; height: ${HEIGHT}px; }
  .card {
    height: 630px; padding: 68px 80px; position: relative; overflow: hidden;
    background: linear-gradient(120deg, #4939c8 0%, #235cc1 60%, #10787a);
    color: white; font-family: Arial, sans-serif;
  }
  .card::before, .card::after {
    position: absolute; content: ""; width: 710px; height: 710px;
    border-radius: 50%; border: 2px solid #ffffff32; top: -190px; right: -390px;
    box-shadow: 0 0 0 64px #ffffff09, 0 0 0 130px #ffffff08;
  }
  .card::after { top: 240px; right: -470px; }
  .brand { font-weight: bold; font-size: 42px; letter-spacing: -1px; }
  .brand span { color: #88ffec; }
  .title { margin-top: 88px; font-size: 78px; font-weight: 700; line-height: 1.08; letter-spacing: -2px; }
  .banks { display: flex; gap: 16px; margin-top: 66px; }
  .banks span { padding: 14px 25px; border-radius: 50px; font-size: 30px; background: #ffffff22; border: 1px solid #ffffff70; }
</style></head><body>
  <div class="card">
    <div class="brand"><span>shef.</span>bankimport</div>
    <div class="title">Банковские выписки<br>в CRM Битрикс24</div>
    <div class="banks"><span>Альфа-Банк</span><span>Приорбанк</span><span>Файлы 1С</span></div>
  </div>
</body></html>`

const browser = await chromium.launch({ executablePath: await resolveChromium() })
try {
  await mkdir(join(ROOT, 'public'), { recursive: true })
  const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 })
  await page.setContent(html, { waitUntil: 'networkidle' })
  await page.screenshot({ path: OUT, type: 'png', clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT } })
  console.log(`✓ ${OUT.replace(ROOT, '.')} (${WIDTH}×${HEIGHT})`)
} finally {
  await browser.close()
}
