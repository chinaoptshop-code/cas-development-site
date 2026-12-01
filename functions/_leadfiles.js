// Файли до заявки з вікна заявки (ПРОТОТИП 01.12.2026, гілка feat/lead-window-0112 — на сайт лише після «так» власника;
// рішення з опитування 28.11.2026: «прикріпити план чи фото»). migrations/0027_lead_files.sql.
//   • /api/leads приймає files: N (0…3) — і, якщо заявку збережено, повертає ft — токен на завантаження файлів саме цієї заявки
//     (HMAC від секрету сесій — secret() у _lib.js, 30 хв; без стану). Відвідувач шле файли по одному: POST /api/lead-file (сирі байти, як /api/chat/upload),
//     заголовки x-lead-token, x-file-name, content-type. Чужу заявку файлами не «засмітити»: без токена — 403.
//   • Типи — лише фото й PDF (jpg, jpeg, png, webp, heic, heif, pdf) з тією ж перевіркою сигнатури, що в чаті (TYPES у functions/_chat.js);
//     HTML / SVG / JS та решта — 415. Розмір — як у чаті (limits / storage з functions/_chat.js): з binding MEDIA (R2) — до 10 МБ у R2,
//     без нього або на стелі R2 — до 1,5 МБ у D1; фото браузер стискає до 2000 px JPEG; ≤ 3 файли на заявку. GET /api/lead-file → {max, r2} — ліміт для вікна
//     (без запитів до D1: hasR2 і кеш обсягу R2 у памʼяті ізоляту, storage() з _chat.js).
//   • Ліміт з адреси — 20 файлів на годину (rate_hits, як інші публічні записи).
//   • Віддаємо лише вкладенням (fileResponse чату: attachment, nosniff, CSP sandbox) і лише працівникам, які бачать цю заявку
//     (functions/api/admin/lead-file.js → visible() з crm.js). Зберігання — 180 днів (як файли чату із заявкою), runLeadFilesCleanup у розкладі.
import { IN_IDS, hmac, idsArg, secret } from './_lib.js';
import { L, TYPES, fileName, hasR2, limits, newFileId, storage, typeOf } from './_chat.js';

export const LEAD_EXT = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'pdf'];
export const MAX_FILES = 3;
export const MAX_SIZE = L.fileD1; // 1,5 МБ — без R2 (D1)
export const MAX_R2 = L.fileR2;  // 10 МБ — з binding MEDIA (R2), як у чаті
export const PER_HOUR = 20;
export const KEEP_DAYS = 180;
const TTL = 1800;

// ключ — той самий секрет, що підписує сесії (secret() у _lib.js): без SESSION_SECRET він береться з D1, сталого запасного значення немає
async function key(env) { return new TextEncoder().encode('leadfile|' + await secret(env)); }
export async function fileToken(env, orderId, t = Math.floor(Date.now() / 1000)) {
  const exp = t + TTL;
  return `${orderId}.${exp}.${(await hmac(await key(env), `${orderId}|${exp}`)).slice(0, 40)}`;
}
// → id заявки або 0
export async function checkToken(env, tok, t = Math.floor(Date.now() / 1000)) {
  const m = /^(\d{1,10})\.(\d{10})\.([0-9a-f]{40})$/.exec(String(tok || ''));
  if (!m || +m[2] < t || +m[2] > t + TTL + 60) return 0;
  const want = (await hmac(await key(env), `${m[1]}|${m[2]}`)).slice(0, 40);
  let r = 0; for (let i = 0; i < 40; i++) r |= want.charCodeAt(i) ^ m[3].charCodeAt(i);
  return r === 0 ? +m[1] : 0;
}
// тип файлу заявки: лише фото й PDF зі списку LEAD_EXT, сигнатура — як у чаті
export function leadType(name, mime) {
  const t = typeOf(name, mime);
  return t && LEAD_EXT.includes(t.ext) && TYPES[t.ext] ? t : null;
}
export const cleanName = fileName;
// ліміт файлу зараз: {max, r2} — з R2 (і не на стелі) 10 МБ, інакше 1,5 МБ (limits() чату)
export async function leadLimit(env) {
  const full = hasR2(env) ? (await storage(env)).full : false;
  const l = limits(env, full);
  return { max: l.file, r2: !!l.r2 && !full };
}
// зберегти байти: R2 (лише якщо є binding і файл не лягає в D1-ліміт або R2 не на стелі), інакше D1
export async function putLeadFile(env, orderId, f, bytes) {
  const id = newFileId();
  const { r2 } = await leadLimit(env);
  if (r2) {
    const key = `lead/${orderId}/${id}`;
    await env.MEDIA.put(key, bytes, { httpMetadata: { contentType: f.mime } });
    await env.DB.prepare('INSERT INTO lead_files (id, order_id, name, mime, kind, size, r2_key) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, orderId, f.name, f.mime, f.kind, bytes.length, key).run();
  } else {
    await env.DB.prepare('INSERT INTO lead_files (id, order_id, name, mime, kind, size, data) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, orderId, f.name, f.mime, f.kind, bytes.length, bytes).run();
  }
  return id;
}
// метадані файлів для списку CRM: {order_id: [{id, name, size, kind}]}
export async function filesOf(env, ids) {
  if (!ids.length) return {};
  let rows = [];
  try { rows = (await env.DB.prepare(`SELECT id, order_id, name, size, kind FROM lead_files WHERE order_id ${IN_IDS} ORDER BY created_at`).bind(idsArg(ids)).all()).results; }
  catch (e) { if (/no such table/i.test(String(e && e.message))) return {}; throw e; }
  const out = {};
  for (const f of rows) (out[f.order_id] = out[f.order_id] || []).push({ id: f.id, name: f.name, size: f.size, kind: f.kind });
  return out;
}
// розклад: файли старші за 180 днів і файли видалених назавжди заявок
export async function runLeadFilesCleanup(env, now = new Date()) {
  try {
    const cut = new Date(now.getTime() - KEEP_DAYS * 86400000).toISOString().slice(0, 19).replace('T', ' ');
    const W = 'created_at < ? OR order_id NOT IN (SELECT id FROM orders)';
    if (hasR2(env)) for (const f of (await env.DB.prepare(`SELECT r2_key FROM lead_files WHERE r2_key IS NOT NULL AND (${W}) LIMIT 200`).bind(cut).all()).results) {
      try { await env.MEDIA.delete(f.r2_key); } catch (e) { console.log('lead r2 delete', e && e.message); }
    }
    const r = await env.DB.prepare(`DELETE FROM lead_files WHERE ${W}`).bind(cut).run();
    return { deleted: r.meta.changes || 0 };
  } catch (e) { if (/no such table/i.test(String(e && e.message))) return { pending: true }; throw e; }
}
