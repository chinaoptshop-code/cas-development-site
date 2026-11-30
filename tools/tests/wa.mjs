// Тести WhatsApp Cloud API (29.11.2026, functions/_wa.js, functions/api/wa/webhook.js, functions/api/auth/wa/*, migrations/0026; README адмінки,
// розділ 28): усе вимкнено без секретів, перевірка вебхука Meta, підпис X-Hub-Signature-256, ідемпотентність, вхід кодом «CAS-123456»
// (привʼязка до браузера, ліміти), помічник у WhatsApp (розмова channel = whatsapp, черга воркера, 24-годинне вікно, файли), відповідь людини
// з адмінки й з Telegram у WhatsApp, стеля розмов місяця WA_MONTH_CONVS. Graph API — мок стенду (wa.calls, https://wa.test), до Meta — жодного
// запиту. Номери й імена — вигадані. Окремо: node tools/tests/wa.mjs
import { addClient, bot, call, describe, eq, freshDB, it, login, makeEnv, ok, report, wa } from './harness.mjs';
import { webhookSecret } from '../../functions/_alerts.js';
import { guessLang, monthCap, waOn } from '../../functions/_wa.js';
import { qrMatrix, qrSvg } from '../../functions/_qr.js';

const WA = { WA_TOKEN: 'test-token', WA_PHONE_ID: '1000001', WA_VERIFY_TOKEN: 'verify-test-123', WA_APP_SECRET: 'app-secret-test', WA_NUMBER: '380000000001', WA_API_BASE: 'https://wa.test' };
const KEY = 'k'.repeat(40);
const env = makeEnv(freshDB(), { ...WA, LEADBOT_KEY: KEY, ALERTS_TEST_CLOCK: '1' });
const DB = env.DB;
const q1 = (sql, ...a) => DB.prepare(sql).bind(...a).first();
const qa = async (sql, ...a) => (await DB.prepare(sql).bind(...a).all()).results;
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sign = async (raw, secret = WA.WA_APP_SECRET) => {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return 'sha256=' + hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(raw)));
};
let MID = 0;
const msgOf = (from, text, extra = {}) => ({ from, id: 'wamid.in' + (++MID), timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text }, ...extra });
const payload = (msgs, name = 'Клієнт Тест', phoneId = WA.WA_PHONE_ID) => ({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages',
  value: { messaging_product: 'whatsapp', metadata: { display_phone_number: WA.WA_NUMBER, phone_number_id: phoneId }, contacts: msgs.map(m => ({ wa_id: m.from, profile: { name } })), messages: msgs } }] }] });
const hook = async (obj, e = env, sig = null) => {
  const raw = JSON.stringify(obj);
  return call(e, 'POST', '/api/wa/webhook', { raw, headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig ?? await sign(raw), noOrigin: true, ip: '10.66.0.1' } });
};
const sentTo = to => wa.calls.filter(c => /\/messages$/.test(c.path) && c.body && c.body.to === to);
const cookieOf = r => (r.headers.get('set-cookie') || '').split(';')[0];
const FROM = '380671112233';

describe('WhatsApp: вимкнено без секретів');
await it('без будь-якого з WA_* — /api/config whatsapp: false, вебхук і вхід — 503, жодного запиту до Graph', async () => {
  const e0 = makeEnv(freshDB(), {});
  eq((await call(e0, 'GET', '/api/config')).data.whatsapp, false);
  eq((await call(e0, 'GET', '/api/wa/webhook?hub.mode=subscribe&hub.verify_token=x&hub.challenge=1')).status, 503);
  eq((await call(e0, 'POST', '/api/auth/wa/start', { body: {} })).status, 503);
  for (const k of Object.keys(WA).filter(k => k !== 'WA_API_BASE')) eq(waOn({ ...WA, [k]: '' }), false, k);
  eq(waOn({ ...WA, WA_NUMBER: 'abc' }), false, 'номер — цифри');
  eq((await call(env, 'GET', '/api/config')).data.whatsapp, true, 'з усіма — true');
  wa.reset();
  const e1 = makeEnv(freshDB(), { ...WA, WA_APP_SECRET: '' });
  eq((await hook(payload([msgOf(FROM, 'Привіт')]), e1)).status, 503);
  eq(wa.calls.length, 0);
});

