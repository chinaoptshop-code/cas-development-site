// Ролі й права працівників студії (migrations/0010_staff_roles.sql). Таблиця прав — тут, опис для власника —
// tools/admin/README.md, «Персонал і ролі». Сервер перевіряє права на КОЖНОМУ запиті (не лише ховає кнопки):
//   • row-level — працівник бачить лише призначені йому заявки/обʼєкти (assignee_staff_id, project_staff);
//   • field-level — без finance.view суми й платежі вирізаються з відповіді, без clients.contacts — телефони й пошта.
// Деактивація працівника діє миттєво: staff.active перевіряється при кожному запиті (staffCtx), а сесії ще й
// анулюються (clients.session_version += 1, functions/_lib.js).
import { bad, currentClient, delReady, isAdmin, isOwner, sha256, hexOf, clientIp, tgOf, verifiedEmail, verifiedPhone } from './_lib.js';

export const PERMS = {
  'panel.admin': 'Панель CRM і сайту (/kabinet/admin)',
  'dashboard.studio': 'Майстер-дашборд «вся студія»',
  'leads.view_all': 'Усі заявки',
  'leads.view_assigned': 'Призначені йому заявки',
  'leads.edit': 'Змінювати статус, нотатки, наступний контакт заявки',
  'leads.assign': 'Призначати відповідального',
  'leads.delete': 'Видаляти заявки (тестові, підрядники, дублі) і відновлювати з кошика',
  'orders.view': 'Замовлення Оздоби',
  'orders.edit': 'Змінювати замовлення Оздоби',
  'clients.view': 'База клієнтів і картка клієнта',
  'clients.contacts': 'Телефон, пошта й адреса клієнта (своїх обʼєктів)',
  'finance.view': 'Суми, платежі, борги',
  'finance.edit': 'Змінювати суми й платежі',
  'projects.view_all': 'Усі обʼєкти',
  'projects.view_assigned': 'Свої обʼєкти',
  'projects.edit': 'Створювати й редагувати обʼєкти, призначати виконавців',
  'projects.edit_stage': 'Відмічати етап виконаним',
  'reports.upload': 'Фотозвіти',
  'issues.report': '«Проблема на обʼєкті»',
  'partners.manage': 'Коди партнерів',
  'partners.base': 'Довідник «Контакти» (клієнти, підрядники, партнери, бригади, майстри; бот пошуку)',
  'contacts.linked': 'Контакти своїх обʼєктів (лише перегляд)',
  'tasks.manage': 'Задачі: створювати, призначати, бачити всі',
  'tasks.own': 'Свої задачі: бачити й відмічати виконаними',
  'chat.view': 'Чат на сайті: розмови й файли відвідувачів',
  'chat.reply': 'Чат на сайті: відповідати, повертати боту, створювати заявку',
  'cms.edit': 'Редагування сайту',
  'staff.view': 'Список працівників (для призначення)',
  'staff.manage': 'Додавати й деактивувати працівників, ролі',
  'export': 'Експорт CSV',
  'audit.view': 'Журнал аудиту',
};
const ALL = Object.keys(PERMS);
const FIELD = ['projects.view_assigned', 'projects.edit_stage', 'clients.contacts', 'reports.upload', 'issues.report', 'contacts.linked', 'tasks.own'];

// home — куди веде вхід. Власник має все; staff.manage, audit.view і dashboard.studio — лише власник.
export const ROLES = {
  owner: { label: 'Власник', home: '/kabinet/admin', perms: ALL },
  // CRM ведуть двоє — власник і менеджер (Михайло 18.11.2026): менеджер після входу одразу в панелі CRM
  manager: { label: 'Менеджер', home: '/kabinet/admin', perms: ['panel.admin', 'leads.view_all', 'leads.edit', 'leads.assign', 'leads.delete', 'orders.view', 'orders.edit',
    'clients.view', 'clients.contacts', 'finance.view', 'finance.edit', 'projects.view_all', 'projects.edit', 'projects.edit_stage',
    'reports.upload', 'issues.report', 'partners.manage', 'partners.base', 'tasks.manage', 'tasks.own', 'chat.view', 'chat.reply', 'cms.edit', 'staff.view', 'export'] },
  designer: { label: 'Дизайнер', home: '/kabinet/team', perms: ['leads.view_assigned', 'leads.edit', ...FIELD] },
  foreman: { label: 'Прораб', home: '/kabinet/team', perms: FIELD },
  furniture: { label: 'Мебляр', home: '/kabinet/team', perms: FIELD },
  surveyor: { label: 'Геодезист', home: '/kabinet/team', perms: FIELD },
  scan3d: { label: '3D-замір', home: '/kabinet/team', perms: FIELD },
  drone: { label: 'Зйомка з дрона', home: '/kabinet/team', perms: FIELD },
  accountant: { label: 'Бухгалтер', home: '/kabinet/team', perms: ['finance.view', 'finance.edit', 'projects.view_all', 'orders.view', 'clients.view', 'tasks.own', 'export'] },
};
export const ASSIGNABLE = Object.keys(ROLES).filter(r => r !== 'owner');
export const OWNER_ONLY = ['staff.manage', 'audit.view', 'dashboard.studio'];
for (const [k, r] of Object.entries(ROLES)) if (k !== 'owner' && r.perms.some(p => OWNER_ONLY.includes(p))) throw new Error('owner-only perm in ' + k);

