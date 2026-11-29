// Персонал студії (migrations/0010, functions/_roles.js).
// GET            — staff.view: активні працівники для призначення (id, імʼя, роль);
//                  staff.manage (лише власник): усі з контактами-запрошеннями, статусом входу, навантаженням; + roles і perms.
// POST {name, role, tg?, email?, phone?, note?}            — додати працівника (staff.manage). Вхід — тим акаунтом, що збігся
//                  з tg / email / phone: перший вхід привʼязує його автоматично (functions/_roles.js findStaff). Збіг — лише за
//                  підтвердженим контактом: Telegram id, пошта входу через Google, номер, підтверджений ботом.
// PATCH {id, name?, role?, active?, note?, tg?, email?, phone?, logout?: true} — змінити / деактивувати / «вийти на всіх пристроях».
// Заборонено: призначати роль owner, змінювати власника, змінювати самого себе (ескалація) — 403. Усе — в audit_log.
// Зміна tg/email/phone: хоча б один контакт (422), не чужий (409); привʼязаний акаунт відвʼязується, його сесії анулюються.
// Кілька акаунтів однієї людини (29.11.2026, README розділ 12б): GET віддає власнику accounts — якими акаунтами людина входила (спосіб,
// імʼя, коли востаннє); деактивація, зміна ролі, контактів і «Вийти скрізь» анулюють сесії ВСІХ цих акаунтів (staffAccounts).
const bumpAll = async (env, list) => { for (const a of list) await bumpSession(env, a.id); };
// «Акаунти, що входили на сайт» (29.11.2026, README розділ 12б): власник знаходить акаунт людини (імʼя, @username, пошта входу Google,
// підтверджений номер) і дає доступ одним дотиком — у рядок працівника записується ПІДТВЕРДЖЕНИЙ контакт саме цього акаунта (Telegram id /
// пошта Google / номер, підтверджений ботом), далі — звичайний findStaff. Телефон і пошта, вписані в профіль руками, — не спосіб входу.
const HOW = c => (c.provider === 'google' ? 'google' : c.provider === 'phone' ? 'phone' : 'telegram');
const loginOf = c => (c.provider === 'google' ? (c.email ? String(c.email).toLowerCase() : null) : c.provider === 'phone' ? c.provider_id : c.username ? '@' + c.username : null);
// підтверджений контакт акаунта → поле рядка staff
const contactOf = c => (c.provider === 'telegram' ? { tg_id: String(c.provider_id) } : c.provider === 'google' && c.email ? { email: String(c.email).toLowerCase() }
  : c.provider === 'phone' ? { phone: normalizePhone(c.provider_id) } : null);
