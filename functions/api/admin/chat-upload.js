// POST /api/admin/chat-upload — файл від людини у вкладці «Чат» адмінки (Михайло 29.11.2026: «Також треба додати скрепочку щоб можна
// було додавати і надсилати файли фото відео»; README адмінки, розділ 21). Сирі байти в тілі (не JSON — виняток RAW у
// functions/api/_middleware.js); заголовки: x-chat-id (номер розмови), x-file-name (encodeURIComponent), content-type — підказка.
// Право chat.reply (власник, менеджер), ліміт записів — STAFF_LIMITS.chat. Типи й сигнатури — ті самі, що у відвідувача (TYPES у
// functions/_chat.js: фото, відео mp4/mov/webm, аудіо, PDF, документи, креслення; HTML/SVG/JS — ні, 415). Розмір — ті самі ліміти:
// з R2 — до 10 МБ на файл, без R2 — до 1,5 МБ (байти в D1); файли людини рахуються в той самий бюджет розмови, що й файли відвідувача
// (6 МБ без R2 / 50 МБ з R2) — одна стеля на розмову, D1 не переповниться. До 12 файлів людини на розмову (окремо від відвідувача).
// → {ok, file_id, name, mime, kind, size}; файл привʼязується до відповіді в POST /api/admin/chat {id, text?, files: [file_id…]}.
// Зберігання — як у розмови: без заявки 14 діб, із заявкою 180 (runChatCleanup).
import { json } from '../../_lib.js';
import { need } from '../../_roles.js';
import { TOO_MANY, staffLimited } from '../../_rate.js';
import { ChatError, L, fileName, limits, putFile, readCapped, storage, typeOf, wrap } from '../../_chat.js';

export const onRequestPost = ({ request, env }) => wrap(async () => {
  const { x, error } = await need(request, env, 'chat.reply');
  if (error) return error;
  const sid = parseInt(request.headers.get('x-chat-id') || '', 10) || 0;
  const s = sid ? await env.DB.prepare('SELECT * FROM chat_sessions WHERE id = ?').bind(sid).first() : null;
  if (!s) throw new ChatError('Розмову не знайдено', 404);
  if (await staffLimited(env, request, x, 'chat')) return json({ error: TOO_MANY }, 429);
  const len0 = Number(request.headers.get('content-length') || 0);
  const st = await storage(env, len0);
  const lim = limits(env, st.full);
  let raw = request.headers.get('x-file-name') || '';
  try { raw = decodeURIComponent(raw); } catch { /* як є */ }
  const name = fileName(raw);
  if (!name) throw new ChatError('Немає імені файлу');
  const t = typeOf(name, request.headers.get('content-type'));
  if (!t) throw new ChatError('Такий тип файлу не надсилаємо (HTML, SVG, скрипти — ні)', 415, { unsupported: true });
  const big = { r2: lim.r2, max: lim.file, ...(st.full ? { store_full: true } : {}) };
  const tooBig = () => new ChatError(lim.r2 ? 'Файл завеликий: до 10 МБ' : 'Файл завеликий: без сховища — до 1,5 МБ. Надішліть посиланням або через месенджер', 413, { too_big: true, ...big });
  if (len0 > lim.file) throw tooBig();
  const cnt = await env.DB.prepare("SELECT COUNT(*) AS n FROM chat_files WHERE session_id = ? AND role = 'staff'").bind(s.id).first();
  if ((cnt && cnt.n) >= L.filesSess) throw new ChatError(`У розмові вже ${L.filesSess} файлів від вас — більше надішліть посиланням`, 413, { too_many: true });
  let bytes;
  try { bytes = await readCapped(request, lim.file); } catch (e) { if (e instanceof ChatError && e.status === 413) throw tooBig(); throw e; }
  if (!bytes.length) throw new ChatError('Порожній файл');
  if (!t.sig(bytes)) throw new ChatError('Вміст файлу не відповідає його типу', 415, { mismatch: true });
  const u = await env.DB.prepare("UPDATE chat_sessions SET bytes = bytes + ?1, last_at = datetime('now') WHERE id = ?2 AND bytes + ?1 <= ?3").bind(bytes.length, s.id, lim.session).run();
  if (!u.meta.changes) throw new ChatError('Ліміт файлів у цій розмові вичерпано — надішліть посиланням або через месенджер', 413, { session_full: true, max: lim.session });
  const toR2 = st.r2 && st.used + bytes.length <= st.cap;
  if (lim.r2 && !toR2 && bytes.length > L.fileD1) {
    await env.DB.prepare('UPDATE chat_sessions SET bytes = bytes - ? WHERE id = ?').bind(bytes.length, s.id).run();
    throw tooBig();
  }
  const id = await putFile(env, s, { name, mime: t.mime, kind: t.kind, role: 'staff' }, bytes, toR2);
  return json({ ok: true, file_id: id, name, mime: t.mime, kind: t.kind, size: bytes.length });
});
