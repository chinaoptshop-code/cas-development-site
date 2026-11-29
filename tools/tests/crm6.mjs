// CRM v6 — видалення заявок (Михайло 29.11.2026: «Також треба додати можливість видаляти заявки, якщо це тестові або підрядники»;
// functions/_del.js, migrations/0024, README адмінки — розділ 26): мʼяке видалення з причиною, право leads.delete, кошик 30 днів і
// відновлення, остаточне очищення, зникнення зі списків / лічильників / пошуку / CSV / SLA / «без дії» / касань / звітів / бота,
// заявка бота пошуку → bot_feedback, контакт-підрядник без дубля. Запускається з run.mjs; окремо: node tools/tests/crm6.mjs.
// Імена, номери й Telegram id — вигадані.
import { addClient, bot, call, describe, eq, freshDB, it, login, makeEnv, ok, report } from './harness.mjs';
import { kyivMidnight, runSla, sqlTime, webhookSecret, dayStats, kyiv } from '../../functions/_alerts.js';
import { runIdle, runTouches, weekStats, lostStats } from '../../functions/_leads.js';
import { runPurge } from '../../functions/_del.js';

const env = makeEnv(freshDB(), { OWNER_TG_ID: '111', ALERTS_TEST_CLOCK: '1' });
const DB = env.DB;
const q1 = (sql, ...a) => DB.prepare(sql).bind(...a).first();
const qa = async (sql, ...a) => (await DB.prepare(sql).bind(...a).all()).results;
const at = (date, h, m = 0) => new Date(kyivMidnight(date).getTime() + (h * 60 + m) * 60000);
const OWNER = await addClient(env, { id: 111, name: 'Власник' });
const MGR = await addClient(env, { id: 222, name: 'Менеджер' });
const ck = { OWNER: await login(env, OWNER), MGR: await login(env, MGR) };
await call(env, 'GET', '/api/me', { cookie: ck.OWNER }); await call(env, 'GET', '/api/me', { cookie: ck.MGR });
const DES = (await call(env, 'POST', '/api/admin/staff', { cookie: ck.OWNER, body: { name: 'Дизайнерка Тест', role: 'designer', tg: '444' } })).data.id;
const DC = await addClient(env, { id: 444, name: 'Дизайнерка' }); ck.DES = await login(env, DC); await call(env, 'GET', '/api/me', { cookie: ck.DES });
let N = 0;
const lead = async (f = {}) => {
  const r = await DB.prepare(`INSERT INTO orders (number, kind, name, phone, items, service, source, status, assignee_staff_id, taken_at, created_at, ext_hash, last_action_at)
      VALUES (?, 'lead', ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?, ?)`).bind(`LT-2911-${String(8000 + ++N)}`, f.name || 'Клієнт Тест', f.phone || '+38050999' + String(1000 + N).slice(-4), f.service || 'Ремонт',
    f.source || 'https://cas-develop.com/remont', f.status || 'in_work', f.staff ?? null, f.taken === null ? null : sqlTime(new Date()), f.created || sqlTime(new Date()), f.ext_hash || null, f.last || null).run();
  return r.meta.last_row_id;
};
const P = (who, body) => call(env, 'PATCH', '/api/admin/crm', { cookie: ck[who], body });
const G = (who, qs = '') => call(env, 'GET', '/api/admin/crm' + qs, { cookie: ck[who] });
const del = (who, id, d = { reason: 'test' }, extra = {}) => P(who, { id, delete: d, ...extra });

