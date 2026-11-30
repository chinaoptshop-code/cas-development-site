// Тести бота сайту в Telegram, частина 2 (29.11.2026, README адмінки — розділ 27; functions/_bot.js, functions/_botx.js, functions/_tgprefs.js,
// migrations/0025): «Відхилити» / «Не заявка» / «Менше таких» з «↩️ Скасувати», «Згорнути», особисті налаштування сповіщень (/settings),
// відповіді (reply) на заявку, задачу й розмову чату (текст і файл), пересилання нового від клієнта, пошук текстом, /chats, /week.
// Telegram Bot API — мок стенду (bot.calls, bot.files). Усі імена, номери й Telegram id — вигадані. Окремо: node tools/tests/tgbot2.mjs
import { addClient, bot, call, describe, eq, freshDB, it, login, makeEnv, ok, report } from './harness.mjs';
import { BOT_COMMANDS, kyiv, runReport, runSla, sqlTime, webhookSecret } from '../../functions/_alerts.js';
import { runChatNotices } from '../../functions/_chat.js';
import { MENU } from '../../functions/_bot.js';
import { targetOf } from '../../functions/_botx.js';
import { NOTIFY_DEF, parseNotify, pickChats } from '../../functions/_tgprefs.js';

const env = makeEnv(freshDB(), { ALERTS_TEST_CLOCK: '1' });
const DB = env.DB;
const q1 = (sql, ...a) => DB.prepare(sql).bind(...a).first();
const qa = async (sql, ...a) => (await DB.prepare(sql).bind(...a).all()).results;
const BOT = 123; // id бота = перша частина TELEGRAM_BOT_TOKEN стенду ('123:abc')

// 111 — власник (перший у ADMIN_TG_IDS), 222 — менеджер, 444 — дизайнерка, 99999 — чужий
const OWNER = await addClient(env, { id: 111, name: 'Власник' });
const MGR = await addClient(env, { id: 222, name: 'Менеджер' });
const ck = { OWNER: await login(env, OWNER), MGR: await login(env, MGR) };
await call(env, 'GET', '/api/me', { cookie: ck.OWNER }); await call(env, 'GET', '/api/me', { cookie: ck.MGR });
const S = { DES: (await call(env, 'POST', '/api/admin/staff', { cookie: ck.OWNER, body: { name: 'Дизайнерка Тест', role: 'designer', tg: '444' } })).data.id };
S.MGR = (await q1('SELECT id FROM staff WHERE client_id = ?', MGR)).id; S.OWNER = (await q1('SELECT id FROM staff WHERE client_id = ?', OWNER)).id;

const secret = await webhookSecret(env);
const hook = update => call(env, 'POST', '/api/tg/webhook', { body: update, headers: { 'x-telegram-bot-api-secret-token': secret, noOrigin: true } });
let N = 0;
const cb = async (from, data, reply_markup = null) => {
  const before = bot.calls.length;
  await hook({ callback_query: { id: 'q' + (++N), from: { id: from, first_name: 'Т' }, data, message: { message_id: 900 + N, chat: { id: from, type: 'private' }, reply_markup } } });
  const calls = bot.calls.slice(before);
  return { calls, ans: calls.find(c => c.method === 'answerCallbackQuery') || {}, edit: calls.find(c => /^editMessage/.test(c.method) && String(c.chat_id) === String(from) && c.message_id === 900 + N), sent: calls.filter(c => c.method === 'sendMessage') };
};
// повідомлення в особистому чаті; reply — повідомлення бота, на яке відповідають ({text, reply_markup}); extra — photo / document …
const msg = async (from, text, reply = null, extra = {}) => {
  const before = bot.calls.length;
  await hook({ message: { message_id: ++N, chat: { id: from, type: 'private' }, from: { id: from, first_name: 'Т' }, ...(text != null ? { text } : {}), ...extra,
    ...(reply ? { reply_to_message: { message_id: 7000 + N, from: { id: reply.from ?? BOT, is_bot: true }, chat: { id: from, type: 'private' }, text: reply.text || '', reply_markup: reply.reply_markup } } : {}) } });
  return bot.calls.slice(before);
};
const sends = (calls, chat) => calls.filter(c => c.method === 'sendMessage' && (chat == null || String(c.chat_id) === String(chat)));
const cbs = kb => (kb && kb.inline_keyboard || []).flat().map(b => b.callback_data).filter(Boolean);
let P = 100;
const newLead = async (body = {}) => { const r = await call(env, 'POST', '/api/leads', { body: { phone: '0670019' + String(++P).slice(-3), service: 'Ремонт квартири', ...body }, headers: { ip: '10.8.0.' + (P % 250) } }); return q1('SELECT * FROM orders WHERE number = ?', r.data.number); };
const alertOf = async (id, chat) => { const a = await q1("SELECT * FROM tg_alerts WHERE order_id = ? AND chat_id = ? AND kind = 'new'", id, String(chat)); return a; };
const fresh = id => q1('SELECT * FROM orders WHERE id = ?', id);

