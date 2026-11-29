/* CAS Development — «Ви увійшли як …» для /kabinet/admin і /kabinet/team (29.11.2026, tools/admin/README.md, розділ 12б).
   Акаунт без доступу працівника бачить спосіб входу й імʼя акаунта, щоб назвати власнику, який саме спосіб додати в «Персонал»,
   і кнопки «Увійти іншим способом» / «До кабінету клієнта». Чи існує працівник з іншим акаунтом — не кажемо (текст однаковий для всіх).
   Лише textContent — дані акаунта ніколи не стають розміткою. Потрібен window.CASAccount (assets/account.v1.js). Українською, як адмінка. */
(function () {
  function who(c) {
    if (!c) return '';
    var how = c.provider === 'google' ? 'Google' : c.provider === 'phone' ? 'номер телефону' : 'Telegram';
    var name = c.provider === 'google' ? (c.email || c.name) : c.provider === 'phone' ? (c.phone || c.name) : (c.username ? '@' + c.username : c.name);
    return how + (name ? ' (' + name + ')' : '');
  }
  // Сторінка /kabinet/admin або /kabinet/team для акаунта без доступу працівника: зрозуміле повідомлення замість мовчазного переходу
  // в кабінет клієнта. Чи існує працівник із іншим акаунтом — не кажемо (однаковий текст для всіх). area: 'admin' | 'team'.
  function noStaff(box, c, area) {
    var el = function (tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    box.textContent = '';
    var sec = el('section', 'acc-box nost');
    if (c && c.staff) { // працівник, але цей розділ — іншій ролі (напр. прораб на /kabinet/admin)
      sec.appendChild(el('h2', null, 'Цей розділ — для іншої ролі'));
      sec.appendChild(el('p', null, 'Ви увійшли як ' + who(c) + ' · ' + (c.staff.role_label || '') + '.'));
      var p0 = el('p', 'row'), a0 = el('a', 'btn', 'Мій робочий кабінет'); a0.href = c.staff.home || '/kabinet/team'; p0.appendChild(a0); sec.appendChild(p0);
      box.appendChild(sec); return;
    }
    sec.appendChild(el('h2', null, area === 'admin' ? 'Панель CRM — для власника й менеджерів студії' : 'Кабінет — для працівників студії'));
    sec.appendChild(el('p', null, 'Ви увійшли як ' + who(c) + '. Для цього акаунта доступу працівника немає.'));
    var w = el('p', 'acc-wait', 'Попросіть власника додати цей спосіб входу у «Персонал» (Telegram id або номер) — або увійдіть тим способом, який ви йому дали.');
    sec.appendChild(w);
    // Google згадуємо лише коли вхід через нього увімкнено (GOOGLE_CLIENT_ID, /api/config)
    if (window.CASAccount && window.CASAccount.config) window.CASAccount.config().then(function (cfg) { if (cfg && cfg.googleClientId) w.textContent = 'Попросіть власника додати цей спосіб входу у «Персонал» (Telegram id, пошту Google або номер) — або увійдіть тим способом, який ви йому дали.'; });
    var row = el('p', 'row'), b = el('button', 'btn', 'Увійти іншим способом'), a = el('a', 'btn ghost', 'До кабінету клієнта');
    b.type = 'button'; a.href = '/kabinet';
    b.onclick = function () { b.disabled = true; window.CASAccount.logout().then(function () { location.reload(); }, function () { b.disabled = false; }); };
    row.appendChild(b); row.appendChild(document.createTextNode(' ')); row.appendChild(a); sec.appendChild(row);
    box.appendChild(sec);
  }
  window.CASNoStaff = noStaff;
  // сторінка 403 (/kabinet/zaboroneno, віддає functions/kabinet/_middleware.js): блок #nost
  addEventListener('DOMContentLoaded', function () {
    var A = window.CASAccount, b = document.getElementById('nost');
    if (!A || !b) return;
    A.me().then(function (c) { if (c) noStaff(b, c, /\/kabinet\/admin/.test(location.pathname) ? 'admin' : 'team'); });
  });
})();
