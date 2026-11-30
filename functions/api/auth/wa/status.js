// Вхід через WhatsApp, крок 3: сторінка опитує статус кожні 2 с (крок 2 — вебхук, functions/_wa.js loginByCode). Сесію забирає лише браузер
// з cookie cas_wl, що почав вхід; після цього код одноразово переходить у 'used'. GET ?code=CAS-123456 | 123456
import { bad, hexOf, json, publicClient, readCookie, same, sessionCookie, sha256 } from '../../../_lib.js';
import { WL_COOKIE, wlCookie } from './start.js';

export async function onRequestGet({ request, env }) {
  const m = /^(?:CAS-)?(\d{6})$/i.exec(new URL(request.url).searchParams.get('code') || '');
  if (!m) return bad('Некоректний запит');
  const code = m[1], secret = readCookie(request, WL_COOKIE);
  if (!secret) return bad('Почніть вхід у цьому браузері ще раз', 403);
  const req = await env.DB.prepare('SELECT * FROM wa_logins WHERE code = ?').bind(code).first();
  if (!req || !same(hexOf(await sha256(secret)), req.browser_hash)) return bad('Почніть вхід у цьому браузері ще раз', 403);
  const now = Math.floor(Date.now() / 1000);
  if (req.status === 'expired' || (req.status !== 'used' && req.status !== 'confirmed' && req.expires_at < now)) {
    if (req.status !== 'expired') await env.DB.prepare("UPDATE wa_logins SET status = 'expired' WHERE code = ? AND status = 'pending'").bind(code).run();
    return json({ status: 'expired' }, 200, { 'set-cookie': wlCookie('', 0) });
  }
  if (req.status === 'pending') return json({ status: 'pending' });
  if (req.status === 'used') return json({ status: 'used' }, 200, { 'set-cookie': wlCookie('', 0) });
  const u = await env.DB.prepare("UPDATE wa_logins SET status = 'used' WHERE code = ? AND status = 'confirmed'").bind(code).run();
  if (!u.meta.changes) return json({ status: 'used' });
  await env.DB.prepare("UPDATE clients SET last_login = datetime('now') WHERE id = ?").bind(req.client_id).run();
  const c = await env.DB.prepare('SELECT * FROM clients WHERE id = ?').bind(req.client_id).first();
  const h = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  h.append('set-cookie', await sessionCookie(env, c));
  h.append('set-cookie', wlCookie('', 0));
  return new Response(JSON.stringify({ status: 'ok', client: publicClient(c, env) }), { headers: h });
}