describe('Бот у Telegram: нова заявка — «Відхилити», «Не заявка», «Згорнути» (29.11.2026)');
await it('клавіатура нової заявки: перший ряд «Взяв у роботу», далі «Відхилити» · «Не заявка», «Менше сповіщень» · «Згорнути»; callback_data ≤ 64 байт', async () => {
  bot.reset();
  const L = await newLead({ name: 'Клавіатура Тест' });
  const m = sends(bot.calls, 111).find(c => c.text.includes(L.number));
  ok(m, 'сповіщення власнику');
  const rows = m.reply_markup.inline_keyboard;
  eq(rows[0].map(b => b.callback_data), [`take:${L.id}`]);
  eq(rows[1].map(b => b.callback_data), [`l:${L.id}:j`, `l:${L.id}:x`]);
  ok(cbs(m.reply_markup).includes('s:m') && cbs(m.reply_markup).includes(`l:${L.id}:z`));
  ok(!cbs(m.reply_markup).includes(`l:${L.id}:m`), '«Менше таких» — лише для бота пошуку');
  for (const c of sends(bot.calls)) for (const d of cbs(c.reply_markup)) ok(new TextEncoder().encode(d).length <= 64, d);
});
await it('«✖️ Відхилити» → причини (з «Інше — напишу причину») → «Скасовано» з причиною; інші сповіщення — підсумок без кнопок дій; «↩️ Скасувати» — лише автор, 10 хв', async () => {
  bot.reset();
  const L = await newLead({ name: 'Відхилити Тест' });
  const j = await cb(222, `l:${L.id}:j`);
  ok(/Чому відмова/.test(j.ans.text), j.ans.text);
  ok(cbs(j.edit.reply_markup).includes(`l:${L.id}:r:expensive`) && cbs(j.edit.reply_markup).includes(`l:${L.id}:o`));
  eq((await fresh(L.id)).status, 'new', 'ще без змін');
  const r = await cb(222, `l:${L.id}:r:expensive`);
  ok(/Скасовано: Дорого/.test(r.ans.text), r.ans.text);
  const o = await fresh(L.id);
  eq([o.status, o.lost_reason], ['cancelled', 'expensive']);
  const own = await alertOf(L.id, 111);
  const e = r.calls.filter(c => c.method === 'editMessageText' && String(c.chat_id) === '111' && c.message_id === own.message_id).pop();
  ok(e && /Відхилено: Дорого/.test(e.text) && !cbs(e.reply_markup).length, 'у власника — підсумок, лише посилання на CRM');
  ok(cbs(r.edit.reply_markup).includes(`l:${L.id}:u:new`), '«↩️ Скасувати» у того, хто відхилив');
  const u0 = await cb(111, `l:${L.id}:u:new`);
  ok(/вже не можна/.test(u0.ans.text) && u0.ans.show_alert, 'інший працівник — ні: ' + u0.ans.text);
  const u = await cb(222, `l:${L.id}:u:new`);
  ok(/Повернуто: В роботі/.test(u.ans.text), u.ans.text);
  const o2 = await fresh(L.id);
  eq([o2.status, o2.lost_reason], ['in_work', null]);
  ok(await q1("SELECT 1 FROM order_events WHERE order_id = ? AND note LIKE '↩️ Відмову скасовано%'", L.id), 'історія');
  ok(/Уже не «Скасовано»/.test((await cb(222, `l:${L.id}:u:new`)).ans.text), 'повторно — без зміни');
  await cb(222, `l:${L.id}:r:postponed`);
  await DB.prepare("UPDATE order_events SET created_at = datetime('now', '-11 minutes') WHERE order_id = ? AND status = 'cancelled'").bind(L.id).run();
  ok(/вже не можна/.test((await cb(222, `l:${L.id}:u:in_work`)).ans.text), 'через 11 хв — ні');
  eq((await fresh(L.id)).status, 'cancelled');
});
await it('«Інше»: бот просить причину відповіддю; reply з текстом → «Скасовано: Інше — <текст>» і «↩️ Скасувати»', async () => {
  const L = await newLead({ name: 'Інше Тест' });
  const o = await cb(222, `l:${L.id}:o`);
  const ask = o.sent.find(c => /Причина відмови/.test(c.text));
  ok(ask && ask.reply_markup.force_reply, 'force_reply');
  const plain = ask.text.replace(/<[^>]+>/g, '');
  const c = await msg(222, 'Клієнт <b>передумав</b>', { text: plain });
  const ok1 = sends(c, 222).find(m => /Скасовано/.test(m.text));
  ok(ok1 && cbs(ok1.reply_markup).includes(`l:${L.id}:u:new`) && ok1.text.includes('&lt;b&gt;'), 'підтвердження з екрануванням і «Скасувати»');
  const f = await fresh(L.id);
  eq([f.status, f.lost_reason, f.lost_note], ['cancelled', 'other', 'Клієнт <b>передумав</b>']);
  ok(/уже «Скасовано»/.test(sends(await msg(222, 'ще раз', { text: plain }), 222)[0].text), 'повторно — без зміни');
});
await it('«🚫 Не заявка» → причина → кошик; «↩️ Скасувати» відновлює (лише автор, 10 хв); дизайнерка без leads.delete — кнопки немає й дія заборонена', async () => {
  bot.reset();
  const L = await newLead({ name: 'Тестова Заявка' });
  const x = await cb(222, `l:${L.id}:x:test`);
  ok(/Видалено: Тестова/.test(x.ans.text), x.ans.text);
  ok((await fresh(L.id)).deleted_at, 'у кошику');
  ok(cbs(x.edit.reply_markup).includes(`l:${L.id}:u:del`));
  ok(/вже не можна|не можна/.test((await cb(111, `l:${L.id}:u:del`)).ans.text), 'інший — ні');
  const u = await cb(222, `l:${L.id}:u:del`);
  ok(/відновлено/.test(u.ans.text), u.ans.text);
  eq((await fresh(L.id)).deleted_at, null);
  ok(/вже відновлено/.test((await cb(222, `l:${L.id}:u:del`)).ans.text), 'повторно');
  await cb(222, `l:${L.id}:x:duplicate`);
  await DB.prepare("UPDATE orders SET deleted_at = ? WHERE id = ?").bind(sqlTime(new Date(Date.now() - 11 * 60000)), L.id).run();
  ok(/Кошик/.test((await cb(222, `l:${L.id}:u:del`)).ans.text), 'через 11 хв — лише кошик');
  ok((await fresh(L.id)).deleted_at);
  const L2 = await newLead({ name: 'Дизайн Тест' });
  await call(env, 'PATCH', '/api/admin/crm', { cookie: ck.OWNER, body: { id: L2.id, assignee_staff_id: S.DES } });
  const card = sends(await msg(444, '/lead ' + L2.number), 444)[0];
  ok(card && !cbs(card.reply_markup).includes(`l:${L2.id}:x`), 'дизайнерці — без «Не заявка»');
  ok(/Немає права видаляти/.test((await cb(444, `l:${L2.id}:x:test`)).ans.text));
  eq((await fresh(L2.id)).deleted_at, null);
});
await it('«🙅 Менше таких» (бот пошуку): «Підрядник / реклама» — у кошик + сигнал боту (bot_feedback spam із джерелом); «Не наш профіль» — «Скасовано» + not_interested', async () => {
  const mk = async (n, hash) => {
    const r = await DB.prepare(`INSERT INTO orders (number, kind, name, phone, items, service, source, comment, status, form, ext_hash) VALUES (?, 'lead', 'Автор Тест', NULL, '[]', 'Ремонт', 'finder', ?, 'new', 'finder', ?)`)
      .bind(n, 'Текст\nДжерело: Група Тест Ремонт — https://t.me/example/1', hash).run();
    return r.meta.last_row_id;
  };
  const A = await mk('LD-2911-9901', 'hashTestLess01'), B = await mk('LD-2911-9902', 'hashTestLess02');
  const card = sends(await msg(222, '/lead LD-2911-9901'), 222)[0];
  ok(cbs(card.reply_markup).includes(`l:${A}:m`), '«Менше таких» є');
  const m = await cb(222, `l:${A}:m`);
  ok(cbs(m.edit.reply_markup).includes(`l:${A}:m:ad`) && cbs(m.edit.reply_markup).includes(`l:${A}:m:np`));
  const a = await cb(222, `l:${A}:m:ad`);
  ok(/менше таких/.test(a.ans.text), a.ans.text);
  ok((await fresh(A)).deleted_at && (await fresh(A)).deleted_reason === 'contractor');
  const f = await q1('SELECT * FROM bot_feedback WHERE lead_hash = ?', 'hashTestLess01');
  ok(f && f.verdict === 'spam' && /Група Тест Ремонт/.test(f.reason), JSON.stringify(f));
  ok(cbs(a.edit.reply_markup).includes(`l:${A}:u:del`), 'можна скасувати');
  await cb(222, `l:${B}:m:np`);
  const b = await fresh(B);
  eq([b.status, b.lost_reason, b.deleted_at], ['cancelled', 'not_profile', null]);
  eq((await q1('SELECT verdict FROM bot_feedback WHERE lead_hash = ?', 'hashTestLess02')).verdict, 'not_interested');
  const L = await newLead({ name: 'Не бот' });
  ok(/бота пошуку/.test((await cb(222, `l:${L.id}:m:ad`)).ans.text), 'звичайна заявка — ні');
});
await it('«➖ Згорнути»: 2 рядки (номер · імʼя, послуга) з «Взяв у роботу» і «➕ Розгорнути»; «Розгорнути» — повна картка; дані екрановано', async () => {
  const L = await newLead({ name: '<i>Згорнути</i> Тест', service: 'Дизайн <b>кухні</b>' });
  const z = await cb(222, `l:${L.id}:z`);
  eq(z.edit.text.split('\n').length, 2, z.edit.text);
  ok(z.edit.text.includes('&lt;i&gt;') && !z.edit.text.includes('<i>'), 'екрановано');
  eq(cbs(z.edit.reply_markup), [`take:${L.id}`, `l:${L.id}:e`]);
  const e = await cb(222, `l:${L.id}:e`);
  ok(e.edit.text.split('\n').length > 4 && cbs(e.edit.reply_markup).includes(`l:${L.id}:j`), 'повна');
  eq((await fresh(L.id)).status, 'new', 'вигляд — без змін заявки');
  await cb(222, `take:${L.id}`);
  const z2 = await cb(222, `l:${L.id}:z`);
  eq(cbs(z2.edit.reply_markup), [`l:${L.id}:e`], 'після «Взяв» — лише «Розгорнути»');
});

