// Playwright — екрани CRM v5 і кількох акаунтів працівника (29.11.2026; README адмінки — розділи 12б, 23):
//   • «Персонал» — колонка «Вхід» (якими акаунтами людина входила) і підказка про всі способи входу;
//   • вікно «Причина відмови» (cf-dlg lost-dlg): канбан (Alt+→ на «Скасовано»), список (вибір стадії), масові дії («Скасовано» і «Не цікаво»),
//     Esc / «Скасувати» нічого не змінюють, фокус — у вікні; денна й нічна тема; 402 і 1440;
//   • картка заявки: поля причини зʼявляються при «Скасовано», без причини не зберігається;
//   • /kabinet/team — причина при «Скасовано» (prompt) і «доступу працівника немає» для клієнта; 403 на /kabinet/admin для клієнта;
//   • xss — імʼя акаунта з <script> на сторінці «доступу немає», lost_note з розміткою в картці — лише текст.
// Без JS-помилок і CSP-порушень. API — справжні обробники через стенд harness.mjs (мок Telegram), статика — з репозиторію з CSP із _headers.
//   node tools/tests/ui5.mjs [--shots <тека>]   (PNG ui5-*.png)
import http from 'node:http';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import { join, extname } from 'node:path';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { ROOT, addClient, call, freshDB, login, makeEnv } from './harness.mjs';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(join(execSync('npm root -g').toString().trim(), 'playwright'))); }
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });

// ===== дані (усе вигадане) =====
const env = makeEnv(freshDB(), { OWNER_TG_ID: '111', TELEGRAM_BOT_USERNAME: 'cas_test_bot', ASSETS: { fetch: async req => new Response(readFileSync(join(ROOT, new URL(req.url).pathname.slice(1) + '.html')), { headers: { 'content-type': 'text/html' } }) } });
const DB = env.DB;
const OWNER = await addClient(env, { id: 111, name: 'Власник' });
const MGR = await addClient(env, { id: 222, name: 'Менеджер' });
const ck = { OWNER: await login(env, OWNER), MGR: await login(env, MGR) };
const api = async (who, m, p, body) => { const r = await call(env, m, p, { cookie: ck[who], body }); if (r.status >= 400) throw new Error(`${m} ${p} → ${r.status} ${r.text}`); return r.data; };
await api('OWNER', 'GET', '/api/me'); await api('MGR', 'GET', '/api/me');
// дизайнерка з двома акаунтами (Telegram і Google) — колонка «Вхід»
const des = await api('OWNER', 'POST', '/api/admin/staff', { name: 'Дизайнерка Тест', role: 'designer', tg: '4001', email: 'des@example.com' });
const DES_TG = await addClient(env, { provider: 'telegram', id: 4001, name: 'Дизайнерка TG' });
const DES_GO = await addClient(env, { provider: 'google', id: 'g-des', name: 'Дизайнерка Google', email: 'des@example.com' });
ck.DES = await login(env, DES_TG); await api('DES', 'GET', '/api/me');
ck.DES_GO = await login(env, DES_GO); await api('DES_GO', 'GET', '/api/me');
// клієнти без доступу працівника: звичайний і з «<script>» в імені (xss)
const CL = await addClient(env, { provider: 'google', id: 'g-cl', name: 'Клієнт Тест', email: 'client@example.com' });
const XS = await addClient(env, { provider: 'telegram', id: 80002, name: '<img src=x onerror=window.__x=1><script>window.__x=1</script>', username: 'x<b>u</b>' });
ck.CL = await login(env, CL); ck.XS = await login(env, XS);
const mk = async (name, status) => {
  const id = (await api('MGR', 'POST', '/api/admin/crm', { name, phone: '06700' + String(10000 + Math.floor(Math.random() * 89999)), service: 'Ремонт квартири' })).id;
  if (status) await DB.prepare('UPDATE orders SET status = ?, taken_at = datetime(\'now\') WHERE id = ?').bind(status, id).run();
  return id;
};
const L = {};
for (const w of [402, 1440]) for (const th of ['dark', 'light']) {
  const k = w + th;
  L[k] = { kb: await mk('Канбан ' + k, 'warranty'), list: await mk('Список ' + k, 'in_work'), b1: await mk('Масово А ' + k, 'in_work'), b2: await mk('Масово Б ' + k, 'in_work'),
    ni: await mk('Не цікаво ' + k, 'in_work'), card: await mk('Картка ' + k, 'in_work') };
}
const XL = await mk('Закрита xss', 'in_work');
await api('MGR', 'PATCH', '/api/admin/crm', { id: XL, status: 'cancelled', lost_reason: 'other', lost_note: '<img src=x onerror=window.__x=1>коментар' });
const TL = await mk('Заявка дизайнерки', 'in_work');
await api('MGR', 'PATCH', '/api/admin/crm', { id: TL, assignee_staff_id: des.id });
// реліз 2: видалення, «Дати доступ акаунту», скрепка
const DL = {}; for (const k of ['402light', '1440dark']) DL[k] = { card: await mk('Видалити картка ' + k, 'in_work'), b1: await mk('Видалити масово А ' + k, 'in_work'), b2: await mk('Видалити масово Б ' + k, 'in_work') };
const HS = await api('OWNER', 'POST', '/api/admin/staff', { name: 'Менеджер Підказка', role: 'manager', phone: '+380671117777' });
const HA = await addClient(env, { provider: 'telegram', id: 70077, name: 'Акаунт <b>xss</b> Підказка', phone: '067 111 77 77', username: 'hint_test' });
const CH = await (async () => {
  const r = await call(env, 'POST', '/api/chat/start', { body: { lang: 'uk', page: '/' }, headers: { ip: '10.77.0.1' } });
  await call(env, 'POST', '/api/chat/send', { body: { text: 'Надішліть фото прикладу' }, headers: { 'x-chat-sid': r.data.sid, 'x-chat-token': r.data.token, ip: '10.77.0.1' } });
  return (await DB.prepare('SELECT id FROM chat_sessions WHERE sid = ?').bind(r.data.sid).first()).id;
})();
const PNGB = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200)]);
const st = async id => (await DB.prepare('SELECT status, lost_reason, lost_note FROM orders WHERE id = ?').bind(id).first());

