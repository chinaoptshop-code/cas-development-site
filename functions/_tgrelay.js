// Реле бота сайту в Telegram (01.12.2026; tools/admin/README.md, розділ 29; контракт — tools/chat/API.md, «Реле Telegram»).
//
// Навіщо. Токен бота один, а обробників було два: вебхук сайту (вхід на сайт, заявки, CRM-кнопки) і локальний помічник на Mac mini,
// що опитував getUpdates тим самим токеном. Telegram віддає апдейти лише одному: поки стоїть вебхук, getUpdates не працює, тож усе,
// що помічник надсилав від імені цього бота («План на день», «/зробив 1», власні кнопки), лишалось без відповіді — сайт відповідав
// «Нічого не знайшов». Правило власника — «один токен — один обробник»: обробник — вебхук сайту (він завжди на звʼязку), а все, чого
// бот сайту не обробляє сам, кладеться в чергу tg_relay (міграція 0028), звідки помічник забирає сирі апдейти Telegram через
// POST /api/bot/tg/updates (ключ X-Bot-Key = LEADBOT_KEY) і відповідає сам звичайним sendMessage тим самим токеном.
//
// Що йде в чергу (functions/api/tg/webhook.js): кнопки з чужим callback_data (не take: / l: / k: / s: / c: / n:), невідомі команди
// (і кирилицею: «/зробив»), reply на повідомлення бота, яке не є сповіщенням сайту, файли й голосові без адресата, текст, за яким
// не знайшлось заявки, усе від людей, що не є працівниками (клієнтський бот), у групах — лише команди й reply на бота.
// Вхід на сайт за номером, команди й кнопки CRM, reply на сповіщення сайту і знайдені заявки в чергу НЕ потрапляють.
//
// Коли помічник не на звʼязку: пінг (settings.tg_relay_ping, пише опитування не частіше ніж раз на 30 с) свіжий ≤ 180 с — кладемо мовчки;
// ≤ 15 хв — кладемо й кажемо «відповість, щойно підключиться»; давніше — не кладемо, бот сайту відповідає сам, як раніше.
// Ліміти: ≤ 60 апдейтів на годину з чату, ≤ 500 у черзі, апдейт ≤ 16 КБ, зберігання — до підтвердження (after) або 24 год (runRelayCleanup
// у тіку). D1: опитування — один SELECT за первинним ключем (порожня черга — 0 прочитаних рядків), запис пінгу — раз на 30 с.
import { noTable } from './_roles.js';

export const RELAY = Object.freeze({ online: 180, stale: 900, ttl: 24 * 3600, pending: 500, perChatHour: 60, maxBytes: 16 * 1024, batch: 50, pingEvery: 30 });
const unix = () => Math.floor(Date.now() / 1000);
const MEM = { ping: 0, ack: 0 };
export const relayReset = () => { MEM.ping = 0; MEM.ack = 0; };

// 1 — помічник на звʼязку; 2 — щойно був (апдейт дочекається); 0 — немає (або реле вимкнено змінною TG_RELAY=0 / таблиці ще немає)
export async function relayState(env, t = unix()) {
  if (env.TG_RELAY === '0') return 0;
  try {
    const r = await env.DB.prepare("SELECT value FROM settings WHERE key = 'tg_relay_ping'").first();
    const age = r ? t - Number(r.value) : Infinity;
    return age <= RELAY.online ? 1 : age <= RELAY.stale ? 2 : 0;
  } catch { return 0; }
}

// чи помічник узагалі колись підключався (тоді на його кнопку варто сказати «не на звʼязку», а не мовчати)
export async function relaySeen(env) {
  if (env.TG_RELAY === '0') return false;
  try { return !!(await env.DB.prepare("SELECT 1 AS x FROM settings WHERE key = 'tg_relay_ping'").first()); } catch { return false; }
}

export async function relayPing(env, t = unix(), every = RELAY.pingEvery) {
  if (every && t - MEM.ping < every) return;
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('tg_relay_ping', ?1) ON CONFLICT(key) DO UPDATE SET value = ?1").bind(String(t)).run();
  MEM.ping = t;
}

// Покласти сирий апдейт Telegram у чергу. → 0 (не поклали), 1 (помічник на звʼязку), 2 (у черзі, помічник поки мовчить)
export async function relayPush(env, update, t = unix()) {
  const st = await relayState(env, t);
  if (!st) return 0;
  const m = update.message || (update.callback_query && update.callback_query.message) || null;
  const chat = String((m && m.chat && m.chat.id) || (update.callback_query && update.callback_query.from && update.callback_query.from.id) || '');
  if (!chat) return 0;
  const payload = JSON.stringify(update);
  if (new TextEncoder().encode(payload).length > RELAY.maxBytes) return 0;
  try {
    const c = await env.DB.prepare('SELECT (SELECT COUNT(*) FROM tg_relay WHERE chat_id = ?1 AND created_at > ?2) AS mine, (SELECT COUNT(*) FROM tg_relay) AS total')
      .bind(chat, t - 3600).first();
    if (c && (c.mine >= RELAY.perChatHour || c.total >= RELAY.pending)) return 0;
    await env.DB.prepare('INSERT INTO tg_relay (chat_id, kind, payload, created_at) VALUES (?1, ?2, ?3, ?4)')
      .bind(chat, update.callback_query ? 'callback' : 'message', payload, t).run();
    return st;
  } catch (e) {
    if (noTable(e)) return 0;
    throw e;
  }
}

// Забрати апдейти з id > after; усе з id ≤ after помічник уже обробив — видаляємо (як offset у getUpdates)
export async function relayPull(env, after = 0, limit = RELAY.batch, t = unix()) {
  after = Math.max(0, Math.floor(Number(after)) || 0);
  limit = Math.min(RELAY.batch, Math.max(1, Math.floor(Number(limit)) || RELAY.batch));
  await relayPing(env, t);
  if (after > MEM.ack) { await env.DB.prepare('DELETE FROM tg_relay WHERE id <= ?').bind(after).run(); MEM.ack = after; }
  const rows = (await env.DB.prepare('SELECT id, kind, payload, created_at FROM tg_relay WHERE id > ? ORDER BY id LIMIT ?').bind(after, limit).all()).results;
  return rows.map(r => { let update = null; try { update = JSON.parse(r.payload); } catch { /* зіпсований рядок — віддаємо порожнім, щоб його підтвердили й видалили */ } return { id: r.id, kind: r.kind, at: r.created_at, update }; });
}

// Тік розкладу: непідтверджені апдейти старші за добу — геть (помічник довго не працював; відповідати на них уже пізно)
export async function runRelayCleanup(env, at = new Date()) {
  try {
    const r = await env.DB.prepare('DELETE FROM tg_relay WHERE created_at < ?').bind(Math.floor(at.getTime() / 1000) - RELAY.ttl).run();
    return { removed: r.meta.changes || 0 };
  } catch (e) {
    if (noTable(e)) return { removed: 0 };
    throw e;
  }
}
