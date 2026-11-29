// WhatsApp Cloud API (Meta) — вхід на сайт і помічник у WhatsApp (Михайло 29.11.2026: «давай ще додамо верифікацію через вотсап
// і вацбер якщо можна. А ще давай додамо бота помічника всі в вотсап і в вайбері»; tools/admin/README.md, розділ 28; migrations/0026).
// Viber не робимо: його бот-API для бізнесу платний (~€100/міс.) — канал розмови (chat_sessions.channel) лишає місце й для нього.
//
// УВІМКНЕНО лише коли задано ВСІ секрети Pages: WA_TOKEN (постійний токен системного користувача), WA_PHONE_ID (Phone number ID),
// WA_VERIFY_TOKEN (будь-який довгий рядок — той самий у налаштуваннях вебхука Meta), WA_APP_SECRET (App secret застосунку — підпис
// X-Hub-Signature-256), WA_NUMBER (номер WhatsApp студії, лише цифри, для посилань wa.me). Без них: /api/config → whatsapp: false,
// вебхук — 503, вхід через WhatsApp — 503, відповіді в WhatsApp не надсилаються. WA_API_BASE — лише для тестів (мок Graph API).
//
// Платне: Meta бере гроші за розмови, які починає бізнес (шаблони). Ми їх НЕ шлемо: відповідаємо лише в 24-годинному вікні після
// повідомлення клієнта (сервісні розмови — безкоштовні; за сторонніми джерелами з 10.2026 — до 1 000 на місяць). Тому лічильник
// розмов за місяць (settings «wa_month|РРРР-ММ|convs») і стеля WA_MONTH_CONVS (типово 900): на стелі нова розмова отримує одне
// шаблонне «залиште номер / напишіть у Telegram», бот у ній не відповідає, адмінам — одне сповіщення на місяць.
// Вхід через WhatsApp — без платних шаблонів автентифікації: клієнт сам надсилає код «CAS-123456» (посилання wa.me / QR), вебхук бачить номер.
import { dict, hexOf, normalizePhone, same, str, upsertClient } from './_lib.js';
import { limited } from './_rate.js';
import { kyiv } from './_alerts.js';
import { L, addMessage, botCounts, capConversation, dayFull, hasR2, isCapped, langOf, lim, limits, newSid, newToken,
  notifyAdmins, notifyNewChat, putFile, tgFollow, tokenHash, typeOf, fileName } from './_chat.js';

export const WA_KEYS = ['WA_TOKEN', 'WA_PHONE_ID', 'WA_VERIFY_TOKEN', 'WA_APP_SECRET', 'WA_NUMBER'];
export const waNumber = env => String(env.WA_NUMBER || '').replace(/\D/g, '');
export const waOn = env => WA_KEYS.every(k => env[k] && String(env[k]).trim()) && /^\d{8,15}$/.test(waNumber(env));
const BASE = env => env.WA_API_BASE || 'https://graph.facebook.com/v21.0';
export const WINDOW = 86400;
const nowS = () => Math.floor(Date.now() / 1000);
export const monthCap = env => { const n = parseInt(env.WA_MONTH_CONVS, 10); return Number.isInteger(n) && n >= 1 && n <= 100000 ? n : 900; };
const monthKey = (what, at = new Date()) => `wa_month|${kyiv(at).date.slice(0, 7)}|${what}`;
const noCol = e => /no such (column|table)|has no column/i.test(String(e && e.message || e));

