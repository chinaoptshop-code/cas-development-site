// Вхід через WhatsApp, крок 1 (functions/_wa.js; README адмінки, розділ 28): одноразовий код «CAS-123456» на 10 хв, привʼязаний до цього
// браузера (cookie cas_wl, у БД — лише sha256 секрету). Клієнт надсилає код зі свого WhatsApp: на телефоні — посилання wa.me з готовим
// текстом, на ПК — QR-код того самого посилання (SVG, functions/_qr.js). Без секретів WA_* — 503. Ліміт: 5 кодів на годину з адреси.
// POST {lang?} → {code, link, qr, expiresIn}
import { bad, hexOf, json, readJSON, sha256 } from '../../../_lib.js';
import { ipKey } from '../../../_rate.js';
import { langOf } from '../../../_chat.js';
import { waNumber, waOn } from '../../../_wa.js';
import { qrSvg } from '../../../_qr.js';

const TTL = 600, LIMIT = 5;
export const WL_COOKIE = 'cas_wl';
export const wlCookie = (v, maxAge) => `${WL_COOKIE}=${v}; Path=/api/auth/wa; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

export async function onRequestPost({ request, env }) {
  if (!waOn(env)) return bad('Вхід через WhatsApp ще не налаштовано', 503);
  let d;
  try { d = await readJSON(request, 2048) || {}; } catch { return bad('Некоректні дані'); }
  const now = Math.floor(Date.now() / 1000), ipHash = hexOf(await sha256('wa:' + ipKey(request)));
  await env.DB.prepare('DELETE FROM wa_logins WHERE created_at < ?').bind(now - 86400).run();
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM wa_logins WHERE ip_hash = ? AND created_at > ?').bind(ipHash, now - 3600).first();
  if ((r && r.n) >= LIMIT) return bad('Забагато спроб входу. Спробуйте через годину або увійдіть іншим способом.', 429);
  const secret = hexOf(crypto.getRandomValues(new Uint8Array(32)));
  let code = null;
  for (let i = 0; i < 6 && !code; i++) {
    const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000, c = String(n).padStart(6, '0');
    const ins = await env.DB.prepare(`INSERT OR IGNORE INTO wa_logins (code, browser_hash, ip_hash, lang, status, created_at, expires_at)
        VALUES (?, ?, ?, ?, 'pending', ?, ?)`).bind(c, hexOf(await sha256(secret)), ipHash, langOf(d.lang), now, now + TTL).run();
    if (ins.meta.changes) code = c;
  }
  if (!code) return bad('Спробуйте ще раз', 503);
  const text = 'CAS-' + code, link = `https://wa.me/${waNumber(env)}?text=${encodeURIComponent(text)}`;
  return json({ code: text, link, qr: qrSvg(link), expiresIn: TTL }, 200, { 'set-cookie': wlCookie(secret, TTL) });
}
