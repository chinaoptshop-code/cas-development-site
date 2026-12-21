// Прийом заявки в CRM (orders.kind = 'lead'). Формат — як у форми сайту (/assets/lead-form.v1.js → n8n):
// {name, phone, area, message, service, source, form, lang, page, utm_*}. Обовʼязковий лише телефон (мін. 9 цифр);
// без імені — «Без імені» (форма «лише номер», Михайло 25.10.2026).
// Нова заявка → миттєве сповіщення адмінам у Telegram з кнопкою «Взяв у роботу» (functions/_alerts.js).
// З заголовком x-lead-key = LEAD_INGEST_KEY (n8n, інтеграції) — без ліміту; без ключа — до 5 заявок на годину з IP
// і не більше GLOBAL_PER_HOUR на весь сайт (захист D1 і Telegram від ботнету; справжніх заявок у рази менше).
// Аналітика (migrations/0009_lead_meta.sql): form, lang, utm — окремими колонками; без міграції заявка зберігається без них.
// Сторінка-джерело (migrations/0011_lead_ref.sql): ref_path — попередня сторінка сайту (lead-form.v1.js, з document.referrer);
// приймаємо лише шлях того самого сайту (refPath нижче), інакше — null. Без міграції 0011 — зберігаємо без неї (fallback).
// Зовнішнє джерело візиту (migrations/0019_lead_ref_host.sql): ref_host — хост чужого сайту, з якого прийшли (Google, ChatGPT…;
// браузер тримає його в sessionStorage); лише валідне імʼя хоста (refHost у functions/_refhost.js), інакше — null; без 0019 — без поля.
import { bad, hexOf, json, nextLeadNumber, readJSON, same, sha256, str } from '../_lib.js';
import { notifyNew } from '../_alerts.js';
import { refHost } from '../_refhost.js';
import { ipKey, limited } from '../_rate.js';
import { MAX_FILES, fileToken } from '../_leadfiles.js';

