// CRM v5 «після заявки» (Михайло 28–29.11.2026; functions/_leads.js, migrations/0023, README адмінки — розділи 22–25):
//   • причина відмови — «Скасовано» лише з причиною (картка, масові дії), місячний звіт «Чому втрачаємо»;
//   • нагадування: SLA 15 хв — власнику один раз; «без дії 24 робочі год» (Пн–Пт 10:00–20:00) — відповідальному й власнику, один раз;
//   • ланцюжок касань — задачі через 3 і 7 днів після останнього контакту з текстом мовою заявки, без дублів, знімаються при дії й закритті;
//   • тижневий звіт власнику (понеділок після 10:00, раз на тиждень) — лише числа й назви джерел;
//   • вечір і вихідні: нова заявка й чат — одразу власнику й менеджерам (і тим, кого немає в ADMIN_TG_IDS), о 10:00 — «За ніч / вихідні».
// Запускається з run.mjs (спільний звіт); окремо: node tools/tests/crm5.mjs. Імена, номери й Telegram id — вигадані.
import { addClient, bot, call, describe, eq, freshDB, it, login, makeEnv, ok, report } from './harness.mjs';
import { kyivMidnight, runSla, sqlTime } from '../../functions/_alerts.js';
import { inWorkTime, nextWorkTime, runIdle, runMonthly, runOffhours, runTouches, runWeekly, workMinutes } from '../../functions/_leads.js';

const env = makeEnv(freshDB(), { OWNER_TG_ID: '111', ALERTS_TEST_CLOCK: '1' });
const DB = env.DB;
const q1 = (sql, ...a) => DB.prepare(sql).bind(...a).first();
const qa = async (sql, ...a) => (await DB.prepare(sql).bind(...a).all()).results;
// Київ — UTC+2 узимку: at('2026-12-02', 12) = середа 12:00 Київ
const at = (date, h, m = 0) => new Date(kyivMidnight(date).getTime() + (h * 60 + m) * 60000);
const sends = chat => bot.calls.filter(c => c.method === 'sendMessage' && (chat == null || String(c.chat_id) === String(chat)));

const OWNER = await addClient(env, { id: 111, name: 'Власник' });
const MGR = await addClient(env, { id: 222, name: 'Менеджер' });
const ck = { OWNER: await login(env, OWNER), MGR: await login(env, MGR) };
await call(env, 'GET', '/api/me', { cookie: ck.OWNER }); await call(env, 'GET', '/api/me', { cookie: ck.MGR });
const addStaff = async (name, role, tg) => (await call(env, 'POST', '/api/admin/staff', { cookie: ck.OWNER, body: { name, role, tg } })).data.id;
const S = { M2: await addStaff('Менеджер Два', 'manager', '333'), DES: await addStaff('Дизайнерка Тест', 'designer', '444') };
let N = 0;
const lead = async (f = {}) => {
  const r = await DB.prepare(`INSERT INTO orders (number, kind, name, phone, items, service, source, status, lang, assignee_staff_id, taken_at, created_at, ref_host)
      VALUES (?, 'lead', ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?, ?)`).bind(`LT-2611-${String(7000 + ++N)}`, f.name || 'Клієнт Тест', f.phone || '+380509990000', f.service || 'Дизайн інтерʼєру',
    f.source || 'https://cas-develop.com/dyzain', f.status || 'in_work', f.lang || 'uk', f.staff ?? null, f.taken ?? sqlTime(new Date()), f.created || sqlTime(new Date()), f.ref_host || null).run();
  const id = r.meta.last_row_id;
  if (f.last) await DB.prepare('UPDATE orders SET last_action_at = ? WHERE id = ?').bind(f.last, id).run();
  return id;
};
const patch = body => call(env, 'PATCH', '/api/admin/crm', { cookie: ck.MGR, body });

