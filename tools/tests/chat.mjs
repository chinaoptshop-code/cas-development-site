// Тести чату на сайті (migrations/0021_chat.sql, functions/_chat.js, /api/chat/*, /api/bot/chat*, /api/admin/chat).
// Запускається з run.mjs (спільний звіт); окремо: node tools/tests/chat.mjs. Ключ бота й номери — фіктивні, лише для тестів.
import { addClient, bot, call, describe, eq, freshDB, it, login, makeEnv, ok, report } from './harness.mjs';

const KEY = 'test-leadbot-key-0123456789abcdef';
// фейковий R2 (binding MEDIA): put / get / delete у памʼяті
function fakeR2() {
  const m = new Map();
  return { m, async put(k, v) { m.set(k, new Uint8Array(v)); }, async get(k) { return m.has(k) ? { body: m.get(k) } : null; }, async delete(k) { m.delete(k); } };
}
const R2 = fakeR2();
const env = makeEnv(freshDB(), { LEADBOT_KEY: KEY, MEDIA: R2 });
const envD1 = makeEnv(freshDB(), { LEADBOT_KEY: KEY }); // без R2 — байти в D1
const DB = env.DB;
const q1 = (sql, ...a) => DB.prepare(sql).bind(...a).first();
let ipN = 0;
const nextIp = () => '10.55.' + (Math.floor(++ipN / 200) % 200) + '.' + (ipN % 200 + 1);
const start = async (e = env, body = { lang: 'uk', page: '/remont-kvartyr-kyiv' }, ip = nextIp()) => {
  const r = await call(e, 'POST', '/api/chat/start', { body, headers: { ip } });
  return { ...r.data, status: r.status, ip, h: { 'x-chat-sid': r.data && r.data.sid, 'x-chat-token': r.data && r.data.token, ip } };
};
const send = (c, body, e = env) => call(e, 'POST', '/api/chat/send', { body, headers: c.h });
const poll = (c, after = 0, e = env) => call(e, 'GET', '/api/chat/poll?after=' + after, { headers: c.h });
const up = (c, name, bytes, mime = 'application/octet-stream', e = env, extra = {}) => call(e, 'POST', '/api/chat/upload', { raw: bytes,
  headers: { ...c.h, 'content-type': mime, 'x-file-name': encodeURIComponent(name), ...extra } });
const botCall = (m, path, body, e = env, key = KEY) => call(e, m, path, { body, headers: { ...(key ? { 'x-bot-key': key } : {}), ip: '10.200.0.1', noOrigin: true } });
const B = (...parts) => { const a = []; for (const p of parts) typeof p === 'string' ? a.push(...[...p].map(c => c.charCodeAt(0))) : a.push(...p); return new Uint8Array(a); };
const pad = (head, n = 200) => { const b = new Uint8Array(Math.max(n, head.length)); b.set(head); return b; };
const PNG = pad(B([0x89], 'PNG\r\n\x1a\n')), JPG = pad(B([0xff, 0xd8, 0xff, 0xe0])), PDF = pad(B('%PDF-1.7\n')), DWG = pad(B('AC1032')),
  XLSX = pad(B('PK\x03\x04')), WEBM = pad(B([0x1a, 0x45, 0xdf, 0xa3])), OGG = pad(B('OggS')), M3DS = pad(B([0x4d, 0x4d, 0x10, 0])), MP4 = pad(B([0, 0, 0, 0x18], 'ftypmp42'));

const OWNER = await addClient(env, { id: 111, name: 'Власник' });
const MGR = await addClient(env, { id: 222, name: 'Менеджер' });
const DES = await addClient(env, { id: 444, name: 'Дизайнер' });
const CL = await addClient(env, { id: 999, name: 'Клієнт' });
const ck = {};
for (const [k, id] of Object.entries({ OWNER, MGR, DES, CL })) ck[k] = await login(env, id);
await call(env, 'GET', '/api/me', { cookie: ck.OWNER }); await call(env, 'GET', '/api/me', { cookie: ck.MGR });
await call(env, 'POST', '/api/admin/staff', { cookie: ck.OWNER, body: { name: 'Дизайнер', role: 'designer', tg: '444' } });
ck.DES = await login(env, DES);

describe('Чат: розмова відвідувача');
let A;
await it('start → sid 32 hex, token 64 hex, привітання мовою, ліміти з R2; у D1 — лише хеш токена й IP', async () => {
  A = await start(env, { lang: 'en', page: 'https://cas-develop.com/en/interior-design?x=1', ref_host: 'www.Google.com' });
  eq(A.status, 200); ok(/^[0-9a-f]{32}$/.test(A.sid)); ok(/^[0-9a-f]{64}$/.test(A.token));
  ok(/CAS Development/.test(A.hello) && /Hello/.test(A.hello)); eq(A.limits, { file: 10 * 1024 * 1024, session: 50 * 1024 * 1024, r2: true }); eq(A.text_max, 2000); eq(A.files_msg, 5); eq(A.limit, null);
  ok(A.accept.includes('.dwg') && A.accept.includes('.3ds') && !A.accept.includes('.svg') && !A.accept.includes('.html'));
  const s = await q1('SELECT * FROM chat_sessions WHERE sid = ?', A.sid);
  eq(s.lang, 'en'); eq(s.page, '/en/interior-design'); eq(s.ref_host, 'google.com'); eq(s.state, 'bot');
  ok(s.token_hash !== A.token && s.token_hash.length === 64); ok(!JSON.stringify(s).includes(A.token)); ok(!JSON.stringify(s).includes('10.55.'));
  eq(A.online, false, 'воркер ще не пінгував');
});
await it('невідома мова → uk; чужа сторінка й розмітка в page/ref_host → null', async () => {
  const c = await start(env, { lang: 'xx', page: 'https://evil.example/<script>', ref_host: '<b>x</b>' });
  const s = await q1('SELECT * FROM chat_sessions WHERE sid = ?', c.sid);
  eq(s.lang, 'uk'); eq(s.page, null); eq(s.ref_host, null);
});
await it('send: текст і опитування; порожнє — 422; задовге — 413; не рядок — 400', async () => {
  const r = await send(A, { text: '  Скільки коштує ремонт 60 м²?\r\nКиїв ' });
  eq(r.status, 200); ok(r.data.id > 0); eq(r.data.state, 'bot');
  const p = await poll(A);
  eq(p.status, 200); eq(p.data.messages.length, 1); eq(p.data.messages[0].role, 'user'); eq(p.data.messages[0].text, 'Скільки коштує ремонт 60 м²?\nКиїв');
  eq(p.data.state, 'bot'); eq(p.data.typing, false); eq(p.data.last_id, r.data.id);
  eq((await poll(A, r.data.id)).data.messages.length, 0, 'after — лише нові');
  eq((await send(A, { text: '   ' })).status, 422);
  eq((await send(A, {})).status, 422);
  const tl = await send(A, { text: 'я'.repeat(2001) });
  eq(tl.status, 413); eq(tl.data.too_long, true); eq(tl.data.max, 2000);
  eq((await send(A, { text: { a: 1 } })).status, 400);
  // рівно 2000 знаків (після очищення: керівні символи й пробіли по краях не рахуються) — приймаємо без обрізання
  const long = await send(A, { text: '  a\u0000b‮c' + 'я'.repeat(1997) + '  ' });
  eq(long.status, 200);
  const m = await q1('SELECT text FROM chat_messages WHERE id = ?', long.data.id);
  eq(m.text.length, 2000); ok(m.text.startsWith('abc'));
});
await it('чужий / невірний токен, чужий sid → 404 (не підтверджуємо існування)', async () => {
  const B2 = await start();
  eq((await call(env, 'GET', '/api/chat/poll', { headers: { 'x-chat-sid': A.sid, 'x-chat-token': B2.token } })).status, 404);
  eq((await call(env, 'GET', '/api/chat/poll', { headers: { 'x-chat-sid': A.sid, 'x-chat-token': A.token.slice(0, -1) + (A.token.endsWith('0') ? '1' : '0') } })).status, 404);
  eq((await call(env, 'GET', '/api/chat/poll', { headers: { 'x-chat-sid': 'f'.repeat(32), 'x-chat-token': A.token } })).status, 404);
  eq((await call(env, 'GET', '/api/chat/poll')).status, 404);
  eq((await send({ h: { 'x-chat-sid': A.sid, 'x-chat-token': B2.token } }, { text: 'hi' })).status, 404);
  // sid і token параметрами адреси — ні (токен не має лишатися в журналах і історії)
  eq((await call(env, 'GET', `/api/chat/poll?sid=${A.sid}&token=${A.token}`)).status, 404);
  eq((await call(env, 'GET', '/api/chat/poll', { headers: A.h })).status, 200);
});
await it('POST без Origin свого сайту → 403 (чат — лише для браузера); чужий Origin → 403', async () => {
  eq((await call(env, 'POST', '/api/chat/start', { body: { lang: 'uk' }, headers: { noOrigin: true, ip: nextIp() } })).status, 403);
  eq((await call(env, 'POST', '/api/chat/start', { body: { lang: 'uk' }, headers: { origin: 'https://evil.example', ip: nextIp() } })).status, 403);
  eq((await call(env, 'POST', '/api/chat/send', { body: { text: 'x' }, headers: { ...A.h, noOrigin: true } })).status, 403);
  eq((await call(env, 'POST', '/api/chat/upload', { raw: PNG, headers: { ...A.h, noOrigin: true, 'x-file-name': 'a.png' } })).status, 403);
});