describe('Бот у Telegram: «показувати менше» — особисті налаштування (/settings)');
await it('/settings і «Налаштування»: поточний стан і кнопки; зміна зберігається в staff.notify, аудит; клавіатура — з «Чати · Налаштування»', async () => {
  ok(MENU.keyboard.flat().some(b => b.text === 'Налаштування') && MENU.keyboard.flat().some(b => b.text === 'Чати'));
  for (const c of ['settings', 'chats', 'week']) ok(BOT_COMMANDS.some(b => b.command === c), c);
  const s = sends(await msg(222, 'Налаштування'), 222)[0];
  ok(/Мої сповіщення/.test(s.text) && cbs(s.reply_markup).includes('s:l:off') && cbs(s.reply_markup).includes('s:c:0'), s.text);
  const r = await cb(222, 's:c:0', s.reply_markup);
  ok(/Збережено/.test(r.ans.text));
  eq(parseNotify((await q1('SELECT notify FROM staff WHERE id = ?', S.MGR)).notify).chat, 0);
  ok(r.edit && /Нові розмови в чаті: <b>ні<\/b>/.test(r.edit.text), 'повідомлення оновилось');
  ok(/Уже так/.test((await cb(222, 's:c:0')).ans.text));
  ok(await q1("SELECT 1 FROM audit_log WHERE action = 'tg.notify' AND staff_id = ?", S.MGR), 'аудит');
  ok(/Невідомий/.test((await cb(222, 's:l:xx')).ans.text));
  ok(/Немає доступу/.test((await cb(99999, 's:l:off')).ans.text), 'чужий — ні');
  const ms = sends(await cb(111, 's:m').then(x => x.calls), 111)[0];
  ok(ms && /перше нагадування/.test(ms.text), 'власнику — що не вимикається');
  await cb(222, 's:c:1');
  eq((await q1('SELECT notify FROM staff WHERE id = ?', S.MGR)).notify, null, 'типові — NULL');
});
await it('нові заявки: «вимкнено» — не приходять; вимкнули всі — отримує власник; «лише мої» — нова (без відповідального) не приходить', async () => {
  await cb(222, 's:l:off');
  bot.reset();
  let L = await newLead({ name: 'Вимкнено Тест' });
  eq([sends(bot.calls, 222).length, sends(bot.calls, 111).filter(c => c.text.includes(L.number)).length], [0, 1]);
  await cb(111, 's:l:off');
  bot.reset();
  L = await newLead({ name: 'Усі вимкнули' });
  eq(sends(bot.calls, 111).filter(c => c.text.includes(L.number)).length, 1, 'власнику — запасний адресат');
  eq(sends(bot.calls, 222).length, 0);
  await cb(111, 's:l:all'); await cb(222, 's:l:mine');
  bot.reset();
  L = await newLead({ name: 'Лише мої' });
  eq(sends(bot.calls, 222).length, 0);
  eq((await pickChats(env, ['222'], 'new', { o: { assignee_staff_id: S.MGR } })), ['222'], '«лише мої» — призначену йому');
  await cb(222, 's:l:all');
});
await it('нагадування SLA: перше власнику — завжди (навіть з вимкненими нагадуваннями), менеджеру з вимкненими — ні; звіт о 20:45 — «Зведення»', async () => {
  await cb(111, 's:r:0'); await cb(222, 's:r:0');
  const L = await newLead({ name: 'SLA Тест' });
  await DB.prepare("UPDATE orders SET created_at = datetime('now', '-20 minutes') WHERE id = ?").bind(L.id).run();
  bot.reset();
  const k = kyiv(new Date());
  const noon = new Date(Date.now() + ((12 - k.h) * 60 - k.m) * 60000); // 12:xx Київ — не тихі години
  await DB.prepare('UPDATE orders SET created_at = ? WHERE id = ?').bind(sqlTime(new Date(noon - 20 * 60000)), L.id).run();
  // інші заявки стенду (створені «зараз») за 12:xx теж старші за 15 хв — їм нагадування вже «вичерпано», щоб рахувати лише цю
  await DB.prepare('UPDATE orders SET reminders = 2 WHERE id <> ?').bind(L.id).run();
  const out = await runSla(env, noon);
  ok(out.sent.includes(L.number), JSON.stringify(out));
  eq([sends(bot.calls, 111).length, sends(bot.calls, 222).length], [1, 0]);
  await cb(111, 's:r:1'); await cb(222, 's:r:1');
  await cb(222, 's:d:0');
  bot.reset();
  await runReport(env, new Date(), true);
  eq([sends(bot.calls, 111).length, sends(bot.calls, 222).length], [1, 0], 'звіт — лише тим, у кого зведення ввімкнено');
  await cb(222, 's:d:1');
});
await it('задачі: вимкнені — сповіщення про призначену задачу не приходить; NOTIFY_DEF — усе ввімкнено; зіпсований JSON — типові', async () => {
  eq(parseNotify('{bad'), { ...NOTIFY_DEF });
  eq(parseNotify('{"leads":"zzz","chat":5}'), { ...NOTIFY_DEF });
  await cb(444, 's:t:0');
  bot.reset();
  const r = await call(env, 'POST', '/api/admin/tasks', { cookie: ck.OWNER, body: { title: 'Задача Тест', assignee_staff_id: S.DES } });
  ok(r.status === 200, JSON.stringify(r.data));
  const { runTaskNotices } = await import('../../functions/_tasks.js');
  const k = kyiv(new Date());
  await runTaskNotices(env, new Date(Date.now() + ((12 - k.h) * 60 - k.m) * 60000));
  eq(sends(bot.calls, 444).filter(c => /Задача Тест/.test(c.text)).length, 0);
  await cb(444, 's:t:1');
});

