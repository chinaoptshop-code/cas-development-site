// Тести реле бота сайту в Telegram (01.12.2026; functions/_tgrelay.js, functions/api/bot/tg/updates.js, вебхук — functions/api/tg/webhook.js;
// README адмінки — розділ 29; міграція 0028). Що бот сайту не обробляє сам — у чергу для локального помічника; своє — як раніше.
// Telegram Bot API — мок стенду. Усі імена, номери й Telegram id — вигадані. Окремо: node tools/tests/tgrelay.mjs
import { addClient, bot, call, describe, eq, freshDB, it, login, makeEnv, ok, report } from './harness.mjs';
import { webhookSecret } from '../../functions/_alerts.js';
import { RELAY, relayReset, relayState, runRelayCleanup } from '../../functions/_tgrelay.js';
import { memReset } from '../../functions/_rate.js';

const KEY = 'k'.repeat(40);
const env = makeEnv(freshDB(), { ALERTS_TEST_CLOCK: '1', LEADBOT_KEY: KEY });
const DB = env.DB;
const q1 = (sql, ...a) => DB.prepare(sql).bind(...a).first();
const qa = async (sql, ...a) => (await DB.prepare(sql).bind(...a).all()).results;
const BOT = 123;
const OWNER = await addClient(env, { id: 111, name: 'Власник' });
const ck = await login(env, OWNER);
await call(env, 'GET', '/api/me', { cookie: ck });
const secret = await webhookSecret(env);
const hook = update => call(env, 'POST', '/api/tg/webhook', { body: update, headers: { 'x-telegram-bot-api-secret-token': secret, noOrigin: true } });
let N = 0;
const msg = async (from, text, extra = {}, chat = null) => {
  const before = bot.calls.length;
  await hook({ update_id: 5000 + (++N), message: { message_id: N, chat: chat || { id: from, type: 'private' }, from: { id: from, first_name: 'Т' }, ...(text != null ? { text } : {}), ...extra } });
  return bot.calls.slice(before);
};
const cb = async (from, data) => {
  const before = bot.calls.length;
  await hook({ update_id: 5000 + (++N), callback_query: { id: 'q' + N, from: { id: from, first_name: 'Т' }, data, message: { message_id: 900 + N, chat: { id: from, type: 'private' } } } });
  return bot.calls.slice(before);
};
const sends = calls => calls.filter(c => c.method === 'sendMessage');
const pull = (after = 0, headers = { 'x-bot-key': KEY }) => call(env, 'POST', '/api/bot/tg/updates', { body: { after }, headers: { ...headers, noOrigin: true } });
const queue = () => qa('SELECT id, chat_id, kind, payload FROM tg_relay ORDER BY id');
const setPing = age => DB.prepare("INSERT INTO settings (key, value) VALUES ('tg_relay_ping', ?1) ON CONFLICT(key) DO UPDATE SET value = ?1").bind(String(Math.floor(Date.now() / 1000) - age)).run();
const lead = async name => { const r = await call(env, 'POST', '/api/leads', { body: { phone: '0670031' + String(100 + (++N)).slice(-3), name, service: 'Ремонт квартири' }, headers: { ip: '10.9.0.' + (N % 250) } }); return q1('SELECT id, number FROM orders WHERE number = ?', r.data.number); };

describe('Реле бота в Telegram: помічника немає — бот сайту відповідає, як раніше');
await it('без пінгу помічника: невідома команда, «/зробив», текст без заявки — відповіді бота сайту, у черзі порожньо', async () => {
  eq(await relayState(env), 0);
  ok(/Не знаю такої команди/.test(sends(await msg(111, '/constructor'))[0].text));
  ok(/Напишіть номер заявки/.test(sends(await msg(111, '/зробив'))[0].text));
  const miss = sends(await msg(111, 'Я зробив пдф комерційну'))[0];
  ok(/Нічого не знайшов/.test(miss.text));
  eq(miss.reply_markup.inline_keyboard[0][0].callback_data, 'n:t', 'кнопка «Зробити задачею»');
  eq((await queue()).length, 0);
  eq(sends(await msg(99999, 'Добрий день')).length, 0, 'чужим — тиша');
  eq((await queue()).length, 0);
});
await it('«➕ Зробити задачею»: задача з тексту повідомлення, кнопка зникає; без тексту — підказка', async () => {
  const before = bot.calls.length;
  await hook({ callback_query: { id: 'qt', from: { id: 111, first_name: 'Т' }, data: 'n:t', message: { message_id: 4242, chat: { id: 111, type: 'private' }, reply_to_message: { message_id: 4241, text: 'Надіслати комерційну пропозицію завтра 11:00' } } } });
  const calls = bot.calls.slice(before);
  ok(sends(calls).some(c => /Задачу створено/.test(c.text)));
  ok(calls.some(c => c.method === 'editMessageReplyMarkup' && c.message_id === 4242));
  const t = await q1("SELECT title, due_time FROM tasks ORDER BY id DESC LIMIT 1");
  eq(t.title, 'Надіслати комерційну пропозицію'); eq(t.due_time, '11:00');
  const none = await cb(111, 'n:t');
  ok(none.some(c => c.method === 'answerCallbackQuery' && /Не бачу тексту/.test(c.text)));
});
await it('чужа кнопка без реле — мовчки гаситься (як раніше); помічник був і зник — «не на звʼязку»', async () => {
  let c = await cb(111, 'm:done:1');
  eq(c.find(x => x.method === 'answerCallbackQuery').text, '');
  await setPing(RELAY.stale + 60);
  c = await cb(111, 'm:done:1');
  ok(/не на звʼязку/.test(c.find(x => x.method === 'answerCallbackQuery').text));
  eq((await queue()).length, 0);
});

