// Атрибуція, плашка згоди й теги реклами (01.12.2026; tools/track/README.md). Playwright, свій статичний сервер, зовнішні запити — abort/заглушки.
//   node tools/tests/track.mjs                    (код 1 при помилках)
//   SHOTS=<тека> node tools/tests/track.mjs       — ще й знімки плашки 402/1440 (track-*.png)
// Перевіряє: 1) з порожніми ID (tools/track/config.json) — жодного запиту до Google/Meta, навіть після «Прийняти»; немає dataLayer/fbq;
// 2) атрибуція: перший/останній дотик у localStorage + cookie cas_at, у payload заявки (/api/leads і n8n) — utm_*, gclid, landing_page, attribution;
// 3) «Лише необхідні» стирає постійні копії; 4) з тестовими ID (підміна блоку track:cfg) — до згоди нічого, після згоди gtag/fbq,
// події generate_lead / conversion / Lead, call_click (+ Clarity), begin_lead; «Налаштувати» — окремо аналітика й реклама; Україна з ID — плашка є.
import http from 'node:http';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(join(execSync('npm root -g').toString().trim(), 'playwright'))); }
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.avif': 'image/avif' };
function staticFile(path) {
  let f = join(ROOT, decodeURIComponent(path));
  if (existsSync(f) && statSync(f).isDirectory()) f = existsSync(join(f, 'index.html')) ? join(f, 'index.html') : f.replace(/\/$/, '') + '.html';
  if (!existsSync(f) && existsSync(f + '.html')) f = f + '.html';
  return existsSync(f) && !f.includes('/tools/') ? f : null;
}
let posts = [];
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname.startsWith('/api/')) {
    const ch = []; for await (const c of req) ch.push(c);
    if (req.method === 'POST') posts.push({ path: u.pathname, body: Buffer.concat(ch).toString() });
    res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"ok":true,"number":"LD-TEST"}');
  }
  const f = staticFile(u.pathname);
  if (!f) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f));
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const BASE = `http://127.0.0.1:${server.address().port}`;
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch(existsSync(CHROME) ? { executablePath: CHROME } : {});
const TAGS = /googletagmanager|google-analytics|analytics\.google|doubleclick|googleadservices|googlesyndication|facebook\.(net|com)|fbevents/;
const TEST_CFG = '/*track:cfg*/var TRK = {ga4: "G-TEST12345", ads: "AW-1234567890", lead: "LeadLabel01", call: "CallLabel01", px: "1234567890123456"};/*/track:cfg*/';
const SHOTS = process.env.SHOTS || '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let fails = 0;
const must = (c, m) => { if (!c) throw new Error(m); };