export const noTable = e => /no such table|no such column/i.test(String(e && e.message || e));

const CACHE = new WeakMap();
const ctxOf = (client, staff, role, extra = {}) => {
  const perms = new Set(role ? ROLES[role].perms : []);
  return {
    client, staff, role, perms, owner: role === 'owner', staffId: staff ? staff.id : null,
    name: (staff && staff.name) || (client && (client.name || client.email || (client.username && '@' + client.username))) || (client ? `#${client.id}` : ''),
    can: p => perms.has(p),
    home: role ? ROLES[role].home : '/kabinet',
    ...extra,
  };
};

// Рядок staff для акаунта входу c:
//   1) рядок, привʼязаний саме до цього акаунта (staff.client_id = c.id);
//   2) запрошення (client_id IS NULL) з тим самим Telegram id / поштою Google / номером → привʼязуємо до цього акаунта (перший вхід);
//   3) кілька акаунтів однієї людини (29.11.2026, tools/admin/README.md, розділ 12б): АКТИВНИЙ рядок уже привʼязаний до іншого акаунта,
//      а цей акаунт має підтверджений контакт, вписаний у рядок (tg_id / email / phone), — це той самий працівник. Розвʼязуємо на льоту,
//      без перепривʼязки: права, row-level (assignee_staff_id, project_staff), деактивація й роль — від того самого staff.id; прибрали контакт
//      із рядка — доступ цього акаунта зникає з наступного запиту. Сесії всіх акаунтів анулює staff.js (staffAccounts).
// Лише підтверджені контакти (functions/_lib.js verifiedEmail / verifiedPhone; Telegram id — з входу через Telegram або від бота): телефон
// чи пошта, вписані в профіль або взяті із заявки, доступу не дають. Вимкнений рядок другого акаунта не «впізнає» — той лишається клієнтом.
async function findStaff(env, c) {
  const row = await env.DB.prepare('SELECT * FROM staff WHERE client_id = ?').bind(c.id).first();
  if (row) return row;
  const tg = tgOf(c), email = verifiedEmail(c), phone = verifiedPhone(c);
  if (!tg && !email && !phone) return null;
  const inv = await env.DB.prepare(`SELECT * FROM staff WHERE (client_id IS NULL OR active = 1) AND ((tg_id IS NOT NULL AND tg_id = ?1) OR (email IS NOT NULL AND email = ?2)
      OR (phone IS NOT NULL AND phone = ?3)) ORDER BY CASE WHEN client_id IS NULL THEN 1 ELSE 0 END, id LIMIT 1`).bind(tg, email, phone).first();
  if (!inv) return null;
  if (inv.client_id) return { ...inv, via_account: c.id }; // другий акаунт того самого працівника — без перепривʼязки
  const u = await env.DB.prepare("UPDATE staff SET client_id = ?, updated_at = datetime('now') WHERE id = ? AND client_id IS NULL").bind(c.id, inv.id).run();
  return u.meta.changes ? { ...inv, client_id: c.id } : env.DB.prepare('SELECT * FROM staff WHERE client_id = ?').bind(c.id).first();
}

