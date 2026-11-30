// POST /api/bot/tick — тік розкладу CRM з Mac mini (30.11.2026; launchd кожні 5 хв, tools/chat/worker/tick.py). Ключ — X-Bot-Key = LEADBOT_KEY
// (functions/api/bot/_middleware.js: невірний — 401, ліміт у памʼяті). Запускає той самий раннер, що й звичайний POST /api/admin/lead-sla
// (functions/_tick.js runTick) — без task / report / webhook / commands. Частіше ніж раз на 4 хв — 200 {skipped: true}: у памʼяті ізоляту
// без запитів до D1, інакше одне читання мітки tick_last; реальний прохід — один «порівняй і заміни» мітки (два тіки одночасно — проходить один).
// Відповідь — лише лічильники (tickCounts): без номерів заявок, імен, телефонів і текстів. {"now"} — лише з ALERTS_TEST_CLOCK=1 (тести).
import { bad, json, readJSON } from '../../_lib.js';
import { TICK_GAP, runTick, tickCounts } from '../../_tick.js';

let LAST = 0; // мітка останнього реального проходу, відома цьому ізоляту
export const tickReset = () => { LAST = 0; };

export async function onRequestPost({ request, env }) {
  let d = {};
  try { d = await readJSON(request, 1024) || {}; } catch { return bad('Некоректні дані'); }
  let now = new Date();
  if (d.now && env.ALERTS_TEST_CLOCK === '1') now = new Date(d.now);
  if (Number.isNaN(now.getTime())) return bad('Некоректний час');
  const t = Math.floor(Date.now() / 1000);
  if (t - LAST < TICK_GAP) return json({ ok: true, skipped: true });
  const cur = await env.DB.prepare("SELECT value FROM settings WHERE key = 'tick_last'").first();
  const last = Number(cur && cur.value) || 0;
  if (t - last < TICK_GAP) { LAST = last; return json({ ok: true, skipped: true }); }
  // забрати прохід атомарно: інший тік (або GitHub) у ту саму мить мітку вже посунув — пропускаємо
  const u = cur
    ? await env.DB.prepare("UPDATE settings SET value = ?1 WHERE key = 'tick_last' AND value = ?2").bind(String(t), cur.value).run()
    : await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('tick_last', ?1)").bind(String(t)).run();
  if (!u.meta.changes) return json({ ok: true, skipped: true });
  LAST = t;
  const r = await runTick(env, request, now, new URL(request.url).origin, { mark: false });
  return json({ ok: true, ...tickCounts(r) });
}