async function test(name, path, w, fn, { tz = 'Europe/Kyiv', ids = false } = {}) {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return;
  const touch = w < 600;
  const ctx = await browser.newContext({ viewport: { width: w, height: touch ? 874 : 900 }, deviceScaleFactor: SHOTS ? 2 : 1, isMobile: touch, hasTouch: touch, timezoneId: tz });
  const tags = [], n8n = [];
  ctx.on('request', q => { if (TAGS.test(q.url())) tags.push(q.url()); });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => {
    const u = r.request().url();
    if (/n8n\./.test(u)) { n8n.push(r.request().postData() || ''); return r.fulfill({ status: 200, body: '{}' }); }
    if (ids && TAGS.test(u)) return r.fulfill({ status: 200, contentType: 'text/javascript', body: '/* stub */' }); // gtag.js/fbevents — заглушка, черги лишаються
    return r.abort();
  });
  if (ids) await ctx.route(/\/assets\/site-chrome\.v1\.js/, async r => {
    const s = readFileSync(join(ROOT, 'assets/site-chrome.v1.js'), 'utf8').replace(/\/\*track:cfg\*\/.*?\/\*\/track:cfg\*\//, TEST_CFG);
    r.fulfill({ status: 200, contentType: 'text/javascript', body: s });
  });
  const p = await ctx.newPage(), errs = [];
  p.on('pageerror', e => errs.push('JS: ' + e.message));
  posts = [];
  try { await p.goto(BASE + path, { waitUntil: 'load' }); await p.waitForTimeout(300); await fn(p, { tags, n8n, ctx }); }
  catch (e) { errs.push(String(e.message || e).split('\n')[0]); }
  if (errs.length) fails++;
  console.log(`  ${errs.length ? '✗' : '✓'} ${name} (${path} @${w}, ${tz}${ids ? ', тестові ID' : ''})${errs.length ? '\n      ' + [...new Set(errs)].join('\n      ') : ''}`);
  await ctx.close();
}
const banner = p => p.waitForFunction(() => document.querySelector('.ck.on'), null, { timeout: 6000 });
const scrollAll = p => p.evaluate(async () => { for (let y = 0; y < 2400; y += 600) { scrollTo(0, y); await new Promise(r => setTimeout(r, 80)); } });
async function submit(p) { // вікно заявки → номер → «надіслати»; ендпоінти підмінені (сервер тесту / route n8n)
  await p.evaluate(() => { const a = document.querySelector('a[href$="#zayavka"]'); if (a) a.click(); else location.hash = 'zayavka'; });
  await p.waitForFunction(() => { const d = document.querySelector('dialog.fdl'); return !d || d.open; }, null, { timeout: 4000 });
  await p.waitForTimeout(1700); // антиспам сервера: ≥ 1,5 с від відкриття сторінки (тут не перевіряється, але як у житті)
  await p.fill('#oPhone', '0971234567'); await p.click('#oBtn');
  await p.waitForFunction(() => { const o = document.getElementById('oOk'); return o && o.offsetParent !== null; }, null, { timeout: 6000 });
}
const lead = () => { const x = posts.find(q => q.path === '/api/leads'); return x ? JSON.parse(x.body) : null; };

// 1) порожні ID — ні запитів, ні глобальних тегів (і після «Прийняти», і в Україні)
for (const [path, w, tz] of [['/', 402, 'Europe/Kyiv'], ['/remont-kvartyr-kyiv', 1440, 'Europe/Kyiv'], ['/en/', 402, 'Europe/Berlin'], ['/de/leistungen', 1440, 'Europe/Berlin']])
  await test('порожні ID: жодного запиту до Google/Meta', path, w, async (p, { tags }) => {
    await scrollAll(p); await p.waitForTimeout(800);
    if (tz !== 'Europe/Kyiv') { await banner(p).catch(() => {}); const b = p.locator('.ck-b button[data-v="1"]'); if (await b.isVisible().catch(() => false)) await b.click(); await p.waitForTimeout(800); }
    await p.evaluate(() => { const a = document.querySelector('a[href^="tel:"]'); if (a) a.addEventListener('click', e => e.preventDefault(), { once: true }), a.click(); });
    await p.waitForTimeout(500);
    must(tags.length === 0, 'запити: ' + tags.slice(0, 3).join(', '));
    const g = await p.evaluate(() => ({ dl: typeof window.dataLayer, fbq: typeof window.fbq, gtag: typeof window.gtag, any: window.casTrk && window.casTrk.any }));
    must(g.dl === 'undefined' && g.fbq === 'undefined' && g.gtag === 'undefined' && g.any === false, 'глобальні теги: ' + JSON.stringify(g));
  }, { tz });

// 1б) Україна, порожні ID — плашки немає (як було)
await test('Україна, порожні ID: плашка сама не зʼявляється', '/', 402, async p => {
  await scrollAll(p); await p.waitForTimeout(2500);
  must(!(await p.evaluate(() => !!document.querySelector('.ck.on'))), 'плашка в Україні без тегів');
});

