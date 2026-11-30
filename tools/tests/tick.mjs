// Тік розкладу з Mac mini (30.11.2026): POST /api/bot/tick (functions/api/bot/tick.js) — той самий раннер, що й POST /api/admin/lead-sla
// (functions/_tick.js runTick). Ключ X-Bot-Key = LEADBOT_KEY; частіше ніж раз на 4 хв — {skipped: true} без запису в D1;
// два тіки поспіль / GitHub і Mac одночасно — одне нагадування; у відповіді лише лічильники.
// Запускається з run.mjs (спільний звіт); окремо: node tools/tests/tick.mjs. Номери й Telegram id — вигадані.
import { bot, call, describe, eq, freshDB, it, makeEnv, ok, report } from './harness.mjs';
import { kyivMidnight, sqlTime } from '../../functions/_alerts.js';
import { tickReset } from '../../functions/api/bot/tick.js';

const KEY = 'tick-test-key-0123456789abcdef';
const env = makeEnv(freshDB(), { OWNER_TG_ID: '111', ALERTS_TEST_CLOCK: '1', LEADBOT_KEY: KEY });
const DB = env.DB;
const q1 = (sql, ...a) => DB.prepare(sql).bind(...a).first();
const at = (date, h, m = 0) => new Date(kyivMidnight(date).getTime() + (h * 60 + m) * 60000);
const NOW = at('2026-12-02', 12); // середа, робочий день
let ipN = 0;
const tick = (body = { now: NOW.toISOString() }, key = KEY) =>
  call(env, 'POST', '/api/bot/tick', { body, headers: { ...(key == null ? {} : { 'x-bot-key': key }), ip: '10.91.0.1', noOrigin: true } });
const sla = () => call(env, 'POST', '/api/admin/lead-sla', { body: { now: NOW.toISOString() }, headers: { 'x-lead-key': 'lead-key', noOrigin: true } });
const fresh = async () => { tickReset(); await DB.prepare("DELETE FROM settings WHERE key = 'tick_last'").run(); };
const reminders = () => bot.calls.filter(c => c.method === 'sendMessage' && /Заявка без відповіді/.test(c.text || ''));
// Mac mini — одна адреса: перевірку «серії невірних ключів» middleware памʼятає 60 с (functions/api/bot/_middleware.js), тож повтор не читає rate_hits
// заявка, що чекає 20 хв (нова, не взята, сповіщення «нова» було) — SLA має нагадати рівно один раз
const lead = async () => {
  const r = await call(env, 'POST', '/api/leads', { body: { phone: '0670009' + String(100 + ++ipN).slice(-3), service: 'Дизайн', t_ms: 9000 }, headers: { ip: '10.92.0.' + (ipN % 200 + 1) } });
  ok(r.status === 200 && r.data.number, 'заявка створена');
  await DB.prepare('UPDATE orders SET created_at = ? WHERE number = ?').bind(sqlTime(new Date(NOW - 20 * 60000)), r.data.number).run();
  return r.data.number;
};

describe('Тік розкладу: POST /api/bot/tick');
await it('без ключа / з чужим ключем — 401, раннер не запускається', async () => {
  await fresh();
  eq((await tick(undefined, null)).status, 401);
  eq((await tick(undefined, 'wrong-key-wrong-key-wrong-key')).status, 401);
  eq(await q1("SELECT value FROM settings WHERE key = 'tick_last'"), null, 'мітки немає');
  eq((await call(env, 'GET', '/api/bot/tick', { headers: { 'x-bot-key': KEY, noOrigin: true } })).status, 405, 'лише POST');
});
await it('з ключем — прохід: SLA-нагадування по заявці, що чекає 20 хв; у відповіді лише лічильники', async () => {
  await fresh();
  const num = await lead();
  bot.reset();
  const r = await tick();
  eq(r.status, 200);
  ok(!r.data.skipped && r.data.sla && r.data.sla.sent === 1, 'sla.sent — кількість: ' + JSON.stringify(r.data.sla));
  ok(reminders().length > 0, 'нагадування надіслано');
  ok(!r.text.includes(num) && !/0670009|Дизайн|\+380/.test(r.text), 'без номерів заявок, телефонів і текстів: ' + r.text.slice(0, 300));
  ok(Number((await q1("SELECT value FROM settings WHERE key = 'tick_last'")).value) > 0, 'мітка tick_last');
});
await it('повтор < 4 хв — {skipped: true}: без проходу й без запису в D1 (і після рестарту ізоляту — лише читання мітки)', async () => {
  await fresh();
  eq((await tick()).data.skipped, undefined);
  const mark = (await q1("SELECT value FROM settings WHERE key = 'tick_last'")).value;
  const sqls = [], prep = DB.prepare.bind(DB);
  DB.prepare = sql => { sqls.push(sql); return prep(sql); };
  bot.reset();
  let r = await tick();
  eq([r.status, r.data], [200, { ok: true, skipped: true }]);
  tickReset(); // новий ізолят: памʼяті немає — рішення за міткою в D1
  r = await tick();
  eq([r.status, r.data], [200, { ok: true, skipped: true }]);
  DB.prepare = prep;
  eq(bot.calls.length, 0, 'нічого не надіслано');
  eq((await q1("SELECT value FROM settings WHERE key = 'tick_last'")).value, mark, 'мітка не змінилась');
  eq(sqls.filter(q => !/^\s*SELECT/i.test(q)), [], 'жодного запису в D1');
  eq(sqls, ["SELECT value FROM settings WHERE key = 'tick_last'"], 'лише одне читання мітки (після рестарту), перший повтор — без D1');
});
await it('через ≥ 4 хв — знову прохід', async () => {
  await fresh();
  await tick();
  tickReset();
  await DB.prepare("UPDATE settings SET value = ? WHERE key = 'tick_last'").bind(String(Math.floor(Date.now() / 1000) - 241)).run();
  const r = await tick();
  eq(r.data.skipped, undefined);
  ok(r.data.sla, 'прохід із лічильниками');
});
await it('два тіки поспіль (одночасно) — одне нагадування', async () => {
  await fresh();
  await DB.prepare('UPDATE orders SET taken_at = COALESCE(taken_at, created_at), reminders = 2').run(); // інші заявки стенду не заважають
  await lead();
  bot.reset();
  const [a, b] = await Promise.all([tick(), tick()]);
  eq([a.status, b.status], [200, 200]);
  eq([a.data.skipped, b.data.skipped].filter(Boolean).length, 1, 'один із двох пропущено');
  eq(reminders().length, 2, 'одне нагадування (власнику й менеджеру з ADMIN_TG_IDS — по одному повідомленню)');
});
await it('GitHub (lead-sla) і Mac (tick) — без подвійних сповіщень; після lead-sla тік 4 хв не запускає раннер', async () => {
  await fresh();
  await DB.prepare('UPDATE orders SET taken_at = COALESCE(taken_at, created_at), reminders = 2').run();
  await lead();
  bot.reset();
  const s = await sla();
  eq(s.status, 200);
  eq(s.data.sla.sent.length, 1, 'lead-sla нагадав');
  const n = reminders().length;
  ok(n > 0);
  tickReset();
  eq((await tick()).data, { ok: true, skipped: true }, 'мітку поставив lead-sla');
  await fresh(); // навіть якщо мітки немає (Mac і GitHub розминулись) — повтор не дублює: нагадування вже «забране»
  const r = await tick();
  eq(r.data.sla.sent, 0);
  eq(reminders().length, n, 'нових нагадувань немає');
});

if (process.argv[1] && process.argv[1].endsWith('tick.mjs')) process.exit(report() ? 1 : 0);
