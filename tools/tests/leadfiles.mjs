// Вікно заявки (ПРОТОТИП 01.12.2026, гілка feat/lead-window-0112; рішення власника з опитування 28.11.2026): «як відповісти», «зручний час дзвінка»
// і файли до заявки (functions/api/leads.js, functions/api/lead-file.js, functions/api/admin/lead-file.js, functions/_leadfiles.js, migrations/0027).
// Запускається з run.mjs (спільний звіт); окремо: node tools/tests/leadfiles.mjs. Номери й імена — вигадані.
import { addClient, bot, call, describe, eq, freshDB, it, login, makeEnv, ok, report } from './harness.mjs';
import { checkToken, fileToken, runLeadFilesCleanup } from '../../functions/_leadfiles.js';

const env = makeEnv(freshDB(), { OWNER_TG_ID: '111' });
const DB = env.DB;
const q1 = (sql, ...a) => DB.prepare(sql).bind(...a).first();
let ipN = 0;
const ip = () => '10.71.' + (Math.floor(++ipN / 200) % 200) + '.' + (ipN % 200 + 1);
const pad = (b, n = 600) => { const u = new Uint8Array(n); u.set(b); return u; };
const B = (...p) => Uint8Array.from(p.flatMap(x => typeof x === 'string' ? [...x].map(c => c.charCodeAt(0)) : x));
const JPG = pad(B([0xff, 0xd8, 0xff, 0xe0])), PNG = pad(B([0x89], 'PNG\r\n\x1a\n')), PDF = pad(B('%PDF-1.7\n'));
const HTML = pad(B('<!doctype html><script>alert(1)</script>'));
const lead = (body, i = ip()) => call(env, 'POST', '/api/leads', { body: { t_ms: 9000, service: 'Дизайн', ...body }, headers: { ip: i } });
const up = (tok, name, bytes, mime = 'image/jpeg', i = ip()) => call(env, 'POST', '/api/lead-file', { raw: bytes,
  headers: { ip: i, 'content-type': mime, ...(tok == null ? {} : { 'x-lead-token': tok }), 'x-file-name': encodeURIComponent(name) } });

const OWNER = await addClient(env, { id: 111, name: 'Власник' });
const DES = await addClient(env, { id: 444, name: 'Дизайнерка' });
const EVE = await addClient(env, { id: 666, name: 'Клієнт' });
const ck = { OWNER: await login(env, OWNER), DES: await login(env, DES), EVE: await login(env, EVE) };
await call(env, 'GET', '/api/me', { cookie: ck.OWNER });
const desId = (await call(env, 'POST', '/api/admin/staff', { cookie: ck.OWNER, body: { name: 'Дизайнерка', role: 'designer', tg: '444' } })).data.id;
ck.DES = await login(env, DES); // сесія після запрошення — уже працівник

