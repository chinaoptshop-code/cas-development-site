// Вебхук WhatsApp Cloud API (functions/_wa.js; tools/admin/README.md, розділ 28). Без усіх секретів WA_* — 503.
// GET  ?hub.mode=subscribe&hub.verify_token=<WA_VERIFY_TOKEN>&hub.challenge=<n> — перевірка Meta: віддаємо challenge (лише цифри).
// POST — події: лише з вірним X-Hub-Signature-256 (HMAC-SHA256 сирого тіла ключем WA_APP_SECRET), інакше 401 без обробки.
//   messages[] → вхід за кодом «CAS-123456» або помічник (розмова чату з channel = whatsapp); statuses[] (доставлено / прочитано) — ігноруємо.
//   Ідемпотентно за id повідомлення (wa_seen): Meta повторює доставку — дубля не буде. Відповідаємо 200 навіть на помилку обробки
//   (інакше Meta повторює годинами), помилки — лише в журнал.
import { bad, json, same } from '../../_lib.js';
import { onInbound, sigOk, waOn } from '../../_wa.js';

const MAX = 256 * 1024;

export async function onRequestGet({ request, env }) {
  if (!waOn(env)) return bad('WhatsApp не налаштовано', 503);
  const p = new URL(request.url).searchParams;
  const ch = p.get('hub.challenge') || '';
  if (p.get('hub.mode') !== 'subscribe' || !same(p.get('hub.verify_token') || '', String(env.WA_VERIFY_TOKEN)) || !/^\d{1,40}$/.test(ch)) return bad('Немає доступу', 403);
  return new Response(ch, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

export async function onRequestPost({ request, env, waitUntil }) {
  if (!waOn(env)) return bad('WhatsApp не налаштовано', 503);
  const len = Number(request.headers.get('content-length') || 0);
  if (len > MAX) return bad('Завеликий запит', 413);
  const raw = new Uint8Array(await request.arrayBuffer());
  if (raw.length > MAX) return bad('Завеликий запит', 413);
  if (!await sigOk(env, raw, request.headers.get('x-hub-signature-256'))) return bad('Підпис не збігся', 401);
  let d;
  try { d = JSON.parse(new TextDecoder().decode(raw)); } catch { return json({ ok: true }); }
  const out = [];
  try {
    if (d && d.object === 'whatsapp_business_account' && Array.isArray(d.entry)) {
      for (const e of d.entry.slice(0, 10)) for (const c of (Array.isArray(e && e.changes) ? e.changes : []).slice(0, 10)) {
        const v = c && c.field === 'messages' && c.value;
        if (!v || !Array.isArray(v.messages)) continue;
        // лише наш номер (phone_number_id) — чужі події того ж застосунку не обробляємо
        if (v.metadata && v.metadata.phone_number_id && String(v.metadata.phone_number_id) !== String(env.WA_PHONE_ID)) continue;
        const contacts = Array.isArray(v.contacts) ? v.contacts : [];
        for (const m of v.messages.slice(0, 20)) out.push(await onInbound(env, request, m, contacts.find(x => x && x.wa_id === m.from) || contacts[0], waitUntil));
      }
    }
  } catch (e) { console.log('wa webhook', e && e.message); }
  return json({ ok: true, n: out.length, r: out });
}