describe('WhatsApp: вебхук — перевірка Meta, підпис, ідемпотентність');
await it('GET: вірний verify_token → challenge текстом; чужий токен, не subscribe, нецифровий challenge — 403', async () => {
  const r = await call(env, 'GET', `/api/wa/webhook?hub.mode=subscribe&hub.verify_token=${WA.WA_VERIFY_TOKEN}&hub.challenge=987654321`);
  eq([r.status, r.text], [200, '987654321']);
  eq((await call(env, 'GET', '/api/wa/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1')).status, 403);
  eq((await call(env, 'GET', `/api/wa/webhook?hub.mode=unsubscribe&hub.verify_token=${WA.WA_VERIFY_TOKEN}&hub.challenge=1`)).status, 403);
  eq((await call(env, 'GET', `/api/wa/webhook?hub.mode=subscribe&hub.verify_token=${WA.WA_VERIFY_TOKEN}&hub.challenge=<script>`)).status, 403);
});
await it('POST без підпису, з чужим ключем, з підписом іншого тіла — 401, нічого не збережено', async () => {
  const obj = payload([msgOf(FROM, 'Підробка')]), raw = JSON.stringify(obj);
  eq((await hook(obj, env, '')).status, 401);
  eq((await hook(obj, env, await sign(raw, 'інший-секрет'))).status, 401);
  eq((await hook(obj, env, await sign(raw + ' '))).status, 401);
  eq((await hook(obj, env, 'sha1=' + 'a'.repeat(40))).status, 401);
  eq((await q1("SELECT COUNT(*) AS n FROM chat_sessions WHERE channel = 'whatsapp'")).n, 0);
});
await it('повтор того самого повідомлення (Meta доставляє вдруге) — без дубля; чужий phone_number_id — ігноруємо; статуси доставки — ігноруємо', async () => {
  const m = msgOf('380671110001', 'Добрий день, скільки коштує ремонт?');
  eq((await hook(payload([m]))).status, 200);
  eq((await hook(payload([m]))).data.r, ['dup']);
  eq((await qa("SELECT m.id FROM chat_messages m JOIN chat_sessions s ON s.id = m.session_id WHERE s.wa_id = '380671110001' AND m.role = 'user'")).length, 1);
  const other = await hook(payload([msgOf('380671110002', 'Чужий номер')], 'X', '999'));
  eq(other.data.n, 0);
  eq((await hook({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { statuses: [{ id: 'x', status: 'read' }] } }] }] })).data.n, 0);
  eq((await hook({ object: 'zzz' })).status, 200);
});

