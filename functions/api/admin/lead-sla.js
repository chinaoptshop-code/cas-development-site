// SLA заявок і щоденний звіт. Основний тік з 30.11.2026 — Mac mini кожні 5 хв (POST /api/bot/tick, functions/_tick.js — той самий раннер);
// запасний — GitHub Actions (.github/workflows/lead-sla.yml, фактично раз на кілька годин) з заголовком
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
import { ensureCommands, ensureWebhook, runReport } from '../../_alerts.js';
import { limited } from '../../_rate.js';
import { runMonthly, runWeekly } from '../../_leads.js';
import { runTick } from '../../_tick.js';
import { BAD_KEY_PER_HOUR } from '../leads.js';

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

  // звичайний тік — спільний раннер (functions/_tick.js): той самий, що й POST /api/bot/tick з Mac mini (30.11.2026)
  return json({ ok: true, ...(await runTick(env, request, now, origin)) });
}