// ===== сервер (як ui.mjs) =====
const H = readFileSync(join(ROOT, '_headers'), 'utf8');
const cspOf = path => {
  const out = [];
  for (const [rule, ...lines] of H.split(/\n(?=\/)/).map(b => b.split('\n')).filter(b => b[0] && b[0].startsWith('/'))) {
    if (!new RegExp('^' + rule.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(path)) continue;
    if (lines.some(l => /^\s*! Content-Security-Policy/.test(l))) out.length = 0;
    for (const l of lines) { const m = l.match(/^\s*Content-Security-Policy:\s*(.+)$/); if (m) out.push(m[1]); }
  }
  return out;
};
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
function staticFile(path) {
  let f = join(ROOT, decodeURIComponent(path));
  if (existsSync(f) && statSync(f).isDirectory()) f = !existsSync(join(f, 'index.html')) && existsSync(f + '.html') ? f + '.html' : join(f, 'index.html');
  if (!existsSync(f) && existsSync(f + '.html')) f = f + '.html';
  return existsSync(f) && !f.includes('/tools/') ? f : null;
}
const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    const chunks = []; for await (const c of req) chunks.push(c);
    const cookie = req.headers.cookie || '';
    if (u.pathname.startsWith('/api/')) {
      const up = /upload$/.test(u.pathname); // файли — сирими байтами з їхніми заголовками
      const r = await call(env, req.method, u.pathname + u.search, { cookie, raw: chunks.length ? (up ? Buffer.concat(chunks) : Buffer.concat(chunks).toString()) : null,
        headers: { 'content-type': req.headers['content-type'] || 'application/json', ...(up ? { 'x-chat-id': req.headers['x-chat-id'] || '', 'x-file-name': req.headers['x-file-name'] || '' } : {}) } });
      const h = {}; r.headers.forEach((v, k) => { if (!/content-length|content-encoding/.test(k)) h[k] = v; });
      res.writeHead(r.status, h); return res.end(r.text);
    }
    let status = 200, body = null;
    if (u.pathname.startsWith('/kabinet')) { const r = await call(env, 'GET', u.pathname, { cookie }); if (r.status !== 200 || !r.headers.get('x-static')) { status = r.status; body = r.text; } }
    const f = body == null && staticFile(u.pathname);
    if (body == null && !f) { res.writeHead(404); return res.end('404'); }
    const headers = { 'content-type': f ? MIME[extname(f)] || 'application/octet-stream' : 'text/html; charset=utf-8' };
    if (!f || extname(f) === '.html') { const csp = cspOf(u.pathname); if (csp.length) headers['content-security-policy'] = csp.join(', '); }
    res.writeHead(status, headers); res.end(body != null ? body : readFileSync(f));
  } catch (e) { if (!res.headersSent) res.writeHead(500); res.end(String(e && e.stack || e)); }
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const BASE = `http://127.0.0.1:${server.address().port}`;