describe('WhatsApp: вхід на сайт кодом');
let wl, code;
await it('start: код «CAS-» + 6 цифр, посилання wa.me з кодом, QR (SVG лише з фігур), cookie cas_wl (HttpOnly, шлях /api/auth/wa)', async () => {
  const r = await call(env, 'POST', '/api/auth/wa/start', { body: { lang: 'de' }, headers: { ip: '10.66.1.1' } });
  eq(r.status, 200);
  ok(/^CAS-\d{6}$/.test(r.data.code), r.data.code);
  eq(r.data.link, `https://wa.me/${WA.WA_NUMBER}?text=${encodeURIComponent(r.data.code)}`);
  ok(/^<svg [^>]+><rect [^>]+\/><path d="[Mhvz0-9 -]+" fill="#000"\/><\/svg>$/.test(r.data.qr), 'SVG без тексту');
  const sc = r.headers.get('set-cookie');
  ok(/^cas_wl=[0-9a-f]{64}; Path=\/api\/auth\/wa; HttpOnly; Secure; SameSite=Lax; Max-Age=600$/.test(sc), sc);
  wl = cookieOf(r); code = r.data.code;
  eq((await call(env, 'GET', '/api/auth/wa/status?code=' + code, { cookie: wl })).data.status, 'pending');
});
await it('клієнт надсилає код зі свого WhatsApp → вхід підтверджено з номером відправника, відповідь мовою входу (de); сесію забирає лише цей браузер і лише раз', async () => {
  wa.reset();
  eq((await call(env, 'GET', '/api/auth/wa/status?code=' + code, { cookie: 'cas_wl=' + 'f'.repeat(64) })).status, 403, 'чужий браузер — ні');
  eq((await call(env, 'GET', '/api/auth/wa/status?code=' + code)).status, 403, 'без cookie — ні');
  const r = await hook(payload([msgOf('380509998877', 'Мій код ' + code.toLowerCase())]));
  eq(r.data.r, ['ok']);
  ok(/Anmeldung bestätigt/.test(sentTo('380509998877')[0].body.text.body), 'відповідь німецькою');
  const s = await call(env, 'GET', '/api/auth/wa/status?code=' + code, { cookie: wl });
  eq(s.data.status, 'ok');
  eq([s.data.client.phone, s.data.client.provider], ['+380509998877', 'phone']);
  ok(/cas_s=/.test(s.headers.get('set-cookie') || ''), 'сесія');
  eq((await q1("SELECT phone_verified FROM clients WHERE provider = 'phone' AND provider_id = '+380509998877'")).phone_verified, '+380509998877', 'номер підтверджено');
  eq((await call(env, 'GET', '/api/auth/wa/status?code=' + code, { cookie: wl })).data.status, 'used', 'вдруге — ні');
  eq((await q1("SELECT COUNT(*) AS n FROM chat_sessions WHERE wa_id = '380509998877'")).n, 0, 'код — не розмова з помічником');
});
await it('невідомий / застарілий код — відповідь «не знайдено», вхід не підтверджено; підбір з одного номера — не більше 10 на годину; старт — 5 на годину з адреси', async () => {
  wa.reset();
  const r = await call(env, 'POST', '/api/auth/wa/start', { body: {}, headers: { ip: '10.66.1.2' } });
  await DB.prepare("UPDATE wa_logins SET expires_at = 1 WHERE code = ?").bind(r.data.code.slice(4)).run();
  await hook(payload([msgOf('380509998800', r.data.code)]));
  ok(/не знайдено/.test(sentTo('380509998800')[0].body.text.body));
  eq((await call(env, 'GET', '/api/auth/wa/status?code=' + r.data.code, { cookie: cookieOf(r) })).data.status, 'expired');
  const outs = [];
  for (let i = 0; i < 11; i++) outs.push((await hook(payload([msgOf('380509998801', 'CAS-' + String(100000 + i))]))).data.r[0]);
  eq(outs.slice(-1), ['limited']);
  for (let i = 0; i < 5; i++) eq((await call(env, 'POST', '/api/auth/wa/start', { body: {}, headers: { ip: '10.66.1.9' } })).status, 200);
  eq((await call(env, 'POST', '/api/auth/wa/start', { body: {}, headers: { ip: '10.66.1.9' } })).status, 429);
});