describe('CRM v5: причина відмови');
await it('«Скасовано» без причини — 422 need_reason; «Інше» без коментаря — 422; з причиною — збережено, в історії й аудиті; повернули — причину знято', async () => {
  const id = await lead();
  let r = await patch({ id, status: 'cancelled' });
  eq([r.status, r.data.need_reason], [422, true]);
  ok(r.data.reasons && r.data.reasons.expensive === 'Дорого', 'список причин у відповіді');
  r = await patch({ id, status: 'cancelled', lost_reason: 'other' });
  eq(r.status, 422);
  r = await patch({ id, status: 'cancelled', lost_reason: 'constructor' });
  eq(r.status, 422, 'причина лише зі списку');
  eq((await q1('SELECT status FROM orders WHERE id = ?', id)).status, 'in_work', 'без часткового збереження');
  r = await patch({ id, status: 'cancelled', lost_reason: 'expensive', lost_note: 'бюджет <b>менший</b>' });
  eq(r.status, 200);
  const o = await q1('SELECT status, lost_reason, lost_note, lost_at FROM orders WHERE id = ?', id);
  eq([o.status, o.lost_reason, o.lost_note], ['cancelled', 'expensive', 'бюджет <b>менший</b>']); ok(o.lost_at);
  ok(await q1("SELECT 1 FROM order_events WHERE order_id = ? AND note = 'Відмова: Дорого — бюджет <b>менший</b>'", id), 'історія');
  ok(await q1("SELECT 1 FROM audit_log WHERE entity_id = ? AND after LIKE '%expensive%'", String(id)), 'аудит');
  r = await patch({ id, status: 'in_work' });
  eq(r.status, 200);
  eq(await q1('SELECT lost_reason, lost_at FROM orders WHERE id = ?', id), { lost_reason: null, lost_at: null });
  ok((await call(env, 'GET', '/api/admin/crm', { cookie: ck.MGR })).data.lost_reasons.no_contact, 'GET віддає список причин');
});
await it('масові дії: «Скасовано» без причини — 422 для всіх, з причиною — усім одна; замовлення Оздоби причини не потребують', async () => {
  const a = await lead(), b = await lead();
  let r = await patch({ bulk: { ids: [a, b], status: 'cancelled' } });
  eq([r.status, r.data.need_reason], [422, true]);
  r = await patch({ bulk: { ids: [a, b], status: 'cancelled', lost_reason: 'no_contact' } });
  eq([r.status, r.data.done], [200, 2]);
  eq((await qa('SELECT lost_reason FROM orders WHERE id IN (?, ?)', a, b)).map(x => x.lost_reason), ['no_contact', 'no_contact']);
  const ord = (await DB.prepare("INSERT INTO orders (number, kind, name, phone, items, status) VALUES ('OZ-2611-0001', 'order', 'Покупець', '+380500000001', '[]', 'new')").run()).meta.last_row_id;
  eq((await patch({ id: ord, status: 'cancelled' })).status, 200);
});

describe('CRM v5: нагадування після заявки');
await it('нова заявка вночі — одразу власнику й обом менеджерам (і тому, кого немає в ADMIN_TG_IDS); вимкненому — ні', async () => {
  const off = await addStaff('Вимкнений Тест', 'manager', '666');
  await call(env, 'PATCH', '/api/admin/staff', { cookie: ck.OWNER, body: { id: off, active: false } });
  bot.reset();
  const r = await call(env, 'POST', '/api/leads', { body: { phone: '0670001234', service: 'Ремонт квартири', t_ms: 9000 }, headers: { ip: '10.55.0.1' } });
  eq(r.status, 200);
  for (const c of ['111', '222', '333']) ok(sends(c).some(m => m.text.includes(r.data.number)), 'сповіщення ' + c);
  eq(sends('666').length, 0);
  eq(sends('444').length, 0, 'дизайнерці — лише призначене');
});
await it('SLA: перше нагадування — усім разом із власником («власнику»), друге — без власника', async () => {
  const now = at('2026-12-02', 12);
  await DB.prepare("UPDATE orders SET taken_at = COALESCE(taken_at, created_at), reminders = 2").run(); // інші заявки стенду — не заважають
  const r = await call(env, 'POST', '/api/leads', { body: { phone: '0670001299', service: 'Дизайн', t_ms: 9000 }, headers: { ip: '10.55.0.2' } });
  const id = (await q1('SELECT id FROM orders WHERE number = ?', r.data.number)).id;
  await DB.prepare('UPDATE orders SET created_at = ? WHERE id = ?').bind(sqlTime(new Date(now - 20 * 60000)), id).run();
  bot.reset();
  eq((await runSla(env, now)).sent, [r.data.number]);
  ok(sends('111').some(m => /власнику/.test(m.text)) && sends('222').length && sends('333').length, 'перше — усім');
  bot.reset();
  eq((await runSla(env, new Date(now.getTime() + 61 * 60000))).sent, [r.data.number]);
  eq(sends('111').length, 0, 'друге — без власника'); ok(sends('222').length && sends('333').length);
});
await it('«без дії 24 робочі години»: рахуємо лише Пн–Пт 10:00–20:00; один раз; відповідальному й власнику; вихідні — тиша', async () => {
  eq(workMinutes(at('2026-11-30', 10), at('2026-12-01', 12)), 720);
  eq(workMinutes(at('2026-11-27', 19), at('2026-11-30', 11)), 120, 'п’ятниця вечір → понеділок: лише 2 год');
  const id = await lead({ staff: S.DES, last: sqlTime(at('2026-11-30', 10)) });
  bot.reset();
  let r = await runIdle(env, at('2026-12-01', 12));
  ok(!r.numbers || !r.numbers.length, '12 робочих год — рано');
  r = await runIdle(env, at('2026-12-02', 15));
  const num = (await q1('SELECT number FROM orders WHERE id = ?', id)).number;
  ok(r.numbers.includes(num), JSON.stringify(r));
  ok(sends('444').some(m => m.text.includes(num)), 'відповідальній');
  ok(sends('111').some(m => m.text.includes(num) && /24 робочі/.test(m.text)), 'власнику');
  ok(!sends().some(m => m.text.includes('+380509990000')), 'без телефону клієнта');
  bot.reset();
  r = await runIdle(env, at('2026-12-03', 15));
  ok(!(r.numbers || []).includes(num), 'другий раз — ні'); eq(sends().filter(m => m.text.includes(num)).length, 0);
  eq((await runIdle(env, at('2026-12-05', 12))).quiet, true, 'субота — тиша');
});
await it('дія з CRM («Подзвонив»/нотатка) — відлік заново (last_action_at)', async () => {
  const id = await lead({ staff: S.DES, last: '2026-01-01 08:00:00' });
  eq((await patch({ id, note: 'Подзвонив, просить кошторис' })).status, 200);
  ok((await q1('SELECT last_action_at FROM orders WHERE id = ?', id)).last_action_at > '2026-01-01 08:00:00');
});

