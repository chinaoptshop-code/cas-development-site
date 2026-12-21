// POST /api/bot/tg/updates — черга реле бота сайту для локального помічника на Mac mini (01.12.2026; functions/_tgrelay.js, README — розділ 29).
// Ключ — X-Bot-Key = LEADBOT_KEY (functions/api/bot/_middleware.js; ліміт запитів — у памʼяті, окремий кошик). Тіло: {"after": <id останнього
// обробленого апдейту, 0 на старті>, "limit": 1…50}. Відповідь: {ok, updates: [{id, kind: "message" | "callback", at, update: <сирий апдейт
// Telegram>}], next: <after для наступного запиту>}. Усе з id ≤ after видаляється (підтвердження, як offset у getUpdates) — тож помічник
// зберігає next у себе й після перезапуску шле його ж. Опитувати раз на 2–5 с; кожен запит — ще й пінг «помічник на звʼязку».
import { bad, json, readJSON } from '../../../_lib.js';
import { noTable } from '../../../_roles.js';
import { relayPull } from '../../../_tgrelay.js';

export async function onRequestPost({ request, env }) {
  let d = {};
  try { d = await readJSON(request, 1024) || {}; } catch { return bad('Некоректні дані'); }
  const after = Number(d.after) || 0;
  if (after < 0 || !Number.isFinite(after)) return bad('Некоректний after');
  try {
    const updates = await relayPull(env, after, d.limit);
    return json({ ok: true, updates, next: updates.length ? updates[updates.length - 1].id : Math.floor(after) });
  } catch (e) {
    if (noTable(e)) return json({ ok: true, updates: [], next: Math.floor(after), pending_migration: true });
    throw e;
  }
}
