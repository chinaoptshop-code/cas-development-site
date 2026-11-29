// SLA заявок і щоденний звіт. Викликає GitHub Actions кожні 5 хв (.github/workflows/lead-sla.yml) з заголовком
// x-lead-key = LEAD_INGEST_KEY (секрет репозиторію SHOP_LEAD_INGEST_KEY). Тіло (JSON, необовʼязково):
//   {}                      — нагадування про невзяті заявки (15 хв, повтор через 60, тиша 22:00–08:00 Київ),
//                             звіт о 20:45 Києва (раз на добу) і перевірка вебхука бота (раз на 6 год);
//                             + нагадування клієнтам про погодження етапів і прохання про відгук (functions/_nudges.js, 10:00–20:00 Києва);
//                             + задачі CRM (functions/_tasks.js, 10:00–20:00 Києва): сповіщення з черги й ранкове зведення «сьогодні й прострочені»;
//                             + чат на сайті: видалення розмов без заявки старших за 30 діб і файлів без заявки старших за 14 діб і черга «нова розмова» адмінам (10:00–20:00 Києва) (functions/_chat.js);
//                             + після заявки (functions/_leads.js, 29.11.2026): «без дії 24 робочі год» (Пн–Пт 10:00–20:00), ланцюжок касань
//                               (задачі через 3 і 7 днів), зведення «За ніч / вихідні» о 10:00 робочого дня, тижневий звіт власнику
//                               (понеділок після 10:00) і «Чому втрачаємо» (перший робочий день місяця після 10:00);
//                             + видалені заявки старші за 30 діб — остаточно, порціями по 25 (functions/_del.js runPurge);
//   {"task": "report"}      — надіслати звіт за сьогодні зараз;
//   {"task": "weekly"} / {"task": "monthly"} — тижневий звіт / «Чому втрачаємо» власнику зараз;
//   {"task": "webhook", "force": true} — поставити вебхук бота, навіть якщо зараз стоїть чужий;
//   {"task": "commands"}    — оновити меню команд бота в чатах працівників зараз (functions/_bot.js; само — з перевіркою вебхука).
// {"now": "<ISO>"} — підміна годинника лише для локальних тестів (ALERTS_TEST_CLOCK=1 у .dev.vars).
import { bad, json, readJSON, same } from '../../_lib.js';
import { ensureCommands, ensureWebhook, runReport, runSla } from '../../_alerts.js';
import { runNudges } from '../../_nudges.js';
import { runTaskNotices } from '../../_tasks.js';
import { runChatCleanup, runChatNotices } from '../../_chat.js';
import { limited } from '../../_rate.js';
import { runIdle, runMonthly, runOffhours, runTouches, runWeekly } from '../../_leads.js';
import { runPurge } from '../../_del.js';
import { BAD_KEY_PER_HOUR } from '../leads.js';

const WEBHOOK_CHECK_S = 6 * 3600;

export async function onRequestPost({ request, env }) {
  if (!env.LEAD_INGEST_KEY || !same(request.headers.get('x-lead-key') || '', env.LEAD_INGEST_KEY)) // перебір ключа — не більше 20 спроб на годину з адреси
    return env.DB && await limited(env, request, 'lead-key-bad', BAD_KEY_PER_HOUR) ? bad('Забагато спроб, спробуйте пізніше', 429) : bad('Немає доступу', 403);
  let d = {};
  try { d = await readJSON(request, 4096) || {}; } catch { return bad('Некоректні дані'); }
  let now = new Date();
  if (d.now && env.ALERTS_TEST_CLOCK === '1') now = new Date(d.now);
  if (Number.isNaN(now.getTime())) return bad('Некоректний час');
  const origin = new URL(request.url).origin;

  if (d.task === 'report') return json({ ok: true, report: await runReport(env, now, true) });
  if (d.task === 'webhook') return json({ ok: true, ...(await ensureWebhook(env, origin, !!d.force)) });
  if (d.task === 'commands') return json({ ok: true, ...(await ensureCommands(env, true)) });
  if (d.task === 'weekly') return json({ ok: true, weekly: await runWeekly(env, now, true) });
  if (d.task === 'monthly') return json({ ok: true, monthly: await runMonthly(env, now, true) });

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
  for (const [k, f] of [['offhours', runOffhours], ['idle', runIdle], ['touches', runTouches], ['weekly', runWeekly], ['monthly', runMonthly], ['purge', runPurge]]) {
    try { leads[k] = await f(env, now); } catch (e) { console.log('leads ' + k, e && e.message); leads[k] = { error: true }; }
  }
  let webhook = null;
  const t = Math.floor(Date.now() / 1000);
  const last = await env.DB.prepare("SELECT value FROM settings WHERE key = 'tg_webhook_checked'").first();
  if (!last || t - Number(last.value) > WEBHOOK_CHECK_S) {
    webhook = await ensureWebhook(env, origin);
    // меню команд — лише коли вебхук наш (інакше кнопки й команди обробляє інша програма)
    if (webhook.webhook === 'ok' || webhook.webhook === 'set') { try { Object.assign(webhook, await ensureCommands(env)); } catch (e) { console.log('commands', e && e.message); } }
    if (webhook.webhook === 'ok' || webhook.webhook === 'set' || webhook.webhook === 'foreign')
      await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('tg_webhook_checked', ?1) ON CONFLICT(key) DO UPDATE SET value = ?1").bind(String(t)).run();
  }
  return json({ ok: true, sla, report, nudges, tasks, chat, leads, webhook });
}