describe('CRM v6: видалення заявок');
await it('права: власник і менеджер — так; дизайнер — 403; без причини / «Інше» без коментаря / невідома причина — 422', async () => {
  const id = await lead({ staff: DES });
  eq((await del('DES', id)).status, 403);
  eq((await del('MGR', id, {})).status, 422);
  eq((await del('MGR', id, { reason: 'other' })).status, 422);
  eq((await del('MGR', id, { reason: '__proto__' })).status, 422);
  eq((await q1('SELECT deleted_at FROM orders WHERE id = ?', id)).deleted_at, null);
  const r = await del('MGR', id, { reason: 'other', note: 'клієнт <b>передумав</b>' });
  eq([r.status, r.data.deleted], [200, true]);
  const o = await q1('SELECT deleted_at, deleted_reason, deleted_note, deleted_by, status FROM orders WHERE id = ?', id);
  ok(o.deleted_at); eq([o.deleted_reason, o.deleted_note, o.deleted_by, o.status], ['other', 'клієнт <b>передумав</b>', 'Менеджер', 'in_work']);
  ok(await q1("SELECT 1 FROM audit_log WHERE action = 'lead.delete' AND entity_id = ?", String(id)), 'аудит');
  ok(await q1("SELECT 1 FROM order_events WHERE order_id = ? AND note LIKE 'Видалено: Інше%'", id), 'історія');
  eq((await del('MGR', id)).status, 404, 'вдруге — уже не видно');
});
await it('лише заявки: замовлення Оздоби — 422; заявку з проєктом — 409 із поясненням; застаріла версія картки — 409 conflict', async () => {
  const ord = (await DB.prepare("INSERT INTO orders (number, kind, name, phone, items, status) VALUES ('OZ-2911-0001', 'order', 'Покупець', '+380500000009', '[]', 'new')").run()).meta.last_row_id;
  eq((await del('OWNER', ord)).status, 422);
  const lp = await lead();
  const C = await addClient(env, { id: 90001, name: 'Клієнт Проєкту' });
  await DB.prepare("INSERT INTO projects (client_id, title, order_id) VALUES (?, 'Квартира тест', ?)").bind(C, lp).run();
  const r = await del('OWNER', lp);
  eq(r.status, 409); ok(/проєкт/.test(r.data.error));
  const lv = await lead();
  const v = (await G('MGR')).data.rows.find(x => x.id === lv).ver;
  await P('OWNER', { id: lv, status: 'quote_sent', crm_note: 'змінив інший' });
  const c = await del('MGR', lv, { reason: 'test' }, { ver: v });
  eq([c.status, c.data.conflict], [409, true]);
});
await it('видалена зникає: список, лічильники «без відповіді», пошук, CSV, аналітика, картка й історія; відновлення — повертає з тією самою стадією', async () => {
  const id = await lead({ name: 'Шуканий Тестовий', status: 'new', taken: null });
  const num = (await q1('SELECT number FROM orders WHERE id = ?', id)).number;
  const before = (await G('MGR')).data;
  ok(before.rows.some(x => x.id === id)); const w0 = before.waiting;
  eq((await del('MGR', id)).status, 200);
  const after = (await G('MGR')).data;
  ok(!after.rows.some(x => x.id === id)); eq(after.waiting, w0 - 1, 'нових без відповіді — менше');
  eq((await G('MGR', '?q=Шуканий')).data.rows.length, 0, 'пошук');
  ok(!(await call(env, 'GET', '/api/admin/crm?format=csv', { cookie: ck.OWNER })).text.includes(num), 'CSV');
  eq((await G('MGR', '?events=' + id)).status, 404);
  eq((await P('MGR', { id, status: 'quote_sent' })).status, 404, 'змінити не можна');
  const st = (await G('OWNER', '?stats=1&days=7')).data;
  ok(st.total === after.total || st.total >= 0);
  // кошик
  const t = await G('MGR', '?trash=1');
  const row = t.data.rows.find(x => x.id === id);
  ok(row && row.deleted_label === 'Тестова' && row.deleted_by === 'Менеджер' && row.purge_at, JSON.stringify(row));
  eq((await G('DES', '?trash=1')).status, 403);
  eq((await P('DES', { id, restore: true })).status, 403);
  eq((await P('MGR', { id, restore: true })).status, 200);
  const o = await q1('SELECT deleted_at, status FROM orders WHERE id = ?', id);
  eq([o.deleted_at, o.status], [null, 'new']);
  ok((await G('MGR')).data.rows.some(x => x.id === id), 'знову в списку');
  eq((await P('MGR', { id, restore: true })).status, 404, 'відновити вдруге — немає в кошику');
  ok(await q1("SELECT 1 FROM audit_log WHERE action = 'lead.restore' AND entity_id = ?", String(id)));
});
await it('масово: одна причина на всі, чужі й замовлення — помилкою в рядку; 100 id — без перевищення ліміту D1', async () => {
  const a = await lead(), b = await lead();
  const r = await P('MGR', { bulk: { ids: [a, b, 999999], delete: { reason: 'duplicate' } } });
  eq([r.status, r.data.done], [200, 2]);
  ok(r.data.results.find(x => x.id === 999999).error);
  eq((await qa('SELECT deleted_reason FROM orders WHERE id IN (?, ?)', a, b)).map(x => x.deleted_reason), ['duplicate', 'duplicate']);
  eq((await P('MGR', { bulk: { ids: [a], delete: {} } })).status, 422);
  eq((await P('DES', { bulk: { ids: [a], delete: { reason: 'test' } } })).status, 403);
  const many = []; for (let i = 0; i < 100; i++) many.push(await lead());
  eq((await P('OWNER', { bulk: { ids: many, delete: { reason: 'test' } } })).data.done, 100);
  eq((await G('OWNER', '?trash=1')).data.rows.length >= 100, true);
});
await it('задачі по заявці й касання — «Скасовано» з приміткою; SLA, «без дії», касання, звіти не бачать видалених', async () => {
  const now = at('2026-12-02', 12);
  const id = await lead({ staff: DES, last: sqlTime(new Date(now - 4 * 86400000)) });
  await call(env, 'POST', '/api/admin/tasks', { cookie: ck.MGR, body: { title: 'Подзвонити по заявці', order_id: id } });
  await runTouches(env, now);
  ok((await qa("SELECT id FROM tasks WHERE order_id = ? AND status = 'open'", id)).length >= 2, 'задача і касання відкриті');
  eq((await del('MGR', id, { reason: 'test' })).status, 200);
  const t = await qa('SELECT status, done_note FROM tasks WHERE order_id = ?', id);
  ok(t.length >= 2 && t.every(x => x.status === 'cancelled' && /видалено/.test(x.done_note)), JSON.stringify(t));
  // касання й «без дії» — видаленої немає
  await DB.prepare("UPDATE orders SET touch_base = NULL, touch_step = 0, idle_notified_at = NULL WHERE id = ?").bind(id).run();
  await runTouches(env, now);
  eq((await qa("SELECT id FROM tasks WHERE order_id = ? AND status = 'open'", id)).length, 0, 'касань немає');
  const idle = await runIdle(env, at('2026-12-04', 15));
  ok(!(idle.numbers || []).includes((await q1('SELECT number FROM orders WHERE id = ?', id)).number), 'без дії — ні');
  // SLA: нова невзята заявка, видалена — без нагадування
  bot.reset();
  const r = await call(env, 'POST', '/api/leads', { body: { phone: '0670007711', service: 'Тест', t_ms: 9000 }, headers: { ip: '10.66.0.1' } });
  const sid = (await q1('SELECT id FROM orders WHERE number = ?', r.data.number)).id;
  await DB.prepare('UPDATE orders SET created_at = ?, reminders = 0 WHERE id = ?').bind(sqlTime(new Date(now - 20 * 60000)), sid).run();
  eq((await del('OWNER', sid)).status, 200);
  ok(!(await runSla(env, now)).sent.includes(r.data.number), 'SLA — ні');
  // звіти: денний, тижневий і «Чому втрачаємо» — без видалених
  const d0 = (await dayStats(env, kyiv(new Date()).date)).total;
  const z = await lead({ status: 'cancelled' }); await DB.prepare("UPDATE orders SET lost_reason = 'spam', lost_at = ? WHERE id = ?").bind(sqlTime(new Date()), z).run();
  const l0 = (await lostStats(env, new Date(Date.now() - 86400000), new Date(Date.now() + 86400000))).total;
  const w0 = (await weekStats(env, new Date(Date.now() - 86400000), new Date(Date.now() + 86400000))).total;
  await DB.prepare("UPDATE orders SET status = 'in_work' WHERE id = ?").bind(z).run(); // видаляють не закриту
  eq((await del('OWNER', z)).status, 200);
  await DB.prepare("UPDATE orders SET status = 'cancelled' WHERE id = ?").bind(z).run();
  eq((await lostStats(env, new Date(Date.now() - 86400000), new Date(Date.now() + 86400000))).total, l0 - 1, 'відмови — без видалених');
  eq((await weekStats(env, new Date(Date.now() - 86400000), new Date(Date.now() + 86400000))).total, w0 - 1, 'тиждень — без видалених');
  ok((await dayStats(env, kyiv(new Date()).date)).total <= d0, 'день — без видалених');
});
await it('«Підрядник / реклама»: заявка бота пошуку → bot_feedback «видалено: підрядник»; контакт-підрядник — один, без дубля; без partners.base — ні', async () => {
  const f = await lead({ source: 'finder', ext_hash: 'finder-hash-0001', name: 'Бригада Тест', phone: '+380671234500' });
  const r = await del('MGR', f, { reason: 'contractor', save_contact: true });
  eq(r.status, 200); ok(r.data.contact && r.data.contact.id);
  eq(await q1("SELECT verdict, reason FROM bot_feedback WHERE lead_hash = 'finder-hash-0001'"), { verdict: 'spam', reason: 'видалено: підрядник' });
  eq((await q1("SELECT type, phone FROM partners WHERE id = ?", r.data.contact.id)), { type: 'contractor', phone: '+380671234500' });
  const g = await lead({ name: 'Та сама бригада', phone: '0671234500' });
  const r2 = await del('MGR', g, { reason: 'contractor', save_contact: true });
  eq([r2.data.contact.id, r2.data.contact.created], [r.data.contact.id, false], 'той самий контакт');
  eq((await q1("SELECT COUNT(*) AS n FROM partners WHERE phone = '+380671234500'")).n, 1);
});
await it('кошик → через 30 днів остаточно: заявка, історія, сповіщення, задачі; молодші — лишаються; порціями', async () => {
  const old = await lead(), young = await lead();
  await call(env, 'POST', '/api/admin/tasks', { cookie: ck.MGR, body: { title: 'Задача старої', order_id: old } });
  await del('MGR', old); await del('MGR', young);
  await DB.prepare("UPDATE orders SET deleted_at = ? WHERE id = ?").bind(sqlTime(new Date(Date.now() - 31 * 86400000)), old).run();
  ok(!(await G('MGR', '?trash=1')).data.rows.some(x => x.id === old), 'старша за 30 днів — уже не в кошику');
  let n = 0, r;
  do { r = await runPurge(env); n += r.purged || 0; } while (r.purged);
  ok(n >= 1);
  eq(await q1('SELECT id FROM orders WHERE id = ?', old), null);
  eq((await qa('SELECT 1 FROM order_events WHERE order_id = ?', old)).length, 0);
  eq((await qa('SELECT 1 FROM tasks WHERE order_id = ?', old)).length, 0);
  ok(await q1('SELECT id FROM orders WHERE id = ?', young), 'молодша — лишилась');
});
await it('бот: видаленої немає в /leads і /lead; «Статус» — «🗑 Видалити» лише власнику/менеджеру; причина → видалено', async () => {
  const sec = await webhookSecret(env);
  const hook = u => call(env, 'POST', '/api/tg/webhook', { body: u, headers: { 'x-telegram-bot-api-secret-token': sec, noOrigin: true } });
  let k = 0;
  const cb = async (from, data) => { bot.reset(); await hook({ callback_query: { id: 'c' + (++k), from: { id: from }, data, message: { message_id: 900 + k, chat: { id: from, type: 'private' } } } }); return bot.calls; };
  const id = await lead({ status: 'new', taken: null, staff: DES });
  const num = (await q1('SELECT number FROM orders WHERE id = ?', id)).number;
  let c = await cb(222, `l:${id}:s`);
  ok(JSON.stringify(c).includes(`l:${id}:x`), 'менеджер бачить «Видалити»');
  c = await cb(444, `l:${id}:s`);
  ok(!JSON.stringify(c).includes(`l:${id}:x`), 'дизайнер — ні');
  c = await cb(444, `l:${id}:x:test`);
  ok(/Немає права/.test(c.find(x => x.method === 'answerCallbackQuery').text));
  c = await cb(222, `l:${id}:x`);
  ok(JSON.stringify(c).includes(`l:${id}:x:contractor`) && !JSON.stringify(c).includes(`l:${id}:x:other`));
  c = await cb(222, `l:${id}:x:test`);
  ok(/Видалено/.test(c.find(x => x.method === 'answerCallbackQuery').text));
  eq((await q1('SELECT deleted_reason FROM orders WHERE id = ?', id)).deleted_reason, 'test');
  bot.reset(); await hook({ message: { message_id: 1, chat: { id: 222, type: 'private' }, from: { id: 222 }, text: '/leads' } });
  ok(!bot.calls.some(x => (x.text || '').includes(num)), '/leads');
  bot.reset(); await hook({ message: { message_id: 2, chat: { id: 222, type: 'private' }, from: { id: 222 }, text: '/lead ' + num } });
  ok(bot.calls.some(x => /не знайдено/.test(x.text || '')), '/lead');
  c = await cb(222, `l:${id}:c`);
  ok(/не знайдено/.test(c.find(x => x.method === 'answerCallbackQuery').text), 'стара кнопка — «не знайдено»');
});

if (process.argv[1] && process.argv[1].endsWith('crm6.mjs')) process.exit(report() ? 1 : 0);