describe('Вікно заявки: як відповісти, зручний час, файли');
let A, tok;
await it('reply / ctime — рядками коментаря (CRM, CSV) і в сповіщенні; сміття — ігнорується', async () => {
  bot.reset();
  const r = await lead({ phone: '0670007001', reply: 'telegram', ctime: 'd', files: 2 });
  eq(r.status, 200); ok(r.data.ft, 'токен файлів');
  A = await q1('SELECT * FROM orders WHERE number = ?', r.data.number); tok = r.data.ft;
  ok(/Як відповісти: Telegram/.test(A.comment) && /Зручний час: 13:00–17:00/.test(A.comment) && !/Зручний час дзвінка/.test(A.comment), A.comment);
  const tg = bot.calls.filter(c => c.method === 'sendMessage').map(c => c.text).join('\n');
  ok(/Як відповісти: Telegram/.test(tg) && /Прикріплює файлів: 2/.test(tg), 'Telegram: ' + tg.slice(0, 300));
  const r2 = await lead({ phone: '0670007002', reply: '__proto__', ctime: '<b>', files: 99 });
  const B2 = await q1('SELECT comment FROM orders WHERE number = ?', r2.data.number);
  ok(!/Як відповісти|Зручний час/.test(B2.comment || ''), 'сміття не потрапило');
  const r3 = await lead({ phone: '0670007003', reply: 'call', ctime: 'now' });
  ok(!r3.data.ft, 'без файлів — без токена');
  ok(/Як відповісти: Дзвінок\nЗручний час дзвінка: зараз/.test((await q1('SELECT comment FROM orders WHERE number = ?', r3.data.number)).comment), 'дзвінок — «Зручний час дзвінка»');
});
await it('токен: лише своя заявка, 30 хв; підробка — 403', async () => {
  eq(await checkToken(env, tok), A.id);
  eq(await checkToken(env, tok.replace(/.$/, c => c === 'a' ? 'b' : 'a')), 0);
  eq(await checkToken(env, await fileToken(env, A.id, Math.floor(Date.now() / 1000) - 3600)), 0, 'прострочений');
  eq((await up(null, 'a.jpg', JPG)).status, 403);
  eq((await up('1.2.3', 'a.jpg', JPG)).status, 403);
  const other = await fileToken({ ...env, SESSION_SECRET: 'other' }, A.id);
  // без SESSION_SECRET ключ — секрет із D1 (settings.session_secret), а не стале значення: токен, підписаний «dev», не проходить
  const bare = { ...env, SESSION_SECRET: '' };
  const real = await fileToken(bare, A.id);
  eq(await checkToken(bare, real), A.id);
  ok((await env.DB.prepare("SELECT value FROM settings WHERE key = 'session_secret'").first()).value.length >= 32, 'секрет згенеровано в D1');
  eq(await checkToken(bare, await fileToken({ ...env, SESSION_SECRET: 'dev' }, A.id)), 0, 'токен зі сталим ключем «dev» — ні');
  eq((await up(other, 'a.jpg', JPG)).status, 403, 'чужий ключ');
});
await it('типи: фото й PDF з вірною сигнатурою; HTML / SVG / «jpg» з HTML усередині — 415; > 1,5 МБ — 413; 4-й файл — 409', async () => {
  eq((await up(tok, 'x.svg', pad(B('<svg onload=alert(1)>')), 'image/svg+xml')).status, 415);
  eq((await up(tok, 'x.html', HTML, 'text/html')).status, 415);
  eq((await up(tok, 'photo.jpg', HTML)).status, 415, 'сигнатура');
  eq((await up(tok, 'doc.docx', pad(B('PK\x03\x04')), 'application/octet-stream')).status, 415, 'лише фото й PDF');
  eq((await call(env, 'POST', '/api/lead-file', { raw: new Uint8Array(1.5 * 1024 * 1024 + 10), headers: { ip: ip(), 'x-lead-token': tok, 'x-file-name': 'big.jpg', 'content-type': 'image/jpeg' } })).status, 413);
  const a = await up(tok, 'План <img src=x onerror=alert(1)>.jpg', JPG);
  eq(a.status, 200); ok(!/[<>]/.test(a.data.name), 'імʼя без < >: ' + a.data.name);
  eq((await up(tok, 'plan.pdf', PDF, 'application/pdf')).status, 200);
  eq((await up(tok, 'kitchen.png', PNG, 'image/png')).status, 200);
  eq((await up(tok, 'four.jpg', JPG)).status, 409);
  eq((await q1('SELECT COUNT(*) AS n FROM lead_files WHERE order_id = ?', A.id)).n, 3);
});
await it('ліміт з адреси: 20 файлів на годину', async () => {
  const many = await lead({ phone: '0670007010', files: 3 });
  let last; const same = '10.72.0.9';
  for (let i = 0; i < 21; i++) last = await up(many.data.ft, 'a.jpg', pad(B([0xff, 0xd8, 0xff, 0xe0]), 10), 'image/jpeg', same);
  eq(last.status, 429);
});
await it('CRM: картка й CSV показують файли й рядки; завантаження — лише вкладенням і лише тим, хто бачить заявку', async () => {
  const L = await call(env, 'GET', '/api/admin/crm', { cookie: ck.OWNER });
  const row = L.data.rows.find(r => r.id === A.id);
  eq(row.files.map(f => f.name).sort(), ['kitchen.png', 'plan.pdf', 'План img src=x onerror=alert(1).jpg'].sort());
  const csv = await call(env, 'GET', '/api/admin/crm?format=csv', { cookie: ck.OWNER });
  ok(/Файли/.test(csv.text) && /kitchen\.png/.test(csv.text) && /Як відповісти: Telegram/.test(csv.text), 'CSV');
  const f = row.files.find(x => x.name === 'plan.pdf');
  const d = await call(env, 'GET', '/api/admin/lead-file?id=' + f.id, { cookie: ck.OWNER });
  eq(d.status, 200);
  ok(/^attachment;/.test(d.headers.get('content-disposition')) && d.headers.get('x-content-type-options') === 'nosniff' && /default-src 'none'/.test(d.headers.get('content-security-policy')), 'вкладенням: ' + d.headers.get('content-disposition'));
  eq(d.headers.get('content-type'), 'application/octet-stream', 'PDF — двійковими даними');
  eq((await call(env, 'GET', '/api/admin/lead-file?id=' + f.id)).status, 401, 'без входу');
  ok([401, 403].includes((await call(env, 'GET', '/api/admin/lead-file?id=' + f.id, { cookie: ck.EVE })).status), 'клієнт');
  eq((await call(env, 'GET', '/api/admin/lead-file?id=' + f.id, { cookie: ck.DES })).status, 404, 'дизайнер — заявка не його');
  await DB.prepare('UPDATE orders SET assignee_staff_id = ? WHERE id = ?').bind(desId, A.id).run();
  eq((await call(env, 'GET', '/api/admin/lead-file?id=' + f.id, { cookie: ck.DES })).status, 200, 'призначена — бачить');
  eq((await call(env, 'GET', '/api/admin/lead-file?id=../../x', { cookie: ck.OWNER })).status, 404);
});
await it('зберігання: 180 днів; файли видаленої назавжди заявки — теж', async () => {
  await DB.prepare("UPDATE lead_files SET created_at = datetime('now', '-181 days') WHERE name = 'kitchen.png'").run();
  const r = await runLeadFilesCleanup(env);
  eq(r.deleted, 1);
  eq((await q1('SELECT COUNT(*) AS n FROM lead_files WHERE order_id = ?', A.id)).n, 2);
  await DB.prepare("INSERT INTO lead_files (id, order_id, name, mime, kind, size, data) VALUES ('aaaaaaaaaaaaaaaaaaaaaaaa', 999999, 'x.jpg', 'image/jpeg', 'image', 1, X'00')").run();
  await runLeadFilesCleanup(env);
  eq(await q1("SELECT id FROM lead_files WHERE id = 'aaaaaaaaaaaaaaaaaaaaaaaa'"), null, 'файл заявки, якої вже немає');
});