const GLOBAL_PER_HOUR = 300;
// вікно заявки (ПРОТОТИП 01.12.2026, гілка feat/lead-window-0112; рішення 28.11.2026): «як відповісти» і «зручний час дзвінка» — лише значення зі списку,
// у заявку — рядками коментаря (їх бачать картка CRM, сповіщення в Telegram і CSV без нових колонок); files — скільки файлів прикріплює відвідувач
export const REPLY = { call: 'Дзвінок', telegram: 'Telegram', whatsapp: 'WhatsApp', viber: 'Viber' };
export const CTIME = { now: 'зараз', m: '10:00–13:00', d: '13:00–17:00', e: '17:00–20:00' };
const own = (o, k) => (typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : null);
export const windowLines = d => [own(REPLY, d.reply) ? `Як відповісти: ${own(REPLY, d.reply)}` : null, own(CTIME, d.ctime) ? `${own(REPLY, d.reply) && d.reply !== 'call' ? 'Зручний час' : 'Зручний час дзвінка'}: ${own(CTIME, d.ctime)}` : null]; // месенджер — «Зручний час», дзвінок — «…дзвінка»
export const BAD_KEY_PER_HOUR = 20; // невірних ключів x-lead-key з однієї адреси на годину (далі 429) — як у /api/bot/*
const noColumn = e => /no such column|has no column/i.test(String(e && e.message));
// лише шлях того самого сайту: «/…», не «//host», без схеми, query, hash, пробілів, керівних символів і < > " ' \ ; ≤ 160 символів
export const refPath = v => {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s.length <= 160 && /^\/(?![\/\\])[^\s\x00-\x1f\x7f?#\\<>"'`]*$/.test(s) ? s : null;
};

export async function onRequestPost({ request, env, waitUntil }) {
  let d;
  try { d = await readJSON(request, 16 * 1024); } catch { return bad('Некоректні дані'); }
  const key = request.headers.get('x-lead-key') || '';
  const trusted = !!env.LEAD_INGEST_KEY && same(key, env.LEAD_INGEST_KEY);
  if (key && !trusted) return await limited(env, request, 'lead-key-bad', BAD_KEY_PER_HOUR) ? bad('Забагато спроб, спробуйте пізніше', 429) : bad('Невірний ключ', 403);
  // антиспам без капчі: приховане поле (hp / website) заповнює лише бот; t_ms — мс від відкриття сторінки до відправки
  // (assets/lead-form.v1.js). Людина не встигає за 1,5 с; поле необовʼязкове — старі версії скрипта його не шлють.
  // Бот отримує «успіх», але заявка не зберігається й сповіщення немає.
  if (!trusted && (d.website || d.hp || (d.t_ms != null && Number(d.t_ms) >= 0 && Number(d.t_ms) < 1500))) return json({ ok: true });
  const phone = String(d.phone || '').replace(/[^\d+]/g, '').slice(0, 16);
  if (phone.replace(/\D/g, '').length < 9) return bad('Вкажіть телефон');
  if (!trusted) {
    const ip = hexOf(await sha256('lead|' + ipKey(request))), now = Math.floor(Date.now() / 1000);
    await env.DB.prepare('DELETE FROM lead_checks WHERE created_at < ?').bind(now - 3600).run();
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM lead_checks WHERE ip_hash = ?').bind(ip).first();
    if ((row?.n || 0) >= 5) return bad('Забагато заявок, спробуйте пізніше', 429);
    const all = await env.DB.prepare('SELECT COUNT(*) AS n FROM lead_checks').first(); // таблиця тримає лише останню годину
    if ((all?.n || 0) >= GLOBAL_PER_HOUR) return bad('Забагато заявок, спробуйте пізніше', 429);
    await env.DB.prepare('INSERT INTO lead_checks (ip_hash, created_at) VALUES (?, ?)').bind(ip, now).run();
  }
  // та сама заявка двічі за 10 хв (наприклад, і з сайту, і з n8n) — не дублюємо
  const dup = await env.DB.prepare("SELECT id, number FROM orders WHERE kind = 'lead' AND phone = ? AND created_at > datetime('now', '-10 minutes')").bind(phone).first();
  const nf = Math.max(0, Math.min(MAX_FILES, parseInt(d.files, 10) || 0)); // файли — окремими запитами з токеном ft (functions/api/lead-file.js)
  if (dup) return json({ ok: true, number: dup.number, duplicate: true, ...(nf ? { ft: await fileToken(env, dup.id) } : {}) });
  const wl = windowLines(d);
  const comment = [str(d.message, 1500), ...wl, d.area ? `Площа: ${str(d.area, 40)}` : null,
    d.utm_source ? `UTM: ${[d.utm_source, d.utm_medium, d.utm_campaign].filter(Boolean).map(x => str(x, 60)).join(' / ')}` : null].filter(Boolean).join('\n') || null;
  const number = await nextLeadNumber(env);
  const base = [number, str(d.name, 120) || 'Без імені', phone, str(d.service, 200), str(d.source || d.page, 200), comment];
  const utm = d.utm_source ? [d.utm_source, d.utm_medium, d.utm_campaign].filter(Boolean).map(x => str(x, 60)).join(' / ') : null;
  // колонки аналітики: з 0019 — ref_host, з 0011 — ref_path, з 0009 — form, lang, utm; якщо міграцію ще не застосовано — пробуємо коротший набір
  const host = refHost(d.ref_host);
  const meta = [['form', str(d.form, 40)], ['lang', str(d.lang, 8)], ['utm', utm], ['ref_path', refPath(d.ref_path)], ['ref_host', host]];
  let r;
  for (const cols of [meta, meta.slice(0, 4), meta.slice(0, 3), []]) {
    try {
      r = await env.DB.prepare(`INSERT INTO orders (number, kind, name, phone, items, service, source, comment, status${cols.map(c => ', ' + c[0]).join('')})
          VALUES (?, 'lead', ?, ?, '[]', ?, ?, ?, 'new'${', ?'.repeat(cols.length)})`).bind(...base, ...cols.map(c => c[1])).run();
      break;
    } catch (e) { if (!noColumn(e) || !cols.length) throw e; }
  }
  await env.DB.prepare("INSERT INTO order_events (order_id, status, author) VALUES (?, 'new', ?)").bind(r.meta.last_row_id, str(d.form, 40) || 'site').run();
  const alert = notifyNew(env, r.meta.last_row_id, {
    page: str(d.page, 300), form: str(d.form, 40), area: str(d.area, 40),
    message: [str(d.message, 1500), ...wl, nf ? `📎 Прикріплює файлів: ${nf} — у картці CRM` : null].filter(Boolean).join('\n'),
    utm_source: str(d.utm_source, 60), utm_medium: str(d.utm_medium, 60), utm_campaign: str(d.utm_campaign, 60), ref_host: host,
  });
  if (typeof waitUntil === 'function') waitUntil(alert); else await alert;
  return json({ ok: true, number, ...(nf ? { ft: await fileToken(env, r.meta.last_row_id) } : {}) });
}