const pubAcc = c => ({ id: c.id, how: HOW(c), name: c.name || (c.username ? '@' + c.username : null) || `#${c.id}`, login: loginOf(c), last_login: c.last_login || null, staff_name: c.staff_name || null });
async function searchAccounts(env, q, offset) {
  const like = '%' + String(q || '').trim().slice(0, 60).replace(/[\\%_]/g, ch => '\\' + ch) + '%';
  const base = `SELECT c.id, c.provider, c.provider_id, c.name, c.username, c.email, c.last_login, s.name AS staff_name FROM clients c LEFT JOIN staff s ON s.client_id = c.id
      WHERE c.provider IN ('telegram', 'google', 'phone') AND (?1 = '%%' OR c.name LIKE ?1 ESCAPE '\\' OR c.username LIKE ?1 ESCAPE '\\'
        OR (c.provider = 'google' AND lower(c.email) LIKE lower(?1) ESCAPE '\\') OR (c.provider = 'phone' AND c.provider_id LIKE ?1 ESCAPE '\\')PV)
      ORDER BY c.last_login IS NULL, c.last_login DESC, c.id DESC LIMIT 21 OFFSET ?2`;
  let rows;
  try { rows = (await env.DB.prepare(base.replace('PV', " OR c.phone_verified LIKE ?1 ESCAPE '\\'")).bind(like, offset).all()).results; }
  catch (e) { if (!noTable(e)) throw e; rows = (await env.DB.prepare(base.replace('PV', '')).bind(like, offset).all()).results; }
  return { accounts: rows.slice(0, 20).map(pubAcc), more: rows.length > 20 };
}
// Підказка «схоже, ця людина входила іншим способом»: у рядку є телефон / пошта, жоден акаунт за ними не входив, але є акаунт, у профілі
// якого ВРУЧНУ вписано той самий номер чи пошту. Нічого не привʼязуємо — лише показуємо власнику (рішення за ним).
async function hintOf(env, s) {
  const conds = [], args = [];
  const d9 = s.phone ? String(s.phone).replace(/\D/g, '').slice(-9) : '';
  if (d9.length === 9) { conds.push("replace(replace(replace(replace(c.phone, ' ', ''), '-', ''), '(', ''), ')', '') LIKE ?"); args.push('%' + d9); }
  if (s.email) { conds.push('lower(c.email) = ?'); args.push(String(s.email).toLowerCase()); }
  if (!conds.length) return null;
  const c = await env.DB.prepare(`SELECT c.* FROM clients c WHERE (${conds.join(' OR ')}) AND c.provider IN ('telegram', 'google', 'phone')
      AND NOT EXISTS (SELECT 1 FROM staff x WHERE x.client_id = c.id) ORDER BY c.last_login DESC LIMIT 1`).bind(...args).first();
  return c ? pubAcc(c) : null;
}
import { bad, bumpSession, clientByVerifiedPhone, isOwner, json, normalizePhone, readJSON, str } from '../../_lib.js';
import { ASSIGNABLE, PERMS, ROLES, audit, need, noTable, staffAccounts } from '../../_roles.js';
import { TOO_MANY, staffLimited } from '../../_rate.js';

const tgOk = v => (v == null || v === '' ? null : /^\d{1,20}$/.test(String(v).trim()) ? String(v).trim() : undefined);
const emailOk = v => (v == null || v === '' ? null : /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(String(v).trim()) ? String(v).trim().toLowerCase() : undefined);
const phoneOk = v => (v == null || v === '' ? null : normalizePhone(v) || undefined);
const has = (d, k) => Object.prototype.hasOwnProperty.call(d, k);
// Акаунт, який уже входив із цим контактом. Лише підтверджені контакти: Telegram id, пошта входу через Google, номер, підтверджений
// ботом (functions/_lib.js) — телефон чи пошта, які людина сама вписала в профіль або в заявку, до працівника не привʼязують.
async function accountOf(env, tg, email, phone) {
  if (tg) {
    const c = await env.DB.prepare("SELECT id FROM clients WHERE (provider = 'telegram' AND provider_id = ?1) OR tg_id = ?1 ORDER BY id LIMIT 1").bind(tg).first();
    if (c) return c;
  }
  if (email) {
    const c = await env.DB.prepare("SELECT id FROM clients WHERE provider = 'google' AND lower(email) = ? ORDER BY id LIMIT 1").bind(email).first();
    if (c) return c;
  }
  return phone ? clientByVerifiedPhone(env, phone) : null;
}
// Чи є вже працівник із таким контактом (запрошення або його акаунт входу); exceptId — рядок, який редагують.
async function staffDup(env, tg, email, phone, exceptId = 0) {
  const dup = await env.DB.prepare(`SELECT s.id, s.name FROM staff s LEFT JOIN clients c ON c.id = s.client_id
      WHERE s.id <> ?4 AND ((?1 IS NOT NULL AND (s.tg_id = ?1 OR (c.provider = 'telegram' AND c.provider_id = ?1) OR c.tg_id = ?1))
         OR (?2 IS NOT NULL AND (s.email = ?2 OR (c.provider = 'google' AND lower(c.email) = ?2)))
         OR (?3 IS NOT NULL AND (s.phone = ?3 OR (c.provider = 'phone' AND c.provider_id = ?3)))) LIMIT 1`).bind(tg, email, phone, exceptId).first();
  if (dup) return dup;
  const acc = phone ? await clientByVerifiedPhone(env, phone) : null; // номер, підтверджений ботом для акаунта Telegram (0017)
  return acc ? env.DB.prepare('SELECT id, name FROM staff WHERE client_id = ? AND id <> ?').bind(acc.id, exceptId).first() : null;
}
const pub = s => ({ id: s.id, name: s.name, role: s.role, role_label: ROLES[s.role] ? ROLES[s.role].label : s.role, active: !!s.active });