describe('WhatsApp: помічник — розмова в черзі воркера, 24-годинне вікно, файли, людина');
let SID, S;
await it('перше повідомлення → розмова channel = whatsapp (мова з тексту), «нова розмова» в Telegram з номером, у черзі воркера — channel', async () => {
  bot.reset(); wa.reset();
  await hook(payload([msgOf(FROM, 'Добрий день! Хочу ремонт квартири 60 м²')], 'Олена Тест'));
  S = await q1("SELECT * FROM chat_sessions WHERE wa_id = ?", FROM); SID = S.id;
  eq([S.channel, S.lang, S.page, S.state], ['whatsapp', 'uk', '/whatsapp', 'bot']);
  ok(S.wa_last_in > 0);
  const n = bot.calls.find(c => c.method === 'sendMessage' && /Нова розмова у WhatsApp/.test(c.text));
  ok(n && n.text.includes('WhatsApp +' + FROM), n && n.text);
  const q = await call(env, 'GET', '/api/bot/chat?limit=5', { headers: { 'x-bot-key': KEY, noOrigin: true, ip: '10.200.0.1' } });
  const it0 = q.data.items.find(x => x.sid === S.sid);
  ok(it0 && it0.channel === 'whatsapp' && it0.pending[0].text.includes('60 м²'), JSON.stringify(q.data.items.map(x => x.channel)));
  ok(!JSON.stringify(it0).includes(FROM), 'номер воркеру не віддаємо');
  eq(guessLang('Здравствуйте, сколько стоит ремонт?'), 'ru'); eq(guessLang('Hello'), 'en'); eq(guessLang('مرحبا'), 'ar');
});
await it('відповідь воркера → у WhatsApp (текст), wa_status sent; поза 24 год — не надсилаємо, «вікно закрите»', async () => {
  wa.reset();
  const last = (await q1('SELECT last_user_id FROM chat_sessions WHERE id = ?', SID)).last_user_id;
  const r = await call(env, 'POST', '/api/bot/chat', { body: { sid: S.sid, reply_to: last, text: 'Вітаю! Ремонт — від $550/м².' }, headers: { 'x-bot-key': KEY, noOrigin: true, ip: '10.200.0.1' } });
  eq(r.status, 200);
  const out = sentTo(FROM);
  eq(out.length, 1); eq(out[0].body.text.body, 'Вітаю! Ремонт — від $550/м².');
  ok(wa.calls.every(c => c.auth === 'Bearer test-token'), 'токен у заголовку');
  eq((await q1('SELECT wa_status FROM chat_messages WHERE id = ?', r.data.id)).wa_status, 'sent');
  const adm = await addClient(env, { id: 111, name: 'Власник' }); const ck = await login(env, adm); await call(env, 'GET', '/api/me', { cookie: ck });
  await DB.prepare('UPDATE chat_sessions SET wa_last_in = wa_last_in - 90000 WHERE id = ?').bind(SID).run();
  wa.reset();
  const s2 = await call(env, 'POST', '/api/admin/chat', { cookie: ck, body: { id: SID, text: 'Ми передзвонимо' } });
  eq(s2.status, 200);
  eq(sentTo(FROM).length, 0, 'поза вікном — нічого');
  eq((await q1('SELECT wa_status FROM chat_messages WHERE id = ?', s2.data.id)).wa_status, 'window_closed');
  const view = await call(env, 'GET', '/api/admin/chat?id=' + SID, { cookie: ck });
  ok(view.data.session.channel === 'whatsapp' && view.data.session.wa === '+' + FROM && view.data.messages.some(m => m.wa_status === 'window_closed'), 'адмінка бачить канал і стан');
  env._ck = ck;
});
await it('людина з адмінки (у вікні) — текст і файл (завантаження в Graph /media → image); з Telegram reply — теж у WhatsApp', async () => {
  await hook(payload([msgOf(FROM, 'Так, чекаю')]));
  wa.reset();
  const JPG = new Uint8Array(300); JPG.set([0xff, 0xd8, 0xff, 0xe0]);
  const up = await call(env, 'POST', '/api/admin/chat-upload', { cookie: env._ck, raw: Buffer.from(JPG), headers: { 'content-type': 'image/jpeg', 'x-chat-id': String(SID), 'x-file-name': 'plan.jpg' } });
  eq(up.status, 200);
  const r = await call(env, 'POST', '/api/admin/chat', { cookie: env._ck, body: { id: SID, text: 'Ось приклад', files: [up.data.file_id] } });
  eq(r.status, 200);
  const media = wa.calls.find(c => /\/media$/.test(c.path));
  ok(media && media.body.form && media.body.type === 'image/jpeg', 'файл у Graph');
  const msgs = sentTo(FROM);
  eq(msgs.map(m => m.body.type), ['image', 'text']);
  ok(msgs[0].body.image.id === 'up' + (wa.calls.indexOf(media) + 1));
  wa.reset();
  const secret = await webhookSecret(env);
  await call(env, 'POST', '/api/tg/webhook', { body: { message: { message_id: 77, chat: { id: 111, type: 'private' }, from: { id: 111 }, text: 'Набираю вас за 5 хв',
    reply_to_message: { message_id: 76, from: { id: 123, is_bot: true }, text: 'Нова розмова', reply_markup: { inline_keyboard: [[{ text: 'x', callback_data: `c:${SID}:b` }]] } } } },
    headers: { 'x-telegram-bot-api-secret-token': secret, noOrigin: true } });
  eq(sentTo(FROM).map(m => m.body.text && m.body.text.body), ['Набираю вас за 5 хв'], 'з Telegram — у WhatsApp');
});
await it('вхідне фото: метадані Graph → розмір і тип ДО завантаження, сигнатура після; завеликий — не завантажуємо, людина бачить примітку', async () => {
  const JPG = new Uint8Array(500); JPG.set([0xff, 0xd8, 0xff, 0xe0]);
  wa.media = { 'm-ok': { mime: 'image/jpeg', bytes: JPG }, 'm-big': { mime: 'image/jpeg', bytes: new Uint8Array(10), size: 50 * 1024 * 1024 },
    'm-fake': { mime: 'image/jpeg', bytes: new TextEncoder().encode('<html><script>x</script></html>') } };
  wa.reset();
  await hook(payload([msgOf(FROM, null, { type: 'image', text: undefined, image: { id: 'm-ok', mime_type: 'image/jpeg', caption: 'Кухня зараз' } })]));
  const f = await q1("SELECT * FROM chat_files WHERE session_id = ? AND role = 'user' ORDER BY created_at DESC LIMIT 1", SID);
  ok(f && f.message_id && f.size === 500 && f.mime === 'image/jpeg', JSON.stringify(f && { size: f.size, mime: f.mime }));
  ok((await q1('SELECT text FROM chat_messages WHERE id = ?', f.message_id)).text === 'Кухня зараз', 'підпис фото — текст');
  wa.reset();
  await hook(payload([msgOf(FROM, null, { type: 'image', text: undefined, image: { id: 'm-big' } })]));
  ok(!wa.calls.some(c => c.path.startsWith('dl/')), 'великий — не завантажували');
  ok(/файл не прийнято: завеликий/.test((await q1("SELECT text FROM chat_messages WHERE session_id = ? AND role = 'user' ORDER BY id DESC LIMIT 1", SID)).text));
  await hook(payload([msgOf(FROM, null, { type: 'document', text: undefined, document: { id: 'm-fake', filename: 'x.jpg', mime_type: 'image/jpeg' } })]));
  ok(/не відповідає типу/.test((await q1("SELECT text FROM chat_messages WHERE session_id = ? AND role = 'user' ORDER BY id DESC LIMIT 1", SID)).text));
});
await it('«потрібна людина» з WhatsApp → заявка CRM з номером з WhatsApp (source whatsapp); повторно — та сама', async () => {
  const s = await q1('SELECT * FROM chat_sessions WHERE id = ?', SID);
  await DB.prepare("UPDATE chat_sessions SET state = 'bot' WHERE id = ?").bind(SID).run();
  const last = s.last_user_id;
  const r = await call(env, 'POST', '/api/bot/chat', { body: { sid: s.sid, reply_to: last, text: 'Передаю менеджеру.', handoff: true, handoff_reason: 'asks_human' }, headers: { 'x-bot-key': KEY, noOrigin: true, ip: '10.200.0.1' } });
  eq(r.status, 200);
  const o = await q1('SELECT o.* FROM orders o JOIN chat_sessions s ON s.order_id = o.id WHERE s.id = ?', SID);
  ok(o, 'заявка є');
  eq([o.source, o.phone, o.form], ['whatsapp', '+' + FROM, 'whatsapp']);
});

