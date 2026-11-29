// Кілька акаунтів одного працівника (29.11.2026, functions/_roles.js findStaff / staffAccounts, README адмінки — розділ 12б).
// Реальний випадок: менеджер увійшов іншим способом (Google замість Telegram) і отримав кабінет клієнта. Тепер акаунт входу з
// ПІДТВЕРДЖЕНИМ контактом (Telegram id, пошта входу Google, номер, підтверджений ботом), вписаним в активний рядок staff, — той самий
// працівник, навіть коли рядок уже привʼязаний до іншого акаунта. Деактивація, роль, «Вийти скрізь», зміна контактів — на всі акаунти.
// Запускається з run.mjs (спільний звіт); окремо: node tools/tests/staffacc.mjs. Усі імена, пошти, номери й Telegram id — вигадані.
import { addClient, call, describe, eq, freshDB, it, login, makeEnv, ok, report } from './harness.mjs';
import { staffCtxTg } from '../../functions/_roles.js';

const env = makeEnv(freshDB(), { OWNER_TG_ID: '111' });
const DB = env.DB;
const q1 = (sql, ...a) => DB.prepare(sql).bind(...a).first();
const me = async cookie => (await call(env, 'GET', '/api/me', { cookie })).data.client;
const role = async cookie => { const c = await me(cookie); return c && c.staff ? c.staff.role : null; };
const sid = async cookie => { const c = await me(cookie); return c && c.staff ? c.staff.id : null; };

const OWNER = await addClient(env, { id: 111, name: 'Власник' });
const ck = { OWNER: await login(env, OWNER) };
await me(ck.OWNER);
const addStaff = async body => call(env, 'POST', '/api/admin/staff', { cookie: ck.OWNER, body });
const patchStaff = async body => call(env, 'PATCH', '/api/admin/staff', { cookie: ck.OWNER, body });

// Дизайнерка: Telegram 4001, пошта Google des@example.com, номер +380671110001 (підтверджений ботом для третього акаунта)
const DES = (await addStaff({ name: 'Дизайнерка Тест', role: 'designer', tg: '4001', email: 'des@example.com', phone: '+380671110001' })).data.id;
const A_TG = await addClient(env, { provider: 'telegram', id: 4001, name: 'Дизайнерка TG' });
const A_GO = await addClient(env, { provider: 'google', id: 'g-des-1', name: 'Дизайнерка Google', email: 'des@example.com' });
const A_PH = await addClient(env, { provider: 'phone', id: '+380671110001', name: null, phone: '+380671110001' });
// непідтверджені: та сама пошта й номер лише в профілі акаунта Telegram іншої людини
const A_FAKE = await addClient(env, { provider: 'telegram', id: 4999, name: 'Сторонній', email: 'des@example.com', phone: '+380671110001' });
const A_GO2 = await addClient(env, { provider: 'google', id: 'g-other', name: 'Інша пошта', email: 'other@example.com' });

