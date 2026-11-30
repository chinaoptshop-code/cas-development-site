// Видалення заявок (Михайло 29.11.2026: «Також треба додати можливість видаляти заявки, якщо це тестові або підрядники»;
// tools/admin/README.md, розділ 26; migrations/0024_lead_delete.sql). Мʼяке видалення: заявка зникає з CRM, бота, звітів, SLA,
// «без дії» й касань (orderScope / notDel / умова OPEN у functions/_leads.js), але 30 днів лежить у «Кошику» — «Відновити» повертає
// її як була (стадія не змінюється, лише прапорець deleted_at). Через 30 днів розклад lead-sla видаляє рядок і привʼязані дані остаточно.
//   • лише заявки студії (kind = lead); заявку, з якої створено проєкт, видалити не можна (409);
//   • право leads.delete (власник, менеджер); шлях — той самий, що й інші зміни заявки (видимість orderScope, версія картки,
//     історія order_events, audit_log, ліміти STAFF_LIMITS у викликача);
//   • відкриті задачі, привʼязані до заявки (і касання touch3/touch7), — «Скасовано» з приміткою;
//   • «Підрядник / реклама»: заявка бота пошуку (ext_hash) → bot_feedback «видалено: підрядник» (бот більше її не принесе й учиться);
//     за бажанням і з правом partners.base — контакт-підрядник у «Контактах» (без дублів за телефоном — findPartner).
import { IN_IDS, dict, idsArg, normalizePhone, str } from './_lib.js';
const sqlTimeNow = (d = new Date()) => d.toISOString().slice(0, 19).replace('T', ' ');
import { audit, noTable } from './_roles.js';
import { findPartner } from './_partners.js';

export const DEL_REASONS = dict({ test: 'Тестова', contractor: 'Підрядник / реклама', duplicate: 'Дубль', other: 'Інше' });
export const TRASH_DAYS = 30;
const PURGE_BATCH = 25;

// {reason, note} або {error}
export function delOf(d) {
  const reason = String((d && d.reason) || '');
  if (!DEL_REASONS[reason]) return { error: 'Вкажіть причину видалення: ' + Object.values(DEL_REASONS).join(', ') };
  const note = str(d && d.note, 300);
  if (reason === 'other' && !note) return { error: 'Причина «Інше» — з коментарем' };
  return { reason, note: note || null, save_contact: !!(d && d.save_contact) };
}
export const delLine = (reason, note) => `Видалено: ${DEL_REASONS[reason] || reason}${note ? ' — ' + note : ''}`;

async function hasProject(env, o) {
  if (o.project_id) return true;
  try { return !!await env.DB.prepare('SELECT 1 FROM projects WHERE order_id = ? LIMIT 1').bind(o.id).first(); }
  catch (e) { if (noTable(e)) return false; throw e; }
}

// o — рядок, який працівнику видно (visible у crm.js). Повертає {ok, contact?} або {error, status}.
export async function deleteLead(env, request, x, o, dl) {
  if (o.kind !== 'lead') return { error: 'Видаляти можна лише заявки (не замовлення Оздоби)', status: 422 };
  if (await hasProject(env, o)) return { error: 'З цієї заявки вже створено проєкт — її не можна видалити', status: 409 };
  const u = await env.DB.prepare(`UPDATE orders SET deleted_at = ?, deleted_by = ?, deleted_by_staff = ?, deleted_reason = ?, deleted_note = ?, updated_at = datetime('now')
      WHERE id = ? AND deleted_at IS NULL`).bind(sqlTimeNow(), x.name, x.staffId, dl.reason, dl.note, o.id).run();
  if (!u.meta.changes) return { error: 'Заявку вже видалено', status: 409 };
  await env.DB.prepare('INSERT INTO order_events (order_id, status, note, author) VALUES (?, ?, ?, ?)').bind(o.id, o.status, delLine(dl.reason, dl.note), x.name).run();
  try { // відкриті задачі по заявці (і касання) — знято
    await env.DB.prepare(`UPDATE tasks SET status = 'cancelled', remind_at = NULL, done_note = 'Знято автоматично: заявку видалено', updated_at = datetime('now')
        WHERE order_id = ? AND status = 'open'`).bind(o.id).run();
  } catch (e) { if (!noTable(e)) throw e; }
  if (dl.reason === 'contractor' && o.ext_hash) { // бот пошуку: більше не приносити й учитися
    await env.DB.prepare(`INSERT INTO bot_feedback (lead_hash, verdict, reason) VALUES (?, 'spam', 'видалено: підрядник')
        ON CONFLICT(lead_hash) DO UPDATE SET verdict = excluded.verdict, reason = excluded.reason, updated_at = datetime('now')`).bind(o.ext_hash).run().catch(e => { if (!noTable(e)) throw e; });
  }
  let contact = null;
  if (dl.reason === 'contractor' && dl.save_contact && x.can('partners.base')) contact = await saveContractor(env, o);
  await audit(env, request, x, 'lead.delete', 'orders', o.id, { status: o.status }, { deleted: true, reason: dl.reason, note: dl.note, ...(contact ? { contact_id: contact.id, contact_created: contact.created } : {}) });
  return { ok: true, contact };
}

