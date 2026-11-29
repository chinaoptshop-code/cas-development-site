// Після заявки: робочий час, причина відмови, нагадування «без дії», ланцюжок касань і звіти власнику (Михайло 28–29.11.2026:
// «Нагадування менеджеру», «Ланцюжок касань», «Причина відмови», тижневий звіт; «вечір і вихідні» — зведення «За ніч / вихідні»).
// Поля — migrations/0023_lead_followup.sql; інструкція — tools/admin/README.md, розділи 22–25. Викликає розклад /api/admin/lead-sla
// (кожні 5 хв). Сповіщення — лише через functions/_alerts.js (tg / notifyStaff / alertIds), Telegram-тексти — HTML-екрановані,
// без телефонів і імен клієнтів у звітах. Вибірки розкладу читають лише відкриті заявки без угоди — частковий індекс orders_lead_open
// (умова «kind = 'lead' AND status IN ('new', 'in_work', 'quote_sent')» дослівно як в індексі).
import { delReady, dict, notDel } from './_lib.js';
import { CRM_URL, SLA_MIN, alertIds, escHtml as esc, fmtMin, kyiv, kyivMidnight, notifyStaff, ownerIds, parseUtc, sqlTime, tg } from './_alerts.js';
import { noTable } from './_roles.js';
import { touchText } from './_client_msgs.js';
import { pickChats } from './_tgprefs.js';
import { refHostLabel } from './_refhost.js';