describe('Кілька акаунтів одного працівника');
await it('перший вхід (Telegram) привʼязує запрошення; другий (Google) і третій (номер) — той самий працівник, без перепривʼязки', async () => {
  ck.TG = await login(env, A_TG);
  eq(await role(ck.TG), 'designer');
  eq((await q1('SELECT client_id FROM staff WHERE id = ?', DES)).client_id, A_TG, 'привʼязано до першого акаунта');
  ck.GO = await login(env, A_GO); ck.PH = await login(env, A_PH);
  eq([await role(ck.GO), await sid(ck.GO)], ['designer', DES]);
  eq([await role(ck.PH), await sid(ck.PH)], ['designer', DES]);
  eq((await q1('SELECT client_id FROM staff WHERE id = ?', DES)).client_id, A_TG, 'рядок не перепривʼязано');
  ok(/Max-Age=604800/.test(await (await import('../../functions/_lib.js')).sessionCookie(env, await q1('SELECT * FROM clients WHERE id = ?', A_GO))), 'сесія працівника — 7 днів');
});
await it('непідтверджений контакт (пошта й номер лише в профілі) і чужа пошта Google — клієнт; /kabinet/admin — 403 без підказки, чи є такий працівник', async () => {
  ck.FAKE = await login(env, A_FAKE); ck.GO2 = await login(env, A_GO2);
  eq(await role(ck.FAKE), null); eq(await role(ck.GO2), null);
  const r = await call(env, 'GET', '/kabinet/admin', { cookie: ck.FAKE });
  eq(r.status, 403);
  ok(!/Дизайнерка/.test(r.text), 'імені працівника на сторінці немає');
  eq((await call(env, 'GET', '/kabinet/team', { cookie: ck.GO })).status, 200, 'другий акаунт працівника відкриває /kabinet/team');
});
await it('row-level — за staff.id: заявку, призначену дизайнерці, бачать усі її акаунти; чужу — жоден', async () => {
  const mk = async (n, s) => (await DB.prepare("INSERT INTO orders (number, kind, name, phone, items, service, status, assignee_staff_id) VALUES (?, 'lead', 'Клієнт', '+380500000000', '[]', 'Дизайн', 'in_work', ?)").bind(n, s).run()).meta.last_row_id;
  const mine = await mk('LD-2611-9001', DES), other = await mk('LD-2611-9002', null);
  for (const c of [ck.TG, ck.GO, ck.PH]) {
    const rows = (await call(env, 'GET', '/api/admin/crm', { cookie: c })).data.rows.map(r => r.id);
    ok(rows.includes(mine) && !rows.includes(other), JSON.stringify(rows));
  }
  eq((await call(env, 'GET', '/api/admin/crm', { cookie: ck.FAKE })).status, 403);
});
await it('«Персонал»: власник бачить, якими акаунтами людина входила (спосіб, імʼя, коли), без id акаунтів', async () => {
  const r = await call(env, 'GET', '/api/admin/staff', { cookie: ck.OWNER });
  const s = r.data.staff.find(x => x.id === DES);
  eq(s.accounts.map(a => a.how).sort(), ['google', 'phone', 'telegram']);
  ok(s.accounts.find(a => a.primary).how === 'telegram', 'привʼязаний — Telegram');
  ok(s.accounts.every(a => !('id' in a)), 'без id акаунтів');
  ok(!s.accounts.some(a => a.name === 'Сторонній'), 'непідтверджений акаунт у списку не зʼявляється');
});
await it('деактивація анулює сесії ВСІХ акаунтів; після нового входу жоден не має ролі', async () => {
  const r = await patchStaff({ id: DES, active: false });
  eq([r.status, r.data.sessions_revoked], [200, true]);
  for (const c of [ck.TG, ck.GO, ck.PH]) eq(await me(c), null, 'стара cookie недійсна');
  ck.TG = await login(env, A_TG); ck.GO = await login(env, A_GO); ck.PH = await login(env, A_PH);
  eq([await role(ck.TG), await role(ck.GO), await role(ck.PH)], [null, null, null]);
  ok((await me(ck.TG)).staff_disabled, 'привʼязаний акаунт — «доступ вимкнено»');
});
await it('увімкнення й зміна ролі — на всі акаунти (сесії анульовано, нова роль скрізь)', async () => {
  await patchStaff({ id: DES, active: true });
  ck.TG = await login(env, A_TG); ck.GO = await login(env, A_GO);
  eq(await role(ck.GO), 'designer');
  await patchStaff({ id: DES, role: 'foreman' });
  eq([await me(ck.TG), await me(ck.GO)], [null, null]);
  ck.TG = await login(env, A_TG); ck.GO = await login(env, A_GO); ck.PH = await login(env, A_PH);
  eq([await role(ck.TG), await role(ck.GO), await role(ck.PH)], ['foreman', 'foreman', 'foreman']);
});
await it('«Вийти скрізь» — на всі акаунти', async () => {
  await patchStaff({ id: DES, logout: true });
  eq([await me(ck.TG), await me(ck.GO), await me(ck.PH)], [null, null, null]);
  ck.TG = await login(env, A_TG); ck.GO = await login(env, A_GO); ck.PH = await login(env, A_PH);
});
await it('прибрали пошту з рядка — акаунт Google одразу без доступу (сесії анульовано), Telegram і номер лишаються', async () => {
  const r = await patchStaff({ id: DES, email: '' });
  eq(r.status, 200);
  ck.TG = await login(env, A_TG); ck.GO = await login(env, A_GO); ck.PH = await login(env, A_PH);
  eq([await role(ck.GO), await role(ck.PH)], [null, 'foreman']);
  eq(await role(ck.TG), 'foreman', 'Telegram id у рядку лишився — привʼязка відновилась при вході');
  await patchStaff({ id: DES, email: 'des@example.com' });
});
await it('чужий контакт не «забрати»: пошта чи номер, що вже є в іншого працівника (або його акаунта), — 409', async () => {
  const other = (await addStaff({ name: 'Менеджерка Тест', role: 'manager', tg: '5001' })).data.id;
  eq((await patchStaff({ id: other, email: 'des@example.com' })).status, 409);
  eq((await patchStaff({ id: other, phone: '+380671110001' })).status, 409);
  eq((await addStaff({ name: 'Ще одна', role: 'designer', email: 'des@example.com' })).status, 409);
  eq((await addStaff({ name: 'Ще одна', role: 'designer', tg: '4001' })).status, 409);
  // акаунт, привʼязаний до іншого рядка, не стає «другим акаунтом» цього працівника
  const A_M = await addClient(env, { provider: 'telegram', id: 5001, name: 'Менеджерка TG' });
  ck.M = await login(env, A_M);
  eq([await role(ck.M), await sid(ck.M)], ['manager', other]);
  const s = (await call(env, 'GET', '/api/admin/staff', { cookie: ck.OWNER })).data.staff.find(x => x.id === DES);
  ok(!s.accounts.some(a => a.name === 'Менеджерка TG'));
});
await it('бот: Telegram, номер якого підтверджено ботом, упізнається як той самий працівник (staffCtxTg)', async () => {
  // Прораб: лише номер; привʼязаний акаунт — вхід за номером. Його Telegram (без tg_id у рядку) має phone_verified = той самий номер.
  const fore = (await addStaff({ name: 'Прораб Тест', role: 'foreman', phone: '+380671110002' })).data.id;
  const ph = await addClient(env, { provider: 'phone', id: '+380671110002' });
  await role(await login(env, ph));
  eq((await q1('SELECT client_id FROM staff WHERE id = ?', fore)).client_id, ph);
  const tgc = await addClient(env, { provider: 'telegram', id: 6002, name: 'Прораб TG' });
  await DB.prepare('UPDATE clients SET phone_verified = ? WHERE id = ?').bind('+380671110002', tgc).run();
  const x = await staffCtxTg(env, '6002');
  eq([x.role, x.staffId], ['foreman', fore]);
  const y = await staffCtxTg(env, '6999');
  eq(y.role, null, 'невідомий Telegram — без ролі');
  await patchStaff({ id: fore, active: false });
  eq((await staffCtxTg(env, '6002')).role, null, 'вимкнений — без ролі й у боті');
});
await it('власник — лише за змінною середовища: інший акаунт із його іменем — клієнт', async () => {
  const fake = await addClient(env, { provider: 'google', id: 'g-own', name: 'Власник', email: 'owner@example.com' });
  eq(await role(await login(env, fake)), null);
  eq(await role(ck.OWNER), 'owner');
});