describe('CRM v5: ланцюжок касань');
await it('через 3 дні — «Касання 1» відповідальній з текстом мовою заявки й нагадуванням у робочий час; без дублів', async () => {
  const now = at('2026-12-05', 12); // субота: нагадування — у понеділок о 10:00
  const id = await lead({ staff: S.DES, lang: 'en', name: 'Test <i>Client</i>', last: sqlTime(new Date(now - 3.5 * 86400000)) });
  let r = await runTouches(env, now);
  ok(r.made >= 1, JSON.stringify(r));
  const t = await qa('SELECT * FROM tasks WHERE order_id = ? AND auto IS NOT NULL', id);
  eq(t.length, 1); eq([t[0].auto, t[0].status, t[0].assignee_staff_id], ['touch3', 'open', S.DES]);
  ok(/^Касання 1/.test(t[0].title) && /just a quick follow-up/.test(t[0].note), t[0].title + ' / ' + t[0].note);
  eq(t[0].remind_at, sqlTime(at('2026-12-07', 10)), 'нагадування — у понеділок 10:00');
  ok(!/\$|₴|€/.test(t[0].note), 'без цін');
  await runTouches(env, now); await runTouches(env, new Date(now.getTime() + 3600000));
  eq((await qa('SELECT id FROM tasks WHERE order_id = ? AND auto IS NOT NULL', id)).length, 1, 'без дублів');
  // через 7 днів — «Касання 2», невиконане «Касання 1» знято
  r = await runTouches(env, new Date(now.getTime() + 4 * 86400000));
  const t2 = await qa('SELECT auto, status FROM tasks WHERE order_id = ? AND auto IS NOT NULL ORDER BY id', id);
  eq(t2, [{ auto: 'touch3', status: 'cancelled' }, { auto: 'touch7', status: 'open' }]);
  await runTouches(env, new Date(now.getTime() + 9 * 86400000));
  eq((await qa('SELECT id FROM tasks WHERE order_id = ? AND auto IS NOT NULL', id)).length, 2, 'більше касань немає');
  // новий контакт — відкриті касання знято, відлік заново
  eq((await patch({ id, note: 'Клієнт відповів' })).status, 200);
  eq((await qa("SELECT id FROM tasks WHERE order_id = ? AND auto IS NOT NULL AND status = 'open'", id)).length, 0);
});
await it('закриття заявки знімає касання; без відповідального, з угодою або давніше 30 діб — задач немає', async () => {
  const now = at('2026-12-02', 12);
  const a = await lead({ staff: S.DES, last: sqlTime(new Date(now - 4 * 86400000)) });
  await runTouches(env, now);
  eq((await qa("SELECT id FROM tasks WHERE order_id = ? AND status = 'open' AND auto IS NOT NULL", a)).length, 1);
  eq((await patch({ id: a, status: 'cancelled', lost_reason: 'postponed' })).status, 200);
  eq((await qa("SELECT id FROM tasks WHERE order_id = ? AND status = 'open' AND auto IS NOT NULL", a)).length, 0);
  const b = await lead({ staff: null, last: sqlTime(new Date(now - 4 * 86400000)) });
  const c = await lead({ staff: S.DES, status: 'contract', last: sqlTime(new Date(now - 4 * 86400000)) });
  const d = await lead({ staff: S.DES, last: sqlTime(new Date(now - 40 * 86400000)) });
  await runTouches(env, now);
  eq((await qa(`SELECT id FROM tasks WHERE order_id IN (?, ?, ?) AND auto IS NOT NULL`, b, c, d)).length, 0);
  ok(nextWorkTime(at('2026-12-02', 21)).getTime() === at('2026-12-03', 10).getTime() && inWorkTime(at('2026-12-02', 12)));
});
await it('бот: нагадування касання приходить відповідальній у робочий час із кнопкою заявки', async () => {
  const { runTaskNotices } = await import('../../functions/_tasks.js');
  await DB.prepare("UPDATE tasks SET remind_at = NULL WHERE auto IS NULL").run();
  const id = await lead({ staff: S.DES, last: sqlTime(new Date(at('2026-12-02', 12) - 3.2 * 86400000)) });
  await runTouches(env, at('2026-12-02', 12));
  bot.reset();
  await runTaskNotices(env, at('2026-12-02', 12, 5));
  const num = (await q1('SELECT number FROM orders WHERE id = ?', id)).number;
  const m = sends('444').find(x => /Касання 1/.test(x.text) && x.text.includes(num));
  ok(m, 'нагадування'); ok(JSON.stringify(m.reply_markup).includes(`l:${id}:v`), 'кнопка заявки');
});

