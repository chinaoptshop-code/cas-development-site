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
import { ChatError, readCapped, staffFile, wrap } from '../../_chat.js';

export const onRequestPost = ({ request, env }) => wrap(async () => {
  const { x, error } = await need(request, env, 'chat.reply');
  if (error) return error;
  const sid = parseInt(request.headers.get('x-chat-id') || '', 10) || 0;
  const s = sid ? await env.DB.prepare('SELECT * FROM chat_sessions WHERE id = ?').bind(sid).first() : null;
  if (!s) throw new ChatError('Розмову не знайдено', 404);
  if (await staffLimited(env, request, x, 'chat')) return json({ error: TOO_MANY }, 429);
  const len0 = Number(request.headers.get('content-length') || 0);
  let raw = request.headers.get('x-file-name') || '';
  try { raw = decodeURIComponent(raw); } catch { /* як є */ }
  // типи, сигнатури, ліміти й бюджет розмови — staffFile (functions/_chat.js; той самий шлях — файл із Telegram, functions/_botx.js)
  const f = await staffFile(env, s, raw, request.headers.get('content-type'), len0, max => readCapped(request, max));
  return json({ ok: true, file_id: f.id, name: f.name, mime: f.mime, kind: f.kind, size: f.size });
});