// Контакт-підрядник з заявки (імʼя й телефон заявки); є контакт із тим самим номером — не дублюємо, повертаємо його
async function saveContractor(env, o) {
  const phone = normalizePhone(o.phone);
  if (!phone && !o.name) return null;
  try {
    const old = phone ? await findPartner(env, { phone }) : null;
    if (old) return { id: old.id, created: false };
    const r = await env.DB.prepare(`INSERT INTO partners (name, type, city, phone, source_name, sources, tags) VALUES (?, 'contractor', ?, ?, ?, '[]', '[]')`)
      .bind(str(o.name, 120) || null, str(o.city, 120) || null, phone, `Заявка ${o.number}`).run();
    return { id: r.meta.last_row_id, created: true };
  } catch (e) { if (noTable(e)) return null; throw e; }
}

// «Відновити» з кошика: заявка повертається з тією самою стадією (її не змінювали)
export async function restoreLead(env, request, x, o) {
  const u = await env.DB.prepare(`UPDATE orders SET deleted_at = NULL, deleted_by = NULL, deleted_by_staff = NULL, deleted_reason = NULL, deleted_note = NULL,
      updated_at = datetime('now') WHERE id = ? AND deleted_at IS NOT NULL`).bind(o.id).run();
  if (!u.meta.changes) return { error: 'Заявку вже відновлено', status: 409 };
  await env.DB.prepare('INSERT INTO order_events (order_id, status, note, author) VALUES (?, ?, ?, ?)').bind(o.id, o.status, 'Відновлено з кошика', x.name).run();
  await audit(env, request, x, 'lead.restore', 'orders', o.id, { deleted: true, reason: o.deleted_reason }, { deleted: false });
  return { ok: true };
}

// Остаточне видалення через 30 днів (розклад /api/admin/lead-sla, порціями по 25): рядок заявки, історія, сповіщення, задачі,
// звʼязки з контактами; у розмовах чату й обʼєктах — лише відвʼязка. Журнал аудиту лишається (там немає телефонів клієнтів).
export async function runPurge(env, now = new Date()) {
  let rows;
  try {
    rows = (await env.DB.prepare('SELECT id FROM orders WHERE deleted_at IS NOT NULL AND deleted_at < ? ORDER BY deleted_at LIMIT ?')
      .bind(new Date(now - TRASH_DAYS * 86400000).toISOString().slice(0, 19).replace('T', ' '), PURGE_BATCH).all()).results;
  } catch (e) { if (noTable(e)) return { pending: true }; throw e; }
  if (!rows.length) return { purged: 0 };
  const ids = idsArg(rows.map(r => r.id));
  const soft = async sql => { try { await env.DB.prepare(sql).bind(ids).run(); } catch (e) { if (!noTable(e)) throw e; } };
  await soft(`DELETE FROM order_events WHERE order_id ${IN_IDS}`);
  await soft(`DELETE FROM tg_alerts WHERE order_id ${IN_IDS}`);
  await soft(`DELETE FROM tasks WHERE order_id ${IN_IDS}`);
  await soft(`DELETE FROM contact_links WHERE order_id ${IN_IDS}`);
  await soft(`DELETE FROM lead_files WHERE order_id ${IN_IDS}`); // файли з вікна заявки (migrations/0027)
  await soft(`UPDATE chat_sessions SET order_id = NULL WHERE order_id ${IN_IDS}`);
  await soft(`UPDATE projects SET order_id = NULL WHERE order_id ${IN_IDS}`);
  await soft(`UPDATE documents SET order_id = NULL WHERE order_id ${IN_IDS}`);
  await env.DB.prepare(`DELETE FROM orders WHERE deleted_at IS NOT NULL AND id ${IN_IDS}`).bind(ids).run();
  return { purged: rows.length };
}
