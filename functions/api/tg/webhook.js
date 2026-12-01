// Вебхук бота сайту (TELEGRAM_BOT_TOKEN). Ставить його POST /api/admin/lead-sla (ensureWebhook у functions/_alerts.js).
// Telegram підписує кожен запит заголовком X-Telegram-Bot-Api-Secret-Token (= webhookSecret, виводиться з токена бота).
//  • callback_query — кнопки керування (functions/_bot.js, README розділ 19): «take:<id>» («✅ Взяв у роботу»), «l:<id>:<дія>» (заявка),
//    «k:<id>:<дія>» (задача). Приймаємо лише від працівника, якого сервер упізнав за Telegram id (staffCtxTg), з правами як у CRM;
//  • команди працівника в особистому чаті (/today /leads /tasks /lead /task /stats /week /chats /settings /help, кнопки «Сьогодні · Заявки · Задачі ·
//    Чати · Налаштування») — functions/_bot.js; reply на повідомлення бота (нотатка, коментар задачі, відповідь клієнту в чат сайту з файлом),
//    просто текст (пошук заявки) — functions/_botx.js (README розділ 27); «s:…» (налаштування) і «c:<id>:…» (розмова чату) — теж кнопки;
//    у групах — лише /help (без даних); чужим — нічого;
//  • повідомлення — вхід на сайт за номером (протокол tools/shop/PHONE_LOGIN.md): /start login_<token> → кнопка
//    «📱 Поділитися номером» → contact → та сама перевірка, що й POST /api/auth/phone/confirm (викликаємо її напряму).
//  • усе, чого бот сайту не обробляє сам, — у реле локального помічника на Mac mini (functions/_tgrelay.js, README розділ 29): чужі кнопки,
//    невідомі команди (і кирилицею — «/зробив»), reply на повідомлення помічника, файли без адресата, текст, за яким немає заявки,
//    повідомлення людей, що не є працівниками; у групах — команди й reply на бота. Помічника немає — відповідаємо, як раніше.
// Відповідаємо Telegram завжди 200 (інакше він повторює апдейт), помилки — лише в лог.
import { bad, botSignature, json, readJSON, same } from '../../_lib.js';
import { tg, webhookSecret } from '../../_alerts.js';
import { GROUP_HELP, OWN_CB, onCallback, onCommand, unknownCmd } from '../../_bot.js';
import { onStaffText } from '../../_botx.js';
import { relayPush, relaySeen } from '../../_tgrelay.js';
import { onRequestPost as confirmPhone } from '../auth/phone/confirm.js';

const LOGIN_TTL = 600;

export async function onRequestPost({ request, env }) {
  if (!env.TELEGRAM_BOT_TOKEN) return bad('Бот не налаштовано', 503);
  if (!same(request.headers.get('x-telegram-bot-api-secret-token') || '', await webhookSecret(env))) return bad('Немає доступу', 403);
  let u;
  try { u = await readJSON(request, 64 * 1024); } catch { return json({ ok: true }); }
  try {
    // реле: один апдейт — один запис; 1 — помічник на звʼязку, 2 — у черзі (помічник щойно був), 0 — не поклали
    let pushed = null;
    const relay = async () => { if (pushed === null) pushed = await relayPush(env, u); return pushed; };
    if (u.callback_query) {
      const cq = u.callback_query;
      if (OWN_CB.test(String(cq.data || ''))) await onCallback(env, request, cq);
      else if (!await relay()) {
        // реле ніколи не працювало — як раніше: чужі й підроблені кнопки бот сайту мовчки гасить; помічник був, але зник — кажемо про це
        if (await relaySeen(env)) await tg(env, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'Помічник зараз не на звʼязку — спробуйте трохи пізніше', show_alert: true });
        else await onCallback(env, request, cq);
      }
      // поклали — на кнопку відповість помічник (answerCallbackQuery тим самим токеном)
    } else if (u.message) await onMessage(request, env, u.message, relay);
  } catch (e) {
    console.log('tg webhook', e && e.message);
  }
  return json({ ok: true });
}

const LATER = 'Повідомлення отримав. Помічник зараз не на звʼязку — відповість, щойно підключиться.';