// ===== Graph API =====
async function graph(env, path, init) {
  try {
    const r = await fetch(`${BASE(env)}/${path}`, { ...init, headers: { authorization: `Bearer ${env.WA_TOKEN}`, ...(init && init.headers) } });
    const d = await r.json().catch(() => null);
    if (!r.ok) console.log('whatsapp', path.split('/').pop(), r.status, d && d.error && d.error.message);
    return r.ok ? d : null;
  } catch (e) { console.log('whatsapp', e && e.message); return null; }
}
const send = (env, to, payload) => graph(env, `${env.WA_PHONE_ID}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, ...payload }) });
export const sendText = (env, to, text) => send(env, to, { type: 'text', text: { body: String(text).slice(0, 4000), preview_url: false } });

// підпис вебхука: X-Hub-Signature-256 = 'sha256=' + hex(HMAC-SHA256(WA_APP_SECRET, сире тіло))
export async function sigOk(env, raw, header) {
  const m = /^sha256=([0-9a-f]{64})$/i.exec(String(header || '').trim());
  if (!m) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.WA_APP_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = hexOf(new Uint8Array(await crypto.subtle.sign('HMAC', key, raw)));
  return same(mac, m[1].toLowerCase());
}

// ===== тексти (мова розмови / входу) =====
export const LOGIN_OK = dict({
  uk: '✅ Вхід підтверджено. Поверніться на сайт CAS Development — сторінка відкриється сама.', ru: '✅ Вход подтверждён. Вернитесь на сайт CAS Development — страница откроется сама.',
  en: '✅ Sign-in confirmed. Go back to the CAS Development website — the page will open by itself.', es: '✅ Acceso confirmado. Vuelva al sitio de CAS Development: la página se abrirá sola.',
  pl: '✅ Logowanie potwierdzone. Wróć na stronę CAS Development — otworzy się sama.', de: '✅ Anmeldung bestätigt. Kehren Sie zur Website von CAS Development zurück – die Seite öffnet sich von selbst.',
  fr: '✅ Connexion confirmée. Revenez sur le site CAS Development : la page s’ouvrira toute seule.', pt: '✅ Início de sessão confirmado. Volte ao site da CAS Development — a página abre sozinha.',
  zh: '✅ 登录已确认。请返回 CAS Development 网站，页面会自动打开。', ar: '✅ تم تأكيد تسجيل الدخول. عد إلى موقع CAS Development — ستفتح الصفحة تلقائيًا.',
});
const LOGIN_BAD = 'Код не знайдено або він застарів — почніть вхід на сайті ще раз. / The code was not found or has expired — please start signing in on the website again.';
export const CAP_TEXT = dict({
  uk: 'Дякуємо за повідомлення! Зараз ми не встигаємо відповідати тут. Залиште, будь ласка, номер на сайті cas-develop.com або напишіть нам у Telegram: https://t.me/+380978667755 — менеджер звʼяжеться з вами.',
  ru: 'Спасибо за сообщение! Сейчас мы не успеваем отвечать здесь. Оставьте, пожалуйста, номер на сайте cas-develop.com или напишите нам в Telegram: https://t.me/+380978667755 — менеджер свяжется с вами.',
  en: 'Thank you for your message! We can’t reply here right now. Please leave your number at cas-develop.com or write to us on Telegram: https://t.me/+380978667755 — a manager will contact you.',
  es: '¡Gracias por su mensaje! Ahora no podemos responder aquí. Deje su número en cas-develop.com o escríbanos por Telegram: https://t.me/+380978667755 — un gestor le contactará.',
  pl: 'Dziękujemy za wiadomość! Teraz nie możemy tu odpowiedzieć. Zostaw numer na cas-develop.com lub napisz do nas na Telegramie: https://t.me/+380978667755 — menedżer się z Tobą skontaktuje.',
  de: 'Danke für Ihre Nachricht! Wir können hier gerade nicht antworten. Hinterlassen Sie bitte Ihre Nummer auf cas-develop.com oder schreiben Sie uns auf Telegram: https://t.me/+380978667755 – ein Manager meldet sich.',
  fr: 'Merci pour votre message ! Nous ne pouvons pas répondre ici pour le moment. Laissez votre numéro sur cas-develop.com ou écrivez-nous sur Telegram : https://t.me/+380978667755 — un responsable vous contactera.',
  pt: 'Obrigado pela mensagem! Neste momento não conseguimos responder aqui. Deixe o seu número em cas-develop.com ou escreva-nos no Telegram: https://t.me/+380978667755 — um gestor entrará em contacto.',
  zh: '感谢您的留言！我们暂时无法在这里回复。请在 cas-develop.com 留下您的电话，或通过 Telegram 联系我们：https://t.me/+380978667755 ——经理会与您联系。',
  ar: 'شكرًا على رسالتك! لا نستطيع الرد هنا الآن. يُرجى ترك رقمك على cas-develop.com أو مراسلتنا على Telegram: https://t.me/+380978667755 — سيتواصل معك المدير.',
});
// мова нової розмови з тексту: кирилиця → uk (з ы/э/ё/ъ → ru), китайська, арабська, інакше en (уточнить людина / воркер)
export function guessLang(t) {
  const s = String(t || '');
  if (/[؀-ۿ]/.test(s)) return 'ar';
  if (/[一-鿿]/.test(s)) return 'zh';
  if (/[а-яёіїєґ]/i.test(s)) {
    if (/[іїєґ]/i.test(s)) return 'uk';
    const l = s.toLowerCase();
    return /[ыэёъ]/.test(l) || ['сколько', 'здравств', 'что', 'стоит', 'спасибо', 'нужн', 'привет', 'можно ли', 'пожалуйста'].some(w => l.includes(w)) ? 'ru' : 'uk';
  }
  if (/[ąćęłńśźż]/i.test(s)) return 'pl';
  if (/[äöüß]/i.test(s)) return 'de';
  return 'en';
}

// ===== вхід через WhatsApp (functions/api/auth/wa/*) =====
const CODE_RE = /\bCAS[-\s]?(\d{6})\b/i;
export async function loginByCode(env, request, from, code) {
  // спроби з одного номера — не більше 10 на годину (код — 6 цифр, 10 хв; підбір чужого коду безглуздий, але й не дешевий)
  if (await limited(env, request, 'wa-code', 10, 3600, false, from)) return 'limited';
  const t = nowS();
  const row = await env.DB.prepare('SELECT * FROM wa_logins WHERE code = ?').bind(code).first();
  const phone = normalizePhone('+' + from);
  if (!row || row.status !== 'pending' || row.expires_at < t || !phone) { await sendText(env, from, LOGIN_BAD); return 'bad'; }
  let c = await env.DB.prepare("SELECT * FROM clients WHERE provider = 'phone' AND provider_id = ?").bind(phone).first();
  if (!c) c = await upsertClient(env, { provider: 'phone', provider_id: phone });
  await env.DB.prepare('UPDATE clients SET phone = ? WHERE id = ?').bind(phone, c.id).run();
  try { // номер підтверджено (той самий, що прийшов від Meta): як і вхід за номером через Telegram-бота — migrations/0017
    await env.DB.prepare('UPDATE clients SET phone_verified = NULL WHERE phone_verified = ? AND id <> ?').bind(phone, c.id).run();
    await env.DB.prepare('UPDATE clients SET phone_verified = ? WHERE id = ?').bind(phone, c.id).run();
  } catch { /* до 0017 */ }
  const u = await env.DB.prepare("UPDATE wa_logins SET status = 'confirmed', phone = ?, client_id = ? WHERE code = ? AND status = 'pending'").bind(phone, c.id, code).run();
  if (!u.meta.changes) { await sendText(env, from, LOGIN_BAD); return 'bad'; }
  await sendText(env, from, LOGIN_OK[langOf(row.lang)]);
  return 'ok';
}

// ===== вхідні повідомлення =====
// value.messages[] з вебхука. Ідемпотентно за id повідомлення (wa_seen). Повертає підсумок для журналу/тестів.
export async function onInbound(env, request, m, contact, waitUntil) {
  const from = String(m.from || '').replace(/\D/g, ''), mid = String(m.id || '');
  if (!/^\d{8,15}$/.test(from) || !mid || mid.length > 200) return 'skip';
  const t = nowS();
  const seen = await env.DB.prepare('INSERT OR IGNORE INTO wa_seen (msg_id, created_at) VALUES (?, ?)').bind(mid, t).run();
  if (!seen.meta.changes) return 'dup';
  if (await limited(env, request, 'wa-in-h', 60, 3600, false, from) || await limited(env, request, 'wa-in-d', 300, 86400, false, from)) return 'limited';
  const text = str(m.text && m.text.body || m.button && m.button.text || m.interactive && (m.interactive.button_reply || m.interactive.list_reply || {}).title
    || (m[m.type] && m[m.type].caption) || '', L.text) || '';
  const code = CODE_RE.exec(text);
  if (code) return loginByCode(env, request, from, code[1]);

  let s = await env.DB.prepare("SELECT * FROM chat_sessions WHERE wa_id = ? AND channel = 'whatsapp' ORDER BY id DESC LIMIT 1").bind(from).first();
  const fresh = !s || !s.wa_last_in || t - s.wa_last_in >= WINDOW; // нова «розмова» Meta (24-годинне вікно)
  let capped = false;
  if (fresh) {
    const n = Number((await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(monthKey('convs')).first() || {}).value) || 0;
    if (n >= monthCap(env)) capped = true;
    else await env.DB.prepare("INSERT INTO settings (key, value) VALUES (?1, '1') ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1").bind(monthKey('convs')).run();
  }
  if (!s) {
    if (await dayFull(env, 'starts')) capped = true;
    const lang = guessLang(text), name = str(contact && contact.profile && contact.profile.name, 80);
    await env.DB.prepare("INSERT INTO chat_sessions (sid, token_hash, lang, page, channel, wa_id) VALUES (?, ?, ?, '/whatsapp', 'whatsapp', ?)")
      .bind(newSid(), await tokenHash(newToken()), lang, from).run();
    s = await env.DB.prepare("SELECT * FROM chat_sessions WHERE wa_id = ? AND channel = 'whatsapp' ORDER BY id DESC LIMIT 1").bind(from).first();
    if (name) s.wa_name = name;
  }
  await env.DB.prepare('UPDATE chat_sessions SET wa_last_in = ? WHERE id = ?').bind(t, s.id).run();
  // файл (фото, документ, відео, голосове) — через Graph: розмір і тип перевіряємо ДО завантаження, сигнатура — після
  let fileId = null, fileNote = '';
  const media = ['image', 'document', 'video', 'audio', 'voice', 'sticker'].includes(m.type) && m[m.type] && m[m.type].id ? m[m.type] : null;
  if (media) {
    try { fileId = await inboundFile(env, s, m.type, media, mid); } catch (e) { fileNote = `📎 файл не прийнято: ${e && e.message || 'помилка'}`; }
  }
  const body = [text, fileNote].filter(Boolean).join('\n') || (fileId ? '' : `[${str(m.type, 20) || 'повідомлення'}]`);
  const id = await addMessage(env, s, 'user', body);
  if (fileId) await env.DB.prepare('UPDATE chat_files SET message_id = ? WHERE id = ?').bind(id, fileId).run();
  const state = s.state === 'closed' && !isCapped(s) ? 'bot' : s.state === 'closed' ? 'waiting' : s.state;
  await env.DB.prepare("UPDATE chat_sessions SET last_user_id = ?, last_user_at = datetime('now'), last_at = datetime('now'), msgs = msgs + 1, state = ? WHERE id = ?")
    .bind(id, state, s.id).run();
  if (capped) { // стеля розмов місяця: одне шаблонне повідомлення, бот мовчить, адмінам — одне сповіщення на місяць
    await env.DB.prepare("UPDATE chat_sessions SET state = CASE WHEN state = 'staff' THEN state ELSE 'waiting' END, handoff_reason = 'limit' WHERE id = ?").bind(s.id).run();
    const once = await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, datetime('now'))").bind(monthKey('cap|' + from)).run();
    if (once.meta.changes) await sendText(env, from, CAP_TEXT[langOf(s.lang)]);
    const note = await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, datetime('now'))").bind(monthKey('note')).run();
    if (note.meta.changes) await notifyAdmins(env, `⏸ <b>WhatsApp: стеля розмов за місяць</b> — ${monthCap(env)} (WA_MONTH_CONVS). Нові розмови отримують «залиште номер / напишіть у Telegram», бот у них не відповідає; повідомлення видно у вкладці «Чат». Розмова #${s.id}.`);
  } else if (state !== 'staff' && !isCapped(s)) { // стеля розмови — як у чаті на сайті
    const X = lim(env);
    if (s.msgs + 1 > X.convMsgs || (await botCounts(env, s.id)).answers >= X.convAnswers) await capConversation(env, s, 'стеля розмови (WhatsApp)');
  }
  const jobs = [];
  if (!s.notified_at) jobs.push(notifyNewChat(env, s.id));
  if (s.tg_follow) jobs.push(tgFollow(env, s.id));
  const p = Promise.all(jobs).catch(e => console.log('wa notify', e && e.message));
  if (typeof waitUntil === 'function') waitUntil(p); else await p;
  return capped ? 'capped' : 'ok';
}