// 2) атрибуція: перший дотик (utm + gclid), внутрішні переходи, заявка з payload
await test('атрибуція: utm/gclid → localStorage + cookie → payload заявки', '/remont-kvartyr-kyiv?utm_source=google&utm_medium=cpc&utm_campaign=remont-kyiv&utm_term=%D1%80%D0%B5%D0%BC%D0%BE%D0%BD%D1%82&utm_content=ad1&gclid=TeSt_GcLiD-123', 402, async (p, { n8n }) => {
  const st = await p.evaluate(() => ({ ls: JSON.parse(localStorage.getItem('cas_at') || 'null'), ck: /(?:^|; )cas_at=/.test(document.cookie) }));
  must(st.ls && st.ls.f.gclid === 'TeSt_GcLiD-123' && st.ls.f.utm_term === 'ремонт' && st.ls.f.lp === '/remont-kvartyr-kyiv' && st.ck, 'сховище: ' + JSON.stringify(st));
  await p.goto(BASE + '/contact', { waitUntil: 'load' }); // внутрішній перехід без міток — дотик той самий
  await submit(p);
  const b = lead(); must(b, 'заявка не дійшла до /api/leads');
  must(b.utm_source === 'google' && b.utm_medium === 'cpc' && b.utm_campaign === 'remont-kyiv' && b.utm_term === 'ремонт' && b.utm_content === 'ad1', 'utm у payload: ' + JSON.stringify(b).slice(0, 300));
  must(b.gclid === 'TeSt_GcLiD-123' && b.landing_page === '/remont-kvartyr-kyiv', 'gclid/landing_page: ' + JSON.stringify(b).slice(0, 300));
  must(b.attribution && b.attribution.first && b.attribution.first.gclid === 'TeSt_GcLiD-123' && b.attribution.last, 'attribution: ' + JSON.stringify(b.attribution));
  must(n8n.some(x => /TeSt_GcLiD-123/.test(x)), 'у n8n без gclid');
  must(JSON.stringify(b).length < 4000, 'payload завеликий: ' + JSON.stringify(b).length);
});

// 2б) новий дотик (fbclid) — змінюється лише останній; прямий захід не перезаписує
await test('атрибуція: перший дотик лишається, останній — новий клік; прямий захід не перезаписує', '/?utm_source=google&utm_medium=cpc&gclid=FIRST1', 1440, async p => {
  await p.goto(BASE + '/remont-kvartyr-kyiv?utm_source=facebook&utm_medium=paid&fbclid=FB_SECOND_2', { waitUntil: 'load' });
  await p.goto(BASE + '/about', { waitUntil: 'load' });
  const a = await p.evaluate(() => window.casAttr.get());
  must(a.f.gclid === 'FIRST1' && a.l.fbclid === 'FB_SECOND_2' && !a.l.gclid && a.l.lp === '/remont-kvartyr-kyiv', JSON.stringify(a));
  const pl = await p.evaluate(() => window.casAttr.payload());
  must(pl.fbclid === 'FB_SECOND_2' && pl.utm_source === 'facebook' && !pl.gclid, 'payload — останній дотик: ' + JSON.stringify(pl));
});

// 3) «Лише необхідні» — постійні копії стерто, у сесії й у заявці лишається
await test('«Лише необхідні»: cas_at зникає з localStorage і cookie, у заявці є', '/en/?utm_source=bing&msclkid=MS_1', 402, async p => {
  await scrollAll(p); await banner(p);
  await p.click('.ck-b button[data-v="0"]'); await p.waitForTimeout(300);
  const st = await p.evaluate(() => ({ ls: localStorage.getItem('cas_at'), ck: /(?:^|; )cas_at=/.test(document.cookie), ss: !!sessionStorage.getItem('cas_at'), ckv: localStorage.getItem('cas_ck') }));
  must(!st.ls && !st.ck && st.ss && /^0\|/.test(st.ckv), JSON.stringify(st));
  await p.goto(BASE + '/en/services', { waitUntil: 'load' });
  must(!(await p.evaluate(() => localStorage.getItem('cas_at') || /(?:^|; )cas_at=/.test(document.cookie))), 'після переходу знову записано');
  await submit(p);
  const b = lead(); must(b && b.msclkid === 'MS_1' && b.utm_source === 'bing', 'payload: ' + JSON.stringify(b || {}).slice(0, 200));
}, { tz: 'Europe/Berlin' });