describe('Реле бота в Telegram: помічник на звʼязку');
await it('опитування без ключа — 401; з ключем — 200, порожньо, пінг записано', async () => {
  await DB.prepare("DELETE FROM settings WHERE key = 'tg_relay_ping'").run(); relayReset();
  eq((await pull(0, {})).status, 401);
  eq((await pull(0, { 'x-bot-key': 'x'.repeat(40) })).status, 401);
  const r = await pull(0);
  eq(r.status, 200); eq(r.data.updates, []); eq(r.data.next, 0);
  eq(await relayState(env), 1);
});
await it('«/зробив 1», невідома команда, текст без заявки, reply на «План на день», голосове — у черзі сирим апдейтом; бот сайту мовчить', async () => {
  bot.reset();
  const c1 = await msg(111, '/зробив 1');
  const c2 = await msg(111, '/estimate 80');
  const c3 = await msg(111, 'Я зробив пдф комерційну');
  const c4 = await msg(111, 'готово', { reply_to_message: { message_id: 77, from: { id: BOT, is_bot: true }, chat: { id: 111, type: 'private' }, text: '☀️ План на день' } });
  const c5 = await msg(111, null, { voice: { file_id: 'v1', duration: 3 } });
  for (const c of [c1, c2, c3, c4, c5]) eq(sends(c).length, 0, 'бот сайту не відповідає');
  const q = await queue();
  eq(q.length, 5); eq(q.map(r => r.kind), Array(5).fill('message')); eq(q[0].chat_id, '111');
  eq(JSON.parse(q[0].payload).message.text, '/зробив 1');
  ok(JSON.parse(q[0].payload).update_id > 5000, 'апдейт — як його надіслав Telegram');
  eq(JSON.parse(q[4].payload).message.voice.file_id, 'v1');
});
await it('своє бот сайту обробляє сам: команда, знайдена заявка, reply на сповіщення заявки, кнопки CRM — у чергу не йдуть', async () => {
  const n0 = (await queue()).length;
  ok(/Сьогодні/.test(sends(await msg(111, '/today'))[0].text));
  const at = bot.calls.length;
  const L = await lead('Реле Пошук');
  const alert = bot.calls.slice(at).find(c => c.method === 'sendMessage' && String(c.chat_id) === '111' && c.text.includes(L.number));
  ok(alert, 'сповіщення про заявку власнику');
  ok(sends(await msg(111, 'Реле Пошук'))[0].text.includes(L.number));
  const note = await msg(111, 'Передзвонити після 15:00', { reply_to_message: { message_id: 78, from: { id: BOT, is_bot: true }, chat: { id: 111, type: 'private' }, text: alert.text, reply_markup: alert.reply_markup } });
  ok(sends(note).length >= 1, 'нотатку до заявки записав бот сайту');
  const t = await cb(111, `take:${L.id}`);
  ok(t.some(c => c.method === 'answerCallbackQuery'));
  ok((await q1('SELECT taken_at FROM orders WHERE id = ?', L.id)).taken_at);
  eq((await queue()).length, n0);
});
await it('кнопка помічника (чужий callback_data) — у чергу, бот сайту на неї не відповідає; підроблена з префіксом сайту — не в чергу', async () => {
  const n0 = (await queue()).length;
  const c = await cb(111, 'm:done:1');
  eq(c.filter(x => x.method === 'answerCallbackQuery').length, 0);
  const q = await queue();
  eq(q.length, n0 + 1); eq(q[q.length - 1].kind, 'callback');
  eq(JSON.parse(q[q.length - 1].payload).callback_query.data, 'm:done:1');
  await cb(111, 'l:abc:zz');
  eq((await queue()).length, n0 + 1);
});
await it('не працівник: текст і команда — у чергу (клієнтський помічник), бот сайту мовчить; вхід на сайт за номером — не в чергу', async () => {
  const n0 = (await queue()).length;
  eq(sends(await msg(99999, 'Скільки коштує ремонт?')).length, 0);
  eq(sends(await msg(99999, '/start')).length, 0);
  eq((await queue()).length, n0 + 2);
  const login = await msg(99999, '/start login_' + 'a'.repeat(32));
  ok(/Поділитися номером/.test(sends(login)[0].text));
  eq((await queue()).length, n0 + 2);
});
await it('група: /help — бот сайту; команда й reply на бота — у чергу; звичайна розмова групи — ні', async () => {
  const n0 = (await queue()).length, g = { id: -500, type: 'supergroup' };
  ok(sends(await msg(111, '/help', {}, g)).length === 1);
  await msg(111, 'просто розмова', {}, g);
  eq((await queue()).length, n0);
  await msg(111, '/plan', {}, g);
  await msg(111, 'так', { reply_to_message: { message_id: 5, from: { id: BOT, is_bot: true }, chat: g, text: 'Питання' } }, g);
  eq((await queue()).length, n0 + 2);
});
await it('опитування: after підтверджує й видаляє, решта лишається; next — для наступного запиту', async () => {
  const all = await queue();
  const r = await pull(0);
  eq(r.data.updates.length, all.length); eq(r.data.updates[0].id, all[0].id);
  eq(r.data.updates[0].update.message.text, '/зробив 1'); eq(r.data.next, all[all.length - 1].id);
  const r2 = await pull(all[1].id);
  eq(r2.data.updates.length, all.length - 2);
  eq((await queue()).length, all.length - 2, 'підтверджені видалено');
  const r3 = await pull(r.data.next);
  eq(r3.data.updates, []); eq((await queue()).length, 0);
});
await it('помічник щойно був (пінг 3–15 хв тому): апдейт у черзі + «відповість, щойно підключиться»; давніше — бот сайту сам', async () => {
  await setPing(RELAY.online + 60);
  eq(await relayState(env), 2);
  const c = await msg(111, '/зробив 2');
  ok(/щойно підключиться/.test(sends(c)[0].text)); eq((await queue()).length, 1);
  await setPing(RELAY.stale + 60);
  ok(/Напишіть номер заявки/.test(sends(await msg(111, '/зробив 3'))[0].text));
  eq((await queue()).length, 1);
});
await it('ліміти: ≤ 60 апдейтів на годину з чату — далі бот сайту відповідає сам; завеликий апдейт — не в чергу', async () => {
  await DB.prepare('DELETE FROM tg_relay').run(); await setPing(5);
  for (let i = 0; i < RELAY.perChatHour; i++) await msg(77001, 'клієнт пише ' + i);
  eq((await queue()).length, RELAY.perChatHour);
  await msg(77001, 'ще одне');
  eq((await queue()).length, RELAY.perChatHour, 'понад ліміт — не кладемо');
  await msg(77002, 'x'.repeat(RELAY.maxBytes + 10));
  eq((await queue()).filter(r => r.chat_id === '77002').length, 0);
});
await it('TG_RELAY=0 — реле вимкнено змінною: усе, як раніше', async () => {
  const off = { ...env, TG_RELAY: '0' };
  eq(await relayState(off), 0);
});
await it('60 опитувань: пінг записано один раз, у rate_hits — нічого; тік прибирає непідтверджене старше за добу', async () => {
  relayReset(); memReset();
  const hits = async () => (await q1('SELECT COUNT(*) AS n FROM rate_hits')).n;
  const before = await hits();
  await DB.prepare("UPDATE settings SET value = '1' WHERE key = 'tg_relay_ping'").run();
  let writes = 0;
  for (let i = 0; i < 60; i++) {
    eq((await pull(0)).status, 200);
    const v = (await q1("SELECT value FROM settings WHERE key = 'tg_relay_ping'")).value;
    if (v !== '1') { writes++; await DB.prepare("UPDATE settings SET value = '1' WHERE key = 'tg_relay_ping'").run(); }
  }
  eq(writes, 1); eq(await hits(), before);
  await DB.prepare('UPDATE tg_relay SET created_at = created_at - ?', ).bind(RELAY.ttl + 100).run();
  const r = await runRelayCleanup(env, new Date());
  eq(r.removed, RELAY.perChatHour); eq((await queue()).length, 0);
});
await it('до міграції 0028 (таблиці немає): вебхук і опитування не падають, бот сайту відповідає сам', async () => {
  const env2 = makeEnv(freshDB(27), { LEADBOT_KEY: KEY });
  const o = await addClient(env2, { id: 111, name: 'Власник' });
  await call(env2, 'GET', '/api/me', { cookie: await login(env2, o) });
  await env2.DB.prepare("INSERT INTO settings (key, value) VALUES ('tg_relay_ping', ?)").bind(String(Math.floor(Date.now() / 1000))).run();
  const before = bot.calls.length;
  const r = await call(env2, 'POST', '/api/tg/webhook', { body: { message: { message_id: 1, chat: { id: 111, type: 'private' }, from: { id: 111 }, text: '/зробив' } }, headers: { 'x-telegram-bot-api-secret-token': await webhookSecret(env2), noOrigin: true } });
  eq(r.status, 200);
  ok(/Напишіть номер заявки/.test(bot.calls.slice(before).find(c => c.method === 'sendMessage').text));
  const p = await call(env2, 'POST', '/api/bot/tg/updates', { body: { after: 0 }, headers: { 'x-bot-key': KEY, noOrigin: true } });
  eq(p.status, 200); eq(p.data.updates, []); ok(p.data.pending_migration);
});

if (import.meta.url === `file://${process.argv[1]}`) process.exit(report() ? 1 : 0);
