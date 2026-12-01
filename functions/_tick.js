// Тік розкладу CRM (30.11.2026): один спільний раннер звичайного проходу — SLA заявок, звіт о 20:45, нагадування клієнтам, задачі,
// чат (черга «нова розмова», очищення), після заявки (без дії, касання, зведення, тижневий і місячний звіти, кошик), перевірка вебхука.
// Кличуть: POST /api/admin/lead-sla (GitHub Actions — запасний: фактично раз на кілька годин) і POST /api/bot/tick (Mac mini — основний,
// launchd кожні 5 хв, tools/chat/worker/tick.py). Повтори безпечні: кожен крок «забирає» свою роботу атомарно (reminders/reminded_at,
// settings-мітки звітів, *_notified, remind_at…) — два тіки поспіль чи GitHub і Mac одночасно не дають подвійних сповіщень.
// Мітка tick_last (settings) — коли востаннє був реальний прохід; /api/bot/tick частіше ніж раз на TICK_GAP с не запускає раннер.
import { ensureCommands, ensureWebhook, runReport, runSla } from './_alerts.js';
import { runNudges } from './_nudges.js';
import { runTaskNotices } from './_tasks.js';
import { runChatCleanup, runChatNotices } from './_chat.js';
import { runIdle, runMonthly, runOffhours, runTouches, runWeekly } from './_leads.js';
import { runPurge } from './_del.js';
import { runLeadFilesCleanup } from './_leadfiles.js';
import { runRelayCleanup } from './_tgrelay.js';

const WEBHOOK_CHECK_S = 6 * 3600;
export const TICK_GAP = 240; // с: не частіше ніж раз на 4 хв

export async function runTick(env, request, now, origin, { mark = true } = {}) { // mark: false — мітку вже поставив виклик (/api/bot/tick)
  const sla = await runSla(env, now);
  const report = await runReport(env, now);
  const nudges = await runNudges(env, request, now); // клієнтам: «етап чекає погодження» (48 год) і відгук у Google після завершення (functions/_nudges.js)
  // працівникам: призначено / виконано з черги й зведення задач на сьогодні (раз на день); збій тут не має зупиняти SLA заявок і звіт
  let tasks;
  try { tasks = await runTaskNotices(env, now); } catch (e) { console.log('task notices', e && e.message); tasks = { error: true }; }
  let chat;
  try { chat = { ...(await runChatCleanup(env, now)), notices: await runChatNotices(env, now) }; } catch (e) { console.log('chat cleanup', e && e.message); chat = { error: true }; }
  // після заявки: кожен крок окремо — збій одного не зупиняє решту (functions/_leads.js)
  const leads = {};
  for (const [k, f] of [['offhours', runOffhours], ['idle', runIdle], ['touches', runTouches], ['weekly', runWeekly], ['monthly', runMonthly], ['purge', runPurge], ['files', runLeadFilesCleanup]]) {
    try { leads[k] = await f(env, now); } catch (e) { console.log('leads ' + k, e && e.message); leads[k] = { error: true }; }
  }
  let relay;
  try { relay = await runRelayCleanup(env, now); } catch (e) { console.log('tg relay', e && e.message); relay = { error: true }; }
  let webhook = null;
  const t = Math.floor(Date.now() / 1000);
  const last = await env.DB.prepare("SELECT value FROM settings WHERE key = 'tg_webhook_checked'").first();
  if (!last || t - Number(last.value) > WEBHOOK_CHECK_S) {
    webhook = await ensureWebhook(env, origin);
    // меню команд — лише коли вебхук наш (інакше кнопки й команди обробляє інша програма)
    if (webhook.webhook === 'ok' || webhook.webhook === 'set') { try { Object.assign(webhook, await ensureCommands(env)); } catch (e) { console.log('commands', e && e.message); } }
    if (webhook.webhook === 'ok' || webhook.webhook === 'set' || webhook.webhook === 'foreign')
      await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('tg_webhook_checked', ?1) ON CONFLICT(key) DO UPDATE SET value = ?1").bind(String(t)).run();
  }  // мітка реального проходу (один запис): Mac mini в ці ж 4 хв не запускає раннер повторно
  if (mark) try { await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('tick_last', ?1) ON CONFLICT(key) DO UPDATE SET value = ?1").bind(String(Math.floor(Date.now() / 1000))).run(); } catch (e) { console.log('tick mark', e && e.message); }
  return { sla, report, nudges, tasks, chat, leads, relay, webhook };
}

// Відповідь /api/bot/tick — лише лічильники: числа й прапорці як є, списки → кількість, рядки — лише службові статуси (ok, set, foreign…).
// Номери заявок, імена, телефони й тексти назовні не йдуть.
export function tickCounts(x, depth = 0) {
  if (typeof x === 'number' || typeof x === 'boolean' || x == null) return x;
  if (Array.isArray(x)) return x.length;
  if (typeof x === 'string') return /^[a-z_]{1,20}$/.test(x) ? x : undefined;
  if (typeof x !== 'object' || depth > 3) return undefined;
  const o = {};
  for (const [k, v] of Object.entries(x)) { const c = tickCounts(v, depth + 1); if (c !== undefined) o[k] = c; }
  return o;
}