export async function onRequestGet({ request, env }) {
  const { x, error } = await need(request, env, ['staff.view', 'staff.manage']);
  if (error) return error;
  const u = new URL(request.url);
  if (u.searchParams.has('accounts')) {
    if (!x.can('staff.manage')) return bad('Немає права: лише власник', 403);
    return json(await searchAccounts(env, u.searchParams.get('accounts'), Math.max(0, Math.min(2000, Number(u.searchParams.get('offset')) || 0))));
  }
  try {
    if (!x.can('staff.manage')) {
      const { results } = await env.DB.prepare('SELECT id, name, role, active FROM staff WHERE active = 1 ORDER BY name').all();
      return json({ staff: results.map(pub) });
    }
    const { results } = await env.DB.prepare(`SELECT s.*, c.name AS account_name, c.provider, c.last_login,
        (SELECT COUNT(*) FROM orders o WHERE o.assignee_staff_id = s.id AND o.status NOT IN ('delivered', 'cancelled', 'warranty')) AS open_leads,
        (SELECT COUNT(*) FROM projects p WHERE p.status = 'active' AND (p.assignee_staff_id = s.id OR EXISTS (SELECT 1 FROM project_staff ps WHERE ps.project_id = p.id AND ps.staff_id = s.id))) AS active_projects,
        (SELECT COUNT(*) FROM project_issues i WHERE i.staff_id = s.id AND i.status = 'open') AS open_issues
      FROM staff s LEFT JOIN clients c ON c.id = s.client_id ORDER BY s.active DESC, CASE s.role WHEN 'owner' THEN 0 ELSE 1 END, s.name`).all();
    const accs = new Map();
    const hints = new Map();
    for (const s of results) {
      accs.set(s.id, await staffAccounts(env, s)); // працівників — десятки, тож запит на рядок прийнятний
      if (s.active && s.role !== 'owner' && !accs.get(s.id).length && (s.phone || s.email)) hints.set(s.id, await hintOf(env, s));
    }
    return json({
      staff: results.map(s => ({ ...pub(s), tg_id: s.tg_id, email: s.email, phone: s.phone, note: s.note, linked: !!s.client_id || accs.get(s.id).length > 0, account_name: s.account_name,
        accounts: accs.get(s.id).map(({ how, name, last_login, primary }) => ({ how, name, last_login, primary })), hint: hints.get(s.id) || null,
        provider: s.provider, last_login: s.last_login, created_at: s.created_at, deactivated_at: s.deactivated_at,
        open_leads: s.open_leads, active_projects: s.active_projects, open_issues: s.open_issues, me: s.id === x.staffId })),
      roles: Object.fromEntries(Object.entries(ROLES).map(([k, r]) => [k, { label: r.label, perms: r.perms, home: r.home }])),
      assignable: ASSIGNABLE, perms: PERMS,
    });
  } catch (e) { if (noTable(e)) return bad('Розділ оновлюється (міграція 0010) — спробуйте за кілька хвилин', 503); throw e; }
}