// ===== робочий час: Пн–Пт 10:00–20:00 за Києвом =====
const WORK = [10, 20];
const addDays = (date, n) => new Date(Date.parse(date + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
export const atKyiv = (date, h, m = 0) => new Date(kyivMidnight(date).getTime() + (h * 60 + m) * 60000);
export const isWorkday = date => { const w = new Date(date + 'T12:00:00Z').getUTCDay(); return w >= 1 && w <= 5; };
export const inWorkTime = d => { const k = kyiv(d); return isWorkday(k.date) && k.h >= WORK[0] && k.h < WORK[1]; };
// хвилини робочого часу між a і b (Пн–Пт 10:00–20:00 Київ); до 120 днів
export function workMinutes(a, b) {
  if (!(b > a)) return 0;
  let t = 0, day = kyiv(a).date;
  const end = kyiv(b).date;
  for (let i = 0; i < 120 && day <= end; i++, day = addDays(day, 1)) {
    if (!isWorkday(day)) continue;
    const lo = Math.max(a.getTime(), atKyiv(day, WORK[0]).getTime()), hi = Math.min(b.getTime(), atKyiv(day, WORK[1]).getTime());
    if (hi > lo) t += (hi - lo) / 60000;
  }
  return Math.floor(t);
}
// найближчий момент робочого часу (зараз, якщо вже робочий)
export function nextWorkTime(d) {
  if (inWorkTime(d)) return d;
  let day = kyiv(d).date;
  if (isWorkday(day) && kyiv(d).h < WORK[0]) return atKyiv(day, WORK[0]);
  for (let i = 0; i < 10; i++) { day = addDays(day, 1); if (isWorkday(day)) return atKyiv(day, WORK[0]); }
  return d;
}
// кінець попереднього робочого вікна (20:00 найближчого робочого дня перед date)
export function prevWorkEnd(date) {
  let day = date;
  for (let i = 0; i < 10; i++) { day = addDays(day, -1); if (isWorkday(day)) return atKyiv(day, WORK[1]); }
  return atKyiv(addDays(date, -1), WORK[1]);
}

// ===== причина відмови =====
// Заявку «Скасовано» (кінець воронки без угоди) закривають лише з причиною зі списку; «Інше» — з коментарем.
export const LOST_REASONS = dict({
  expensive: 'Дорого', other_contractor: 'Обрали іншого підрядника', postponed: 'Відклали', not_profile: 'Не наш профіль / місто',
  no_contact: 'Не виходить на звʼязок', spam: 'Спам / реклама', other: 'Інше',
});
export const LOST_STATUS = 'cancelled';
// {reason, note} або {error}
export function lostOf(d) {
  const reason = String((d && d.lost_reason) || '');
  if (!LOST_REASONS[reason]) return { error: 'Вкажіть причину відмови: ' + Object.values(LOST_REASONS).join(', ') };
  const note = String((d && d.lost_note) || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300) || null;
  if (reason === 'other' && !note) return { error: 'Причина «Інше» — з коментарем: що саме сталося' };
  return { reason, note };
}
export const lostLine = (reason, note) => `Відмова: ${LOST_REASONS[reason] || reason}${note ? ' — ' + note : ''}`;

// Канал заявки — для звітів (як placeOf у CRM, без «#місця» форми)
export const channelOf = o => (o.kind === 'order' ? 'Замовлення Оздоби' : o.source === 'chat' ? 'Чат на сайті' : o.source === 'finder' ? 'Бот пошуку'
  : /cas-develop\.com|\.pages\.dev/.test(o.source || '') ? 'Форма сайту' : 'Вручну / дзвінок');
const hostOf = o => refHostLabel(o.ref_host) || 'без зовнішнього джерела';
// = умова індексу orders_lead_open (migrations/0023; з 0024 — і «не видалена»): дослівно, щоб D1 брав частковий індекс
const OPEN0 = "kind = 'lead' AND status IN ('new', 'in_work', 'quote_sent')";
const openSql = async env => OPEN0 + ((await delReady(env)) ? ' AND deleted_at IS NULL' : '');
const cut = (s, n) => { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const noCol = e => /no such column|has no column/i.test(String(e && e.message || e)) || noTable(e);
const dm = date => date.slice(8, 10) + '.' + date.slice(5, 7);
const count = (list, key) => { const m = new Map(); for (const o of list) { const k = key(o); m.set(k, (m.get(k) || 0) + 1); } return [...m.entries()].sort((a, b) => b[1] - a[1]); };
const lines = (pairs, n = 10) => pairs.slice(0, n).map(([k, v]) => `• ${esc(k)}: ${v}`);
// pref — вид для особистих налаштувань (functions/_tgprefs.js: remind | digest), null — усім
async function sendChats(env, chats, text, kb, pref = null) {
  let n = 0;
  if (pref) chats = await pickChats(env, chats.map(String), pref);
  for (const chat of chats) if (await tg(env, 'sendMessage', { chat_id: String(chat), text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...(kb ? { reply_markup: kb } : {}) })) n++;
  return n;
}
const crmKb = { inline_keyboard: [[{ text: '📋 Відкрити CRM', url: CRM_URL }]] };
const leadBtns = list => ({ inline_keyboard: [...list.slice(0, 8).map(o => [{ text: `📋 ${o.number}`, callback_data: `l:${o.id}:v` }]), [{ text: '📋 Відкрити CRM', url: CRM_URL }]] });

// ===== дія із заявкою (crm.js patchOne): відлік «без дії» і касань — з цього моменту; задачі касань знімаються =====
export async function leadAction(env, o, closed, at = new Date()) {
  try {
    await env.DB.prepare('UPDATE orders SET last_action_at = ? WHERE id = ?').bind(sqlTime(at), o.id).run();
    await closeTouches(env, o.id, closed ? 'заявку закрито' : 'новий контакт');
  } catch (e) { if (!noCol(e)) throw e; } // до 0023
}
// відкриті задачі ланцюжка по заявці → «Скасовано» (нагадування теж знімається)
export async function closeTouches(env, orderId, why) {
  try {
    await env.DB.prepare(`UPDATE tasks SET status = 'cancelled', remind_at = NULL, done_note = ?, updated_at = datetime('now')
        WHERE order_id = ? AND auto IS NOT NULL AND status = 'open'`).bind('Знято автоматично: ' + why, orderId).run();
  } catch (e) { if (!noCol(e)) throw e; }
}

// ===== нагадування «24 робочі години без дії» =====
// Заявку взяли в роботу (taken_at), угоди ще немає (Нова / В роботі / Розрахунок), а від останньої дії минуло ≥ 24 год робочого
// часу — одне нагадування на заявку відповідальному й власнику (кожному — одним повідомленням зі списком). Лише в робочий час.
// Заявки, де остання дія давніша за 30 діб (до запуску функції), позначаються без повідомлення.
export const IDLE_MIN = 24 * 60;
export async function runIdle(env, now = new Date()) {
  if (!inWorkTime(now)) return { quiet: true };
  let rows;
  try {
    rows = (await env.DB.prepare(`SELECT id, number, service, status, assignee, assignee_staff_id, last_action_at FROM orders
        WHERE ${await openSql(env)} AND last_action_at IS NOT NULL AND last_action_at <= ? AND taken_at IS NOT NULL AND idle_notified_at IS NULL
        ORDER BY last_action_at LIMIT 200`).bind(sqlTime(new Date(now - 86400000))).all()).results;
  } catch (e) { if (noCol(e)) return { pending: true }; throw e; }
  const due = [];
  for (const o of rows) {
    const from = parseUtc(o.last_action_at), old = now - from > 30 * 86400000;
    if (!old && workMinutes(from, now) < IDLE_MIN) continue;
    const u = await env.DB.prepare('UPDATE orders SET idle_notified_at = ? WHERE id = ? AND idle_notified_at IS NULL').bind(sqlTime(now), o.id).run();
    if (u.meta.changes && !old) due.push({ ...o, idle: workMinutes(from, now) });
  }
  if (!due.length) return { due: 0, sent: 0 };
  const line = o => `• <b>${esc(o.number)}</b> · ${esc(cut(o.service || 'заявка', 60))} · ${esc(statusUk(o.status))}${o.assignee ? ' · ' + esc(cut(o.assignee, 40)) : ''} · без дії ${fmtMin(o.idle)} роб. часу`;
  const text = list => [`⏳ <b>Заявки без дії понад 24 робочі години (${list.length})</b>`, '', ...list.slice(0, 20).map(line), list.length > 20 ? `…і ще ${list.length - 20}` : null,
    '', 'Зробіть дію: дзвінок, нотатка, стадія або «Скасовано» з причиною.'].filter(v => v != null).join('\n');
  let sent = 0;
  const own = ownerIds(env), ownSet = new Set(own);
  const bySid = new Map();
  for (const o of due) if (o.assignee_staff_id) { if (!bySid.has(o.assignee_staff_id)) bySid.set(o.assignee_staff_id, []); bySid.get(o.assignee_staff_id).push(o); }
  for (const [sid, list] of bySid) {
    const s = await env.DB.prepare('SELECT s.role, s.tg_id, c.provider, c.provider_id, c.tg_id AS ctg FROM staff s LEFT JOIN clients c ON c.id = s.client_id WHERE s.id = ?').bind(sid).first().catch(() => null);
    const chats = s ? [s.tg_id, s.provider === 'telegram' ? s.provider_id : null, s.ctg].filter(Boolean).map(String) : [];
    if (s && (s.role === 'owner' || chats.some(c => ownSet.has(c)))) continue; // власник отримає загальний список
    sent += await notifyStaff(env, sid, text(list), leadBtns(list), 'remind');
  }
  sent += await sendChats(env, own, text(due), leadBtns(due), 'remind');
  return { due: due.length, sent, numbers: due.map(o => o.number) };
}
const ST_UK = { new: 'Нова', in_work: 'В роботі', quote_sent: 'Розрахунок' };
const statusUk = s => ST_UK[s] || s;

// ===== ланцюжок касань =====
// Заявка в роботі без угоди, є відповідальний: через 3 дні після останнього контакту — задача «Касання 1», через 7 — «Касання 2»
// (таблиця tasks, auto = touch3 | touch7, remind_at — найближчий робочий час; текст для клієнта мовою заявки — у примітці).
// Одна відкрита задача касання на заявку: «Касання 2» знімає невиконане «Касання 1». Нова дія із заявкою (leadAction) або її закриття —
// знімає відкриті задачі й починає відлік заново. Заявки з останньою дією давніше за 30 діб — без задач (лише позначка).
export const TOUCH_DAYS = [3, 7];
export async function runTouches(env, now = new Date()) {
  let rows;
  try {
    rows = (await env.DB.prepare(`SELECT id, number, name, lang, service, assignee_staff_id, last_action_at, touch_base, touch_step FROM orders
        WHERE ${await openSql(env)} AND last_action_at IS NOT NULL AND last_action_at <= ? AND taken_at IS NOT NULL AND assignee_staff_id IS NOT NULL
        AND (touch_base IS NULL OR touch_base <> last_action_at OR touch_step < 2) ORDER BY last_action_at LIMIT 200`)
      .bind(sqlTime(new Date(now - TOUCH_DAYS[0] * 86400000))).all()).results;
  } catch (e) { if (noCol(e)) return { pending: true }; throw e; }
  let made = 0;
  for (const o of rows) {
    const base = o.last_action_at, step = o.touch_base === base ? o.touch_step || 0 : 0;
    const age = (now - parseUtc(base)) / 86400000;
    const want = age > 30 ? 2 : age >= TOUCH_DAYS[1] ? 2 : age >= TOUCH_DAYS[0] ? 1 : 0;
    if (want <= step) continue;
    const u = await env.DB.prepare('UPDATE orders SET touch_base = ?, touch_step = ? WHERE id = ? AND last_action_at = ? AND COALESCE(touch_base, \'\') = ? AND touch_step = ?')
      .bind(base, want, o.id, base, o.touch_base || '', o.touch_step || 0).run();
    if (!u.meta.changes || age > 30) continue; // інший прохід уже забрав / надто давня заявка
    const s = await env.DB.prepare('SELECT id, active FROM staff WHERE id = ?').bind(o.assignee_staff_id).first();
    if (!s || !s.active) continue;
    await closeTouches(env, o.id, 'наступне касання');
    const when = nextWorkTime(now), k = kyiv(when), n = want;
    await env.DB.prepare(`INSERT INTO tasks (title, note, priority, due_date, due_time, assignee_staff_id, created_by, order_id, assign_notified, remind_at, auto)
        VALUES (?, ?, 'normal', ?, NULL, ?, NULL, ?, 1, ?, ?)`)
      .bind(`Касання ${n} (${n === 1 ? '3 дні' : '7 днів'} без контакту): ${o.number}`,
        'Надішліть клієнту зі свого месенджера (мова заявки) і відмітьте дію в заявці:\n' + touchText(n, o.lang, o.name),
        k.date, o.assignee_staff_id, o.id, sqlTime(when), n === 1 ? 'touch3' : 'touch7').run();
    made++;
  }
  return { checked: rows.length, made };
}

// ===== місячний звіт «Чому втрачаємо» =====
// Перший робочий день місяця після 10:00 Київ (або перший прохід після, якщо розклад запізнився) — власнику: заявки, закриті
// «Скасовано» з причиною за минулий місяць, — за причинами й за джерелами (канал і зовнішнє джерело). Раз на місяць (settings).
export async function lostStats(env, from, to) {
  const { results } = await env.DB.prepare(`SELECT id, kind, source, ref_host, lost_reason FROM orders WHERE lost_reason IS NOT NULL AND lost_at >= ? AND lost_at < ?${await notDel(env, '')} ORDER BY id LIMIT 5000`)
    .bind(sqlTime(from), sqlTime(to)).all();
  return { total: results.length, by_reason: count(results, o => LOST_REASONS[o.lost_reason] || o.lost_reason), by_channel: count(results, channelOf), by_host: count(results, hostOf) };
}
const monthStart = ym => kyivMidnight(ym + '-01');
const prevMonth = ym => { const [y, m] = ym.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
export async function runMonthly(env, now = new Date(), force = false) {
  const k = kyiv(now), ym = k.date.slice(0, 7);
  if (!force) {
    if (!inWorkTime(now)) return { due: false };
    // перший запуск після оновлення лише запамʼятовує місяць: звіт за місяць до появи причин відмови нічого б не показав
    const was = await env.DB.prepare("SELECT value FROM settings WHERE key = 'lead_lost_month'").first();
    const u = await env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('lead_lost_month', ?1) ON CONFLICT(key) DO UPDATE SET value = ?1 WHERE settings.value != ?1`).bind(ym).run();
    if (!u.meta.changes) return { due: true, already: true };
    if (!was) return { due: true, first: true };
  }
  const pm = prevMonth(ym);
  let s;
  try { s = await lostStats(env, monthStart(pm), monthStart(ym)); } catch (e) { if (noCol(e)) return { pending: true }; throw e; }
  const name = ['січень', 'лютий', 'березень', 'квітень', 'травень', 'червень', 'липень', 'серпень', 'вересень', 'жовтень', 'листопад', 'грудень'][+pm.slice(5) - 1] + ' ' + pm.slice(0, 4);
  const text = !s.total ? `📉 <b>Чому втрачаємо — ${name}</b>\n\nВідмов із причиною не було.`
    : [`📉 <b>Чому втрачаємо — ${name}</b>`, '', `Відмов: <b>${s.total}</b>`, '', '<b>Причини</b>', ...lines(s.by_reason), '', '<b>Канал</b>', ...lines(s.by_channel), '', '<b>Звідки прийшли</b>', ...lines(s.by_host)].join('\n');
  return { due: true, month: pm, sent: await sendChats(env, ownerIds(env), text, crmKb, 'digest'), stats: s };
}

// ===== тижневий звіт власнику =====
// Щопонеділка після 10:00 Київ (раз на тиждень — settings lead_week_report = дата понеділка): за минулий тиждень Пн–Нд — заявки
// (усього, за каналом і зовнішнім джерелом), взято в роботу, середній час до «Взяв у роботу», прострочені SLA, відмови за причинами,
// розмови в чаті й скільки передано людині; і зараз — заявки без дії > 24 робочих год і прострочені задачі. Лише числа й назви джерел.
export async function weekStats(env, from, to, now = new Date()) {
  const { results: L } = await env.DB.prepare(`SELECT id, kind, source, ref_host, status, taken_at, reaction_min, created_at FROM orders
      WHERE kind = 'lead' AND created_at >= ? AND created_at < ?${await notDel(env, '')} ORDER BY id LIMIT 20000`).bind(sqlTime(from), sqlTime(to)).all();
  const taken = L.filter(o => o.taken_at), r = taken.filter(o => o.reaction_min != null).map(o => o.reaction_min);
  const slaLate = L.filter(o => (o.reaction_min != null && o.reaction_min > SLA_MIN) || (!o.taken_at && o.status === 'new' && now - parseUtc(o.created_at) > SLA_MIN * 60000)).length;
  const out = { total: L.length, by_channel: count(L, channelOf), by_host: count(L, hostOf), taken: taken.length,
    avg: r.length ? Math.round(r.reduce((s, v) => s + v, 0) / r.length) : null, sla_late: slaLate, idle: null, lost: null, tasks_overdue: null, chats: null, handoff: null };
  try {
    const { results: O } = await env.DB.prepare(`SELECT last_action_at FROM orders WHERE ${await openSql(env)} AND last_action_at IS NOT NULL AND last_action_at <= ? AND taken_at IS NOT NULL LIMIT 5000`)
      .bind(sqlTime(new Date(now - 86400000))).all();
    out.idle = O.filter(o => workMinutes(parseUtc(o.last_action_at), now) >= IDLE_MIN).length;
    const ls = await lostStats(env, from, to);
    out.lost = { total: ls.total, by_reason: ls.by_reason };
  } catch (e) { if (!noCol(e)) throw e; }
  try {
    const t = await env.DB.prepare("SELECT COUNT(*) AS n FROM tasks WHERE status = 'open' AND due_date IS NOT NULL AND due_date < ?").bind(kyiv(now).date).first();
    out.tasks_overdue = (t && t.n) || 0;
  } catch (e) { if (!noCol(e)) throw e; }
  try {
    const c = await env.DB.prepare(`SELECT COUNT(*) AS n, SUM(CASE WHEN handoff_reason IS NOT NULL OR state IN ('waiting', 'staff') THEN 1 ELSE 0 END) AS h
        FROM chat_sessions WHERE created_at >= ? AND created_at < ? AND last_user_id > 0`).bind(sqlTime(from), sqlTime(to)).first();
    out.chats = (c && c.n) || 0; out.handoff = (c && c.h) || 0;
  } catch (e) { if (!noCol(e)) throw e; }
  return out;
}
export function weekText(s, fromDate, toDate) {
  return [`📊 <b>Тиждень ${dm(fromDate)}–${dm(toDate)}: заявки</b>`, '',
    `Заявок: <b>${s.total}</b>`, s.total ? '<b>Канал</b>' : null, ...(s.total ? lines(s.by_channel) : []), s.total ? '<b>Звідки прийшли</b>' : null, ...(s.total ? lines(s.by_host) : []),
    '', `Взято в роботу: <b>${s.taken}</b> з ${s.total}`, s.avg != null ? `Середній час до «Взяв у роботу»: <b>${fmtMin(s.avg)}</b>` : null,
    `Прострочено SLA (${SLA_MIN} хв): <b>${s.sla_late}</b>`, s.idle != null ? `Зараз без дії > 24 робочих год: <b>${s.idle}</b>` : null,
    s.lost ? `\n<b>Відмови: ${s.lost.total}</b>` : null, ...(s.lost && s.lost.total ? lines(s.lost.by_reason) : []),
    s.tasks_overdue != null ? `\nЗадач прострочено зараз: <b>${s.tasks_overdue}</b>` : null,
    s.chats != null ? `Розмов у чаті: <b>${s.chats}</b>, передано людині: <b>${s.handoff}</b>` : null].filter(v => v != null).join('\n');
}
export async function runWeekly(env, now = new Date(), force = false) {
  const k = kyiv(now), w = new Date(k.date + 'T12:00:00Z').getUTCDay(), monday = addDays(k.date, -((w + 6) % 7));
  if (!force) {
    if (w !== 1 || k.h < WORK[0]) return { due: false };
    const u = await env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('lead_week_report', ?1) ON CONFLICT(key) DO UPDATE SET value = ?1 WHERE settings.value != ?1`).bind(monday).run();
    if (!u.meta.changes) return { due: true, already: true };
  }
  const fromDate = addDays(monday, -7), toDate = addDays(monday, -1);
  const s = await weekStats(env, kyivMidnight(fromDate), kyivMidnight(monday), now);
  return { due: true, from: fromDate, to: toDate, sent: await sendChats(env, ownerIds(env), weekText(s, fromDate, toDate), crmKb, 'digest'), stats: s };
}

// ===== вечір і вихідні: о 10:00 найближчого робочого дня — одне зведення «За ніч / вихідні» =====
// Нові заявки й розмови в чаті поза робочим часом приходять одразу (notifyNew, notifyNewChat, handoff); тут — список того, що
// надійшло між кінцем попереднього робочого дня (20:00) і 10:00 сьогодні: номер заявки, послуга, канал / джерело (без телефонів),
// розмови — номер і сторінка. Власнику й менеджерам (alertIds), раз на робочий день (settings offhours_digest); порожньо — без повідомлення.
export async function runOffhours(env, now = new Date()) {
  if (!inWorkTime(now)) return { due: false };
  const k = kyiv(now);
  const u = await env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('offhours_digest', ?1) ON CONFLICT(key) DO UPDATE SET value = ?1 WHERE settings.value != ?1`).bind(k.date).run();
  if (!u.meta.changes) return { due: true, already: true };
  const from = prevWorkEnd(k.date), to = atKyiv(k.date, WORK[0]);
  const { results: L } = await env.DB.prepare(`SELECT id, number, kind, service, source, ref_host, created_at FROM orders WHERE created_at >= ? AND created_at < ?${await notDel(env, '')} ORDER BY id LIMIT 200`)
    .bind(sqlTime(from), sqlTime(to)).all();
  let C = [];
  try { C = (await env.DB.prepare('SELECT id, page, lang, order_id FROM chat_sessions WHERE created_at >= ? AND created_at < ? AND last_user_id > 0 ORDER BY id LIMIT 200').bind(sqlTime(from), sqlTime(to)).all()).results; }
  catch (e) { if (!noCol(e)) throw e; }
  if (!L.length && !C.length) return { due: true, leads: 0, chats: 0, sent: 0 };
  const weekend = !isWorkday(addDays(k.date, -1)) ? 'вихідні' : 'ніч';
  const text = [`🌙 <b>За ${weekend} (з ${dm(kyiv(from).date)} 20:00): ${L.length} заявок, ${C.length} розмов у чаті</b>`,
    L.length ? '' : null, ...L.slice(0, 30).map(o => `• <b>${esc(o.number)}</b> · ${esc(cut(o.service || (o.kind === 'order' ? 'Оздоба' : 'заявка'), 60))} · ${esc(channelOf(o))}${o.ref_host ? ' · ' + esc(refHostLabel(o.ref_host)) : ''}`),
    L.length > 30 ? `…і ще ${L.length - 30}` : null,
    C.length ? '' : null, ...C.slice(0, 20).map(c => `• 💬 #${c.id} · ${esc((c.lang || 'uk').toUpperCase())} · ${esc(cut(c.page || '/', 60))}${c.order_id ? ' · є заявка' : ''}`),
    C.length > 20 ? `…і ще ${C.length - 20}` : null].filter(v => v != null).join('\n');
  const kb = { inline_keyboard: [...L.filter(o => o.kind === 'lead').slice(0, 6).map(o => [{ text: `📋 ${o.number}`, callback_data: `l:${o.id}:v` }]), [{ text: '📋 Відкрити CRM', url: CRM_URL }]] };
  return { due: true, leads: L.length, chats: C.length, sent: await sendChats(env, await alertIds(env), text, kb, 'digest') };
}
