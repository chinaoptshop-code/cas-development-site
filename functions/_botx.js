// Бот сайту в Telegram — «показувати менше» і «відповідати боту» (Михайло 29.11.2026: «…додати функцій і кнопок вже існуючому боту в
// телеграмі щоб можна було відмовлятись або відкидати запит або показувати менше а також давати відповідь кас боту по заявках і роботі»;
// tools/admin/README.md, розділ 27). Кнопки й команди заявок — functions/_bot.js; налаштування — functions/_tgprefs.js (migrations/0025).
//
// Відповіді (reply на повідомлення бота в особистому чаті):
//   • на заявку (сповіщення, картку) — нотатка в історії заявки (patchOne: права, історія, аудит, відлік «без дії» — leadAction);
//   • на задачу — коментар до задачі (updateTask), «✅ …» / «Виконано …» — виконано з коментарем (setDone);
//   • на «✍️ Причина відмови для LD-…» — «Скасовано» з причиною «Інше» і цим коментарем;
//   • на «нова розмова» / «потрібна людина» / «нове від клієнта» — відповідь клієнту в чат на сайті від імені людини (staffReply — як вкладка
//     «Чат» адмінки: стан staff, бот мовчить); фото, документ, відео, голосове — файлом через staffFile (ті самі типи, сигнатури, ліміти й бюджет
//     розмови; розмір із Telegram перевіряємо ДО завантаження). Далі нове від клієнта в цій розмові приходить тому, хто відповів (tgFollow, ≤ 1 / 20 с).
// Звичайний текст (не команда й не reply) — пошук заявки за номером, імʼям або частиною телефону в межах прав; інакше — коротка підказка.
// Платних моделей тут немає: лише правила й SQL. Хто: лише працівник (staffCtxTg), лише особистий чат; чужим — тиша.
import { CLOSED, dict } from './_lib.js';
import { CRM_URL, escHtml as esc, kyiv, tg } from './_alerts.js';
import { audit, noTable, orderScope, staffCtxTg } from './_roles.js';
import { TOO_MANY, staffLimited } from './_rate.js';
import { patchOne, visible } from './api/admin/crm.js';
import { Bad, canSeeTasks, listTasks, setDone, stageTaskDone, taskRef, taskRow, tasksReady, updateTask } from './_tasks.js';
import { ChatError, HANDOFF, REPLY_HINT, chatKb, leadFromChat, where, limits, readCapped, setChatState, staffFile, staffReply } from './_chat.js';
import { LEADS_LABELS, LEADS_MODES, NOTIFY_LABELS, myPrefs, savePrefs } from './_tgprefs.js';
import { LOST_REASONS, LOST_STATUS } from './_leads.js';
import { MENU, cardKb, cardText, syncAlerts, undoKb } from './_bot.js';