describe('WhatsApp: стеля розмов за місяць (WA_MONTH_CONVS)');
await it('типово 900; на стелі нова розмова — одне «залиште номер / напишіть у Telegram», бот не отримує її, адмінам — одне сповіщення', async () => {
  eq(monthCap({}), 900); eq(monthCap({ WA_MONTH_CONVS: '50' }), 50); eq(monthCap({ WA_MONTH_CONVS: 'abc' }), 900);
  const e = makeEnv(freshDB(), { ...WA, WA_MONTH_CONVS: '2', LEADBOT_KEY: KEY });
  await hook(payload([msgOf('380670000001', 'Перша')]), e);
  await hook(payload([msgOf('380670000002', 'Друга')]), e);
  bot.reset(); wa.reset();
  await hook(payload([msgOf('380670000003', 'Третя')]), e);
  await hook(payload([msgOf('380670000003', 'Ще раз')]), e);
  await hook(payload([msgOf('380670000004', 'Четверта')]), e);
  eq(sentTo('380670000003').length, 1, 'шаблон — один раз');
  ok(/Telegram/.test(sentTo('380670000003')[0].body.text.body));
  const s = await e.DB.prepare("SELECT state, handoff_reason FROM chat_sessions WHERE wa_id = '380670000003'").first();
  eq([s.state, s.handoff_reason], ['waiting', 'limit']);
  const q = await call(e, 'GET', '/api/bot/chat?limit=10', { headers: { 'x-bot-key': KEY, noOrigin: true, ip: '10.200.0.2' } });
  eq(q.data.items.length, 2, 'у черзі — лише дві перші');
  eq(bot.calls.filter(c => c.method === 'sendMessage' && /стеля розмов/.test(c.text)).length / 2, 1, 'одне сповіщення (кожному адресату)');
  const k = (await e.DB.prepare("SELECT value FROM settings WHERE key LIKE 'wa_month|%|convs'").first()).value;
  eq(Number(k), 2);
  // друге повідомлення того ж клієнта в межах 24 год — та сама розмова, не нова
  await hook(payload([msgOf('380670000001', 'Ще питання')]), e);
  eq(Number((await e.DB.prepare("SELECT value FROM settings WHERE key LIKE 'wa_month|%|convs'").first()).value), 2);
});