// Усі акаунти входу працівника s: привʼязаний (client_id) і ті, чий підтверджений контакт збігається з tg_id / email / phone рядка
// (крім акаунтів, привʼязаних до ІНШОГО рядка staff — вони належать тому працівнику). how — спосіб входу: telegram | google | phone.
// Для «Персоналу» (хто й коли входив) і для анулювання сесій усіх акаунтів (деактивація, роль, контакти, «Вийти скрізь»).
export async function staffAccounts(env, s) {
  if (!s) return [];
  const tg = s.tg_id ? String(s.tg_id) : null, email = s.email ? String(s.email).toLowerCase() : null, phone = s.phone || null;
  const base = `SELECT id, provider, provider_id, name, username, email, last_login FROM clients WHERE (id = ?1
      OR (?2 IS NOT NULL AND ((provider = 'telegram' AND provider_id = ?2) OR tg_id = ?2))
      OR (?3 IS NOT NULL AND provider = 'google' AND lower(email) = ?3)
      OR (?4 IS NOT NULL AND ((provider = 'phone' AND provider_id = ?4)PV)))
      AND id NOT IN (SELECT client_id FROM staff WHERE client_id IS NOT NULL AND id <> ?5) ORDER BY CASE WHEN id = ?1 THEN 0 ELSE 1 END, last_login DESC, id LIMIT 20`;
  const args = [s.client_id || 0, tg, email, phone, s.id];
  let rows;
  try { rows = (await env.DB.prepare(base.replace('PV', ' OR phone_verified = ?4')).bind(...args).all()).results; }
  catch (e) { if (!noTable(e)) throw e; rows = (await env.DB.prepare(base.replace('PV', '')).bind(...args).all()).results; } // до 0017 — без phone_verified
  return rows.map(c => ({ id: c.id, how: c.provider === 'google' ? 'google' : c.provider === 'phone' ? 'phone' : 'telegram', primary: c.id === s.client_id,
    name: c.name || (c.username ? '@' + c.username : null) || (c.provider === 'google' ? c.email : null) || `#${c.id}`, last_login: c.last_login || null }));
}

// Хто робить запит: {client, staff, role, perms, can(p), owner, home}. role = null — клієнт (або гість, client = null).
// deactivated: true — працівника вимкнено (доступ до команди закрито, як у звичайного клієнта).
export async function staffCtx(request, env) {
  if (CACHE.has(request)) return CACHE.get(request);
  const p = (async () => { const x = await ctxForClient(env, await currentClient(request, env)); x.del = await delReady(env); return x; })();
  CACHE.set(request, p);
  return p;
}

// Контекст для акаунта c (з cookie сесії або знайденого за Telegram id — staffCtxTg)
async function ctxForClient(env, c) {
    if (!c) return ctxOf(null, null, null);
    const owner = isOwner(env, c);
    try {
      let row = await findStaff(env, c);
      if (owner) {
        if (!row) {
          const r = await env.DB.prepare("INSERT INTO staff (client_id, name, role, tg_id, email, note) VALUES (?, ?, 'owner', ?, ?, 'Власник (OWNER_TG_ID / OWNER_EMAIL)')")
            .bind(c.id, c.name || 'Власник', tgOf(c), verifiedEmail(c)).run();
          row = await env.DB.prepare('SELECT * FROM staff WHERE id = ?').bind(r.meta.last_row_id).first();
        } else if (row.role !== 'owner' || !row.active) {
          await env.DB.prepare("UPDATE staff SET role = 'owner', active = 1, deactivated_at = NULL, updated_at = datetime('now') WHERE id = ?").bind(row.id).run();
          row = { ...row, role: 'owner', active: 1 };
        }
        return ctxOf(c, row, 'owner');
      }
      if (row) {
        if (!row.active) return ctxOf(c, null, null, { deactivated: true });
        // роль owner може бути лише в того, кого задано змінною — інакше понижуємо до менеджера (захист від підміни в БД)
        return ctxOf(c, row, ROLES[row.role] && row.role !== 'owner' ? row.role : 'manager');
      }
      if (isAdmin(env, c)) { // перехід: старі адміни (ADMIN_TG_IDS / ADMIN_EMAILS / clients.role) → manager
        await env.DB.prepare("INSERT OR IGNORE INTO staff (client_id, name, role, tg_id, email, note) VALUES (?, ?, 'manager', ?, ?, 'Автоматично: був адміном (ADMIN_TG_IDS / ADMIN_EMAILS)')")
          .bind(c.id, c.name || c.email || `Менеджер #${c.id}`, tgOf(c), verifiedEmail(c)).run();
        const r2 = await env.DB.prepare('SELECT * FROM staff WHERE client_id = ?').bind(c.id).first();
        if (r2 && !r2.active) return ctxOf(c, null, null, { deactivated: true });
        return ctxOf(c, r2, r2 && ROLES[r2.role] && r2.role !== 'owner' ? r2.role : 'manager');
      }
      return ctxOf(c, null, null);
    } catch (e) {
      if (!noTable(e)) throw e;
      // міграція 0010 ще не застосована: як раніше — адміни бачать усе (owner/manager без рядка staff)
      return ctxOf(c, null, owner ? 'owner' : isAdmin(env, c) ? 'manager' : null, { legacy: true });
    }
}