const MAX = 3900;
const clip = s => (s.length > MAX ? s.slice(0, MAX) + '\n…' : s);
const cut = (s, n) => { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const dm = d => (d ? d.slice(8, 10) + '.' + d.slice(5, 7) : '');
const addDays = (date, n) => new Date(Date.parse(date + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
export const say = (env, chat, text, markup, extra = {}) => tg(env, 'sendMessage', { chat_id: String(chat), text: clip(text), parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...(markup ? { reply_markup: markup } : {}), ...extra });
const botId = env => String(env.TELEGRAM_BOT_TOKEN || '').split(':')[0];
const canLeads = x => x.can('leads.view_all') || x.can('leads.view_assigned') || x.can('orders.view');
const errOf = async r => { const j = await r.json().catch(() => ({})); return j.error || 'Не вдалося зберегти'; };

// ===== особисті налаштування (/settings, «🔕 Менше сповіщень») =====
const onOff = v => (v ? 'так' : 'ні');
export function settingsView(p, x) {
  const text = ['🔔 <b>Мої сповіщення в Telegram</b>', '',
    `${NOTIFY_LABELS.leads}: <b>${LEADS_LABELS[p.leads]}</b>`,
    `${NOTIFY_LABELS.chat}: <b>${onOff(p.chat)}</b>`,
    `${NOTIFY_LABELS.remind}: <b>${onOff(p.remind)}</b>`,
    `${NOTIFY_LABELS.digest}: <b>${onOff(p.digest)}</b>`,
    `${NOTIFY_LABELS.tasks}: <b>${onOff(p.tasks)}</b>`, '',
    'Завжди приходять: «потрібна людина» в чаті на сайті, призначене вам особисто, нагадування, які ви поставили собі самі' +
      (x.owner ? ', перше нагадування про заявку без відповіді (власнику)' : '') + '.',
    'Якщо нові заявки вимкнуть усі — їх отримує власник.'].join('\n');
  const tick = (on, t) => (on ? '✓ ' : '') + t;
  const flag = (k, icon, t) => [{ text: `${icon} ${t}: ${p[k] ? 'увімк. ✓' : 'вимк.'}`, callback_data: `s:${k[0]}:${p[k] ? 0 : 1}` }];
  return [text, { inline_keyboard: [
    LEADS_MODES.map(m => ({ text: tick(p.leads === m, m === 'all' ? 'Заявки: усі' : m === 'mine' ? 'Лише мої' : 'Без заявок'), callback_data: `s:l:${m}` })),
    flag('chat', '💬', 'Нові розмови'), flag('remind', '⏰', 'Нагадування'), flag('digest', '🗓', 'Зведення'), flag('tasks', '📝', 'Задачі'),
  ] }];
}
const KEYS = dict({ c: 'chat', r: 'remind', d: 'digest', t: 'tasks' });
export async function onSettings(env, request, x, cq, key, val, msg, chat, answer) {
  const tgId = cq.from && cq.from.id;
  const cur = await myPrefs(env, x, tgId);
  if (!cur.ready) return answer('Налаштування оновлюються — спробуйте за кілька хвилин', true);
  if (key === 'm') { await say(env, chat, ...settingsView(cur.p, x)); return answer(''); }
  const p = { ...cur.p };
  if (key === 'l') { if (!LEADS_MODES.includes(val)) return answer('Невідомий варіант', true); p.leads = val; }
  else if (KEYS[key] && (val === '0' || val === '1')) p[KEYS[key]] = +val;
  else return answer('Невідомий варіант', true);
  if (JSON.stringify(p) === JSON.stringify(cur.p)) return answer('Уже так');
  await savePrefs(env, x, tgId, p);
  await audit(env, request, x, 'tg.notify', 'staff', x.staffId || 0, cur.p, p).catch(() => {});
  if (msg && msg.chat && msg.message_id) {
    const [text, kb] = settingsView(p, x);
    await tg(env, 'editMessageText', { chat_id: msg.chat.id, message_id: msg.message_id, text, parse_mode: 'HTML', reply_markup: kb });
  }
  return answer('Збережено');
}

// ===== кнопки під сповіщеннями чату: c:<id>:<b|x|l|v> =====
const CS_LABEL = dict({ bot: 'відповідає бот', waiting: 'чекає людину', staff: 'веде людина', closed: 'закрита' });
export async function chatView(env, s) {
  const { results } = await env.DB.prepare("SELECT role, text, author FROM chat_messages WHERE session_id = ? AND role IN ('user', 'bot', 'staff') ORDER BY id DESC LIMIT 8").bind(s.id).all();
  const who = m => (m.role === 'user' ? '👤' : m.role === 'bot' ? '🤖' : '🧑‍💼 ' + esc(cut(m.author || 'людина', 30)) + ':');
  const lines = results.reverse().map(m => `${who(m)} ${esc(cut(m.text || '📎 файл', 300))}`);
  return [[`💬 <b>Розмова #${s.id}</b> · ${esc(CS_LABEL[s.state] || s.state)} · ${esc((s.lang || 'uk').toUpperCase())} · ${esc(where(s))}`,
    s.handoff_reason && s.state === 'waiting' ? `Причина: ${esc(HANDOFF[s.handoff_reason] || s.handoff_reason)}` : null, '',
    ...(lines.length ? lines : ['Повідомлень ще немає.']), '', REPLY_HINT].filter(v => v != null).join('\n'), chatKb(s.id, true)];
}
export async function chatAct(env, request, x, id, act, msg, chat, answer) {
  if (!x.can(act === 'v' ? 'chat.view' : 'chat.reply')) return answer('Немає права на чат', true);
  let s;
  try { s = await env.DB.prepare('SELECT * FROM chat_sessions WHERE id = ?').bind(id).first(); }
  catch (e) { if (noTable(e)) return answer('Чат оновлюється — спробуйте за кілька хвилин', true); throw e; }
  if (!s) return answer('Розмову не знайдено', true);
  if (act === 'v') { await say(env, chat, ...await chatView(env, s)); return answer(''); }
  if (await staffLimited(env, request, x, 'chat')) return answer(TOO_MANY, true);
  if (act === 'b' || act === 'x') {
    const state = act === 'b' ? 'bot' : 'closed';
    if (s.state === state) return answer(act === 'b' ? 'Уже відповідає бот' : 'Розмову вже закрито');
    await setChatState(env, request, x, s, state, 'telegram');
    return answer(act === 'b' ? '🤖 Розмову повернуто боту' : '✖️ Розмову закрито');
  }
  if (act === 'l') {
    const r = await leadFromChat(env, s, { by: x.name });
    if (!r.existing) await audit(env, request, x, 'chat.lead', 'chat', s.id, null, { order: r.number, via: 'telegram' });
    if (r.existing) return answer(`Уже є заявка ${r.number}`);
    await say(env, chat, `📝 Із розмови #${s.id} створено заявку <b>${esc(r.number)}</b>. Номер телефону клієнта додайте в картці, коли він його дасть.`,
      { inline_keyboard: [[{ text: `📋 ${r.number}`, callback_data: `l:${r.id}:v` }], [{ text: '📋 Відкрити CRM', url: CRM_URL }]] });
    return answer('📝 Заявку створено');
  }
  return answer('');
}

// ===== команди /chats /week /settings =====
export async function chatsList(env, x) {
  if (!x.can('chat.view')) return ['Чат на сайті — для власника й менеджера.'];
  let rows;
  try {
    rows = (await env.DB.prepare(`SELECT s.*,
        (SELECT m.text FROM chat_messages m WHERE m.session_id = s.id AND m.role = 'user' ORDER BY m.id DESC LIMIT 1) AS last_text
        FROM chat_sessions s WHERE s.msgs > 0 AND s.state IN ('waiting', 'staff') ORDER BY s.last_at DESC LIMIT 10`).all()).results;
  } catch (e) { if (noTable(e)) return ['Чат оновлюється — спробуйте за кілька хвилин.']; throw e; }
  const open = { inline_keyboard: [[{ text: '💬 Усі розмови', url: 'https://cas-develop.com/kabinet/admin#chat' }]] };
  if (!rows.length) return ['✅ Розмов, що чекають людину, немає. Нові й «потрібна людина» приходять сюди одразу.', open];
  const line = s => `• <b>#${s.id}</b> · ${esc(CS_LABEL[s.state])}${s.last_user_id > s.answered_upto ? ' · ❗ без відповіді' : ''} · ${esc(cut(where(s), 40))}${s.last_text ? ` · «${esc(cut(s.last_text, 80))}»` : ''}`;
  return [[`💬 <b>Чат на сайті: чекають людину й ведуть люди (${rows.length})</b>`, ...rows.map(line), '', 'Натисніть розмову — останні повідомлення; відповісти — reply на них.'].join('\n'),
    { inline_keyboard: [...rows.map(s => [{ text: `💬 #${s.id}${s.last_user_id > s.answered_upto ? ' ❗' : ''}`, callback_data: `c:${s.id}:v` }]), ...open.inline_keyboard] }];
}
export async function week(env, x, now) {
  const k = kyiv(now), to = addDays(k.date, 6), out = [`🗓 <b>Тиждень ${dm(k.date)}–${dm(to)}</b>`], kb = [];
  if (canSeeTasks(x) && x.staffId && await tasksReady(env)) {
    const rows = (await listTasks(env, x, { view: 'mine', limit: 200 }, now)).rows.filter(t => t.due_date && t.due_date <= to);
    out.push('', rows.length ? `<b>Мої задачі (${rows.length})</b>` : '✅ Задач на тиждень немає',
      ...rows.slice(0, 15).map(t => `• ${t.overdue ? '⚠️ ' : ''}${dm(t.due_date)}${t.due_time ? ' ' + t.due_time : ''} — ${esc(cut(t.title, 100))}`));
    kb.push(...rows.slice(0, 6).map(t => taskRow(t, false)));
  }
  if (canLeads(x)) {
    const a = [], w = orderScope(x, a);
    const rows = (await env.DB.prepare(`SELECT o.* FROM orders o WHERE ${w} AND o.kind = 'lead' AND o.next_contact IS NOT NULL AND o.next_contact <= ?
        AND o.status NOT IN ('${CLOSED.join("', '")}') ORDER BY o.next_contact, o.id LIMIT 30`).bind(...a, to).all()).results;
    out.push('', rows.length ? `<b>Контакти по заявках (${rows.length})</b>` : '✅ Запланованих контактів по заявках немає',
      ...rows.slice(0, 15).map(o => `• ${o.next_contact < k.date ? '⚠️ ' : ''}${dm(o.next_contact)} — <b>${esc(o.number)}</b> · ${esc(cut(o.service || 'заявка', 60))}`));
    kb.push(...rows.slice(0, 6).map(o => [{ text: `📋 ${o.number}`, callback_data: `l:${o.id}:v` }]));
  }
  if (out.length === 1) out.push('', 'Задачі й заявки вам не призначаються.');
  kb.push([{ text: '📋 Відкрити', url: x.can('panel.admin') ? CRM_URL : 'https://cas-develop.com/kabinet/team' }]);
  return [out.join('\n'), { inline_keyboard: kb }];
}
export async function settingsCmd(env, x, tgId) {
  const cur = await myPrefs(env, x, tgId);
  if (!cur.ready) return ['Налаштування оновлюються — спробуйте за кілька хвилин.'];
  return settingsView(cur.p, x);
}

// ===== повідомлення працівника в особистому чаті: reply, файли, пошук =====
// На що відповіли: одна розмова чату, одна задача або одна заявка в кнопках повідомлення; «✍️ Причина відмови для LD-…» — за текстом.
export function targetOf(m) {
  const kb = ((m && m.reply_markup && m.reply_markup.inline_keyboard) || []).flat().filter(Boolean);
  const leads = new Set(), tasks = new Set(), chats = new Set();
  for (const b of kb) {
    const d = String(b.callback_data || ''), u = String(b.url || '');
    let r;
    if ((r = /^(?:take|l):(\d{1,12})(?::|$)/.exec(d))) leads.add(+r[1]);
    else if ((r = /^k:(p?\d{1,12}):/.exec(d))) tasks.add(r[1]);
    else if ((r = /^c:(\d{1,12}):/.exec(d))) chats.add(+r[1]);
    if ((r = /[?&]cs=(\d{1,12})(?:[&#]|$)/.exec(u))) chats.add(+r[1]);
  }
  const t = String((m && (m.text || m.caption)) || '');
  const lost = /^✍️ Причина відмови для ([A-ZА-ЯІЇЄҐ]{1,4}-\d{4}-\d{1,6})/.exec(t);
  if (lost) return { lost: lost[1] };
  if (chats.size === 1) return { chat: [...chats][0] };
  if (chats.size > 1) return null;
  if (tasks.size === 1) return { task: [...tasks][0] };
  if (leads.size === 1 && !tasks.size) return { lead: [...leads][0] };
  return null;
}
// файл повідомлення Telegram: {fileId, name, mime, size} або null. Фото — найбільший розмір, що вміщується в ліміт файлу
function fileOf(env, msg) {
  const mid = msg.message_id || 0;
  if (Array.isArray(msg.photo) && msg.photo.length) {
    const max = limits(env).file, sizes = msg.photo.filter(p => p && p.file_id).sort((a, b) => (a.file_size || 0) - (b.file_size || 0));
    const p = [...sizes].reverse().find(v => (v.file_size || 0) <= max) || sizes[0];
    return p ? { fileId: p.file_id, name: `photo-${mid}.jpg`, mime: 'image/jpeg', size: p.file_size || 0 } : null;
  }
  for (const [k, def, mime] of [['document', 'file', null], ['video', `video-${mid}.mp4`, 'video/mp4'], ['voice', `voice-${mid}.ogg`, 'audio/ogg'], ['audio', `audio-${mid}.mp3`, 'audio/mpeg']]) {
    const f = msg[k];
    if (f && f.file_id) return { fileId: f.file_id, name: f.file_name || def, mime: f.mime_type || mime, size: f.file_size || 0 };
  }
  return null;
}
// байти файлу з Telegram (getFile → /file/bot<token>/<path>), не більше max; розмір перевіряємо до завантаження (з повідомлення й getFile)
export async function tgDownload(env, f, max) {
  if (f.size > max) throw new ChatError('Файл завеликий', 413, { too_big: true, max });
  const g = await tg(env, 'getFile', { file_id: f.fileId });
  if (!g || typeof g.file_path !== 'string' || !/^[\w./-]{1,200}$/.test(g.file_path) || g.file_path.includes('..')) throw new ChatError('Не вдалося отримати файл з Telegram — спробуйте ще раз', 502);
  if (g.file_size && g.file_size > max) throw new ChatError('Файл завеликий', 413, { too_big: true, max });
  const r = await fetch(`${env.TELEGRAM_API_BASE || 'https://api.telegram.org'}/file/bot${env.TELEGRAM_BOT_TOKEN}/${g.file_path}`);
  if (!r.ok) throw new ChatError('Не вдалося завантажити файл з Telegram — спробуйте ще раз', 502);
  return readCapped(r, max);
}

const DONE_RE = /^\s*(?:✅|виконано|готово|зроблено|done)(?=$|[\s,.:;!—–-])[\s,.:;!—–-]*/i;

// true — повідомлення оброблено (або це працівник і ми відповіли підказкою); false — не працівник / не наше
// relay — необовʼязкова функція вебхука: покласти апдейт у реле помічника (true — поклали, бот сайту мовчить)
export async function onStaffText(env, request, msg, relay = null) {
  const chat = msg.chat && msg.chat.id;
  const rt = msg.reply_to_message;
  const fromBot = !!(rt && rt.from && String(rt.from.id) === botId(env)); // відповідь саме на повідомлення цього бота
  const text = String(msg.text || msg.caption || '').trim();
  const file = fileOf(env, msg);
  if (!rt && !text && !file) return false;
  const x = await staffCtxTg(env, msg.from && msg.from.id);
  if (!x.role) return false; // клієнтам і чужим — тиша
  try {
    if (rt && fromBot) {
      const t = targetOf(rt);
      if (!t && relay && await relay()) return true; // reply на повідомлення помічника («План на день» тощо)
      if (!t) { await say(env, chat, 'Не зрозумів, до чого відповідь. Відповідайте (reply) на повідомлення однієї заявки, задачі або розмови чату.'); return true; }
      if (t.chat) return await chatReply(env, request, x, t.chat, msg, text, file, chat);
      if (file) { await say(env, chat, 'Файли до заявок і задач додаються в CRM. Сюди — текстом: нотатка або коментар.'); return true; }
      if (!text) return true;
      if (t.lost) return await lostReply(env, request, x, t.lost, text, chat);
      if (t.task) return await taskReply(env, request, x, t.task, text, chat);
      if (t.lead) return await leadReply(env, request, x, t.lead, text, chat);
    }
    if (file && relay && await relay()) return true; // голосове, фото, документ без адресата — помічнику
    if (file) { await say(env, chat, 'Щоб надіслати файл клієнту, відповідайте (reply) ним на сповіщення чату. Файли до заявок — у CRM.'); return true; }
    return await search(env, x, text, chat, relay, msg);
  } catch (e) {
    if (e instanceof Bad || e instanceof ChatError) { await say(env, chat, '⚠️ ' + esc(e.message)); return true; }
    if (noTable(e)) { await say(env, chat, 'Розділ оновлюється — спробуйте за кілька хвилин.'); return true; }
    throw e;
  }
}

async function leadReply(env, request, x, id, text, chat) {
  const o = await visible(env, x, id);
  if (!o) { await say(env, chat, 'Заявку не знайдено.'); return true; }
  if (!x.can(o.kind === 'lead' ? 'leads.edit' : 'orders.edit')) { await say(env, chat, 'Немає права змінювати цю заявку.'); return true; }
  if (await staffLimited(env, request, x, 'crm')) { await say(env, chat, TOO_MANY); return true; }
  const r = await patchOne(env, request, x, { id: o.id, note: '💬 ' + cut(text, 990) });
  if (r.status !== 200) { await say(env, chat, '⚠️ ' + esc(await errOf(r))); return true; }
  await say(env, chat, `📝 Нотатку додано до <b>${esc(o.number)}</b>`, { inline_keyboard: [[{ text: `📋 ${o.number}`, callback_data: `l:${o.id}:v` }]] });
  return true;
}

async function taskReply(env, request, x, ref, text, chat) {
  if (!canSeeTasks(x)) { await say(env, chat, 'Немає права на задачі.'); return true; }
  if (!await tasksReady(env)) { await say(env, chat, 'Задачі оновлюються — спробуйте за кілька хвилин.'); return true; }
  if (await staffLimited(env, request, x, 'tasks')) { await say(env, chat, TOO_MANY); return true; }
  const stage = ref[0] === 'p', id = Number(stage ? ref.slice(1) : ref), done = DONE_RE.test(text), rest = text.replace(DONE_RE, '').trim();
  if (stage) { // задача етапу обʼєкта: «виконано» — так; коментар — у кабінеті
    if (!done) { await say(env, chat, 'Коментар до задачі етапу — у кабінеті. «✅» або «Виконано» у відповіді — позначу виконаною.'); return true; }
    const r = await stageTaskDone(env, request, x, id, true);
    await say(env, chat, r.changed ? '✅ Виконано' : 'Уже виконано');
    return true;
  }
  const cur = await env.DB.prepare('SELECT * FROM tasks WHERE id = ?').bind(id).first();
  if (!cur || (!x.can('tasks.manage') && cur.assignee_staff_id !== x.staffId)) { await say(env, chat, 'Задачу не знайдено.'); return true; }
  if (done) {
    const r = await setDone(env, request, x, cur, true, rest ? cut(rest, 1000) : null);
    await say(env, chat, r.changed ? `✅ Виконано${rest ? ' з коментарем' : ''}: ${esc(cut(cur.title, 120))}` : 'Уже виконано',
      r.changed ? { inline_keyboard: [[{ text: '↩️ Скасувати', callback_data: `k:${taskRef({ src: 't', id })}:u` }]] } : null);
    return true;
  }
  if (cur.status !== 'open') { await say(env, chat, 'Задачу вже закрито — коментар не додано.'); return true; }
  const k = kyiv(new Date()), line = `${dm(k.date)} ${k.hm} ${cut(x.name, 40)}: ${cut(text, 600)}`;
  const note = (cur.note ? cur.note + '\n' : '') + line;
  if (note.length > 2000) { await say(env, chat, 'Коментарів забагато для задачі — допишіть у CRM.'); return true; }
  await updateTask(env, request, x, cur, { note });
  await say(env, chat, `💬 Коментар додано до задачі «${esc(cut(cur.title, 120))}». Закрити з коментарем — відповідь «✅ …».`, { inline_keyboard: [taskRow({ src: 't', id }, true)] });
  return true;
}

async function lostReply(env, request, x, number, text, chat) {
  const a = [], w = orderScope(x, a);
  const o = await env.DB.prepare(`SELECT o.* FROM orders o WHERE o.number = ? AND ${w}`).bind(number, ...a).first();
  if (!o) { await say(env, chat, 'Заявку не знайдено.'); return true; }
  if (!x.can('leads.edit') || o.kind !== 'lead') { await say(env, chat, 'Немає права змінювати цю заявку.'); return true; }
  if (o.status === LOST_STATUS) { await say(env, chat, `${esc(o.number)} уже «Скасовано».`); return true; }
  if (await staffLimited(env, request, x, 'crm')) { await say(env, chat, TOO_MANY); return true; }
  const r = await patchOne(env, request, x, { id: o.id, status: LOST_STATUS, lost_reason: 'other', lost_note: cut(text, 300), note: 'Закрито в Telegram' });
  if (r.status !== 200) { await say(env, chat, '⚠️ ' + esc(await errOf(r))); return true; }
  const line = `✖️ Відхилено: ${LOST_REASONS.other} — ${cut(text, 300)} · ${cut(x.name, 40)}`;
  await syncAlerts(env, o.id, line, null);
  await say(env, chat, `✖️ <b>${esc(o.number)}</b> — «Скасовано»: ${esc(cut(text, 300))}`, undoKb(o.id, o.status));
  return true;
}

async function chatReply(env, request, x, sid, msg, text, file, chat) {
  if (!x.can('chat.reply')) { await say(env, chat, 'Немає права відповідати в чаті.'); return true; }
  const s = await env.DB.prepare('SELECT * FROM chat_sessions WHERE id = ?').bind(sid).first();
  if (!s) { await say(env, chat, 'Розмову не знайдено.'); return true; }
  if (!text && !file) return true;
  if (await staffLimited(env, request, x, 'chat')) { await say(env, chat, TOO_MANY); return true; }
  const ids = [];
  if (file) ids.push((await staffFile(env, s, file.name, file.mime, file.size, max => tgDownload(env, file, max))).id);
  const r = await staffReply(env, request, x, s, text, ids, 'telegram');
  let follow = false;
  try { // нове від клієнта — сюди (не частіше ніж раз на 20 с); старе вже видно — з поточного повідомлення
    await env.DB.prepare('UPDATE chat_sessions SET tg_follow = ?, tg_follow_upto = last_user_id, tg_follow_at = NULL WHERE id = ?').bind(String(chat), s.id).run();
    follow = true;
  } catch (e) { if (!noTable(e)) throw e; } // до 0025 — без пересилання
  await say(env, chat, [`✅ Надіслано клієнту в чат #${s.id}${r.files ? ' · 📎 файл' : ''}.`, 'Бот у цій розмові мовчить, доки не повернете її боту.',
    follow ? 'Нове від клієнта прийде сюди.' : null].filter(Boolean).join('\n'), chatKb(s.id, true));
  return true;
}

// пошук заявки: номер (LD-2611-0001 або цифри), імʼя, частина телефону (лише з правом бачити контакти). Без доступу до заявок — підказка
const HINT = 'Напишіть номер заявки (LD-2611-0001), імʼя клієнта або частину телефону — знайду. Відповісти на сповіщення — reply на нього. Усі команди — /help';
async function search(env, x, text, chat, relay = null, msg = null) {
  const q = text.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  const miss = async () => !!(relay && await relay()); // заявки за текстом немає — це не пошук, а звернення до помічника
  if (!canLeads(x) || q.length < 2 || q.length > 60 || q.startsWith('/')) { if (!await miss()) await say(env, chat, HINT, MENU); return true; }
  const a = [], w = orderScope(x, a), cond = [], args = [];
  const like = v => '%' + v.replace(/[%_\\]/g, '') + '%';
  const up = q.toUpperCase().replace(/\s+/g, '');
  if (/^[A-ZА-Я]{0,4}-?\d{2,6}(-\d{1,6})?$/.test(up)) { cond.push('o.number LIKE ?'); args.push(like(up)); }
  const digits = q.replace(/\D/g, '');
  if (digits.length >= 4 && x.can('clients.contacts') && /^[\d\s()+-]+$/.test(q)) { cond.push("REPLACE(o.phone, '+', '') LIKE ?"); args.push(like(digits)); }
  if (/\p{L}{2,}/u.test(q)) { cond.push('o.name LIKE ?'); args.push(like(q)); }
  if (!cond.length) { if (!await miss()) await say(env, chat, HINT, MENU); return true; }
  const rows = (await env.DB.prepare(`SELECT o.* FROM orders o WHERE ${w} AND (${cond.join(' OR ')}) ORDER BY o.id DESC LIMIT 8`).bind(...a, ...args).all()).results;
  if (!rows.length) {
    if (await miss()) return true;
    // помічника немає: принаймні одна дія з цього тексту — задача собі (власник і менеджер); бот відповідає reply, щоб кнопка знала текст
    const kb = x.can('tasks.manage') && msg && msg.message_id ? { inline_keyboard: [[{ text: '➕ Зробити задачею', callback_data: 'n:t' }]] } : MENU;
    await say(env, chat, `Нічого не знайшов за «${esc(cut(q, 60))}».\n\n${HINT}`, kb, kb === MENU ? {} : { reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true } });
    return true;
  }
  if (rows.length === 1) { await say(env, chat, cardText(rows[0], x), cardKb(rows[0], x)); return true; }
  const st = o => (o.status === 'new' && !o.taken_at ? '🆕' : CLOSED.includes(o.status) ? '✔︎' : '•');
  await say(env, chat, [`🔎 <b>Знайдено: ${rows.length}${rows.length === 8 ? '+' : ''}</b>`,
    ...rows.map(o => `${st(o)} <b>${esc(o.number)}</b> · ${esc(cut(o.name || 'Без імені', 40))} · ${esc(cut(o.service || (o.kind === 'order' ? 'Оздоба' : 'заявка'), 50))}`)].join('\n'),
    { inline_keyboard: rows.map(o => [{ text: `📋 ${o.number} · ${cut(o.name || '', 20)}`.trim(), callback_data: `l:${o.id}:v` }]) });
  return true;
}