// ===== браузер =====
const browser = await chromium.launch();
let fails = 0, n = 0;
const cookieOf = s => { const [name] = s.split('='); return { name, value: s.slice(name.length + 1), url: BASE }; };
async function check(label, who, path, w, theme, fn) {
  const ctx = await browser.newContext({ viewport: { width: w, height: w < 600 ? 874 : 900 }, isMobile: w < 600, hasTouch: w < 600, locale: 'uk-UA', colorScheme: theme === 'light' ? 'light' : 'dark' });
  if (who) await ctx.addCookies([cookieOf(ck[who])]);
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());
  await ctx.addInitScript(([t, v]) => { try { localStorage.setItem('cas_adm_theme', t); if (v) localStorage.setItem('crmView', v); } catch (e) { /* noop */ } }, [theme, null]);
  const page = await ctx.newPage(), errs = [];
  page.on('pageerror', e => errs.push('JS: ' + e.message));
  page.on('console', m => { const t = m.text(); if (m.type() === 'error' && !/net::ERR_FAILED|ERR_BLOCKED|Failed to load resource/.test(t)) errs.push('console: ' + t); if (/Content Security Policy|Refused to/.test(t)) errs.push('CSP: ' + t); });
  try {
    const resp = await page.goto(BASE + path, { waitUntil: 'networkidle' });
    await fn(page, resp);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (over > 2) errs.push(`горизонтальна прокрутка ${over}px`);
    if (await page.evaluate(() => window.__x)) errs.push('XSS: виконано код з даних');
  } catch (e) { errs.push(String(e.message || e).split('\n')[0]); }
  n++; if (errs.length) fails++;
  console.log(`  ${errs.length ? '✗' : '✓'} ${label} @${w} ${theme}${errs.length ? '\n      ' + [...new Set(errs)].slice(0, 6).join('\n      ') : ''}`);
  await ctx.close();
}
const shot = async (p, name) => { if (shots) await p.screenshot({ path: join(shots, `ui5-${name}.png`) }); };
const see = async (p, sel, re) => { await p.waitForSelector(sel, { timeout: 8000 }); if (re) { const t = await p.textContent(sel); if (!re.test(t)) throw new Error(`${sel}: немає ${re} (є «${String(t).replace(/\s+/g, ' ').slice(0, 120)}»)`); } };
const eqv = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: очікували ${JSON.stringify(b)}, є ${JSON.stringify(a)}`); };
// вікно причини: перевірки вигляду / фокусу, потім вибір причини
async function lostDlg(p, name) {
  await p.waitForSelector('dialog.lost-dlg[open]', { timeout: 6000 });
  const f = await p.evaluate(() => !!document.activeElement && !!document.activeElement.closest('dialog.lost-dlg'));
  if (!f) throw new Error('фокус не у вікні причини');
  const box = await p.$eval('dialog.lost-dlg', d => { const r = d.getBoundingClientRect(); return { w: r.width, l: r.left, r: innerWidth - r.right }; });
  if (box.l < 0 || box.r < 0) throw new Error('вікно виходить за екран');
  const bg = await p.$eval('dialog.lost-dlg', d => getComputedStyle(d).backgroundColor);
  if (/rgba\(.*,\s*0(\.\d+)?\)|transparent/.test(bg)) throw new Error('прозоре тло вікна: ' + bg);
  const top = await p.$eval('dialog.lost-dlg', d => { const out = []; for (const el of d.querySelectorAll('button, .pill, input[name=n]')) { const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (!hit || !d.contains(hit)) out.push((el.textContent || el.name || '').trim().slice(0, 20) + ' ← ' + (hit ? hit.tagName + '.' + hit.className : 'null')); } return { modal: d.matches(':modal'), out }; });
  if (!top.modal || top.out.length) throw new Error('вікно перекрито: ' + JSON.stringify(top));
  const small = await p.$$eval('dialog.lost-dlg .pill, dialog.lost-dlg .btn', els => els.filter(e => e.getBoundingClientRect().height < 43.5).length);
  if (small) throw new Error('кнопки/причини менші за 44 px: ' + small);
  await shot(p, name);
}

console.log('CRM v5 і кілька акаунтів (Playwright)');
for (const w of [402, 1440]) for (const th of ['dark', 'light']) {
  const k = w + th, I = L[k];
  await check('персонал: колонка «Вхід»', 'OWNER', '/kabinet/admin#team', w, th, async p => {
    await see(p, '#admView', /Дизайнерка Тест/);
    await see(p, '#admView', /Telegram: Дизайнерка TG/); await see(p, '#admView', /Google: Дизайнерка Google/);
    await see(p, '#admView', /Впишіть усі способи входу/);
    await shot(p, `staff-${k}`);
  });
  await check('канбан: Alt+→ на «Скасовано» → вікно причини; Esc — без змін; причина → закрито', 'MGR', '/kabinet/admin#crm', w, th, async p => {
    await p.evaluate(() => { try { localStorage.setItem('crmView', 'kanban'); } catch (e) { /* noop */ } });
    await p.reload({ waitUntil: 'networkidle' }); // без очікування: вікно причини саме чекає кінця переходу списку (View Transitions)
    const card = p.locator(`.kn-card[data-id="${I.kb}"]`);
    await card.waitFor({ timeout: 8000 }); await card.focus(); await p.keyboard.press('Alt+ArrowRight');
    await lostDlg(p, `kanban-${k}`);
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    if (await p.$('dialog.lost-dlg')) throw new Error('Esc не закрив вікно');
    eqv((await st(I.kb)).status, 'warranty', 'Esc — стадія та сама');
    await card.focus(); await p.keyboard.press('Alt+ArrowRight');
    await p.waitForSelector('dialog.lost-dlg[open]');
    await p.click('dialog.lost-dlg button[value=ok]');
    await see(p, 'dialog.lost-dlg [data-e]', /Оберіть причину/);
    await p.check('dialog.lost-dlg input[value=other]'); await p.click('dialog.lost-dlg button[value=ok]');
    await see(p, 'dialog.lost-dlg [data-e]', /напишіть/);
    await p.fill('dialog.lost-dlg input[name=n]', 'замовник переїхав'); await p.click('dialog.lost-dlg button[value=ok]');
    await p.waitForTimeout(800);
    eqv(await st(I.kb), { status: 'cancelled', lost_reason: 'other', lost_note: 'замовник переїхав' }, 'канбан');
  });
  await check('список: вибір «Скасовано» → вікно; «Скасувати» — вибір повертається; причина → закрито', 'MGR', '/kabinet/admin#crm', w, th, async p => {
    await p.evaluate(() => { try { localStorage.setItem('crmView', 'table'); } catch (e) { /* noop */ } });
    await p.reload({ waitUntil: 'networkidle' }); // без очікування: вікно причини саме чекає кінця переходу списку (View Transitions)
    const sel = w < 600 ? `.kn-card[data-id="${I.list}"] [data-st]` : `tr[data-id="${I.list}"] [data-st]`;
    await p.waitForSelector(sel, { timeout: 8000 });
    await p.selectOption(sel, 'cancelled');
    await lostDlg(p, `list-${k}`);
    await p.click('dialog.lost-dlg button[value=cancel]'); await p.waitForTimeout(400);
    eqv((await st(I.list)).status, 'in_work', '«Скасувати» — без змін');
    eqv(await p.inputValue(sel), 'in_work', 'вибір у списку повернувся');
    await p.selectOption(sel, 'cancelled'); await p.waitForSelector('dialog.lost-dlg[open]');
    await p.check('dialog.lost-dlg input[value=expensive]'); await p.click('dialog.lost-dlg button[value=ok]'); await p.waitForTimeout(800);
    eqv((await st(I.list)).lost_reason, 'expensive', 'список');
  });
  await check('масові дії: «Скасовано» з однією причиною на всі; «Не цікаво» — через те саме вікно', 'MGR', '/kabinet/admin#crm', w, th, async p => {
    await p.evaluate(() => { try { localStorage.setItem('crmView', 'kanban'); } catch (e) { /* noop */ } });
    await p.reload({ waitUntil: 'networkidle' }); // без очікування: вікно причини саме чекає кінця переходу списку (View Transitions)
    await p.click('[data-pick]');
    for (const id of [I.b1, I.b2]) await p.click(`[data-sel="${id}"]`);
    await p.selectOption('[data-bs]', 'cancelled');
    await lostDlg(p, `bulk-${k}`);
    await p.check('dialog.lost-dlg input[value=no_contact]');
    p.once('dialog', d => d.accept());
    await p.click('dialog.lost-dlg button[value=ok]'); await p.waitForTimeout(900);
    eqv([(await st(I.b1)).lost_reason, (await st(I.b2)).lost_reason], ['no_contact', 'no_contact'], 'масово');
    const pick = await p.$('[data-pick][aria-pressed=false]'); if (pick) await pick.click();
    await p.click(`[data-sel="${I.ni}"]`);
    await p.click('[data-bni]');
    await p.waitForSelector('dialog.lost-dlg[open]');
    await p.check('dialog.lost-dlg input[value=not_profile]'); await p.click('dialog.lost-dlg button[value=ok]'); await p.waitForTimeout(900);
    const o = await st(I.ni);
    eqv([o.status, o.lost_reason], ['cancelled', 'not_profile'], '«Не цікаво»');
  });
  await check('картка: поля причини лише при «Скасовано», без причини — не зберігається', 'MGR', '/kabinet/admin#crm', w, th, async p => {
    await p.evaluate(() => { try { localStorage.setItem('crmView', 'kanban'); } catch (e) { /* noop */ } });
    await p.reload({ waitUntil: 'networkidle' }); // без очікування: вікно причини саме чекає кінця переходу списку (View Transitions)
    await p.locator(`.kn-card[data-id="${I.card}"] b`).first().click();
    await p.waitForSelector('dialog[open] [name=status]');
    if (await p.isVisible('dialog[open] [name=lost_reason]')) throw new Error('поле причини видно до «Скасовано»');
    await p.selectOption('dialog[open] [name=status]', 'cancelled');
    if (!await p.isVisible('dialog[open] [name=lost_reason]')) throw new Error('немає поля причини');
    await p.click('dialog[open] button[value=save]');
    await see(p, 'dialog[open] [data-e]', /причину відмови/);
    await p.selectOption('dialog[open] [name=lost_reason]', 'postponed');
    await shot(p, `card-${k}`);
    await p.click('dialog[open] button[value=save]'); await p.waitForTimeout(900);
    eqv([(await st(I.card)).status, (await st(I.card)).lost_reason], ['cancelled', 'postponed'], 'картка');
  });
}
await check('xss: lost_note з розміткою в картці — лише текст', 'MGR', '/kabinet/admin#crm', 1440, 'dark', async p => {
  await p.evaluate(() => { try { localStorage.setItem('crmView', 'table'); } catch (e) { /* noop */ } });
  await p.reload({ waitUntil: 'networkidle' });
  await p.locator(`tr[data-id="${XL}"] td`).nth(1).click();
  await see(p, 'dialog[open]', /Причина відмови: Інше — <img src=x onerror=window.__x=1>коментар/);
  if (await p.$('dialog[open] img[src=x]')) throw new Error('lost_note став розміткою');
});
for (const w of [402, 1440]) {
  await check('кабінет працівника: «Скасовано» — причина цифрою; скасували запит — без змін', 'DES_GO', '/kabinet/team#leads', w, 'light', async p => {
    const sel = `[data-st="${TL}"]`;
    await p.waitForSelector(sel, { timeout: 8000 });
    if (w === 402) {
      p.once('dialog', d => d.dismiss()); await p.selectOption(sel, 'cancelled'); await p.waitForTimeout(400);
      eqv((await st(TL)).status, 'in_work', 'скасували — без змін');
      await shot(p, 'team-leads-402');
    } else {
      p.once('dialog', d => d.accept('3')); await p.selectOption(sel, 'cancelled'); await p.waitForTimeout(800);
      eqv([(await st(TL)).status, (await st(TL)).lost_reason], ['cancelled', 'postponed'], 'причина «Відклали»');
    }
  });
  await check('клієнт на /kabinet/team: «доступу працівника немає», спосіб входу, дві кнопки', 'CL', '/kabinet/team', w, 'light', async p => {
    await see(p, '.nost', /Кабінет — для працівників студії[\s\S]*Ви увійшли як Google \(client@example\.com\)\. Для цього акаунта доступу працівника немає/);
    if (!await p.$('.nost a[href="/kabinet"]') || !await p.$('.nost button')) throw new Error('немає кнопок');
    await shot(p, `team-nostaff-${w}`);
  });
  await check('клієнт на /kabinet/admin: 403 і «Ви увійшли як …»; «Увійти іншим способом» — вихід', 'CL', '/kabinet/admin', w, 'dark', async (p, resp) => {
    eqv(resp.status(), 403, 'статус');
    await see(p, '#nost .nost', /Панель CRM — для власника й менеджерів студії[\s\S]*Ви увійшли як Google \(client@example\.com\)/);
    if (/Дизайнерка|Менеджер/.test(await p.textContent('body'))) throw new Error('видно імена працівників');
    await shot(p, `admin-403-${w}`);
    await p.click('#nost .nost button'); await p.waitForTimeout(1200);
    await see(p, 'body', /Увійдіть|Вхід|увійти/i);
  });
}
await check('xss: імʼя й username акаунта з розміткою на сторінці «доступу немає» — лише текст', 'XS', '/kabinet/admin', 1440, 'dark', async p => {
  await see(p, '#nost .nost', /Ви увійшли як Telegram \(@x<b>u<\/b>\)/);
  if (await p.$('#nost img, #nost script, #nost b')) throw new Error('дані акаунта стали розміткою');
});
await check('працівник іншої ролі на /kabinet/admin: «для іншої ролі» + робочий кабінет', 'DES', '/kabinet/admin', 1440, 'dark', async p => {
  await see(p, '#nost .nost', /для іншої ролі[\s\S]*Дизайнер/);
  if (!await p.$('#nost .nost a[href="/kabinet/team"]')) throw new Error('немає посилання на кабінет працівника');
});

// ===== реліз 2 =====
for (const [w, th] of [[402, 'light'], [1440, 'dark']]) {
  const k = w + th, I = DL[k];
  await check('видалення з картки: причини, «Зберегти в Контакти» лише для підрядника, плашка «Скасувати» відновлює', 'MGR', '/kabinet/admin#crm', w, th, async p => {
    await p.evaluate(() => { try { localStorage.setItem('crmView', 'kanban'); } catch (e) { /* noop */ } });
    await p.reload({ waitUntil: 'networkidle' });
    await p.locator(`.kn-card[data-id="${I.card}"] b`).first().click();
    await p.waitForSelector('dialog[open] [data-del]'); await p.click('dialog[open] [data-del]');
    await p.waitForSelector('dialog.del-dlg[open]');
    if (await p.isVisible('dialog.del-dlg [data-sc]')) throw new Error('«Зберегти в Контакти» видно без причини «Підрядник»');
    await p.check('dialog.del-dlg input[value=contractor]');
    if (!await p.isVisible('dialog.del-dlg [data-sc]')) throw new Error('немає «Зберегти в Контакти» для підрядника');
    const small = await p.$$eval('dialog.del-dlg .pill, dialog.del-dlg .btn, dialog.del-dlg .chk', els => els.filter(e => e.getBoundingClientRect().height < 43.5).length);
    if (small) throw new Error('менші за 44 px: ' + small);
    await p.check('dialog.del-dlg input[value=test]');
    await shot(p, `delete-dlg-${k}`);
    await p.click('dialog.del-dlg button[value=ok]'); await p.waitForSelector('.adm-toast.undo [data-undo]');
    const o = await DB.prepare('SELECT deleted_reason FROM orders WHERE id = ?').bind(I.card).first();
    eqv(o.deleted_reason, 'test', 'видалено');
    if (await p.$(`.kn-card[data-id="${I.card}"]`)) throw new Error('картка лишилась на канбані');
    const ub = await p.$eval('.adm-toast.undo [data-undo]', e => e.getBoundingClientRect().height);
    if (ub < 43.5) throw new Error('«Скасувати» < 44 px');
    await shot(p, `delete-undo-${k}`);
    await p.click('.adm-toast.undo [data-undo]'); await p.waitForTimeout(900);
    eqv((await DB.prepare('SELECT deleted_at FROM orders WHERE id = ?').bind(I.card).first()).deleted_at, null, 'відновлено');
  });
  await check('масове видалення й «Кошик» з «Відновити»; на тачі — без підказки клавіатури', 'MGR', '/kabinet/admin#crm', w, th, async p => {
    await p.evaluate(() => { try { localStorage.setItem('crmView', 'kanban'); } catch (e) { /* noop */ } });
    await p.reload({ waitUntil: 'networkidle' });
    const kbd = await p.$('.kn-help.kn-kbd'), vis = kbd ? await kbd.isVisible() : false;
    if (w < 600 && vis) throw new Error('підказка клавіатури видна на тачі');
    if (w > 600 && !vis) throw new Error('підказки клавіатури немає на ПК');
    await p.click('[data-pick]');
    for (const id of [I.b1, I.b2]) await p.click(`[data-sel="${id}"]`);
    await p.click('[data-bdel]');
    await p.waitForSelector('dialog.del-dlg[open]');
    await p.check('dialog.del-dlg input[value=duplicate]'); await p.click('dialog.del-dlg button[value=ok]'); await p.waitForTimeout(900);
    eqv([(await st(I.b1)) && (await DB.prepare('SELECT deleted_reason FROM orders WHERE id = ?').bind(I.b1).first()).deleted_reason], ['duplicate'], 'масово');
    await p.click('[data-trash]'); await p.waitForSelector(`.tr-card[data-id="${I.b1}"]`);
    await see(p, `.tr-card[data-id="${I.b1}"]`, /Причина: Дубль[\s\S]*Видалив\(ла\): Менеджер/);
    await shot(p, `trash-${k}`);
    await p.click(`[data-restore="${I.b1}"]`); await p.waitForTimeout(900);
    eqv((await DB.prepare('SELECT deleted_at FROM orders WHERE id = ?').bind(I.b1).first()).deleted_at, null, 'відновлено з кошика');
  });
}
await check('«Персонал»: підказка «входила іншим способом» → «Дати доступ»; пошук акаунтів — імʼя лише текстом', 'OWNER', '/kabinet/admin#team', 1440, 'dark', async p => {
  await see(p, `tr[data-id="${HS.id}"] .st-hint`, /Схоже, ця людина входила іншим способом: Акаунт <b>xss<\/b> Підказка · Telegram/);
  if (await p.$(`tr[data-id="${HS.id}"] .st-hint b b`)) throw new Error('імʼя акаунта стало розміткою');
  await shot(p, 'staff-hint-1440');
  await p.locator(`tr[data-id="${HS.id}"] [data-edit]`).click();
  await p.fill('tr.st-edit [data-accq]', 'hint_test'); await p.click('tr.st-edit [data-accs]');
  await see(p, 'tr.st-edit [data-accr]', /Акаунт <b>xss<\/b> Підказка · Telegram \(@hint_test\)/);
  if (await p.$('tr.st-edit [data-accr] b')) throw new Error('результат пошуку став розміткою');
  await shot(p, 'staff-accounts-1440');
  p.once('dialog', d => d.accept());
  await p.locator('tr.st-edit [data-accr] button').first().click(); await p.waitForTimeout(1000);
  eqv((await DB.prepare('SELECT tg_id FROM staff WHERE id = ?').bind(HS.id).first()).tg_id, '70077', 'доступ надано');
});
for (const [w, th] of [[402, 'light'], [1440, 'dark']]) await check('чат: скрепка — файл, список, надсилання без тексту; назва файлу лише текстом', 'MGR', `/kabinet/admin?cs=${CH}#chat`, w, th, async p => {
  await p.waitForSelector('[data-clip]');
  const h = await p.$eval('[data-clip]', e => e.getBoundingClientRect().height); if (h < 43.5) throw new Error('скрепка < 44 px');
  await p.setInputFiles('[data-fi]', { name: `<img src=x onerror=window.__x=1>${w}.png`, mimeType: 'image/png', buffer: PNGB });
  await p.waitForSelector('.ch-pf.ok', { timeout: 8000 });
  if (await p.$('.ch-pend img')) throw new Error('назва файлу стала розміткою');
  await shot(p, `chat-clip-${w}${th}`);
  await p.click('[data-form] button[type=submit]'); await p.waitForTimeout(1200);
  await see(p, '[data-msgs]', new RegExp(`onerror=window\\.__x=1>?${w}\\.png`)); // сервер прибирає «<>» з імені файлу (fileName) — решта лише текстом
  if (await p.$('[data-msgs] img[src=x]')) throw new Error('XSS у стрічці');
});