async function onMessage(request, env, msg, relay) {
  const chat = String(msg.chat && msg.chat.id), from = msg.from || {};
  const say = (text, extra = {}) => tg(env, 'sendMessage', { chat_id: chat, text, ...extra });
  const now = Math.floor(Date.now() / 1000);
  const text = String(msg.text || '').trim();
  if (msg.chat && msg.chat.type && msg.chat.type !== 'private') { // групи: лише /help, без жодних даних
    if (/^\/help(@\w+)?$/i.test(text)) { await say(GROUP_HELP); return; }
    // у групі помічнику — лише звернене до бота: команда або reply на його повідомлення (решту група пише не нам)
    const rt = msg.reply_to_message;
    if (text.startsWith('/') || (rt && rt.from && String(rt.from.id) === String(env.TELEGRAM_BOT_TOKEN).split(':')[0])) await relay();
    return;
  }

  const s = /^\/start login_([0-9a-f]{32})$/.exec(text);
  if (s) {
    await env.DB.prepare(`INSERT INTO tg_login_chats (chat_id, token, expires_at) VALUES (?1, ?2, ?3)
        ON CONFLICT(chat_id) DO UPDATE SET token = ?2, expires_at = ?3`).bind(chat, s[1], now + LOGIN_TTL).run();
    // попередження: посилання на вхід може надіслати й стороння людина — номером ділиться лише той, хто сам почав вхід
    return say('Щоб увійти на сайт CAS Development, натисніть «📱 Поділитися номером».\n\n'
      + 'Натискайте, лише якщо ви самі щойно почали вхід на cas-develop.com. Якщо це посилання вам надіслав хтось інший — не діліться номером: ця людина отримає доступ до вашого кабінету.', { reply_markup: {
      keyboard: [[{ text: '📱 Поділитися номером', request_contact: true }]], one_time_keyboard: true, resize_keyboard: true } });
  }

  const c = msg.contact;
  if (c) {
    if (String(c.user_id) !== String(from.id)) return say('Надішліть, будь ласка, свій номер кнопкою нижче.');
    const row = await env.DB.prepare('SELECT token, expires_at FROM tg_login_chats WHERE chat_id = ?').bind(chat).first();
    if (!row || row.expires_at < now) return say('Почніть вхід на сайті ще раз.', { reply_markup: { remove_keyboard: true } });
    const phone = '+' + String(c.phone_number || '').replace(/\D/g, ''), tgId = String(from.id);
    const res = await confirmPhone({ env, request: new Request(new URL('/api/auth/phone/confirm', request.url), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-bot-signature': await botSignature(env, row.token, phone, tgId) },
      body: JSON.stringify({ token: row.token, phone, tg_id: tgId, name: [from.first_name, from.last_name].filter(Boolean).join(' '), username: from.username }),
    }) });
    const d = await res.json().catch(() => ({}));
    let reply;
    if (res.status === 200) reply = 'Готово, поверніться на сайт.';
    else if (res.status === 401 || res.status >= 500) reply = 'Не вдалося підтвердити вхід. Спробуйте пізніше.';
    else reply = (d.error || 'Не вдалося підтвердити вхід') + '. Почніть вхід на сайті ще раз.';
    // номер не збігся — клієнт може виправити його на сайті й надіслати контакт ще раз; інакше токен більше не потрібен
    if (!(res.status === 409 && /не збігається/.test(d.error || ''))) await env.DB.prepare('DELETE FROM tg_login_chats WHERE chat_id = ?').bind(chat).run();
    return say(reply, { reply_markup: { remove_keyboard: true } });
  }

  // працівнику — команди; відповідь (reply) на повідомлення бота, файл або просто текст — functions/_botx.js (нотатка, коментар, відповідь у чат
  // сайту, пошук заявки); чужим — нічого
  // у реле з особистого чату: помічник щойно був, але мовчить — кажемо, що повідомлення дочекається
  const toRelay = async () => { const r = await relay(); if (r === 2) await say(LATER); return !!r; };
  if (text && (!msg.reply_to_message || text.startsWith('/'))) {
    const r = await onCommand(env, request, msg);
    if (r === true) return;
    if (r === 'unknown') { if (!await toRelay()) await unknownCmd(env, chat); return; } // працівник, невідома команда
    if (r === 'guest') { await toRelay(); return; } // не працівник: команди — клієнтському помічнику; без нього — тиша, як раніше
  }
  if (await onStaffText(env, request, msg, toRelay)) return;
  await toRelay(); // не працівник (клієнт пише боту) або те, чого бот сайту не розбирає (стикер, локація…)
}