export async function onRequestPost({ request, env }) {
  const { x, error } = await need(request, env, 'staff.manage');
  if (error) return error;
  let d;
  try { d = await readJSON(request, 8 * 1024); } catch { return bad('Некоректні дані'); }
  if (await staffLimited(env, request, x, 'staff')) return bad(TOO_MANY, 429);
  const name = str(d.name, 80);
  if (!name) return bad('Вкажіть імʼя працівника', 422);
  if (d.role === 'owner') return bad('Роль «Власник» — лише одна, її не призначають', 403);
  if (!ASSIGNABLE.includes(d.role)) return bad('Невідома роль', 422);
  let linkAcc = null;
  if (d.link_account != null && d.link_account !== '') { // «Дати доступ цьому акаунту» вже при додаванні — його підтверджений контакт
    linkAcc = await env.DB.prepare('SELECT * FROM clients WHERE id = ?').bind(Number(d.link_account) || 0).first();
    const ct = linkAcc && contactOf(linkAcc);
    if (!ct) return bad('Акаунт не знайдено або без підтвердженого способу входу', 404);
    Object.assign(d, ct.tg_id ? { tg: ct.tg_id } : ct.email ? { email: ct.email } : { phone: ct.phone });
  }
  const tg = tgOk(d.tg), email = emailOk(d.email), phone = phoneOk(d.phone);
  if (tg === undefined) return bad('Telegram id — лише цифри (дізнатися: бот @userinfobot)', 422);
  if (email === undefined) return bad('Некоректна пошта', 422);
  if (phone === undefined) return bad('Некоректний номер телефону', 422);
  if (!tg && !email && !phone) return bad('Вкажіть Telegram id, пошту Google або телефон — за ним працівник увійде', 422);
  const dup = await staffDup(env, tg, email, phone);
  if (dup) return bad(`Такий працівник уже є: ${dup.name}`, 409);
  // акаунт уже існує (людина входила як клієнт) — привʼязуємо одразу
  const acc = await accountOf(env, tg, email, phone);
  const r = await env.DB.prepare('INSERT INTO staff (client_id, name, role, tg_id, email, phone, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(acc ? acc.id : null, name, d.role, tg, email, phone, str(d.note, 300), x.staffId).run();
  const id = r.meta.last_row_id;
  // клієнтські сесії (30 днів) усіх акаунтів людини → увійти заново, вже як працівник (7 днів)
  await bumpAll(env, await staffAccounts(env, { id, client_id: acc ? acc.id : null, tg_id: tg, email, phone }));
  await audit(env, request, x, 'staff.create', 'staff', id, null, { name, role: d.role, tg, email, phone, linked: !!acc });
  return json({ ok: true, id, linked: !!acc });
}

export async function onRequestPatch({ request, env }) {
  const { x, error } = await need(request, env, 'staff.manage');
  if (error) return error;
  let d;
  try { d = await readJSON(request, 8 * 1024); } catch { return bad('Некоректні дані'); }
  if (await staffLimited(env, request, x, 'staff')) return bad(TOO_MANY, 429);
  const s = await env.DB.prepare('SELECT * FROM staff WHERE id = ?').bind(Number(d.id) || 0).first();
  if (!s) return bad('Працівника не знайдено', 404);
  if (s.role === 'owner') return bad('Власника змінити не можна (задається змінною OWNER_TG_ID / OWNER_EMAIL)', 403);
  if (s.id === x.staffId) return bad('Змінювати власну роль і доступ не можна', 403);
  if (d.link_account != null) return linkAccount(env, request, x, s, Number(d.link_account) || 0);
  if (has(d, 'role') && (d.role === 'owner' || !ASSIGNABLE.includes(d.role))) return bad(d.role === 'owner' ? 'Роль «Власник» не призначають' : 'Невідома роль', 403);
  const n = {
    name: has(d, 'name') ? str(d.name, 80) || s.name : s.name,
    role: has(d, 'role') ? d.role : s.role,
    active: has(d, 'active') ? (d.active ? 1 : 0) : s.active,
    note: has(d, 'note') ? str(d.note, 300) : s.note,
    tg_id: has(d, 'tg') ? tgOk(d.tg) : s.tg_id,
    email: has(d, 'email') ? emailOk(d.email) : s.email,
    phone: has(d, 'phone') ? phoneOk(d.phone) : s.phone,
  };
  if (n.tg_id === undefined || n.email === undefined || n.phone === undefined) return bad('Некоректний Telegram id, пошта або телефон', 422);
  // контакти для входу (16.11): хоча б один; нові значення — не чужі (як у POST); змінили — старий акаунт відвʼязуємо,
  // при наступному вході працівника привʼяже findStaff за актуальними контактами
  const same = (a, b) => String(a ?? '') === String(b ?? '');
  const contactChanged = !same(n.tg_id, s.tg_id) || !same(n.email, s.email) || !same(n.phone, s.phone);
  if (contactChanged) {
    if (!n.tg_id && !n.email && !n.phone) return bad('Вкажіть Telegram id, пошту Google або телефон — за ним працівник увійде', 422);
    const tg = same(n.tg_id, s.tg_id) ? null : n.tg_id, email = same(n.email, s.email) ? null : n.email, phone = same(n.phone, s.phone) ? null : n.phone;
    const dup = await staffDup(env, tg, email, phone, s.id);
    if (dup) return bad(`Такий контакт уже має працівник: ${dup.name}`, 409);
  }
  const unlink = !!(s.client_id && contactChanged);
  const accsBefore = await staffAccounts(env, s); // усі акаунти людини ДО зміни (привʼязаний + ті, що збігаються за контактами)
  await env.DB.prepare(`UPDATE staff SET name = ?, role = ?, active = ?, note = ?, tg_id = ?, email = ?, phone = ?, updated_at = datetime('now'),
      client_id = CASE WHEN ? THEN NULL ELSE client_id END,
      deactivated_at = CASE WHEN ? = 0 THEN COALESCE(deactivated_at, datetime('now')) ELSE NULL END WHERE id = ?`)
    .bind(n.name, n.role, n.active, n.note, n.tg_id, n.email, n.phone, unlink ? 1 : 0, n.active, s.id).run();
  // деактивація, зміна ролі, контактів для входу або «вийти на всіх пристроях» — усі сесії працівника недійсні негайно
  const kill = accsBefore.length > 0 && ((s.active && !n.active) || n.role !== s.role || contactChanged || d.logout === true);
  if (kill) await bumpAll(env, accsBefore);
  const before = {}, after = {};
  for (const k of Object.keys(n)) if (String(n[k] ?? '') !== String(s[k] ?? '')) { before[k] = s[k]; after[k] = n[k]; }
  if (d.logout === true) after.logout = true;
  if (unlink) after.unlinked_account = s.client_id;
  const action = s.active && !n.active ? 'staff.deactivate' : !s.active && n.active ? 'staff.activate' : n.role !== s.role ? 'staff.role' : d.logout ? 'staff.logout' : 'staff.update';
  await audit(env, request, x, action, 'staff', s.id, before, after);
  return json({ ok: true, sessions_revoked: !!kill });
}

// PATCH {id, link_account: <id акаунта>} — «Дати доступ цьому акаунту» (staff.manage, аудит staff.link): у рядок записується підтверджений
// контакт акаунта (Telegram id / пошта входу Google / підтверджений номер). Акаунт іншого працівника чи контакт, що вже є в іншого, — 409;
// власник — лише змінною (403 вище). Сесії акаунта анулюються — доступ працівника з наступного входу (7-денна сесія).
async function linkAccount(env, request, x, s, cid) {
  if (await staffLimited(env, request, x, 'staff')) return bad(TOO_MANY, 429);
  const c = await env.DB.prepare('SELECT * FROM clients WHERE id = ?').bind(cid).first();
  const ct = c && contactOf(c);
  if (!ct) return bad('Акаунт не знайдено або без підтвердженого способу входу', 404);
  const other = await env.DB.prepare('SELECT id, name FROM staff WHERE client_id = ? AND id <> ?').bind(c.id, s.id).first();
  if (other) return bad(`Цей акаунт уже належить працівнику: ${other.name}`, 409);
  const dup = await staffDup(env, ct.tg_id || null, ct.email || null, ct.phone || null, s.id);
  if (dup) return bad(`Такий спосіб входу вже має працівник: ${dup.name}`, 409);
  if (isOwner(env, c)) return bad('Це акаунт власника — його роль задає змінна OWNER_TG_ID / OWNER_EMAIL', 403);
  const col = Object.keys(ct)[0], val = ct[col];
  if (String(s[col] ?? '') === String(val)) return json({ ok: true, already: true });
  const before = await staffAccounts(env, s);
  await env.DB.prepare(`UPDATE staff SET ${col} = ?, updated_at = datetime('now') WHERE id = ?`).bind(val, s.id).run(); // col — лише tg_id | email | phone
  await bumpSession(env, c.id); // клієнтська сесія → увійти заново, вже як працівник
  if (s[col]) await bumpAll(env, before); // замінили попередній контакт того самого типу — старі сесії недійсні
  await audit(env, request, x, 'staff.link', 'staff', s.id, { [col]: s[col] ?? null }, { [col]: val, account: c.id, how: HOW(c) });
  return json({ ok: true, linked: { how: HOW(c), name: pubAcc(c).name } });
}