// вхідний файл: GET /<media-id> → {url, mime_type, file_size}; завантаження з тим самим токеном, не більше ліміту файлу й бюджету розмови
const EXT = dict({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx' });
async function inboundFile(env, s, type, media, mid) {
  const lm = limits(env);
  const cnt = await env.DB.prepare("SELECT COUNT(*) AS n FROM chat_files WHERE session_id = ? AND role = 'user'").bind(s.id).first();
  if ((cnt && cnt.n) >= L.filesSess) throw new Error(`у розмові вже ${L.filesSess} файлів`);
  if (!/^[\w-]{1,100}$/.test(String(media.id))) throw new Error('некоректний id файлу');
  const meta = await graph(env, encodeURIComponent(media.id), { method: 'GET' });
  if (!meta || typeof meta.url !== 'string' || !/^https:\/\//.test(meta.url)) throw new Error('Meta не віддала файл');
  const size = Number(meta.file_size) || 0, mime = String(meta.mime_type || media.mime_type || '').split(';')[0].trim().toLowerCase();
  if (size > lm.file) throw new Error(`завеликий (${Math.round(size / 1048576)} МБ; межа ${Math.round(lm.file / 1048576 * 10) / 10} МБ)`);
  const name = fileName(media.filename) || `${type}-${mid.slice(-8).replace(/\W/g, '')}.${EXT[mime] || 'bin'}`;
  const tp = typeOf(name, mime);
  if (!tp) throw new Error('такий тип файлу не приймаємо');
  const r = await fetch(meta.url, { headers: { authorization: `Bearer ${env.WA_TOKEN}` } });
  if (!r.ok || !r.body) throw new Error('не вдалося завантажити');
  const reader = r.body.getReader(), parts = [];
  let n = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; n += value.length; if (n > lm.file) { try { await reader.cancel(); } catch { /* */ } throw new Error('завеликий'); } parts.push(value); }
  const bytes = new Uint8Array(n); let o = 0; for (const p of parts) { bytes.set(p, o); o += p.length; }
  if (!bytes.length || !tp.sig(bytes)) throw new Error('вміст не відповідає типу');
  const u = await env.DB.prepare('UPDATE chat_sessions SET bytes = bytes + ?1 WHERE id = ?2 AND bytes + ?1 <= ?3').bind(bytes.length, s.id, lm.session).run();
  if (!u.meta.changes) throw new Error('ліміт файлів розмови вичерпано');
  return putFile(env, s, { name, mime: tp.mime, kind: tp.kind, role: 'user' }, bytes, hasR2(env));
}

// ===== відповідь у WhatsApp (бот — functions/api/bot/chat/index.js, людина — staffReply у functions/_chat.js) =====
// Лише в 24-годинному вікні після повідомлення клієнта (поза ним Meta дозволяє тільки платні шаблони — їх не шлемо): wa_status = window_closed.
// Файли — завантаженням у Graph (/media) і повідомленням image / video / audio / document. Збій — wa_status = failed (видно в адмінці).
export async function waDeliver(env, sid, msgId) {
  if (!waOn(env)) return null;
  let s;
  try { s = await env.DB.prepare('SELECT id, channel, wa_id, wa_last_in FROM chat_sessions WHERE id = ?').bind(sid).first(); } catch (e) { if (noCol(e)) return null; throw e; }
  if (!s || s.channel !== 'whatsapp' || !s.wa_id) return null;
  const mark = st => env.DB.prepare('UPDATE chat_messages SET wa_status = ? WHERE id = ?').bind(st, msgId).run();
  if (!s.wa_last_in || nowS() - s.wa_last_in >= WINDOW - 60) { await mark('window_closed'); return 'window_closed'; }
  const m = await env.DB.prepare('SELECT * FROM chat_messages WHERE id = ? AND session_id = ?').bind(msgId, s.id).first();
  if (!m) return null;
  const files = (await env.DB.prepare('SELECT * FROM chat_files WHERE session_id = ? AND (message_id = ? OR id = ?) ORDER BY created_at').bind(s.id, msgId, m.audio_id || '').all()).results;
  let ok = true;
  for (const f of files) {
    let bytes = f.data;
    if (f.r2_key && hasR2(env)) { const o = await env.MEDIA.get(f.r2_key); bytes = o ? new Uint8Array(await o.arrayBuffer()) : null; }
    if (!bytes) { ok = false; continue; }
    const fd = new FormData();
    fd.append('messaging_product', 'whatsapp'); fd.append('type', f.mime);
    fd.append('file', new Blob([bytes], { type: f.mime }), f.name);
    const up = await graph(env, `${env.WA_PHONE_ID}/media`, { method: 'POST', body: fd });
    if (!up || !up.id) { ok = false; continue; }
    const kind = f.kind === 'image' && /^image\/(jpeg|png)$/.test(f.mime) ? 'image' : f.kind === 'video' && f.mime === 'video/mp4' ? 'video'
      : f.kind === 'audio' && /^audio\/(ogg|mpeg|mp4|aac)$/.test(f.mime) ? 'audio' : 'document';
    const r = await send(env, s.wa_id, { type: kind, [kind]: kind === 'document' ? { id: up.id, filename: f.name } : { id: up.id } });
    if (!r) ok = false;
  }
  if (m.text) { const r = await sendText(env, s.wa_id, m.text); if (!r) ok = false; }
  await mark(ok ? 'sent' : 'failed');
  return ok ? 'sent' : 'failed';
}