describe('CRM v5: звіти власнику');
await it('«Чому втрачаємо»: перший робочий день місяця після 10:00, раз на місяць, лише власнику; причини й джерела без телефонів', async () => {
  await DB.prepare("UPDATE orders SET lost_reason = NULL, lost_at = NULL").run();
  const mk = async (reason, source, host) => { const id = await lead({ source, ref_host: host }); await DB.prepare("UPDATE orders SET status = 'cancelled', lost_reason = ?, lost_at = ? WHERE id = ?").bind(reason, sqlTime(at('2026-11-15', 12)), id).run(); };
  await mk('expensive', 'chat', null); await mk('expensive', 'https://cas-develop.com/remont', 'www.google.com'); await mk('spam', 'finder', null);
  const dec = await lead(); await DB.prepare("UPDATE orders SET status = 'cancelled', lost_reason = 'other', lost_at = ? WHERE id = ?").bind(sqlTime(at('2026-12-01', 9)), dec).run();
  eq((await runMonthly(env, at('2026-12-01', 9))).due, false, 'до 10:00 — ні');
  eq((await DB.prepare("SELECT value FROM settings WHERE key = 'lead_lost_month'").first()), null);
  await DB.prepare("INSERT INTO settings (key, value) VALUES ('lead_lost_month', '2026-11')").run(); // уже працювало в листопаді
  bot.reset();
  const r = await runMonthly(env, at('2026-12-01', 11));
  eq([r.due, r.stats.total], [true, 3], JSON.stringify(r.stats));
  const m = sends('111')[0];
  ok(m && /Чому втрачаємо — листопад 2026/.test(m.text) && /Дорого: 2/.test(m.text) && /Спам \/ реклама: 1/.test(m.text) && /Чат на сайті: 1/.test(m.text) && /Google: 1/.test(m.text), m && m.text);
  eq(sends('222').length + sends('333').length, 0, 'лише власнику');
  ok(!/\+380/.test(m.text), 'без телефонів');
  eq((await runMonthly(env, at('2026-12-01', 15))).already, true, 'раз на місяць');
  await DB.prepare("DELETE FROM settings WHERE key = 'lead_lost_month'").run();
  bot.reset();
  eq((await runMonthly(env, at('2027-01-04', 11))).first, true, 'перший запуск після оновлення — лише запамʼятовує місяць');
  eq(sends().length, 0);
});
await it('тижневий звіт: понеділок після 10:00, раз на тиждень, лише власнику; заявки за каналами й джерелами, SLA, відмови, задачі, чат', async () => {
  // тиждень 04.01–10.01.2027 (звіт — у понеділок 11.01): заявки стенду створено раніше — не входять
  const wk = d => sqlTime(at(d, 12));
  await lead({ source: 'chat', created: wk('2027-01-05') });
  await lead({ source: 'https://cas-develop.com/remont', ref_host: 'www.google.com', created: wk('2027-01-06') });
  const late = await lead({ source: 'finder', created: wk('2027-01-07') });
  await DB.prepare('UPDATE orders SET reaction_min = 45 WHERE id = ?').bind(late).run();
  await lead({ created: wk('2027-01-11') }); // цього тижня — не входить
  await DB.prepare("INSERT INTO chat_sessions (sid, token_hash, lang, page, last_user_id, handoff_reason, created_at) VALUES ('s1', 'h', 'uk', '/', 3, 'asks_human', ?), ('s2', 'h', 'en', '/en', 1, NULL, ?)").bind(wk('2027-01-06'), wk('2027-01-08')).run();
  eq((await runWeekly(env, at('2027-01-11', 9))).due, false, 'до 10:00 — ні');
  eq((await runWeekly(env, at('2027-01-12', 11))).due, false, 'вівторок — ні');
  bot.reset();
  const r = await runWeekly(env, at('2027-01-11', 10, 7));
  eq([r.from, r.to, r.stats.total, r.stats.sla_late, r.stats.chats, r.stats.handoff], ['2027-01-04', '2027-01-10', 3, 1, 2, 1]);
  const m = sends('111')[0];
  ok(m && /Тиждень 04\.01–10\.01/.test(m.text) && /Заявок: <b>3<\/b>/.test(m.text) && /Бот пошуку: 1/.test(m.text) && /Google: 1/.test(m.text) && /Розмов у чаті: <b>2<\/b>, передано людині: <b>1<\/b>/.test(m.text), m && m.text);
  ok(!/\+380|Клієнт Тест/.test(m.text), 'без телефонів і імен клієнтів');
  eq(sends('222').length, 0, 'лише власнику');
  eq((await runWeekly(env, at('2027-01-11', 16))).already, true, 'раз на тиждень');
});
await it('«За вихідні»: о 10:00 понеділка — список заявок і розмов з п’ятниці 20:00 власнику й менеджерам, без телефонів; раз на день; порожньо — без повідомлення', async () => {
  // вихідні 15.01 (пт) 20:00 → 18.01.2027 (пн) 10:00
  await lead({ created: sqlTime(at('2027-01-15', 19)) }); // п’ятниця до 20:00 — ні
  const sat = await lead({ created: sqlTime(at('2027-01-16', 14)), service: 'Будинок <під ключ>', source: 'chat' });
  await lead({ created: sqlTime(at('2027-01-18', 10, 30)) }); // понеділок після 10:00 — ні
  await DB.prepare("INSERT INTO chat_sessions (sid, token_hash, lang, page, last_user_id, created_at) VALUES ('s3', 'h', 'de', '/de/', 2, ?), ('s4', 'h', 'uk', '/', 0, ?)").bind(sqlTime(at('2027-01-17', 22)), sqlTime(at('2027-01-17', 23))).run();
  eq((await runOffhours(env, at('2027-01-17', 12))).due, false, 'неділя — ні');
  bot.reset();
  const r = await runOffhours(env, at('2027-01-18', 10, 5));
  eq([r.leads, r.chats], [1, 1]);
  const num = (await q1('SELECT number FROM orders WHERE id = ?', sat)).number;
  for (const c of ['111', '222', '333']) { const m = sends(c)[0]; ok(m && /За вихідні/.test(m.text) && m.text.includes(num) && /Будинок &lt;під ключ&gt;/.test(m.text) && /DE/.test(m.text), c + ': ' + (m && m.text)); ok(!/\+380/.test(m.text)); }
  eq((await runOffhours(env, at('2027-01-18', 11))).already, true);
  bot.reset();
  const t = await runOffhours(env, at('2027-01-19', 10, 5));
  eq([t.leads, t.chats, t.sent], [0, 0, 0], 'порожня ніч — без повідомлення');
});
await it('розклад /api/admin/lead-sla викликає кроки «після заявки»; {"task": "weekly"} — звіт зараз', async () => {
  const r = await call(env, 'POST', '/api/admin/lead-sla', { body: { now: at('2026-12-02', 12).toISOString() }, headers: { 'x-lead-key': 'lead-key', noOrigin: true } });
  eq(r.status, 200);
  for (const k of ['offhours', 'idle', 'touches', 'weekly', 'monthly']) ok(r.data.leads && r.data.leads[k] && !r.data.leads[k].error, k + ': ' + JSON.stringify(r.data.leads));
  bot.reset();
  const w = await call(env, 'POST', '/api/admin/lead-sla', { body: { task: 'weekly', now: at('2026-12-02', 12).toISOString() }, headers: { 'x-lead-key': 'lead-key', noOrigin: true } });
  eq([w.status, w.data.weekly.due], [200, true]); ok(sends('111').length === 1);
});

if (process.argv[1] && process.argv[1].endsWith('crm5.mjs')) process.exit(report() ? 1 : 0);