// Поле «Номер телефону» на сторінках входу: кольори з теми — контраст тексту ≥ 4.5, поле не темна пляма на світлій картці (29.11.2026)
const fieldCheck = async p => {
  await p.waitForSelector('#accPhone', { timeout: 8000 });
  await p.fill('#accPhone', '+380671234567');
  const r = await p.$eval('#accPhone', el => {
    const rgb = s => (s.match(/[\d.]+/g) || []).map(Number);
    const lum = c => { const [r, g, b] = c.slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const bgOf = e => { for (let n = e; n; n = n.parentElement) { const c = rgb(getComputedStyle(n).backgroundColor); if (c.length >= 3 && (c[3] == null || c[3] > 0.5)) return c; } return [255, 255, 255]; };
    const fb = bgOf(el), pb = bgOf(el.parentElement.parentElement), fg = rgb(getComputedStyle(el).color);
    const cr = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    return { text: cr(fg, fb), field: cr(fb, pb), fb, pb };
  });
  if (r.text < 4.5) throw new Error('контраст тексту в полі ' + r.text.toFixed(2) + ' ' + JSON.stringify(r));
  if (r.field > 3) throw new Error('поле — темна/світла пляма на картці: контраст тла ' + r.field.toFixed(2) + ' ' + JSON.stringify(r));
};
await check('вхід /kabinet/team: поле номера в кольорах світлої теми', null, '/kabinet/team', 402, 'light', async p => { await fieldCheck(p); await shot(p, 'team-login-402'); });
for (const th of ['dark', 'light']) await check('вхід /kabinet/admin: поле номера в кольорах теми', null, '/kabinet/admin', 1440, th, async p => { await fieldCheck(p); await shot(p, 'admin-login-' + th); });
// без GOOGLE_CLIENT_ID: жодних згадок Google на сторінках входу й «доступу немає»
await check('без входу через Google — без згадок Google (кабінет працівника, 403, «Персонал»)', null, '/kabinet/team', 402, 'light', async p => {
  await p.waitForSelector('[data-ways]'); if (/Google/.test(await p.textContent('#tm'))) throw new Error('згадка Google на /kabinet/team');
});
await check('«Персонал» без Google — поля пошти немає, підказка без Google', 'OWNER', '/kabinet/admin#team', 1440, 'dark', async p => {
  await see(p, '#admView', /Впишіть усі способи входу людини — Telegram id або номер/);
  if (await p.$('[data-add] input[name=email]')) throw new Error('поле пошти Google без входу через Google');
});
await check('403 без Google — «Telegram id або номер»', 'CL', '/kabinet/admin', 402, 'light', async p => { await see(p, '#nost .nost', /Telegram id або номер/); if (/пошту Google/.test(await p.textContent('#nost'))) throw new Error('Google'); });

// вікно заявки (прототип 01.12.2026): заявка з «як відповісти», «зручний час» і файлами — у картці CRM; імʼя файлу з розміткою — лише текстом
{
  const lr = await call(env, 'POST', '/api/leads', { body: { phone: '0670009911', name: 'Клієнт вікна', service: 'Ремонт квартири', reply: 'telegram', ctime: 'd', files: 2, t_ms: 9000 }, headers: { ip: '10.78.0.1' } });
  const JPGB = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300)]), PDFB = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(300)]);
  for (const [nm, b, mt] of [['План <img src=x onerror=window.__x=1>.jpg', JPGB, 'image/jpeg'], ['plan-kvartyry.pdf', PDFB, 'application/pdf']])
    await call(env, 'POST', '/api/lead-file', { raw: b, headers: { ip: '10.78.0.2', 'content-type': mt, 'x-lead-token': lr.data.ft, 'x-file-name': encodeURIComponent(nm) } });
  const LID = (await DB.prepare('SELECT id FROM orders WHERE number = ?').bind(lr.data.number).first()).id;
  for (const [w, th] of [[1440, 'dark'], [402, 'light']]) await check('вікно заявки → картка CRM: як відповісти, зручний час, файли (лише текстом, вкладенням)', 'MGR', '/kabinet/admin#crm', w, th, async p => {
    await p.evaluate(() => { try { localStorage.setItem('crmView', 'kanban'); } catch (e) { /* noop */ } });
    await p.reload({ waitUntil: 'networkidle' });
    await p.locator(`.kn-card[data-id="${LID}"] b`).first().click();
    await see(p, 'dialog[open] .lfiles', /plan-kvartyry\.pdf/);
    await see(p, 'dialog[open]', /Як відповісти: Telegram[\s\S]*Зручний час дзвінка: 13:00–17:00/);
    const hrefs = await p.$$eval('dialog[open] .lfiles a', as => as.map(a => [a.getAttribute('href'), a.hasAttribute('download'), a.textContent]));
    if (hrefs.length !== 2 || !hrefs.every(h => /^\/api\/admin\/lead-file\?id=[0-9a-f]{24}$/.test(h[0]) && h[1])) throw new Error('посилання файлів: ' + JSON.stringify(hrefs));
    if (!hrefs.some(h => h[2].includes('img src=x'))) throw new Error('імʼя файлу не текстом');
    await shot(p, `lead-files-${w}`);
  });
}

await browser.close(); server.close();
console.log(`\n${n - fails}/${n} OK${fails ? ` — ${fails} FAIL` : ' — ALL OK'}`);
process.exit(fails ? 1 : 0);