describe('Бот у Telegram: відповіді (reply) і пошук');
await it('reply на заявку → нотатка в історії (як із CRM), підтвердження; чужий — тиша; reply на повідомлення не цього бота — пошук, не нотатка', async () => {
  const L = await newLead({ name: 'Нотатка Тест' });
  const kb = { inline_keyboard: [[{ text: '📋', callback_data: `l:${L.id}:v` }]] };
  const c = await msg(222, 'Передзвонити після 15:00 <script>', { text: 'картка', reply_markup: kb });
  const conf = sends(c, 222)[0];
  ok(conf && /Нотатку додано/.test(conf.text) && conf.text.includes(L.number), conf && conf.text);
  ok(await q1("SELECT 1 FROM order_events WHERE order_id = ? AND note = '💬 Передзвонити після 15:00 <script>' AND author = 'Менеджер'", L.id), 'історія');
  ok(await q1("SELECT 1 FROM audit_log WHERE action = 'lead.update' AND entity_id = ? AND after LIKE '%15:00%'", String(L.id)), 'аудит');
  eq(sends(await msg(99999, 'спам', { text: 'x', reply_markup: kb }), 99999).length, 0, 'чужий — тиша');
  const other = await msg(222, 'Нотатка Тест', { from: 777, text: 'x', reply_markup: kb });
  eq((await qa("SELECT 1 FROM order_events WHERE order_id = ? AND note = '💬 Нотатка Тест'", L.id)).length, 0, 'не нотатка');
  ok(sends(other, 222)[0], 'відповідь пошуком');
  ok(/до чого відповідь/.test(sends(await msg(222, 'а це?', { text: 'список', reply_markup: { inline_keyboard: [[{ text: '1', callback_data: `l:${L.id}:v` }], [{ text: '2', callback_data: 'l:1:v' }]] } }), 222)[0].text), 'кілька заявок — підказка');
});
await it('reply на задачу → коментар у задачі; «✅ готово, здав акт» → виконано з коментарем і «↩️ Скасувати»', async () => {
  const r = await call(env, 'POST', '/api/admin/tasks', { cookie: ck.MGR, body: { title: 'Коментар Тест', assignee_staff_id: S.MGR } });
  const id = r.data.id;
  const kb = { inline_keyboard: [[{ text: '✅', callback_data: `k:${id}:d` }, { text: '⏰', callback_data: `k:${id}:m` }], [{ text: '📋', callback_data: 'l:1:v' }]] };
  ok(/Коментар додано/.test(sends(await msg(222, 'Чекаю на постачальника', { text: 'нагадування', reply_markup: kb }), 222)[0].text));
  ok(/Чекаю на постачальника/.test((await q1('SELECT note FROM tasks WHERE id = ?', id)).note));
  const d = sends(await msg(222, '✅ готово, здав акт', { text: 'нагадування', reply_markup: kb }), 222)[0];
  ok(/Виконано з коментарем/.test(d.text) && cbs(d.reply_markup).includes(`k:${id}:u`), d.text);
  const t = await q1('SELECT status, done_note FROM tasks WHERE id = ?', id);
  eq([t.status, t.done_note], ['done', 'готово, здав акт']);
  eq(targetOf({ reply_markup: kb }), { task: String(id) }, 'задача важливіша за посилання на заявку');
});
await it('просто текст → пошук: номер, імʼя, частина телефону (лише з правом бачити контакти); дизайнерка — лише свої; клієнт — тиша', async () => {
  const L = await newLead({ name: 'Шукайко Тест' });
  const byName = sends(await msg(222, 'Шукайко'), 222)[0];
  ok(byName && byName.text.includes(L.number) && cbs(byName.reply_markup).includes(`l:${L.id}:j`), 'одна — одразу картка');
  const byNum = sends(await msg(222, L.number.split('-').pop()), 222)[0];
  ok(byNum && byNum.text.includes(L.number), 'за номером');
  const byPhone = sends(await msg(222, L.phone.slice(-6)), 222)[0];
  ok(byPhone && byPhone.text.includes(L.number), 'за телефоном');
  const des = sends(await msg(444, 'Шукайко'), 444)[0];
  ok(/Нічого не знайшов/.test(des.text), 'чужа заявка дизайнерці не видна');
  ok(/номер заявки/.test(sends(await msg(222, 'а'), 222)[0].text), 'закороткий — підказка');
});