describe('«Персонал»: акаунти, що входили, і «Дати доступ цьому акаунту» (29.11.2026)');
await it('людина увійшла через Telegram, а в рядку — номер з профілю: сама доступу не має; підказка власнику; «Дати доступ» → роль рядка', async () => {
  const mgr = (await addStaff({ name: 'Менеджер Профіль', role: 'manager', phone: '+380671119999' })).data.id;
  const acc = await addClient(env, { provider: 'telegram', id: 7001, name: 'Менеджер TG', phone: '067 111 99 99', username: 'mgr_test_tg' }); // номер вписано в профіль руками
  ck.M7 = await login(env, acc);
  eq(await role(ck.M7), null, 'непідтверджений номер доступу не дає');
  const L = (await call(env, 'GET', '/api/admin/staff', { cookie: ck.OWNER })).data.staff.find(x => x.id === mgr);
  ok(L.hint && L.hint.id === acc && L.hint.how === 'telegram' && L.hint.name === 'Менеджер TG', JSON.stringify(L.hint));
  eq((await q1('SELECT client_id, tg_id FROM staff WHERE id = ?', mgr)), { client_id: null, tg_id: null }, 'нічого не привʼязано автоматично');
  // пошук акаунтів — лише власник
  const r = await call(env, 'GET', '/api/admin/staff?accounts=' + encodeURIComponent('mgr_test'), { cookie: ck.OWNER });
  ok(r.data.accounts.some(a => a.id === acc && a.how === 'telegram' && a.login === '@mgr_test_tg'), JSON.stringify(r.data));
  ok(r.data.accounts.every(a => !('phone' in a)), 'номер із профілю не показуємо');
  const other = await addClient(env, { provider: 'telegram', id: 7002, name: 'Менеджер 2' }); const ckm = await login(env, other);
  eq((await call(env, 'GET', '/api/admin/staff?accounts=a', { cookie: ckm })).status, 403);
  // дати доступ
  const p = await patchStaff({ id: mgr, link_account: acc });
  eq([p.status, p.data.linked.how], [200, 'telegram']);
  eq((await q1('SELECT tg_id FROM staff WHERE id = ?', mgr)).tg_id, '7001');
  eq(await me(ck.M7), null, 'клієнтська сесія анульована');
  ck.M7 = await login(env, acc);
  eq([await role(ck.M7), await sid(ck.M7)], ['manager', mgr]);
  ok(await q1("SELECT 1 FROM audit_log WHERE action = 'staff.link' AND entity_id = ?", String(mgr)));
});
await it('чужий акаунт — 409; акаунт власника — 403; рядок власника — 403; неіснуючий — 404; при додаванні — link_account', async () => {
  const a = (await addStaff({ name: 'Ще працівник', role: 'foreman', phone: '+380671118888' })).data.id;
  const accM = (await q1("SELECT id FROM clients WHERE provider = 'telegram' AND provider_id = '7001'")).id;
  eq((await patchStaff({ id: a, link_account: accM })).status, 409, 'акаунт уже має менеджер');
  eq((await patchStaff({ id: a, link_account: OWNER })).status, 409);
  eq((await patchStaff({ id: a, link_account: 999999 })).status, 404);
  const own = (await q1("SELECT id FROM staff WHERE role = 'owner'")).id;
  eq((await patchStaff({ id: own, link_account: accM })).status, 403);
  const g = await addClient(env, { provider: 'google', id: 'g-new', name: 'Новий Google', email: 'new@example.com' });
  const r = await addStaff({ name: 'З акаунта', role: 'designer', link_account: g });
  eq(r.status, 200);
  eq((await q1('SELECT email, client_id FROM staff WHERE id = ?', r.data.id)), { email: 'new@example.com', client_id: g });
  eq(await role(await login(env, g)), 'designer');
});

if (process.argv[1] && process.argv[1].endsWith('staffacc.mjs')) process.exit(report() ? 1 : 0);