describe('WhatsApp: QR-код');
await it('матриця: розмір версії, шукачі в трьох кутах, таймінг; SVG лише з чисел', async () => {
  const m = qrMatrix('https://wa.me/380000000001?text=CAS-123456');
  eq(m.length, 29, '42 байти — версія 3, рівень M');
  const finder = (x, y) => [0, 6].every(d => m[y][x + d] && m[y + d][x] && m[y + 6][x + d] && m[y + d][x + 6]) && m[y + 3][x + 3] && !m[y + 1][x + 1];
  ok(finder(0, 0) && finder(22, 0) && finder(0, 22), 'шукачі');
  for (let i = 8; i < 21; i++) eq(m[6][i], i % 2 === 0);
  ok(!/[a-zA-Z]{3,}/.test(qrSvg('<script>').replace(/<\/?(svg|rect|path)\b|xmlns="http:\/\/www\.w3\.org\/2000\/svg"|width|height|viewBox|shape-rendering="crispEdges"|fill|"#fff"|"#000"|"100%"/g, '')), 'без тексту');
});

describe('WhatsApp: до migrations/0026');
await it('без нових таблиць: черга воркера й відповідь людини працюють як раніше (channel web), вебхук не падає', async () => {
  const e = makeEnv(freshDB(25), { ...WA, LEADBOT_KEY: KEY });
  const st = await call(e, 'POST', '/api/chat/start', { body: { lang: 'uk' }, headers: { ip: '10.77.0.1' } });
  await call(e, 'POST', '/api/chat/send', { body: { text: 'Привіт' }, headers: { 'x-chat-sid': st.data.sid, 'x-chat-token': st.data.token, ip: '10.77.0.1' } });
  const q = await call(e, 'GET', '/api/bot/chat?limit=5', { headers: { 'x-bot-key': KEY, noOrigin: true, ip: '10.200.0.3' } });
  eq(q.data.items[0].channel, 'web');
  eq((await hook(payload([msgOf('380670000009', 'Привіт')]), e)).status, 200);
});

if (import.meta.url === `file://${process.argv[1]}`) process.exit(report() ? 1 : 0);