describe('Бот у Telegram: чат на сайті — відповісти з Telegram');
const start = async () => { const r = await call(env, 'POST', '/api/chat/start', { body: { lang: 'uk', page: '/remont-kvartyr-kyiv' }, headers: { ip: '10.9.0.' + (++P % 250) } }); return { ...r.data, h: { 'x-chat-sid': r.data.sid, 'x-chat-token': r.data.token, ip: '10.9.1.' + (P % 250) } }; };
const send = (c, text) => call(env, 'POST', '/api/chat/send', { body: { text }, headers: c.h });
const JPG = (() => { const b = new Uint8Array(400); b.set([0xff, 0xd8, 0xff, 0xe0]); return b; })();
let C, SID, notice;
await it('«нова розмова»: підказка «reply», кнопки «Створити заявку» · «Менше сповіщень» і «Відкрити розмову»; вимкнули «Нові розмови» — не приходить; «потрібна людина» — завжди', async () => {
  await cb(222, 's:c:0');
  bot.reset();
  C = await start();
  await send(C, 'Скільки коштує ремонт кухні?');
  SID = (await q1('SELECT id FROM chat_sessions ORDER BY id DESC LIMIT 1')).id;
  notice = sends(bot.calls, 111).find(c => /Нова розмова/.test(c.text));
  ok(notice && /reply/.test(notice.text) && cbs(notice.reply_markup).includes(`c:${SID}:l`) && JSON.stringify(notice.reply_markup).includes(`cs=${SID}`), notice && notice.text);
  eq(sends(bot.calls, 222).length, 0, 'менеджер вимкнув');
  const { handoff } = await import('../../functions/_chat.js');
  bot.reset();
  await handoff(env, await q1('SELECT * FROM chat_sessions WHERE id = ?', SID), 'asks_human', 'просить дзвінок');
  const h = sends(bot.calls, 222).find(c => /потрібна людина/.test(c.text));
  ok(h && cbs(h.reply_markup).includes(`c:${SID}:b`) && cbs(h.reply_markup).includes(`c:${SID}:x`), '«потрібна людина» — завжди, з «Повернути боту» · «Закрити»');
  await cb(222, 's:c:1');
});
await it('reply текстом → відповідь людини в чаті (staff, автор, бот мовчить), аудит via telegram; клієнт бачить; нове від клієнта — тому, хто відповів, не частіше ніж раз на 20 с', async () => {
  const c = await msg(222, 'Добрий день! Ремонт кухні — від $550/м². <b>Набрати вас?</b>', { text: notice.text.replace(/<[^>]+>/g, ''), reply_markup: notice.reply_markup });
  ok(/Надіслано клієнту в чат/.test(sends(c, 222)[0].text), sends(c, 222)[0] && sends(c, 222)[0].text);
  const m = await q1("SELECT * FROM chat_messages WHERE session_id = ? AND role = 'staff' ORDER BY id DESC LIMIT 1", SID);
  eq([m.text, m.author], ['Добрий день! Ремонт кухні — від $550/м². <b>Набрати вас?</b>', 'Менеджер']);
  const s = await q1('SELECT * FROM chat_sessions WHERE id = ?', SID);
  eq([s.state, s.tg_follow], ['staff', '222']);
  ok(await q1("SELECT 1 FROM audit_log WHERE action = 'chat.reply' AND entity_id = ? AND after LIKE '%telegram%'", String(SID)), 'аудит');
  const poll = await call(env, 'GET', '/api/chat/poll?after=0', { headers: C.h });
  ok(poll.data.messages.some(x => x.role === 'staff' && /Набрати вас/.test(x.text)), 'клієнт бачить');
  bot.reset();
  await send(C, 'Так, наберіть <script>');
  const f = sends(bot.calls, 222).find(x => /нове від клієнта/.test(x.text));
  ok(f && f.text.includes('&lt;script&gt;') && cbs(f.reply_markup).includes(`c:${SID}:b`), 'переслано з екрануванням');
  eq(sends(bot.calls, 111).filter(x => /нове від клієнта/.test(x.text)).length, 0, 'лише тому, хто відповів');
  bot.reset();
  await send(C, 'Я вдома після 18:00');
  eq(sends(bot.calls, 222).length, 0, 'за 20 с — не вдруге');
  await DB.prepare('UPDATE chat_sessions SET tg_follow_at = tg_follow_at - 30 WHERE id = ?').bind(SID).run();
  await runChatNotices(env);
  const g = sends(bot.calls, 222).find(x => /після 18:00/.test(x.text));
  ok(g && !/наберіть/.test(g.text), 'запасний прохід розкладу — лише нове');
  bot.reset(); await runChatNotices(env);
  eq(sends(bot.calls, 222).length, 0, 'вдруге — нічого');
});
await it('reply фото → файл клієнту (тип і сигнатура, як у скрепці адмінки); завеликий — відмова ДО завантаження; HTML під виглядом фото — 415', async () => {
  bot.files = { ph1s: { path: 'photos/s.jpg', bytes: JPG.slice(0, 200) }, ph1: { path: 'photos/a.jpg', bytes: JPG }, big: { path: 'documents/big.pdf', bytes: new Uint8Array(10), size: 30 * 1024 * 1024 },
    html: { path: 'documents/x.jpg', bytes: new TextEncoder().encode('<html><script>alert(1)</script></html>') } };
  const reply = { text: 'Чат #' + SID, reply_markup: notice.reply_markup };
  const before = bot.downloads;
  const c = await msg(222, null, reply, { caption: 'Ось приклад', photo: [{ file_id: 'ph1s', file_size: 200 }, { file_id: 'ph1', file_size: JPG.length }] });
  ok(/📎 файл/.test(sends(c, 222)[0].text), sends(c, 222)[0].text);
  const f = await q1("SELECT * FROM chat_files WHERE session_id = ? AND role = 'staff' ORDER BY created_at DESC LIMIT 1", SID);
  ok(f && f.message_id && f.mime === 'image/jpeg' && f.size === JPG.length, 'найбільший розмір фото');
  eq(bot.downloads, before + 1);
  const big = await msg(222, null, reply, { document: { file_id: 'big', file_name: 'plan.pdf', mime_type: 'application/pdf', file_size: 30 * 1024 * 1024 } });
  ok(/завеликий/.test(sends(big, 222)[0].text), sends(big, 222)[0].text);
  eq(bot.downloads, before + 1, 'не завантажували');
  ok(!big.some(x => x.method === 'getFile'), 'і getFile не питали');
  const h = await msg(222, null, reply, { document: { file_id: 'html', file_name: 'photo.jpg', mime_type: 'image/jpeg', file_size: 40 } });
  ok(/не відповідає/.test(sends(h, 222)[0].text), sends(h, 222)[0].text);
  const svg = await msg(222, null, reply, { document: { file_id: 'html', file_name: 'x.svg', mime_type: 'image/svg+xml', file_size: 40 } });
  ok(/тип файлу/.test(sends(svg, 222)[0].text));
});
await it('кнопки розмови: «Створити заявку» (повторно — «Уже є»), «Повернути боту» (пересилання припиняється), «Закрити»; дизайнерці — «Немає права»', async () => {
  const l = await cb(222, `c:${SID}:l`);
  ok(/Заявку створено/.test(l.ans.text), l.ans.text);
  ok((await q1('SELECT order_id FROM chat_sessions WHERE id = ?', SID)).order_id);
  ok(/Уже є заявка/.test((await cb(222, `c:${SID}:l`)).ans.text));
  const b = await cb(222, `c:${SID}:b`);
  ok(/повернуто боту/.test(b.ans.text));
  const s = await q1('SELECT state, tg_follow FROM chat_sessions WHERE id = ?', SID);
  eq([s.state, s.tg_follow], ['bot', null]);
  bot.reset(); await send(C, 'Ще питання');
  eq(sends(bot.calls, 222).filter(x => /нове від клієнта/.test(x.text)).length, 0);
  ok(/Немає права/.test((await cb(444, `c:${SID}:x`)).ans.text));
  ok(/закрито/.test((await cb(111, `c:${SID}:x`)).ans.text));
  eq((await q1('SELECT state FROM chat_sessions WHERE id = ?', SID)).state, 'closed');
  ok(/Немає доступу/.test((await cb(99999, `c:${SID}:b`)).ans.text));
});
await it('/chats — розмови, що чекають людину, з кнопками; «#id» — останні повідомлення з підказкою reply; /week — задачі й контакти тижня', async () => {
  const C2 = await start();
  await send(C2, 'Потрібен менеджер');
  const id2 = (await q1('SELECT id FROM chat_sessions ORDER BY id DESC LIMIT 1')).id;
  await DB.prepare("UPDATE chat_sessions SET state = 'waiting', handoff_reason = 'asks_human' WHERE id = ?").bind(id2).run();
  const l = sends(await msg(222, '/chats'), 222)[0];
  ok(l.text.includes('#' + id2) && cbs(l.reply_markup).includes(`c:${id2}:v`), l.text);
  const v = await cb(222, `c:${id2}:v`);
  ok(v.sent[0] && /Потрібен менеджер/.test(v.sent[0].text) && /reply/.test(v.sent[0].text) && cbs(v.sent[0].reply_markup).includes(`c:${id2}:b`));
  ok(/для власника й менеджера/.test(sends(await msg(444, 'Чати'), 444)[0].text), 'дизайнерці — ні');
  const L = await newLead({ name: 'Тиждень Тест' });
  await call(env, 'PATCH', '/api/admin/crm', { cookie: ck.MGR, body: { id: L.id, status: 'in_work', next_contact: kyiv(new Date(Date.now() + 2 * 86400000)).date } });
  const w = sends(await msg(222, '/week'), 222)[0];
  ok(/Тиждень/.test(w.text) && w.text.includes(L.number) && cbs(w.reply_markup).includes(`l:${L.id}:v`), w.text);
});