// Хто натиснув кнопку / написав боту сайту (functions/api/tg/webhook.js, functions/_bot.js). Telegram id тут підтверджений: вебхук
// приймає лише запити з секретом (X-Telegram-Bot-Api-Secret-Token), а from.id ставить сам Telegram. Шукаємо так само, як при вході на сайт:
//   1) акаунт входу (Telegram або вхід за номером через бота — clients.tg_id), до якого привʼязано працівника;
//   2) працівник із цим Telegram id у запрошенні (staff.tg_id) — його акаунт або, якщо він ще не входив на сайт, саме запрошення;
//   3) будь-який акаунт із цим Telegram (власник / старі адміни з ADMIN_TG_IDS стають працівниками, як у staffCtx);
//   4) акаунта ще немає — лише власник / адмін зі змінних (без рядка staff — staffId null).
// Вимкнений працівник → {deactivated: true}, ролі немає. Повертає той самий ctx, що й staffCtx: права перевіряються тими самими x.can().
export async function staffCtxTg(env, tgId) {
  const x = await staffCtxTg0(env, tgId);
  x.del = await delReady(env); // видалені заявки (0024) бот не бачить
  return x;
}
async function staffCtxTg0(env, tgId) {
  const id = String(tgId == null ? '' : tgId);
  if (!/^\d{1,20}$/.test(id) || !env.DB) return ctxOf(null, null, null);
  const byClient = sql => env.DB.prepare(sql).bind(id).first();
  try {
    const c = await byClient(`SELECT c.* FROM clients c JOIN staff s ON s.client_id = c.id WHERE (c.provider = 'telegram' AND c.provider_id = ?1) OR c.tg_id = ?1
        ORDER BY s.active DESC, s.id LIMIT 1`);
    if (c) return ctxForClient(env, c);
    const s = await byClient('SELECT * FROM staff WHERE tg_id = ?1 ORDER BY active DESC, id LIMIT 1');
    if (s && s.client_id) {
      const c2 = await env.DB.prepare('SELECT * FROM clients WHERE id = ?').bind(s.client_id).first();
      if (c2) return ctxForClient(env, c2);
    }
    const c3 = await byClient("SELECT * FROM clients WHERE (provider = 'telegram' AND provider_id = ?1) OR tg_id = ?1 ORDER BY CASE WHEN provider = 'telegram' THEN 0 ELSE 1 END, id LIMIT 1");
    if (c3) return ctxForClient(env, c3);
    const pseudo = { id: null, provider: 'telegram', provider_id: id, name: s ? s.name : null };
    if (isOwner(env, pseudo)) return ctxOf(pseudo, s && s.role === 'owner' ? s : null, 'owner');
    if (s) return s.active ? ctxOf(pseudo, s, ROLES[s.role] && s.role !== 'owner' ? s.role : 'manager') : ctxOf(pseudo, null, null, { deactivated: true });
    return ctxOf(pseudo, null, isAdmin(env, pseudo) ? 'manager' : null);
  } catch (e) {
    if (!noTable(e)) throw e;
    const pseudo = { id: null, provider: 'telegram', provider_id: id };
    return ctxOf(pseudo, null, isOwner(env, pseudo) ? 'owner' : isAdmin(env, pseudo) ? 'manager' : null, { legacy: true });
  }
}

// Перевірка права: повертає ctx або {error: Response}. perm — рядок або масив (досить одного).
export async function need(request, env, perm) {
  const x = await staffCtx(request, env);
  if (!x.client) return { error: bad('Потрібно увійти', 401) };
  if (!x.role) return { error: bad(x.deactivated ? 'Доступ працівника вимкнено' : 'Немає доступу', 403) };
  const list = perm == null ? [] : Array.isArray(perm) ? perm : [perm];
  if (list.length && !list.some(p => x.can(p))) return { error: bad('Немає права: ' + list.map(p => PERMS[p] || p).join(' або '), 403) };
  return { x };
}