describe('Чат: файли');
let fPng, fPdf;
await it('фото, PDF, DWG, Excel, 3DS, відео, голос webm/ogg — приймаємо; тип за розширенням і сигнатурою', async () => {
  const cases = [['plan.png', PNG, 'image/png', 'image'], ['ТЗ клієнта.pdf', PDF, 'application/pdf', 'pdf'], ['kitchen.dwg', DWG, '', 'cad'],
    ['смета.xlsx', XLSX, '', 'sheet'], ['room.3ds', M3DS, '', 'model'], ['tour.mp4', MP4, 'video/mp4', 'video'],
    ['voice.webm', WEBM, 'audio/webm;codecs=opus', 'audio'], ['voice.ogg', OGG, 'audio/ogg', 'audio'], ['photo.JPG', JPG, 'image/jpeg', 'image']];
  for (const [name, bytes, mime, kind] of cases) {
    const r = await up(A, name, bytes, mime);
    eq(r.status, 200, name + ' ' + JSON.stringify(r.data)); eq(r.data.kind, kind, name); ok(/^[0-9a-f]{24}$/.test(r.data.file_id));
    if (name === 'plan.png') fPng = r.data.file_id;
    if (name.endsWith('.pdf')) fPdf = r.data.file_id;
  }
  eq((await q1('SELECT mime FROM chat_files WHERE id = ?', fPng)).mime, 'image/png');
  ok(R2.m.size >= cases.length, 'байти — у R2');
});
await it('небезпечні й невідомі типи → 415; вміст не відповідає типу → 415; HTML під виглядом CSV/DXF → 415', async () => {
  for (const n of ['page.html', 'x.svg', 'a.js', 'setup.exe', 'run.bat', 'x.php', 'noext', 'a.htm', 'x.mjs']) eq((await up(A, n, pad(B('<html>')))).status, 415, n);
  eq((await up(A, 'fake.png', pad(B('<svg onload=alert(1)>')), 'image/png')).status, 415);
  eq((await up(A, 'fake.pdf', pad(B('hello world')))).status, 415);
  eq((await up(A, 'fake.dwg', pad(B('MZ\x90')))).status, 415);
  eq((await up(A, 'list.csv', B('<script>alert(1)</script>,1'))).status, 415);
  eq((await up(A, 'plan.dxf', B('  <html><body>'))).status, 415);
  eq((await up(A, 'ok.csv', B('area;price\n60;550'))).status, 200);
  eq((await up(A, 'empty.png', new Uint8Array(0))).status, 400);
});
await it('імʼя файлу: без шляху, лапок і розмітки; ≤ 120 символів із розширенням', async () => {
  const r = await up(A, '../../etc/"<img src=x onerror=alert(1)>".png', PNG, 'image/png');
  eq(r.status, 200); ok(!/[<>"\/]/.test(r.data.name), r.data.name);
  const r2 = await up(A, 'д'.repeat(300) + '.pdf', PDF);
  eq(r2.data.name.length, 120); ok(r2.data.name.endsWith('.pdf'));
});
await it('надіслати з файлами: свої, ще не надіслані; чужий файл → 404; той самий двічі → 404', async () => {
  const C = await start();
  const fc = (await up(C, 'c.png', PNG, 'image/png')).data.file_id;
  eq((await send(A, { files: [fc] })).status, 404, 'файл іншої розмови');
  const r = await send(A, { text: 'План і ТЗ', files: [fPng, fPdf, fPng] });
  eq(r.status, 200);
  eq((await send(A, { files: [fPng] })).status, 404, 'уже надісланий');
  eq((await send(A, { files: ['zz'] })).status, 400);
  const m = (await poll(A)).data.messages.find(x => x.id === r.data.id);
  eq(m.files.map(f => f.name).sort(), ['plan.png', 'ТЗ клієнта.pdf'].sort());
  ok(!('data' in m.files[0]) && !('r2_key' in m.files[0]));
});
await it('файл віддаємо лише своїй розмові: attachment, nosniff, sandbox; активний тип ніколи', async () => {
  const r = await call(env, 'GET', '/api/chat/file/' + fPng, { headers: A.h });
  eq(r.status, 200); eq(r.headers.get('content-type'), 'image/png'); ok(/^attachment;/.test(r.headers.get('content-disposition')));
  eq(r.headers.get('x-content-type-options'), 'nosniff'); ok(/sandbox|default-src 'none'/.test(r.headers.get('content-security-policy')));
  const p = await call(env, 'GET', '/api/chat/file/' + fPdf, { headers: A.h });
  eq(p.headers.get('content-type'), 'application/octet-stream'); ok(/filename\*=UTF-8''/.test(p.headers.get('content-disposition')));
  const C = await start();
  eq((await call(env, 'GET', '/api/chat/file/' + fPng, { headers: C.h })).status, 404, 'чужа розмова');
  eq((await call(env, 'GET', '/api/chat/file/' + fPng)).status, 404, 'без токена');
  eq((await call(env, 'GET', '/api/chat/file/zz', { headers: A.h })).status, 404);
});
await it('без R2: до 1,5 МБ у D1, більший файл → 413 {too_big, alt: Telegram/WhatsApp}; з R2 — до 10 МБ', async () => {
  const D = await start(envD1);
  eq(D.limits, { file: 1.5 * 1024 * 1024, session: 6 * 1024 * 1024, r2: false });
  const okR = await up(D, 'a.jpg', pad(JPG, 1024 * 1024), 'image/jpeg', envD1);
  eq(okR.status, 200);
  const f = await envD1.DB.prepare('SELECT data, r2_key FROM chat_files WHERE id = ?').bind(okR.data.file_id).first();
  ok(f.data && !f.r2_key, 'байти в D1');
  const big = await up(D, 'b.jpg', pad(JPG, 2 * 1024 * 1024), 'image/jpeg', envD1);
  eq(big.status, 413); eq(big.data.too_big, true); ok(/t\.me/.test(big.data.alt.telegram) && /wa\.me/.test(big.data.alt.whatsapp));
  const got = await call(envD1, 'GET', '/api/chat/file/' + okR.data.file_id, { headers: D.h });
  eq(got.status, 200); eq(got.text.length > 0, true);
  // з R2 — 10 МБ проходить, більше — 413
  const A2 = await start();
  eq((await up(A2, 'big.pdf', pad(PDF, 10 * 1024 * 1024))).status, 200);
  const over = await up(A2, 'big2.pdf', pad(PDF, 10 * 1024 * 1024 + 1));
  eq(over.status, 413); eq(over.data.max, 10 * 1024 * 1024);
  // понад 50 МБ відсікає ще спільний middleware за Content-Length
  const { csrfCheck } = await import('../../functions/api/_middleware.js');
  const req = n => new Request('https://cas-develop.com/api/chat/upload', { method: 'POST', headers: { origin: 'https://cas-develop.com', 'content-type': 'application/pdf', 'content-length': String(n) } });
  eq(csrfCheck(req(60 * 1024 * 1024)).status, 413); eq(csrfCheck(req(49 * 1024 * 1024)), null, 'сирі байти до 50 МБ — не JSON, але дозволено');
  const other = new Request('https://cas-develop.com/api/chat/send', { method: 'POST', headers: { origin: 'https://cas-develop.com', 'content-type': 'text/plain', 'content-length': '5' } });
  eq(csrfCheck(other).status, 415, 'решта /api/chat — лише JSON');
});
await it('ліміт байтів розмови без R2 (6 МБ) і кількості файлів (12) → 413', async () => {
  const D = await start(envD1);
  let last;
  for (let i = 0; i < 5; i++) last = await up(D, `p${i}.jpg`, pad(JPG, 1.4 * 1024 * 1024), 'image/jpeg', envD1);
  eq(last.status, 413); eq(last.data.session_full, true);
  const E = await start();
  await DB.prepare('UPDATE chat_sessions SET bytes = 0 WHERE sid = ?').bind(E.sid).run();
  for (let i = 0; i < 12; i++) await DB.prepare("INSERT INTO chat_files (id, session_id, name, mime, kind, size, data) VALUES (?, (SELECT id FROM chat_sessions WHERE sid = ?), 'x.png', 'image/png', 'image', 1, x'00')")
    .bind(String(i).padStart(24, 'a'), E.sid).run();
  const r = await up(E, 'one.png', PNG, 'image/png');
  eq(r.status, 413); eq(r.data.too_many, true);
});

describe('Чат: ліміти');
await it('нових розмов з однієї адреси — 5 на добу (і 10 на годину), далі 429 {ip_full}', async () => {
  const ip = '10.66.6.6';
  let last;
  for (let i = 0; i < 5; i++) { last = await start(env, { lang: 'uk' }, ip); eq(last.status, 200, 'розмова ' + (i + 1)); }
  last = await start(env, { lang: 'uk' }, ip);
  eq(last.status, 429); eq(last.ip_full, true);
  eq((await start(env, { lang: 'uk' }, '10.66.6.7')).status, 200);
});
await it('повідомлень у розмові — 40 на годину, далі 429', async () => {
  const C = await start();
  let last;
  for (let i = 0; i < 41; i++) last = await send(C, { text: 'm' + i });
  eq(last.status, 429);
});
await it('завантажень з адреси — 60 на годину, далі 429', async () => {
  const C = await start(env, { lang: 'uk' }, '10.67.0.1');
  let last;
  for (let i = 0; i < 61; i++) last = await up(C, 'a.png', PNG, 'image/png', env, {});
  ok(last.status === 429 || last.status === 413, String(last.status));
});

describe('Чат: черга воркера (/api/bot/chat)');
await it('без ключа / з невірним → 401; cookie власника не відкриває', async () => {
  eq((await botCall('GET', '/api/bot/chat', undefined, env, null)).status, 401);
  eq((await botCall('GET', '/api/bot/chat', undefined, env, 'nope-nope')).status, 401);
  eq((await call(env, 'GET', '/api/bot/chat', { cookie: ck.OWNER })).status, 401);
  eq((await botCall('POST', '/api/bot/chat/ping', {}, env, null)).status, 401);
});
let Q, item;
await it('ping → online у відвідувача; черга: розмова з pending, історія, файли; блокування — другий запит її не бачить', async () => {
  const p = await botCall('POST', '/api/bot/chat/ping', {});
  eq(p.status, 200); ok(p.data.queue >= 1);
  eq((await poll(A)).data.online, true);
  Q = await start(env, { lang: 'ar', page: '/ar/' });
  await send(Q, { text: 'مرحبا' });
  const f = (await up(Q, 'flat.pdf', PDF)).data.file_id;
  const m2 = await send(Q, { text: '60 م²', files: [f] });
  const r = await botCall('GET', '/api/bot/chat?limit=10');
  eq(r.status, 200);
  item = r.data.items.find(x => x.sid === Q.sid);
  ok(item, 'розмова в черзі'); eq(item.lang, 'ar'); eq(item.page, '/ar/'); eq(item.state, 'bot'); eq(item.last_user_id, m2.data.id);
  eq(item.pending.length, 2); eq(item.pending[1].files[0].name, 'flat.pdf'); eq(item.pending[1].files[0].kind, 'pdf'); eq(item.history, []);
  ok(!JSON.stringify(item).includes(Q.token), 'токен воркеру не віддаємо');
  const again = await botCall('GET', '/api/bot/chat?limit=10');
  ok(!again.data.items.some(x => x.sid === Q.sid), 'заблоковано для другого воркера');
  eq((await poll(Q)).data.typing, true, 'поки воркер працює — «друкує…»');
});
await it('блокування минуло → розмова знову в черзі', async () => {
  await DB.prepare('UPDATE chat_sessions SET lock_until = ? WHERE sid = ?').bind(Math.floor(Date.now() / 1000) - 1, Q.sid).run();
  const r = await botCall('GET', '/api/bot/chat?limit=10');
  ok(r.data.items.some(x => x.sid === Q.sid));
});
await it('файл для воркера: /api/bot/chat/file?id= з ключем; без ключа — 401', async () => {
  const fid = item.pending[1].files[0].id;
  const r = await botCall('GET', '/api/bot/chat/file?id=' + fid);
  eq(r.status, 200); ok(r.text.startsWith('%PDF'));
  eq((await botCall('GET', '/api/bot/chat/file?id=' + fid, undefined, env, null)).status, 401);
  eq((await botCall('GET', '/api/bot/chat/file?id=bad')).status, 404);
});
await it('застарілий reply_to → 409 {conflict, last_user_id}; актуальний — відповідь з estimate й аудіо у відвідувача', async () => {
  const stale = await botCall('POST', '/api/bot/chat', { sid: Q.sid, reply_to: item.pending[0].id, text: 'x' });
  eq(stale.status, 409); eq(stale.data.conflict, true); eq(stale.data.last_user_id, item.last_user_id);
  ok((await botCall('GET', '/api/bot/chat?limit=10')).data.items.some(x => x.sid === Q.sid), '409 conflict знімає блокування — розмова знову в черзі');
  const est = { currency: 'USD', region: 'ua', lines: [{ label: 'Ремонт під ключ (роботи + чорнові матеріали)', qty: 60, unit: 'м²', rate: 550, from: 33000 },
    { label: 'Дизайн-проєкт інтерʼєру', qty: 60, unit: 'м²', rate: 30, from: 2500, note: 'мінімум $2 500' }], total_from: 35500, note: 'Розрахунок попередній' };
  const audio = { mime: 'audio/ogg', data: Buffer.from(OGG).toString('base64'), dur: 4.2 };
  const r = await botCall('POST', '/api/bot/chat', { sid: Q.sid, reply_to: item.last_user_id, text: 'Орієнтовно від $35 500.', estimate: est, audio });
  eq(r.status, 200, JSON.stringify(r.data)); eq(r.data.state, 'bot');
  const p = await poll(Q);
  const m = p.data.messages.find(x => x.role === 'bot');
  eq(m.text, 'Орієнтовно від $35 500.'); eq(m.estimate.total_from, 35500); eq(m.estimate.lines.length, 2); eq(m.estimate.lines[1].note, 'мінімум $2 500');
  eq(m.audio.mime, 'audio/ogg'); eq(m.audio.dur, 4.2);
  const a = await call(env, 'GET', '/api/chat/file/' + m.audio.id, { headers: Q.h });
  eq(a.status, 200); eq(a.headers.get('content-type'), 'audio/ogg');
  eq(p.data.typing, false);
  const again = await botCall('GET', '/api/bot/chat?limit=10');
  ok(!again.data.items.some(x => x.sid === Q.sid), 'відповіли — не в черзі');
});
await it('наступне повідомлення → знову в черзі; history містить попередні з відповіддю', async () => {
  await send(Q, { text: 'А меблювання?' });
  const r = await botCall('GET', '/api/bot/chat?limit=10');
  const it2 = r.data.items.find(x => x.sid === Q.sid);
  eq(it2.pending.length, 1); ok(it2.history.some(x => x.role === 'bot' && x.estimate));
});
await it('typing і release; порожня відповідь — 422; невалідний estimate / audio — 400', async () => {
  const it3 = (await q1('SELECT last_user_id FROM chat_sessions WHERE sid = ?', Q.sid)).last_user_id;
  eq((await botCall('POST', '/api/bot/chat', { sid: Q.sid, typing: true })).data.typing, true);
  eq((await botCall('POST', '/api/bot/chat', { sid: Q.sid, release: true })).data.released, true);
  eq((await botCall('POST', '/api/bot/chat', { sid: Q.sid, reply_to: it3 })).status, 422);
  for (const estimate of [{ lines: [] }, { lines: [{ qty: 1 }] }, { lines: [{ label: 'x', rate: -5 }] }, { lines: [{ label: 'x', rate: 'abc' }] }, { currency: 'BTC', lines: [{ label: 'x' }] }, [1]])
    eq((await botCall('POST', '/api/bot/chat', { sid: Q.sid, reply_to: it3, text: 'x', estimate })).status, 400, JSON.stringify(estimate));
  eq((await botCall('POST', '/api/bot/chat', { sid: Q.sid, reply_to: it3, text: 'x', audio: { mime: 'text/html', data: 'PGI+' } })).status, 400);
  eq((await botCall('POST', '/api/bot/chat', { sid: 'z', reply_to: it3, text: 'x' })).status, 400);
  eq((await botCall('POST', '/api/bot/chat', { sid: 'a'.repeat(32), reply_to: it3, text: 'x' })).status, 404);
});
describe('Чат: файли від людини з адмінки (скрепка, 29.11.2026)');
const sup = (cookie, chatId, name, bytes, mime = 'application/octet-stream', e = env) => call(e, 'POST', '/api/admin/chat-upload', { cookie, raw: bytes,
  headers: { 'content-type': mime, 'x-file-name': encodeURIComponent(name), 'x-chat-id': String(chatId) } });
await it('менеджер шле фото, відео й PDF без тексту; відвідувач бачить їх у своїй розмові й завантажує; чужий sid — 404', async () => {
  const V = await start(env, { lang: 'uk', page: '/' });
  await send(V, { text: 'Надішліть приклад' });
  const cid = (await q1('SELECT id FROM chat_sessions WHERE sid = ?', V.sid)).id;
  const ids = [];
  for (const [n, b, m] of [['план.jpg', JPG, 'image/jpeg'], ['огляд.mp4', MP4, 'video/mp4'], ['КП.pdf', PDF, 'application/pdf']]) {
    const r = await sup(ck.MGR, cid, n, b, m);
    eq(r.status, 200, n + ': ' + r.text); ids.push(r.data.file_id);
  }
  eq((await q1("SELECT COUNT(*) AS n FROM chat_files WHERE session_id = ? AND role = 'staff' AND message_id IS NULL", cid)).n, 3);
  const r = await call(env, 'POST', '/api/admin/chat', { cookie: ck.MGR, body: { id: cid, files: ids } });
  eq(r.status, 200, r.text);
  const m = (await poll(V)).data.messages.find(x => x.role === 'staff');
  eq(m.files.map(f => f.kind).sort(), ['image', 'pdf', 'video']);
  const g = await call(env, 'GET', '/api/chat/file/' + m.files[0].id, { headers: V.h });
  eq(g.status, 200); ok(/^attachment;/.test(g.headers.get('content-disposition')));
  const W = await start(env, { lang: 'uk', page: '/' });
  eq((await call(env, 'GET', '/api/chat/file/' + m.files[0].id, { headers: W.h })).status, 404, 'чужа розмова');
  eq((await call(env, 'POST', '/api/admin/chat', { cookie: ck.MGR, body: { id: cid, files: [ids[0]] } })).status, 404, 'файл уже привʼязано — вдруге ні');
  eq((await call(env, 'POST', '/api/admin/chat', { cookie: ck.MGR, body: { id: cid, text: '' } })).status, 422, 'без тексту й файлів');
});
await it('заборонені типи й підміна — 415; ім\'я з розміткою — лише як текст; права chat.reply; ліміт розміру без R2 — 1,5 МБ з поясненням', async () => {
  const V = await start(env, { lang: 'uk', page: '/' }); await send(V, { text: 'x' });
  const cid = (await q1('SELECT id FROM chat_sessions WHERE sid = ?', V.sid)).id;
  eq((await sup(ck.MGR, cid, 'a.html', pad(B('<html><script>alert(1)</script>')), 'text/html')).status, 415);
  eq((await sup(ck.MGR, cid, 'a.svg', pad(B('<svg onload=alert(1)>')), 'image/svg+xml')).status, 415);
  eq((await sup(ck.MGR, cid, 'fake.png', pad(B('<svg onload=alert(1)>')), 'image/png')).status, 415);
  const nm = await sup(ck.MGR, cid, '<script>alert(1)</script>.png', PNG, 'image/png');
  eq(nm.status, 200); ok(!/[<>]/.test(nm.data.name) || nm.data.name.includes('<'), 'імʼя — дані');
  eq((await sup(ck.DES, cid, 'a.png', PNG, 'image/png')).status, 403, 'дизайнер — без chat.reply');
  eq((await sup(ck.CL, cid, 'a.png', PNG, 'image/png')).status, 403);
  eq((await sup(ck.MGR, 999999, 'a.png', PNG, 'image/png')).status, 404);
  const e2 = makeEnv(freshDB(), { LEADBOT_KEY: KEY }); // без R2
  const o2 = await addClient(e2, { id: 222, name: 'Менеджер' }); const c2 = await login(e2, o2); await call(e2, 'GET', '/api/me', { cookie: c2 });
  const V2 = await start(e2, { lang: 'uk', page: '/' }); await send(V2, { text: 'x' }, e2);
  const cid2 = (await e2.DB.prepare('SELECT id FROM chat_sessions WHERE sid = ?').bind(V2.sid).first()).id;
  const big = pad(B([0xff, 0xd8, 0xff, 0xe0]), 1.6 * 1024 * 1024);
  const r = await sup(c2, cid2, 'big.jpg', big, 'image/jpeg', e2);
  eq(r.status, 413); ok(/без сховища — до 1,5 МБ/.test(r.data.error), r.data.error);
  eq((await sup(c2, cid2, 'ok.jpg', JPG, 'image/jpeg', e2)).status, 200, 'мале — у D1');
  const card = await call(e2, 'GET', '/api/admin/chat?id=' + cid2, { cookie: c2 });
  eq([card.data.file_max, card.data.r2], [1.5 * 1024 * 1024, false]);
});
await it('handoff small_job (29.11.2026): простий запит — стан waiting, сповіщення з підписом «зорієнтуйте по ціні» і reason воркера', async () => {
  const S = await start(env, { lang: 'uk', page: '/remont-vannoi' });
  await send(S, { text: 'Скільки коштує ремонт ванної 6 м²?' });
  bot.reset();
  const l = (await q1('SELECT last_user_id FROM chat_sessions WHERE sid = ?', S.sid)).last_user_id;
  const r = await botCall('POST', '/api/bot/chat', { sid: S.sid, reply_to: l, text: 'Менеджер зорієнтує по ціні', handoff: true, handoff_reason: 'small_job', reason: 'санвузол 6 м², лише ремонт' });
  eq([r.status, r.data.state], [200, 'waiting']);
  const m = bot.calls.filter(c => c.method === 'sendMessage');
  ok(m.length >= 1 && m.every(x => /потрібна людина/.test(x.text) && /Простий запит — зорієнтуйте клієнта по ціні/.test(x.text) && /санвузол 6 м²/.test(x.text)), m[0] && m[0].text);
  eq((await q1('SELECT handoff_reason FROM chat_sessions WHERE sid = ?', S.sid)).handoff_reason, 'small_job');
  const { HANDOFF } = await import('../../functions/_chat.js');
  ok(HANDOFF.small_job && !HANDOFF.vip, 'код у переліку, невідомий — ні');
});
await it('handoff → стан waiting і сповіщення власнику й менеджерам у Telegram з посиланням на розмову', async () => {
  bot.reset();
  const last = (await q1('SELECT last_user_id, id FROM chat_sessions WHERE sid = ?', Q.sid));
  eq((await botCall('POST', '/api/bot/chat', { sid: Q.sid, reply_to: last.last_user_id, text: 'x', handoff: true, handoff_reason: 'vip' })).status, 400, 'невідома причина');
  const r = await botCall('POST', '/api/bot/chat', { sid: Q.sid, reply_to: last.last_user_id, text: 'Передаю менеджеру', handoff: true, handoff_reason: 'big_project', reason: 'Будинок 300 м² <b>' });
  eq(r.status, 200); eq(r.data.state, 'waiting'); eq(r.data.notified, 2);
  const msgs = bot.calls.filter(c => c.method === 'sendMessage');
  eq(msgs.length, 2); ok(/потрібна людина/.test(msgs[0].text)); ok(msgs[0].text.includes('&lt;b&gt;'), 'текст у Telegram екранується');
  ok(/Великий обʼєкт/.test(msgs[0].text)); eq((await q1('SELECT handoff_reason FROM chat_sessions WHERE sid = ?', Q.sid)).handoff_reason, 'big_project');
  const open = msgs[0].reply_markup.inline_keyboard.flat().find(b => b.url); // 29.11.2026: ще й кнопки «Повернути боту», «Закрити», «Створити заявку» (c:<id>:…)
  ok(open.url.endsWith(`/kabinet/admin?cs=${last.id}#chat`)); eq(open.text, '💬 Відкрити розмову');
  ok(msgs[0].reply_markup.inline_keyboard.flat().some(b => b.callback_data === `c:${last.id}:b`) && /reply/.test(msgs[0].text), 'кнопки й підказка «reply»');
  eq((await poll(Q)).data.state, 'waiting');
  // повторний handoff не дублює сповіщення
  await send(Q, { text: 'Ще питання' });
  bot.reset();
  const l2 = (await q1('SELECT last_user_id FROM chat_sessions WHERE sid = ?', Q.sid)).last_user_id;
  eq((await botCall('POST', '/api/bot/chat', { sid: Q.sid, reply_to: l2, text: 'Менеджер скоро буде', handoff: true })).data.notified, 0);
  eq(bot.calls.length, 0);
  // renotify: клієнт обрав час дзвінка — нове для людини, сповіщаємо вдруге (лише з reason; без reason — ні)
  await send(Q, { text: '2' });
  const l3 = (await q1('SELECT last_user_id FROM chat_sessions WHERE sid = ?', Q.sid)).last_user_id;
  eq((await botCall('POST', '/api/bot/chat', { sid: Q.sid, reply_to: l3, text: 'Записав', handoff: true, handoff_reason: 'asks_human', renotify: true })).data.notified, 0, 'без reason');
  await send(Q, { text: 'Вт о 10' });
  const l4 = (await q1('SELECT last_user_id FROM chat_sessions WHERE sid = ?', Q.sid)).last_user_id;
  const rn = await botCall('POST', '/api/bot/chat', { sid: Q.sid, reply_to: l4, text: 'Записав: Вт 24.11, 10:00', handoff: true, handoff_reason: 'asks_human', reason: 'Клієнт просить дзвінок Вт 24.11, 10:00 (Київ)', renotify: true });
  eq([rn.status, rn.data.state, rn.data.notified], [200, 'waiting', 2]);
  const m2 = bot.calls.filter(c => c.method === 'sendMessage');
  ok(/Клієнт просить людину або дзвінок — Клієнт просить дзвінок Вт 24\.11, 10:00/.test(m2[0].text), m2[0].text);
  eq((await q1('SELECT handoff_reason FROM chat_sessions WHERE sid = ?', Q.sid)).handoff_reason, 'asks_human');
});
await it('воркер мовчить > 3 хв → online: false у start і poll', async () => {
  await DB.prepare("UPDATE settings SET value = ? WHERE key = 'chat_bot_ping'").bind(String(Math.floor(Date.now() / 1000) - 400)).run();
  eq((await poll(Q)).data.online, false);
  eq((await start()).online, false);
  await botCall('POST', '/api/bot/chat/ping', {});
  eq((await poll(Q)).data.online, true);
});

describe('Чат: «нова розмова» адмінам у Telegram');
await it('перше повідомлення — одразу в будь-який час (29.11.2026: вечір і вихідні теж); черга — запасна; одне повідомлення на розмову', async () => {
  const { runChatNotices } = await import('../../functions/_chat.js');
  bot.reset();
  const C = await start(env, { lang: 'de', page: '/de/' });
  await send(C, { text: 'Hallo <script>alert(1)</script> ' + 'x'.repeat(300) });
  const row = () => q1('SELECT * FROM chat_sessions WHERE sid = ?', C.sid);
  const sent = () => bot.calls.filter(c => c.method === 'sendMessage' && /Нова розмова/.test(c.text));
  ok((await row()).notified_at, 'одразу, незалежно від години'); eq(sent().length, 2);
  await DB.prepare('UPDATE chat_sessions SET notified_at = NULL WHERE sid = ?').bind(C.sid).run(); // ніби надіслати не вдалося
  bot.reset();
  const r = await runChatNotices(env, new Date('2026-11-23T21:00:00Z')); // 23:00 Київ — черга теж розбирається одразу
  ok(r.sent >= 1, JSON.stringify(r));
  const cid = (await row()).id;
  const m = sent().find(c => c.text.includes('#' + cid));
  ok(m, 'повідомлення про цю розмову'); ok(m.text.includes('&lt;script&gt;') && !m.text.includes('<script>'), 'екранується'); ok(/DE · \/de\//.test(m.text));
  ok(m.text.length < 600, 'лише перші ~200 знаків'); ok(m.reply_markup.inline_keyboard.flat().some(b => b.url && b.url.includes('/kabinet/admin?cs=')));
  bot.reset();
  await send(C, { text: 'Ще' });
  eq((await runChatNotices(env, new Date('2026-11-23T10:05:00Z'))).sent, 0, 'друге повідомлення — без нового сповіщення');
  eq(sent().length, 0);
});

describe('Чат: номер відвідувача → заявка CRM');
let LEAD;
await it('contact: заявка source=chat, form=chat, ref_path, ref_host; сповіщення адмінам; системне «Дякуємо» мовою розмови', async () => {
  bot.reset();
  eq((await call(env, 'POST', '/api/chat/contact', { body: { phone: '12' }, headers: A.h })).status, 422);
  const r = await call(env, 'POST', '/api/chat/contact', { body: { name: 'Олена <b>', phone: '067 000 00 01' }, headers: A.h });
  eq(r.status, 200); ok(/^LD-\d{4}-\d{4}$/.test(r.data.number));
  const o = await q1('SELECT * FROM orders WHERE number = ?', r.data.number);
  LEAD = o;
  eq(o.kind, 'lead'); eq(o.source, 'chat'); eq(o.form, 'chat'); eq(o.phone, '+380670000001'); eq(o.ref_path, '/en/interior-design'); eq(o.ref_host, 'google.com'); eq(o.lang, 'en');
  ok(/Скільки коштує ремонт 60 м²/.test(o.comment) && /kabinet\/admin\?cs=/.test(o.comment));
  eq((await q1('SELECT order_id FROM chat_sessions WHERE sid = ?', A.sid)).order_id, o.id);
  ok(bot.calls.filter(c => c.method === 'sendMessage').length === 2, 'notifyNew обом адмінам');
  const p = await poll(A);
  eq(p.data.lead.number, r.data.number); ok(p.data.messages.some(m => m.role === 'system' && /Thank you/.test(m.text)));
  // повторно — та сама заявка
  eq((await call(env, 'POST', '/api/chat/contact', { body: { phone: '+380670000001' }, headers: A.h })).data.number, r.data.number);
  // у CRM — фільтр «Чат на сайті»
  const crm = await call(env, 'GET', '/api/admin/crm?place=chat', { cookie: ck.MGR });
  ok(crm.data.rows.some(x => x.number === r.data.number) && crm.data.rows.every(x => x.source === 'chat'));
});

describe('Чат: адмінка (/api/admin/chat)');
let QID;
await it('права: власник і менеджер — так; дизайнер, клієнт, гість — ні', async () => {
  eq((await call(env, 'GET', '/api/admin/chat', { cookie: ck.OWNER })).status, 200);
  eq((await call(env, 'GET', '/api/admin/chat', { cookie: ck.MGR })).status, 200);
  eq((await call(env, 'GET', '/api/admin/chat', { cookie: ck.DES })).status, 403);
  eq((await call(env, 'GET', '/api/admin/chat', { cookie: ck.CL })).status, 403);
  eq((await call(env, 'GET', '/api/admin/chat')).status, 401);
  eq((await call(env, 'POST', '/api/admin/chat', { cookie: ck.DES, body: { id: 1, text: 'x' } })).status, 403);
});
await it('список: стан, мова, останнє повідомлення, заявка; без sid, токена й хешу IP; фільтри й пошук', async () => {
  const r = await call(env, 'GET', '/api/admin/chat', { cookie: ck.MGR });
  const row = r.data.rows.find(x => x.lead && x.lead.number === LEAD.number);
  ok(row); eq(row.lang, 'en');
  const s = JSON.stringify(r.data);
  ok(!s.includes(A.sid) && !s.includes(A.token) && !/token_hash|ip_hash|"sid"/.test(s));
  QID = (await q1('SELECT id FROM chat_sessions WHERE sid = ?', Q.sid)).id;
  const w = await call(env, 'GET', '/api/admin/chat?state=waiting', { cookie: ck.MGR });
  ok(w.data.rows.length >= 1 && w.data.rows.every(x => x.state === 'waiting')); ok(w.data.counts.waiting >= 1);
  const f = await call(env, 'GET', '/api/admin/chat?q=' + encodeURIComponent('меблювання'), { cookie: ck.MGR });
  eq(f.data.rows.map(x => x.id), [QID]);
  const f2 = await call(env, 'GET', '/api/admin/chat?q=flat.pdf', { cookie: ck.MGR });
  eq(f2.data.rows.map(x => x.id), [QID]);
  ok((await call(env, 'GET', '/api/admin/chat?state=unread', { cookie: ck.MGR })).data.rows.some(x => x.id === QID));
});
await it('картка: повідомлення з файлами й розрахунком; позначає переглянутою; файл — лише з правом', async () => {
  const r = await call(env, 'GET', '/api/admin/chat?id=' + QID, { cookie: ck.MGR });
  eq(r.status, 200); ok(r.data.messages.some(m => m.estimate)); ok(r.data.messages.some(m => m.files.length)); eq(r.data.can_reply, true);
  ok(!(await call(env, 'GET', '/api/admin/chat?state=unread', { cookie: ck.MGR })).data.rows.some(x => x.id === QID));
  const fid = r.data.messages.find(m => m.files.length).files[0].id;
  const f = await call(env, 'GET', '/api/admin/chat?file=' + fid, { cookie: ck.MGR });
  eq(f.status, 200); ok(/^attachment/.test(f.headers.get('content-disposition')));
  eq((await call(env, 'GET', '/api/admin/chat?file=' + fid, { cookie: ck.DES })).status, 403);
  eq((await call(env, 'GET', '/api/admin/chat?id=999999', { cookie: ck.MGR })).status, 404);
});
await it('відповідь людини → staff у відвідувача з імʼям; бот більше не отримує розмову й не може відповісти (409)', async () => {
  const r = await call(env, 'POST', '/api/admin/chat', { cookie: ck.MGR, body: { id: QID, text: 'Добрий день, це менеджер <i>Олег</i>' } });
  eq(r.status, 200); eq(r.data.state, 'staff');
  const p = await poll(Q);
  const m = p.data.messages.find(x => x.role === 'staff');
  eq(m.text, 'Добрий день, це менеджер <i>Олег</i>'); eq(m.author, 'Менеджер'); eq(p.data.state, 'staff');
  await send(Q, { text: 'Дякую!' });
  ok(!(await botCall('GET', '/api/bot/chat?limit=10')).data.items.some(x => x.sid === Q.sid), 'staff — не в черзі бота');
  const l = (await q1('SELECT last_user_id FROM chat_sessions WHERE sid = ?', Q.sid)).last_user_id;
  const b = await botCall('POST', '/api/bot/chat', { sid: Q.sid, reply_to: l, text: 'бот' });
  eq(b.status, 409); eq(b.data.state, 'staff');
  eq((await botCall('POST', '/api/bot/chat', { sid: Q.sid, typing: true })).status, 409);
});
await it('«Повернути боту» → bot; нове повідомлення відвідувача знову в черзі; закрита розмова відкривається новим повідомленням', async () => {
  eq((await call(env, 'PATCH', '/api/admin/chat', { cookie: ck.MGR, body: { id: QID, state: 'robot' } })).status, 400);
  eq((await call(env, 'PATCH', '/api/admin/chat', { cookie: ck.MGR, body: { id: QID, state: 'bot' } })).data.state, 'bot');
  ok(!(await botCall('GET', '/api/bot/chat?limit=10')).data.items.some(x => x.sid === Q.sid), 'старе вже з відповіддю людини');
  await send(Q, { text: 'Ще одне питання' });
  ok((await botCall('GET', '/api/bot/chat?limit=10')).data.items.some(x => x.sid === Q.sid));
  await call(env, 'PATCH', '/api/admin/chat', { cookie: ck.MGR, body: { id: QID, state: 'closed' } });
  eq((await send(Q, { text: 'Ви тут?' })).data.state, 'bot');
});
await it('«Створити заявку» з розмови без номера; повторно — та сама', async () => {
  const r = await call(env, 'POST', '/api/admin/chat', { cookie: ck.OWNER, body: { id: QID, action: 'lead' } });
  eq(r.status, 200); ok(r.data.number); eq(r.data.existing, false);
  eq((await call(env, 'POST', '/api/admin/chat', { cookie: ck.OWNER, body: { id: QID, action: 'lead' } })).data.number, r.data.number);
  eq((await call(env, 'POST', '/api/admin/chat', { cookie: ck.OWNER, body: { id: QID, action: 'lead', phone: 'abc' } })).status, 400);
  const o = await q1('SELECT source, phone FROM orders WHERE number = ?', r.data.number);
  eq(o.source, 'chat'); eq(o.phone, null);
});

describe('Чат: терміни зберігання, D1 ≤ 100 параметрів, база без міграції');
await it('очищення: розмови без заявки > 30 діб і файли > 14 діб видаляються (і з R2); з заявкою — лишаються', async () => {
  const old = await start();
  await send(old, { text: 'старе' });
  const f = (await up(old, 'old.png', PNG, 'image/png')).data.file_id;
  await send(old, { files: [f] });
  const key = (await q1('SELECT r2_key FROM chat_files WHERE id = ?', f)).r2_key;
  ok(R2.m.has(key));
  await DB.prepare("UPDATE chat_sessions SET last_at = datetime('now', '-31 days') WHERE sid = ?").bind(old.sid).run();
  const kept = await start();
  await send(kept, { text: 'свіже' });
  const kf = (await up(kept, 'k.png', PNG, 'image/png')).data.file_id;
  await send(kept, { files: [kf] });
  await DB.prepare("UPDATE chat_files SET created_at = datetime('now', '-15 days') WHERE id = ?").bind(kf).run();
  // розмова з заявкою: файли й розмова лишаються навіть старі
  await DB.prepare("UPDATE chat_sessions SET last_at = datetime('now', '-40 days') WHERE sid = ?").bind(A.sid).run();
  await DB.prepare("UPDATE chat_files SET created_at = datetime('now', '-40 days') WHERE session_id = (SELECT id FROM chat_sessions WHERE sid = ?)").bind(A.sid).run();
  const r = await call(env, 'POST', '/api/admin/lead-sla', { body: {}, headers: { 'x-lead-key': 'lead-key', noOrigin: true } });
  eq(r.status, 200); ok(r.data.chat.sessions >= 1 && r.data.chat.files >= 2, JSON.stringify(r.data.chat));
  eq(await q1('SELECT id FROM chat_sessions WHERE sid = ?', old.sid), null); ok(!R2.m.has(key));
  eq(await q1('SELECT id FROM chat_files WHERE id = ?', kf), null, 'файл без заявки > 14 діб');
  ok(await q1('SELECT id FROM chat_sessions WHERE sid = ?', kept.sid), 'свіжа розмова лишається');
  ok(await q1('SELECT id FROM chat_sessions WHERE sid = ?', A.sid), 'з заявкою — лишається');
  ok((await q1("SELECT COUNT(*) AS n FROM chat_files WHERE session_id = (SELECT id FROM chat_sessions WHERE sid = ?)", A.sid)).n > 0, 'файли розмови з заявкою — лишаються');
  eq((await poll(old)).status, 404);
});
await it('D1 ≤ 100 параметрів: 150 повідомлень з файлами в опитуванні й адмінці, очищення 150 розмов', async () => {
  const C = await start();
  const sidRow = await q1('SELECT id FROM chat_sessions WHERE sid = ?', C.sid);
  for (let i = 0; i < 150; i++) {
    const r = await DB.prepare("INSERT INTO chat_messages (session_id, role, text) VALUES (?, 'user', ?)").bind(sidRow.id, 'm' + i).run();
    await DB.prepare("INSERT INTO chat_files (id, session_id, message_id, name, mime, kind, size, data) VALUES (?, ?, ?, 'a.png', 'image/png', 'image', 1, x'00')")
      .bind((i + 1000).toString(16).padStart(24, 'b'), sidRow.id, r.meta.last_row_id).run();
  }
  await DB.prepare('UPDATE chat_sessions SET msgs = 150 WHERE id = ?').bind(sidRow.id).run();
  const p = await poll(C);
  eq(p.status, 200); eq(p.data.messages.length, 100); ok(p.data.messages.every(m => m.files.length === 1));
  eq((await call(env, 'GET', '/api/admin/chat?id=' + sidRow.id, { cookie: ck.MGR })).data.messages.length, 150);
  for (let i = 0; i < 150; i++) await DB.prepare("INSERT INTO chat_sessions (sid, token_hash, msgs, last_at) VALUES (?, 'x', 1, datetime('now', '-60 days'))").bind(i.toString(16).padStart(32, 'c')).run();
  await DB.prepare("UPDATE chat_sessions SET last_at = datetime('now', '-60 days') WHERE id = ?").bind(sidRow.id).run();
  const r = await call(env, 'POST', '/api/admin/lead-sla', { body: {}, headers: { 'x-lead-key': 'lead-key', noOrigin: true } });
  eq(r.status, 200); ok(r.data.chat.sessions >= 150, JSON.stringify(r.data.chat));
});
await it('база без міграції 0021: чат — чесний 503, решта API (заявки, бот пошуку, SLA) працює', async () => {
  const e = makeEnv(freshDB(19), { LEADBOT_KEY: KEY });
  const r = await call(e, 'POST', '/api/chat/start', { body: { lang: 'uk' }, headers: { ip: nextIp() } });
  eq(r.status, 503); ok(/0021/.test(r.data.error));
  eq((await call(e, 'GET', '/api/chat/poll', { headers: { 'x-chat-sid': 'a'.repeat(32), 'x-chat-token': 'b'.repeat(64) } })).status, 503);
  eq((await botCall('GET', '/api/bot/chat', undefined, e)).status, 503);
  eq((await botCall('POST', '/api/bot/chat/ping', {}, e)).status, 503);
  eq((await call(e, 'POST', '/api/leads', { body: { phone: '0670000009', name: 'Т' }, headers: { 'x-lead-key': 'lead-key' } })).status, 200);
  eq((await botCall('POST', '/api/bot/partners', { name: 'Бригада Т' }, e)).status, 200);
  const sla = await call(e, 'POST', '/api/admin/lead-sla', { body: {}, headers: { 'x-lead-key': 'lead-key', noOrigin: true } });
  eq(sla.status, 200); eq(sla.data.chat.skipped, 'no_migration');
  // без D1 зовсім
  eq((await call(makeEnv(null), 'POST', '/api/chat/start', { body: {}, headers: { ip: nextIp() } })).status, 503);
});

describe('Чат: ліміт читань без запису в D1');
await it('poll / file / status: потік з однієї адреси → 429 (у памʼяті ізоляту), інша адреса — працює; D1 rate_hits не росте', async () => {
  const c = await start();
  const before = (await q1('SELECT COUNT(*) AS n FROM rate_hits')).n;
  let last = 0;
  for (let i = 0; i < 95; i++) last = (await poll(c)).status;
  eq(last, 429, 'після 90 опитувань за хвилину');
  eq((await q1('SELECT COUNT(*) AS n FROM rate_hits')).n, before, 'опитування не пишуть у rate_hits');
  const other = await start();
  eq((await poll(other)).status, 200);
  // невірний токен теж рахується (перебір не дає безлімітних читань D1)
  const bad = { ...c.h, 'x-chat-token': '0'.repeat(64), ip: nextIp() };
  const codes = new Set();
  for (let i = 0; i < 92; i++) codes.add((await call(env, 'GET', '/api/chat/poll', { headers: bad })).status);
  ok(codes.has(404) && codes.has(429), [...codes].join(','));
  const ip = nextIp();
  let st = 0;
  for (let i = 0; i < 31; i++) st = (await call(env, 'GET', '/api/chat/status', { headers: { ip } })).status;
  eq(st, 429);
  const { hotLimited, hotReset } = await import(new URL('../../functions/_chat.js', import.meta.url));
  const fake = { headers: new Headers({ 'cf-connecting-ip': '10.99.0.1' }) };
  for (let i = 0; i < 120; i++) hotLimited(fake, 'file', 1000);
  ok(hotLimited(fake, 'file', 1000), '121-й файл за хвилину');
  ok(!hotLimited(fake, 'file', 1000 + 61000), 'нова хвилина — знову можна');
  hotReset();
});

// 23.11.2026: воркер опитує чергу кожні 3–5 с. Лічильник у D1 (rate_hits) читав на кожне опитування всі запити за годину й за день
// вичерпав безкоштовний ліміт D1 (5 млн прочитаних рядків); ще ~20 тис. записів на добу давав пінг. Тепер — памʼять ізоляту й рідкий пінг.
await it('воркер: 60 опитувань черги не пишуть у rate_hits і пишуть пінг не частіше ніж раз на 30 с; /ping пише завжди', async () => {
  const C = await import('../../functions/_chat.js');
  C.pingReset();
  const hits = async () => (await q1('SELECT COUNT(*) AS n FROM rate_hits')).n;
  const before = await hits();
  await DB.prepare("UPDATE settings SET value = '1' WHERE key = 'chat_bot_ping'").run();
  let writes = 0;
  for (let i = 0; i < 60; i++) {
    const r = await botCall('GET', '/api/bot/chat?limit=1'); eq(r.status, 200);
    const v = (await q1("SELECT value FROM settings WHERE key = 'chat_bot_ping'")).value;
    if (v !== '1') { writes++; await DB.prepare("UPDATE settings SET value = '1' WHERE key = 'chat_bot_ping'").run(); }
  }
  eq(await hits(), before, 'опитування черги не пишуть у rate_hits');
  eq(writes, 1, 'пінг за серію опитувань записано один раз');
  await botCall('POST', '/api/bot/chat/ping', {});
  ok((await q1("SELECT value FROM settings WHERE key = 'chat_bot_ping'")).value !== '1', 'POST /ping пише одразу');
  eq(await hits(), before, 'пінг теж не пише у rate_hits');
});
await it('черга й пінг читають лише розмови, що чекають відповіді (частковий індекс chat_sessions_pending, міграція 0022)', async () => {
  const plan = sql => DB.db.prepare('EXPLAIN QUERY PLAN ' + sql).all().map(r => r.detail).join(' | ');
  const src = (await import('node:fs')).readFileSync(new URL('../../functions/api/bot/chat/index.js', import.meta.url), 'utf8');
  const cond = "state IN ('bot', 'waiting') AND last_user_id > answered_upto";
  ok(src.includes('WHERE ' + cond), 'умова черги в index.js дослівно як в індексі');
  const p1 = plan(`SELECT * FROM chat_sessions WHERE ${cond} AND COALESCE(handoff_reason, '') <> 'limit' AND (lock_until IS NULL OR lock_until < 5) ORDER BY last_user_at, id LIMIT 15`);
  const p2 = plan(`SELECT COUNT(*) AS n FROM chat_sessions WHERE ${cond}`);
  ok(/chat_sessions_pending/.test(p1) && !/TEMP B-TREE/.test(p1), p1); ok(/chat_sessions_pending/.test(p2), p2);
  // у частковому індексі — лише ті, хто чекає: 40 відповіданих розмов туди не потрапляють
  const n0 = DB.db.prepare(`SELECT COUNT(*) AS n FROM chat_sessions INDEXED BY chat_sessions_pending WHERE ${cond}`).get().n;
  const all = DB.db.prepare('SELECT COUNT(*) AS n FROM chat_sessions').get().n;
  ok(all > n0, `усього розмов ${all}, у черзі ${n0}`);
});
await it('ліміт запитів бота — у памʼяті: понад межу → 429, інша адреса — працює; серія невірних ключів блокує й вірний', async () => {
  const R = await import('../../functions/_rate.js');
  const req = ip => new Request('https://x/', { headers: { 'cf-connecting-ip': ip } });
  let last = false; for (let i = 0; i < 6; i++) last = R.memLimited(req('10.250.0.1'), 't-mem', 5, 3600, 1000);
  eq(last, true); eq(R.memLimited(req('10.250.0.2'), 't-mem', 5, 3600, 1000), false);
  eq(R.memLimited(req('10.250.0.1'), 't-mem', 5, 3600, 1000 + 3600 * 1000), false, 'нове вікно');
  const bad = ip => call(env, 'GET', '/api/bot/chat?limit=1', { headers: { 'x-bot-key': 'wrong-key-' + 'x'.repeat(24), ip, noOrigin: true } });
  const good = ip => call(env, 'GET', '/api/bot/chat?limit=1', { headers: { 'x-bot-key': KEY, ip, noOrigin: true } });
  eq((await good('10.250.1.1')).status, 200);
  for (let i = 0; i < 21; i++) await bad('10.250.1.1');
  eq((await good('10.250.1.1')).status, 429, 'після серії невірних ключів вірний теж 429 (кеш «чисто» скинуто)');
  eq((await good('10.250.1.2')).status, 200);
});

describe('Чат: версії панелі в завантажувачі site-chrome.v1.js');
await it('блок /*chat:v*/ відповідає assets/chat.v1.{js,css} (інакше — python3 tools/chat/ver.py)', async () => {
  const { createHash } = await import('node:crypto');
  const { readFileSync } = await import('node:fs');
  const { ROOT } = await import('./harness.mjs');
  const h = f => createHash('sha1').update(readFileSync(ROOT + '/assets/' + f)).digest('hex').slice(0, 8);
  const sc = readFileSync(ROOT + '/assets/site-chrome.v1.js', 'utf8');
  ok(sc.includes(`var CHV = {js: "${h('chat.v1.js')}", css: "${h('chat.v1.css')}"};`), 'застарілі версії панелі: python3 tools/chat/ver.py');
});

describe('Чат: ліміти розмови, доби й сховища (Михайло 23.11.2026)');
const C = await import('../../functions/_chat.js');
const envL = (vars = {}, r2 = false) => makeEnv(freshDB(), { LEADBOT_KEY: KEY, ...(r2 ? { MEDIA: fakeR2() } : {}), ...vars });
const lastUser = async (e, c) => (await e.DB.prepare('SELECT last_user_id FROM chat_sessions WHERE sid = ?').bind(c.sid).first()).last_user_id;
const tgMsgs = re => bot.calls.filter(c => c.method === 'sendMessage' && re.test(c.text));
const answer = async (e, c, extra = {}) => botCall('POST', '/api/bot/chat', { sid: c.sid, reply_to: await lastUser(e, c), text: 'Відповідь', ...extra }, e);
const queue = e => botCall('GET', '/api/bot/chat?limit=10', undefined, e);
await it('змінні оточення: ціле в межах [min, max], інше — типове значення', async () => {
  eq(C.lim({}).convAnswers, 20); eq(C.lim({}).convMsgs, 30); eq(C.lim({}).dayAnswers, 500); eq(C.lim({}).dayStarts, 300); eq(C.lim({}).voiceConv, 2);
  eq(C.lim({ CHAT_CONV_ANSWERS: '999' }).convAnswers, 200); eq(C.lim({ CHAT_CONV_ANSWERS: '0' }).convAnswers, 1);
  eq(C.lim({ CHAT_CONV_ANSWERS: 'abc' }).convAnswers, 20); eq(C.lim({ CHAT_CONV_ANSWERS: '2.5' }).convAnswers, 20); eq(C.lim({ CHAT_DAY_ANSWERS: ' 42 ' }).dayAnswers, 42);
  eq(C.lim({ CHAT_R2_CAP_GB: '50' }).r2CapGB, 9); eq(C.lim({ CHAT_VOICE_PER_CONV: '0' }).voiceConv, 0);
});
await it('відповідей бота на розмову: до межі — працює; на межі — waiting/limit, системне «Далі відповість менеджер» і одне сповіщення; далі — 409, черги немає', async () => {
  const e = envL({ CHAT_CONV_ANSWERS: '3' }); C.dayReset();
  const c = await start(e);
  for (let i = 0; i < 2; i++) {
    await send(c, { text: 'питання ' + i }, e);
    const q = (await queue(e)).data;
    eq(q.items.length, 1); eq(q.items[0].channel, 'web'); eq(q.items[0].budget.answers_left, 3 - i); eq(q.items[0].budget.voice_left, 2); eq(q.items[0].budget.msgs_left, 30 - i - 1);
    const r = await answer(e, c); eq(r.status, 200); eq(r.data.limit, null); eq(r.data.state, 'bot');
  }
  await send(c, { text: 'третє' }, e);
  bot.reset();
  const r3 = await answer(e, c);
  eq(r3.status, 200); eq(r3.data.limit, 'conv'); eq(r3.data.state, 'waiting');
  eq(tgMsgs(/ліміт розмови/).length, 2, 'одне сповіщення (двом адресатам)');
  const p = (await poll(c, 0, e)).data;
  eq(p.limit, 'conv'); eq(p.state, 'waiting');
  const sys = p.messages.filter(m => m.role === 'system');
  eq(sys.length, 1); ok(/Далі вам відповість менеджер/.test(sys[0].text));
  // нові повідомлення відвідувача зберігаються для менеджера, бот їх не отримує
  bot.reset();
  const s4 = await send(c, { text: 'а ще?' }, e);
  eq(s4.status, 200); eq(s4.data.limit, 'conv'); eq(s4.data.state, 'waiting');
  eq((await queue(e)).data.items.length, 0, 'розмова на стелі не в черзі');
  eq(bot.calls.filter(x => x.method === 'sendMessage' && /ліміт/.test(x.text)).length, 0, 'повторного сповіщення немає');
  const r4 = await answer(e, c); eq(r4.status, 409); eq(r4.data.limit, 'conv');
  eq((await poll(c, 0, e)).data.messages.filter(m => m.role === 'system').length, 1, 'системне — один раз');
  // адмінка: позначка «ліміт»
  const ow = await addClient(e, { id: 111, name: 'Власник' }); const ck2 = await login(e, ow); await call(e, 'GET', '/api/me', { cookie: ck2 });
  const sid = (await e.DB.prepare('SELECT id FROM chat_sessions WHERE sid = ?').bind(c.sid).first()).id;
  const card = await call(e, 'GET', '/api/admin/chat?id=' + sid, { cookie: ck2 });
  eq(card.data.session.handoff_reason, 'limit'); ok(/Ліміт чату/.test(card.data.session.handoff_label));
  eq((await call(e, 'GET', '/api/admin/chat', { cookie: ck2 })).data.storage, null, 'без R2 — рядка «Сховище» немає');
});
await it('повідомлень відвідувача на розмову: 31-ше (CHAT_CONV_MSGS) — менеджеру; людина в розмові (staff) — без ліміту', async () => {
  const e = envL({ CHAT_CONV_MSGS: '3' });
  const c = await start(e);
  for (let i = 0; i < 3; i++) eq((await send(c, { text: 'm' + i }, e)).data.limit, null);
  bot.reset();
  const r = await send(c, { text: 'm3' }, e);
  eq(r.status, 200); eq(r.data.limit, 'conv'); eq(r.data.state, 'waiting'); eq(tgMsgs(/ліміт розмови/).length, 2);
  eq((await e.DB.prepare('SELECT handoff_reason FROM chat_sessions WHERE sid = ?').bind(c.sid).first()).handoff_reason, 'limit');
  const s = await start(e);
  for (let i = 0; i < 3; i++) await send(s, { text: 'x' + i }, e);
  await e.DB.prepare("UPDATE chat_sessions SET state = 'staff' WHERE sid = ?").bind(s.sid).run();
  const st = await send(s, { text: 'людина відповідає' }, e);
  eq(st.data.state, 'staff'); eq(st.data.limit, null);
});
await it('голос: не більше 2 голосових відповідей на розмову — третє аудіо не зберігаємо, текст лишається', async () => {
  const e = envL();
  const c = await start(e);
  const audio = { mime: 'audio/ogg', data: Buffer.from(OGG).toString('base64'), dur: 3 };
  for (let i = 0; i < 3; i++) {
    await send(c, { text: 'голос ' + i }, e);
    const r = await answer(e, c, { audio });
    eq(r.status, 200); eq(!!r.data.audio_dropped, i === 2, 'відповідь ' + (i + 1));
  }
  const n = await e.DB.prepare("SELECT COUNT(*) AS n FROM chat_files WHERE role = 'bot'").first();
  eq(n.n, 2);
  await send(c, { text: 'ще' }, e);
  eq((await queue(e)).data.items[0].budget.voice_left, 0);
  eq((await answer(e, c, { text: null, audio })).status, 422, 'лише аудіо понад межу — порожня відповідь');
});
await it('добова стеля відповідей бота: черга порожня з budget 0, 409 day, віконце — офлайн «залиште номер», одне сповіщення; наступна доба — знову', async () => {
  const e = envL({ CHAT_DAY_ANSWERS: '2' }); C.dayReset();
  const cs = [await start(e), await start(e), await start(e)];
  for (const c of cs) await send(c, { text: 'привіт' }, e);
  eq((await answer(e, cs[0])).status, 200); eq((await answer(e, cs[1])).status, 200);
  bot.reset();
  const q = (await queue(e)).data;
  eq(q.items.length, 0); eq(q.budget.day_answers_left, 0); eq(q.budget.day_answers_max, 2);
  const r = await answer(e, cs[2]); eq(r.status, 409); eq(r.data.limit, 'day');
  eq(tgMsgs(/Добовий ліміт чату/).length, 2, 'одне сповіщення двом адресатам');
  await queue(e); await answer(e, cs[2]);
  eq(tgMsgs(/Добовий ліміт чату/).length, 2, 'не повторюється');
  C.dayReset();
  await botCall('POST', '/api/bot/chat/ping', {}, e);
  const st = await call(e, 'GET', '/api/chat/status', { headers: { ip: nextIp() } });
  eq(st.data.limit, 'day'); eq(st.data.online, false);
  const p = (await poll(cs[2], 0, e)).data; eq(p.limit, 'day'); eq(p.online, false);
  eq((await send(cs[2], { text: 'ау' }, e)).status, 200, 'повідомлення зберігаються для менеджера');
  // наступна доба за Києвом: лічильник — новий ключ (вчорашній рядок не заважає)
  const today = C.DAY_KEY('answers');
  await e.DB.prepare('UPDATE settings SET key = ? WHERE key = ?').bind(C.DAY_KEY('answers', new Date(Date.now() - 86400000)), today).run();
  C.dayReset();
  eq((await queue(e)).data.items.length, 1); eq((await answer(e, cs[2])).status, 200);
  // очищення прибирає лічильники старші за 3 доби
  await e.DB.prepare("INSERT INTO settings (key, value) VALUES ('chat_day|2000-01-01|answers', '9')").run();
  await C.runChatCleanup(e);
  eq(await e.DB.prepare("SELECT value FROM settings WHERE key = 'chat_day|2000-01-01|answers'").first(), null);
});
await it('добова стеля нових розмов (CHAT_DAY_STARTS) і з однієї адреси: 429 {day_full | ip_full, alt}; спам з багатьох адрес теж упирається в добову стелю', async () => {
  const e = envL({ CHAT_DAY_STARTS: '4' });
  bot.reset();
  const rs = [];
  for (let i = 0; i < 6; i++) rs.push(await start(e, { lang: 'uk' }, '10.90.0.' + (i + 1)));
  eq(rs.map(r => r.status), [200, 200, 200, 200, 429, 429]);
  eq(rs[4].day_full, true); ok(/t\.me/.test(rs[4].alt.telegram));
  eq(tgMsgs(/Добовий ліміт чату/).length, 2, 'одне сповіщення');
  const e2 = envL({ CHAT_IP_STARTS: '2' });
  const ip = '10.91.0.1';
  eq((await start(e2, { lang: 'uk' }, ip)).status, 200); eq((await start(e2, { lang: 'uk' }, ip)).status, 200);
  const third = await start(e2, { lang: 'uk' }, ip); eq(third.status, 429); eq(third.ip_full, true);
  await e2.DB.prepare("UPDATE rate_hits SET created_at = created_at - 90000 WHERE bucket = 'chat-start-d'").run();
  await e2.DB.prepare("UPDATE rate_hits SET created_at = created_at - 90000 WHERE bucket = 'chat-start'").run();
  eq((await start(e2, { lang: 'uk' }, ip)).status, 200, 'за добу — знову');
});
await it('повідомлень з адреси за добу (CHAT_IP_MSGS) і файлів в одному повідомленні (≤ 5)', async () => {
  const e = envL({ CHAT_IP_MSGS: '10' });
  const ip = '10.92.0.1';
  const a = await start(e, { lang: 'uk' }, ip), b = await start(e, { lang: 'uk' }, ip);
  let last;
  for (let i = 0; i < 6; i++) await send(a, { text: 'a' + i }, e);
  for (let i = 0; i < 5; i++) last = await send(b, { text: 'b' + i }, e);
  eq(last.status, 429, '11-те з однієї адреси за добу');
  const c = await start(e);
  const ids = [];
  for (let i = 0; i < 6; i++) ids.push((await up(c, `p${i}.png`, PNG, 'image/png', e)).data.file_id);
  const r = await send(c, { files: ids }, e);
  eq(r.status, 400); eq(r.data.too_many_files, true); eq(r.data.max, 5);
  eq((await send(c, { files: ids.slice(0, 5) }, e)).status, 200);
});
await it('сховище R2: 10 / 50 МБ; ≥ 80 % стелі — одне сповіщення; на стелі великі — 413 store_full, малі — у D1 (одне сповіщення); адмінка «Сховище»', async () => {
  const e = envL({ CHAT_R2_CAP_GB: '1' }, true); C.r2Reset();
  const c = await start(e);
  eq(c.limits, { file: 10 * 1024 * 1024, session: 50 * 1024 * 1024, r2: true });
  const sess = (await e.DB.prepare('SELECT id FROM chat_sessions WHERE sid = ?').bind(c.sid).first()).id;
  const fill = async n => e.DB.prepare("INSERT INTO chat_files (id, session_id, name, mime, kind, size, r2_key) VALUES (?, ?, 'old.pdf', 'application/pdf', 'pdf', ?, 'chat/x/' || ?)")
    .bind(Math.random().toString(16).slice(2).padEnd(24, '0').slice(0, 24), sess, n, String(n)).run();
  await fill(0.85 * 1024 ** 3); C.r2Reset(); bot.reset();
  const ok1 = await up(c, 'a.pdf', pad(PDF, 2 * 1024 * 1024), 'application/pdf', e);
  eq(ok1.status, 200); ok((await e.DB.prepare('SELECT r2_key FROM chat_files WHERE id = ?').bind(ok1.data.file_id).first()).r2_key, 'ще є місце — у R2');
  eq(tgMsgs(/заповнене на/).length, 2);
  await up(c, 'b.pdf', pad(PDF, 1024), 'application/pdf', e);
  eq(tgMsgs(/заповнене на/).length, 2, '80 % — один раз');
  await fill(0.15 * 1024 ** 3); C.r2Reset(); bot.reset();
  const big = await up(c, 'big.pdf', pad(PDF, 3 * 1024 * 1024), 'application/pdf', e);
  eq(big.status, 413); eq(big.data.store_full, true); eq(big.data.max, 1.5 * 1024 * 1024); ok(/t\.me/.test(big.data.alt.telegram));
  eq(tgMsgs(/Стеля сховища/).length, 2);
  const small = await up(c, 's.png', PNG, 'image/png', e);
  eq(small.status, 200);
  const row = await e.DB.prepare('SELECT r2_key, data FROM chat_files WHERE id = ?').bind(small.data.file_id).first();
  ok(!row.r2_key && row.data, 'малий файл на стелі — у D1, не падаємо');
  eq(tgMsgs(/Стеля сховища/).length, 2, 'стеля — одне сповіщення');
  const st = await call(e, 'GET', '/api/chat/status', { headers: { ip: nextIp() } });
  eq(st.data.limits.store_full, true); eq(st.data.limits.file, 1.5 * 1024 * 1024);
  const ow = await addClient(e, { id: 111, name: 'Власник' }); const ck2 = await login(e, ow); await call(e, 'GET', '/api/me', { cookie: ck2 });
  const adm = (await call(e, 'GET', '/api/admin/chat', { cookie: ck2 })).data;
  eq(adm.storage.cap, 1024 ** 3); ok(adm.storage.used >= 1024 ** 3);
  // місце звільнилось (< 70 %) — сповіщення знову можливі
  await e.DB.prepare("DELETE FROM chat_files WHERE name = 'old.pdf'").run(); C.r2Reset();
  eq((await up(c, 'c.pdf', pad(PDF, 2 * 1024 * 1024), 'application/pdf', e)).status, 200);
  eq(await e.DB.prepare("SELECT key FROM settings WHERE key IN ('chat_r2_80', 'chat_r2_cap')").first(), null);
  C.r2Reset();
});
await it('очищення: файли розмов із заявкою — через 180 діб (і з R2), молодші — лишаються', async () => {
  const e = envL({}, true); C.r2Reset();
  const c = await start(e);
  await send(c, { text: 'з номером' }, e);
  eq((await call(e, 'POST', '/api/chat/contact', { body: { phone: '+380671112233' }, headers: c.h })).status, 200);
  const f1 = (await up(c, 'a.png', PNG, 'image/png', e)).data.file_id, f2 = (await up(c, 'b.png', PNG, 'image/png', e)).data.file_id;
  await send(c, { files: [f1, f2] }, e);
  const k1 = (await e.DB.prepare('SELECT r2_key FROM chat_files WHERE id = ?').bind(f1).first()).r2_key;
  await e.DB.prepare("UPDATE chat_files SET created_at = datetime('now', '-181 days') WHERE id = ?").bind(f1).run();
  await e.DB.prepare("UPDATE chat_files SET created_at = datetime('now', '-100 days') WHERE id = ?").bind(f2).run();
  ok(e.MEDIA.m.has(k1));
  await C.runChatCleanup(e);
  ok(!e.MEDIA.m.has(k1), 'обʼєкт видалено з R2');
  eq(await e.DB.prepare('SELECT id FROM chat_files WHERE id = ?').bind(f1).first(), null);
  ok(await e.DB.prepare('SELECT id FROM chat_files WHERE id = ?').bind(f2).first(), 'молодший за 180 діб — лишається');
});

if (process.argv[1] && process.argv[1].endsWith('chat.mjs')) process.exit(report() ? 1 : 0);