describe('Бот у Telegram: до migrations/0025');
await it('без staff.notify і tg_follow: сповіщення типові, /settings — «оновлюються», відповідь у чат — без пересилання, без помилок', async () => {
  const e = makeEnv(freshDB(24), { ALERTS_TEST_CLOCK: '1' });
  const o = await addClient(e, { id: 111, name: 'Власник' });
  const c0 = await login(e, o); await call(e, 'GET', '/api/me', { cookie: c0 });
  const sec = await webhookSecret(e);
  const h = u => call(e, 'POST', '/api/tg/webhook', { body: u, headers: { 'x-telegram-bot-api-secret-token': sec, noOrigin: true } });
  bot.reset();
  const r = await call(e, 'POST', '/api/leads', { body: { phone: '0670029111', service: 'Ремонт' }, headers: { ip: '10.10.0.1' } });
  ok(r.status === 200 && sends(bot.calls, 111).length === 1, 'нова заявка — як раніше');
  bot.reset();
  await h({ message: { message_id: 1, chat: { id: 111, type: 'private' }, from: { id: 111 }, text: '/settings' } });
  ok(/оновлюються/.test(sends(bot.calls, 111)[0].text), sends(bot.calls, 111)[0].text);
  const st = await call(e, 'POST', '/api/chat/start', { body: { lang: 'uk' }, headers: { ip: '10.10.0.2' } });
  const ch = { 'x-chat-sid': st.data.sid, 'x-chat-token': st.data.token, ip: '10.10.0.2' };
  await call(e, 'POST', '/api/chat/send', { body: { text: 'Привіт' }, headers: ch });
  const sid = (await e.DB.prepare('SELECT id FROM chat_sessions ORDER BY id DESC LIMIT 1').first()).id;
  bot.reset();
  await h({ message: { message_id: 2, chat: { id: 111, type: 'private' }, from: { id: 111 }, text: 'Вітаю!',
    reply_to_message: { message_id: 3, from: { id: BOT, is_bot: true }, text: 'Нова розмова', reply_markup: { inline_keyboard: [[{ text: 'x', callback_data: `c:${sid}:l` }]] } } } });
  ok(/Надіслано клієнту/.test(sends(bot.calls, 111)[0].text) && !/прийде сюди/.test(sends(bot.calls, 111)[0].text), sends(bot.calls, 111)[0].text);
  eq((await e.DB.prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE session_id = ? AND role = 'staff'").bind(sid).first()).n, 1);
  const out = await runChatNotices(e);
  ok(out && out.follow === undefined, JSON.stringify(out));
});

if (import.meta.url === `file://${process.argv[1]}`) process.exit(report() ? 1 : 0);