// 4) тестові ID: до згоди — нічого; «Прийняти» — gtag (consent default denied → update granted) і fbq; події
await test('тестові ID: до згоди нічого, після «Прийняти» — gtag/fbq і події заявки', '/de/', 1440, async (p, { tags }) => {
  await scrollAll(p); await banner(p); await p.waitForTimeout(1500);
  must(tags.length === 0, 'запити до згоди: ' + tags.slice(0, 3).join(', '));
  const d0 = await p.evaluate(() => (window.dataLayer || []).map(a => [...a]));
  must(d0.length && d0[0][0] === 'consent' && d0[0][1] === 'default' && d0[0][2].ad_storage === 'denied' && d0[0][2].analytics_storage === 'denied' && d0[0][2].ad_user_data === 'denied' && d0[0][2].ad_personalization === 'denied', 'consent default: ' + JSON.stringify(d0[0]));
  must(!d0.some(a => a[0] === 'config' || a[0] === 'event'), 'config/event до згоди');
  await p.click('.ck-b button[data-v="1"]'); await p.waitForTimeout(800);
  must(tags.some(u => /googletagmanager\.com\/gtag\/js\?id=G-TEST12345/.test(u)) && tags.some(u => /connect\.facebook\.net\/.*fbevents/.test(u)), 'теги не завантажились: ' + tags.join(', '));
  const st = await p.evaluate(() => ({ ck: localStorage.getItem('cas_ck'), ad: localStorage.getItem('cas_ad') }));
  must(/^1\|/.test(st.ck) && /^1\|/.test(st.ad), JSON.stringify(st));
  await p.evaluate(() => { const a = document.querySelector('a[href^="tel:"]'); a.addEventListener('click', e => e.preventDefault(), { once: true }); a.click(); });
  await submit(p);
  const dl = await p.evaluate(() => (window.dataLayer || []).map(a => JSON.parse(JSON.stringify([...a]))));
  const ev = n => dl.find(a => a[0] === 'event' && a[1] === n);
  must(dl.some(a => a[0] === 'consent' && a[1] === 'update' && a[2].analytics_storage === 'granted' && a[2].ad_storage === 'granted'), 'consent update');
  must(dl.some(a => a[0] === 'config' && a[1] === 'G-TEST12345') && dl.some(a => a[0] === 'config' && a[1] === 'AW-1234567890'), 'config GA4/Ads');
  must(ev('generate_lead') && ev('begin_lead') && ev('call_click'), 'події GA4: ' + dl.filter(a => a[0] === 'event').map(a => a[1]).join(','));
  must(dl.some(a => a[0] === 'event' && a[1] === 'conversion' && a[2].send_to === 'AW-1234567890/LeadLabel01'), 'Ads conversion заявки');
  must(dl.some(a => a[0] === 'event' && a[1] === 'conversion' && a[2].send_to === 'AW-1234567890/CallLabel01'), 'Ads conversion дзвінка');
  const fq = await p.evaluate(() => (window.fbq && window.fbq.queue || []).map(a => [...a]));
  must(fq.some(a => a[0] === 'init' && a[1] === '1234567890123456') && fq.some(a => a[0] === 'track' && a[1] === 'PageView') && fq.some(a => a[0] === 'track' && a[1] === 'Lead') && fq.some(a => a[0] === 'track' && a[1] === 'Contact'), 'fbq: ' + JSON.stringify(fq));
  must(await p.evaluate(() => [...((window.clarity || {}).q || [])].some(a => a[0] === 'event' && a[1] === 'call_click')), 'Clarity без call_click');
}, { tz: 'Europe/Berlin', ids: true });