// ===== Row-level: обʼєкти й заявки працівника =====
// SQL-умова видимості проєкту p (аліас) для ctx; args дописуються.
export function projectScope(x, args, alias = 'p') {
  if (x.can('projects.view_all')) return '1=1';
  if (!x.can('projects.view_assigned') || !x.staffId) return '0=1';
  args.push(x.staffId, x.staffId);
  return `(${alias}.assignee_staff_id = ? OR EXISTS (SELECT 1 FROM project_staff ps WHERE ps.project_id = ${alias}.id AND ps.staff_id = ?))`;
}
export async function canSeeProject(env, x, projectId) {
  const args = [];
  const w = projectScope(x, args);
  try {
    return !!await env.DB.prepare(`SELECT 1 FROM projects p WHERE p.id = ? AND ${w}`).bind(Number(projectId) || 0, ...args).first();
  } catch (e) { if (noTable(e)) return x.can('projects.view_all'); throw e; }
}
// Заявки (kind=lead) і замовлення Оздоби (kind=order) у CRM
// Видалені заявки (deleted_at, migrations/0024) — поза всіма вибірками; opt.trash — лише видалені («Кошик», відновлення).
export function orderScope(x, args, alias = 'o', opt = {}) {
  const w = orderScope0(x, args, alias);
  if (!x.del) return opt.trash ? '0=1' : w;
  return `(${w} AND ${alias}.deleted_at IS ${opt.trash ? 'NOT ' : ''}NULL)`;
}
function orderScope0(x, args, alias) {
  const parts = [];
  if (x.can('leads.view_all')) parts.push(`${alias}.kind = 'lead'`);
  else if (x.can('leads.view_assigned') && x.staffId) { parts.push(`(${alias}.kind = 'lead' AND ${alias}.assignee_staff_id = ?)`); args.push(x.staffId); }
  if (x.can('orders.view')) parts.push(`${alias}.kind = 'order'`);
  return parts.length ? '(' + parts.join(' OR ') + ')' : '0=1';
}

// ===== Field-level =====
const MONEY_O = ['amount', 'total', 'discount', 'discount_pct', 'payment', 'paid', 'promo', 'currency'];
// delivery — адреса доставки замовлення, client_city / client_email — адреса й пошта з профілю клієнта (JOIN clients)
const CONTACT_O = ['phone', 'email', 'username', 'company', 'contact_tg', 'delivery', 'client_city', 'client_email'];
export function shapeOrder(o, x) {
  const r = { ...o };
  if (!x.can('finance.view')) {
    for (const k of MONEY_O) delete r[k];
    if (Array.isArray(r.items)) r.items = r.items.map(({ price, ...i }) => i);
  }
  if (!x.can('clients.contacts')) for (const k of CONTACT_O) delete r[k];
  return r;
}
export function shapeProject(p, x) {
  const r = { ...p };
  if (!x.can('finance.view')) { delete r.contract_amount; delete r.contract_currency; delete r.payments; }
  if (!x.can('clients.contacts')) { delete r.client_phone; delete r.client_email; delete r.address; delete r.camera_url; delete r.camera_note; }
  return r;
}

// ===== Аудит =====
const clip = v => { if (v == null) return null; const s = typeof v === 'string' ? v : JSON.stringify(v); return s.length > 8000 ? s.slice(0, 7990) + '…' : s; };
export async function audit(env, request, x, action, entity, entityId, before, after) {
  try {
    const ip = clientIp(request);
    await env.DB.prepare('INSERT INTO audit_log (client_id, staff_id, actor, role, action, entity, entity_id, before, after, ip_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(x && x.client ? x.client.id : null, x ? x.staffId : null, x ? x.name : null, x ? x.role : null, action, entity || null,
        entityId == null ? null : String(entityId), clip(before), clip(after), ip ? hexOf(await sha256('audit|' + ip)).slice(0, 16) : null).run();
  } catch (e) { if (!noTable(e)) console.log('audit', e && e.message); }
}
// лише змінені поля: {before, after}
export function diff(a, b, keys) {
  const before = {}, after = {};
  for (const k of keys) if (String(a[k] ?? '') !== String(b[k] ?? '')) { before[k] = a[k] ?? null; after[k] = b[k] ?? null; }
  return Object.keys(after).length ? { before, after } : null;
}

// ===== Працівники =====
export const staffLabel = r => (ROLES[r] ? ROLES[r].label : r);
export async function staffById(env, id) {
  if (!id) return null;
  try { return await env.DB.prepare('SELECT * FROM staff WHERE id = ?').bind(Number(id)).first(); } catch (e) { if (noTable(e)) return null; throw e; }
}
// Telegram id працівника для сповіщень: запрошення (tg_id) або акаунт, яким він входить
export async function staffTg(env, s) {
  if (!s || !s.active) return null;
  if (s.tg_id && /^\d{1,20}$/.test(s.tg_id)) return s.tg_id;
  if (!s.client_id) return null;
  const c = await env.DB.prepare('SELECT * FROM clients WHERE id = ?').bind(s.client_id).first();
  return tgOf(c);
}
