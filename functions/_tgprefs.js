// Особисті налаштування сповіщень працівника в Telegram (Михайло 29.11.2026: «…кнопок… щоб можна було відмовлятись або відкидати
// запит або показувати менше»; tools/admin/README.md, розділ 27; migrations/0025 — staff.notify).
// Де міняють: /settings або «🔕 Менше сповіщень» під сповіщенням (functions/_botx.js). Зберігаємо в staff.notify (JSON); адмін без рядка
// staff (лише ADMIN_TG_IDS / OWNER_TG_ID) — у settings «tg_notify|<telegram id>». Типово — усе ввімкнено (як було до 29.11.2026).
// Що НЕ вимикається: «потрібна людина» в чаті (kind 'human'), перше SLA-нагадування власнику (runSla шле його без фільтра), призначене
// працівнику особисто (notifyStaff без kind), проблеми й етапи обʼєктів (notifyTeam). Якщо нову заявку не отримав би ніхто — її отримує власник.
// Модуль без імпортів з _alerts.js (він сам його імпортує).
export const NOTIFY_DEF = Object.freeze({ leads: 'all', chat: 1, remind: 1, digest: 1, tasks: 1 });
export const LEADS_MODES = ['all', 'mine', 'off'];
const FLAGS = ['chat', 'remind', 'digest', 'tasks'];
// що саме вмикає кожен прапорець — для тексту /settings і README
export const NOTIFY_LABELS = Object.freeze({
  leads: 'Нові заявки', chat: 'Нові розмови в чаті', remind: 'Нагадування по заявках (SLA, «без дії»)',
  digest: 'Зведення: «За ніч / вихідні», звіт о 20:45, тиждень і місяць', tasks: 'Задачі: призначені, виконані, нагадування',
});
export const LEADS_LABELS = Object.freeze({ all: 'усі', mine: 'лише мої', off: 'вимкнено' });

export function parseNotify(v) {
  const p = { ...NOTIFY_DEF };
  let j = null;
  try { j = typeof v === 'string' && v ? JSON.parse(v) : v && typeof v === 'object' ? v : null; } catch { j = null; }
  if (j && typeof j === 'object' && !Array.isArray(j)) {
    if (LEADS_MODES.includes(j.leads)) p.leads = j.leads;
    for (const k of FLAGS) if (j[k] === 0 || j[k] === 1 || typeof j[k] === 'boolean') p[k] = j[k] ? 1 : 0;
  }
  return p;
}
export const isDefault = p => p.leads === NOTIFY_DEF.leads && FLAGS.every(k => p[k] === NOTIFY_DEF[k]);

const okId = v => v != null && /^\d{1,20}$/.test(String(v));
// Telegram-чати рядка staff (з LEFT JOIN clients c): запрошення tg_id, акаунт входу через Telegram, підтверджений tg_id акаунта
export const tgChatsOf = r => [r.tg_id, r.provider === 'telegram' ? r.provider_id : null, r.ctg].filter(okId).map(String);
const noCol = e => /no such (column|table)|has no column/i.test(String(e && e.message || e));

// чат Telegram → {sid, role, p}. До migrations/0025 (немає staff.notify) — порожньо, тобто для всіх типові налаштування
export async function prefsMap(env) {
  const m = new Map();
  if (!env.DB) return m;
  try {
    const { results } = await env.DB.prepare(`SELECT s.id, s.role, s.notify, s.tg_id, c.provider, c.provider_id, c.tg_id AS ctg
        FROM staff s LEFT JOIN clients c ON c.id = s.client_id WHERE s.active = 1 ORDER BY s.id`).all();
    for (const r of results) for (const ch of tgChatsOf(r)) if (!m.has(ch)) m.set(ch, { sid: r.id, role: r.role, p: parseNotify(r.notify) });
  } catch (e) { if (!noCol(e)) throw e; }
  try {
    const { results } = await env.DB.prepare("SELECT key, value FROM settings WHERE key LIKE 'tg_notify|%' LIMIT 200").all();
    for (const r of results) { const ch = r.key.slice('tg_notify|'.length); if (okId(ch) && !m.has(ch)) m.set(ch, { sid: null, role: null, p: parseNotify(r.value) }); }
  } catch (e) { if (!noCol(e)) throw e; }
  return m;
}

// чи пропускає налаштування сповіщення виду kind: new (нова заявка), chat (нова розмова), remind, digest, tasks; human — завжди
export function allows(info, kind, o = null) {
  if (!info || kind === 'human' || !kind) return true;
  const p = info.p;
  if (kind === 'new') return p.leads === 'all' || (p.leads === 'mine' && !!info.sid && !!o && o.assignee_staff_id === info.sid);
  return FLAGS.includes(kind) ? !!p[kind] : true;
}

// Адресати з урахуванням налаштувань. owners — власник (ownerIds): нову заявку, яку не отримав би ніхто, отримує він
export async function pickChats(env, chats, kind, { o = null, owners = [], map = null } = {}) {
  if (kind === 'human' || !chats.length) return chats;
  const m = map || await prefsMap(env);
  const out = chats.filter(ch => allows(m.get(String(ch)), kind, o));
  if (kind === 'new' && !out.length) return owners.length ? [...new Set(owners.map(String))] : chats.slice(0, 1);
  return out;
}

// мої налаштування: x — ctx працівника (staffCtxTg), tgId — його Telegram id
export async function myPrefs(env, x, tgId) {
  try {
    if (x.staffId) {
      const r = await env.DB.prepare('SELECT notify FROM staff WHERE id = ?').bind(x.staffId).first();
      return { p: parseNotify(r && r.notify), ready: true };
    }
    const r = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind('tg_notify|' + String(tgId)).first();
    return { p: parseNotify(r && r.value), ready: true };
  } catch (e) { if (noCol(e)) return { p: { ...NOTIFY_DEF }, ready: false }; throw e; }
}
export async function savePrefs(env, x, tgId, p) {
  const v = isDefault(p) ? null : JSON.stringify({ leads: p.leads, chat: p.chat, remind: p.remind, digest: p.digest, tasks: p.tasks });
  if (x.staffId) { await env.DB.prepare('UPDATE staff SET notify = ? WHERE id = ?').bind(v, x.staffId).run(); return; }
  const key = 'tg_notify|' + String(tgId);
  if (v == null) await env.DB.prepare('DELETE FROM settings WHERE key = ?').bind(key).run();
  else await env.DB.prepare('INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2').bind(key, v).run();
}