describe('Вікно заявки: файли в R2 (binding MEDIA), як у чаті');
await it('ліміт для вікна: без R2 — 1,5 МБ, з R2 — 10 МБ; GET без запитів до D1', async () => {
  eq((await call(env, 'GET', '/api/lead-file', { headers: { ip: ip() } })).data, { max: 1.5 * 1024 * 1024, r2: false });
  const m = new Map(), R2 = { m, async put(k, v) { m.set(k, new Uint8Array(v)); }, async get(k) { return m.has(k) ? { body: m.get(k) } : null; }, async delete(k) { m.delete(k); } };
  const e2 = { ...env, MEDIA: R2 };
  await call(e2, 'GET', '/api/lead-file', { headers: { ip: ip() } }); // перший — перерахунок обсягу R2 (як у чаті), далі — кеш у памʼяті 5 хв
  const sqls = [], prep = DB.prepare.bind(DB);
  DB.prepare = q => { sqls.push(q); return prep(q); };
  const g = await call(e2, 'GET', '/api/lead-file', { headers: { ip: ip() } });
  DB.prepare = prep;
  eq(g.data, { max: 10 * 1024 * 1024, r2: true });
  eq(sqls, [], 'повторний показ — без запитів до D1');
  const r = await call(e2, 'POST', '/api/leads', { body: { phone: '0670007020', files: 2, t_ms: 9000 }, headers: { ip: ip() } });
  const big = new Uint8Array(5 * 1024 * 1024); big.set([0xff, 0xd8, 0xff, 0xe0]);
  const u = await call(e2, 'POST', '/api/lead-file', { raw: big, headers: { ip: ip(), 'x-lead-token': r.data.ft, 'x-file-name': 'plan.jpg', 'content-type': 'image/jpeg' } });
  eq(u.status, 200);
  const row = await q1('SELECT r2_key, data, size FROM lead_files WHERE id = ?', u.data.id);
  ok(row.r2_key && row.data == null && row.size === big.length && R2.m.has(row.r2_key), 'у R2, не в D1');
  eq((await call(e2, 'POST', '/api/lead-file', { raw: new Uint8Array(10 * 1024 * 1024 + 10), headers: { ip: ip(), 'x-lead-token': r.data.ft, 'x-file-name': 'huge.jpg', 'content-type': 'image/jpeg' } })).status, 413);
  const d = await call(e2, 'GET', '/api/admin/lead-file?id=' + u.data.id, { cookie: ck.OWNER });
  eq([d.status, d.buf.length], [200, big.length]);
  ok(/^attachment;/.test(d.headers.get('content-disposition')));
  eq((await call(env, 'POST', '/api/lead-file', { raw: big, headers: { ip: ip(), 'x-lead-token': r.data.ft, 'x-file-name': 'plan2.jpg', 'content-type': 'image/jpeg' } })).status, 413, 'без R2 — 5 МБ не приймаємо');
  await DB.prepare("UPDATE lead_files SET created_at = datetime('now', '-181 days') WHERE id = ?").bind(u.data.id).run();
  await runLeadFilesCleanup(e2);
  ok(!R2.m.has(row.r2_key) && !(await q1('SELECT 1 FROM lead_files WHERE id = ?', u.data.id)), 'прибирання — і R2, і рядок');
});

if (process.argv[1] && process.argv[1].endsWith('leadfiles.mjs')) process.exit(report() ? 1 : 0);
