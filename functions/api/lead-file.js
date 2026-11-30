// POST /api/lead-file — файл до щойно надісланої заявки з вікна заявки (ПРОТОТИП 01.12.2026; опис — functions/_leadfiles.js).
// Тіло — сирі байти (виняток RAW у functions/api/_middleware.js, як /api/chat/upload); Origin — лише свого сайту (middleware).
// Заголовки: x-lead-token (ft з відповіді /api/leads), x-file-name (encodeURIComponent), content-type — підказка.
// → {ok, id, name, size}; 403 — без вірного токена; 409 — уже 3 файли; 413 — більше 1,5 МБ; 415 — не фото / PDF або сигнатура не та; 429 — ліміт з адреси.
import { bad, json } from '../_lib.js';
import { limited } from '../_rate.js';
import { ChatError, readCapped } from '../_chat.js';
import { MAX_FILES, MAX_SIZE, PER_HOUR, checkToken, cleanName, leadType, newId } from '../_leadfiles.js';

export async function onRequestPost({ request, env }) {
  const orderId = await checkToken(env, request.headers.get('x-lead-token'));
  if (!orderId) return bad('Немає доступу', 403);
  let raw = request.headers.get('x-file-name') || '';
  try { raw = decodeURIComponent(raw); } catch { /* як є */ }
  const name = cleanName(raw), t = name && leadType(name, request.headers.get('content-type'));
  if (!t) return bad('Лише фото (jpg, png, webp, heic) або PDF', 415);
  const len = Number(request.headers.get('content-length') || 0);
  if (len > MAX_SIZE) return json({ error: 'Файл завеликий', too_big: true, max: MAX_SIZE }, 413);
  if (await limited(env, request, 'lead-file', PER_HOUR)) return bad('Забагато файлів, спробуйте пізніше', 429);
  const o = await env.DB.prepare("SELECT id FROM orders WHERE id = ? AND kind = 'lead' AND deleted_at IS NULL").bind(orderId).first();
  if (!o) return bad('Немає доступу', 403);
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM lead_files WHERE order_id = ?').bind(orderId).first();
  if ((n && n.n) >= MAX_FILES) return bad(`Не більше ${MAX_FILES} файлів`, 409);
  let bytes;
  try { bytes = await readCapped(request, MAX_SIZE); } catch (e) { if (e instanceof ChatError) return json({ error: e.message, ...e.extra }, e.status); throw e; }
  if (!bytes.length || !t.sig(bytes)) return bad('Файл пошкоджений або не того типу', 415);
  const id = newId();
  await env.DB.prepare('INSERT INTO lead_files (id, order_id, name, mime, kind, size, data) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, orderId, name, t.mime, t.kind === 'pdf' ? 'pdf' : 'image', bytes.length, bytes).run();
  return json({ ok: true, id, name, size: bytes.length });
}