// 4б) «Налаштувати»: лише аналітика — GA4 так, реклама й Meta ні; перемикачі ≥ 44 px
await test('тестові ID: «Налаштувати» — аналітика без реклами', '/', 402, async (p, { tags }) => {
  await scrollAll(p); await banner(p);
  if (SHOTS) { await p.waitForTimeout(800); await p.screenshot({ path: join(SHOTS, 'track-402-uk-ids.png') }); }
  await p.click('.ck-c'); await p.waitForTimeout(250);
  const r = await p.evaluate(() => [...document.querySelectorAll('.ck-o .ck-r')].map(x => [Math.round(x.getBoundingClientRect().height), !!x.querySelector('input:disabled'), (x.querySelector('input').getAttribute('data-k') || '')]));
  must(r.length === 3 && r.every(x => x[0] >= 44) && r[0][1] && r[1][2] === 'an' && r[2][2] === 'ad', 'перемикачі: ' + JSON.stringify(r));
  must(await p.getAttribute('.ck-c', 'aria-expanded') === 'true', 'aria-expanded');
  if (SHOTS) await p.screenshot({ path: join(SHOTS, 'track-402-uk-settings.png') });
  await p.check('.ck-o input[data-k="an"]'); await p.uncheck('.ck-o input[data-k="ad"]');
  await p.click('.ck-sv'); await p.waitForTimeout(800);
  const st = await p.evaluate(() => ({ ck: localStorage.getItem('cas_ck'), ad: localStorage.getItem('cas_ad'), on: !!document.querySelector('.ck.on') }));
  must(/^1\|/.test(st.ck) && /^0\|/.test(st.ad) && !st.on, JSON.stringify(st));
  must(tags.some(u => /gtag\/js\?id=G-TEST12345/.test(u)) && !tags.some(u => /facebook/.test(u)), 'запити: ' + tags.join(', '));
  const dl = await p.evaluate(() => (window.dataLayer || []).map(a => JSON.parse(JSON.stringify([...a]))));
  must(dl.some(a => a[0] === 'config' && a[1] === 'G-TEST12345') && !dl.some(a => a[0] === 'config' && a[1] === 'AW-1234567890'), 'config: лише GA4');
  must(dl.some(a => a[0] === 'consent' && a[1] === 'update' && a[2].analytics_storage === 'granted' && a[2].ad_storage === 'denied'), 'consent: аналітика так, реклама ні');
}, { tz: 'Europe/Kyiv', ids: true });

// 4в) повторний захід із вибором — без плашки, теги одразу (після load)
await test('тестові ID: вибір збережено — плашки немає, gtag після load', '/en/', 402, async (p, { tags }) => {
  await scrollAll(p); await banner(p); await p.click('.ck-b button[data-v="1"]'); await p.waitForTimeout(400);
  const n0 = tags.length; await p.reload({ waitUntil: 'load' }); await p.waitForTimeout(3500);
  must(!(await p.evaluate(() => !!document.querySelector('.ck.on'))), 'плашка після вибору');
  must(tags.length > n0 && tags.slice(n0).some(u => /gtag\/js/.test(u)), 'після перезавантаження gtag не вантажиться');
}, { tz: 'Europe/Berlin', ids: true });

// 5) знімки плашки (без ID — як буде одразу після злиття) 402 і 1440
if (SHOTS) for (const [path, w, tz, nm] of [['/', 402, 'Europe/Berlin', 'track-402-uk.png'], ['/', 1440, 'Europe/Berlin', 'track-1440-uk.png'], ['/en/services', 1440, 'Europe/Berlin', 'track-1440-en.png']])
  await test('знімок плашки ' + nm, path, w, async p => {
    await scrollAll(p); await banner(p); await p.waitForTimeout(400);
    await p.screenshot({ path: join(SHOTS, nm) });
    await p.click('.ck-c'); await p.waitForTimeout(250);
    await p.screenshot({ path: join(SHOTS, nm.replace('.png', '-settings.png')) });
  }, { tz });
if (SHOTS) await test('знімок плашки з ID 1440', '/', 1440, async p => {
  await scrollAll(p); await banner(p); await p.waitForTimeout(400);
  await p.click('.ck-c'); await p.waitForTimeout(250);
  await p.screenshot({ path: join(SHOTS, 'track-1440-uk-ids-settings.png') });
}, { tz: 'Europe/Kyiv', ids: true });

await browser.close(); server.close();
console.log(fails ? `\n✗ ${fails} тест(ів) з помилками` : '\n✓ усі тести трекінгу пройшли');
process.exit(fails ? 1 : 0);
