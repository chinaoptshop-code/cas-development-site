/* Єдина шапка сайту: бургер і повноекранне меню (розмітка — tools/site/chrome.py). */
/* Плавна прокрутка до якоря — лише в межах сторінки: html.sb вмикає scroll-behavior:smooth зі стилів сторінки (site-chrome.v1.css).
   Сторінка, відкрита одразу з #якорем (…/remont#zayavka з іншої сторінки), стає на місце миттєво — клас зʼявляється після load
   (перший стрибок браузера вже зроблено) або з першою дією відвідувача. */
(function (W, h) {
  function on() { h.classList.add('sb'); }
  if (!location.hash || location.hash.length < 2) return on();
  var ev = ['pointerdown', 'keydown', 'wheel', 'touchstart'], k = 0;
  function go() { if (k++) return; ev.forEach(function (e) { W.removeEventListener(e, go, true); }); on(); }
  ev.forEach(function (e) { W.addEventListener(e, go, { capture: true, passive: true }); });
  if (document.readyState === 'complete') setTimeout(go, 0); else W.addEventListener('load', function () { setTimeout(go, 0); });
})(window, document.documentElement);
/* Зовнішнє джерело візиту (orders.ref_host, migrations/0019): на першому заході в сесії, якщо прийшли з чужого сайту, —
   лише хост document.referrer (без шляху й параметрів, нижній регістр, без «www.», ≤ 80) у sessionStorage; форма заявки
   (lead-form.v1.js) шле його як ref_host. Без cookie, localStorage і сторонніх запитів. */
(function () {
  try {
    var K = 'cas_rh', S = W_ss();
    if (!S || S.getItem(K) != null || !document.referrer) return;
    var r = new URL(document.referrer), hn = r.hostname.toLowerCase().replace(/^www\./, '');
    if (!/^https?:$/.test(r.protocol) || r.host === location.host || /(^|\.)cas-develop\.com$|\.pages\.dev$/.test(hn)) return;
    if (hn.length <= 80 && /^[a-z0-9.-]+\.[a-z0-9-]+$/.test(hn)) S.setItem(K, hn);
  } catch (x) { /* приватний режим / без sessionStorage */ }
  function W_ss() { try { return window.sessionStorage; } catch (x) { return null; } }
})();
/* Атрибуція заявок (01.12.2026, підготовка до реклами — tools/track/README.md): перший і останній дотик — utm_source/medium/campaign/term/content,
   gclid, gbraid, wbraid, fbclid, msclkid, referrer (без query), сторінка входу, дата. Дотик — захід з мітками/кліком реклами або перший захід сесії
   з чужого сайту; прямий захід останній дотик не перезаписує. Зберігаємо: sessionStorage завжди (як cas_rh); localStorage і cookie першої сторони
   «cas_at» на 90 днів — якщо відвідувач не вибрав «Лише необхідні» (cas_ck=0 без згоди на рекламу), інакше постійні копії стираємо.
   Без сторонніх запитів. Форма (lead-form.v1.js) додає window.casAttr.payload() у заявку: пласкі поля останнього дотику + attribution {first, last}. */
(function (W, d) {
  var K = 'cas_at', TTL = 90, F = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid'];
  function ls() { try { return W.localStorage; } catch (x) { return null; } }
  function ss() { try { return W.sessionStorage; } catch (x) { return null; } }
  function clip(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>"'`\\]/g, '').trim().slice(0, n || 150); }
  function parse(s) { try { var o = JSON.parse(s); return o && typeof o === 'object' && o.f && typeof o.f === 'object' ? o : null; } catch (x) { return null; } }
  function fresh(o) { return o && Date.now() - Date.parse((o.f || {}).ts || 0) < TTL * 864e5 ? o : null; }
  function cookie() { var m = d.cookie.match(/(?:^|;\s*)cas_at=([^;]*)/); try { return m ? parse(decodeURIComponent(m[1])) : null; } catch (x) { return null; } }
  function declined() { // «Лише необхідні»: аналітику вимкнено й згоди на рекламу немає
    var a = '', b = '';
    try { a = (W.localStorage.getItem('cas_ck') || '').charAt(0); b = (W.localStorage.getItem('cas_ad') || '').charAt(0); } catch (x) { a = (W.casCk || {}).v || ''; }
    return a === '0' && b !== '1';
  }
  function read() {
    var S = ss(), L = ls(), o = null;
    try { o = S && parse(S.getItem(K)); } catch (x) { /* noop */ }
    if (!o && !declined()) { try { o = L && fresh(parse(L.getItem(K))); } catch (x) { /* noop */ } o = o || fresh(cookie()); }
    return o;
  }
  function host() { var h = location.hostname.replace(/^www\./, ''); return /\./.test(h) && !/^[\d.]+$/.test(h) ? h : ''; }
  function wipe() {
    var L = ls(), h = host();
    try { if (L) L.removeItem(K); } catch (x) { /* noop */ }
    ['', h && ';domain=' + h].forEach(function (x) { if (x != null) d.cookie = K + '=;path=/;max-age=0' + (x || ''); });
  }
  function save(o) {
    var s = JSON.stringify(o), S = ss(), L = ls(), h = host();
    try { if (S) S.setItem(K, s); } catch (x) { /* noop */ }
    if (declined()) return wipe();
    try { if (L) L.setItem(K, s); } catch (x) { /* noop */ }
    d.cookie = K + '=' + encodeURIComponent(s) + ';path=/;max-age=' + TTL * 86400 + ';samesite=lax' + (location.protocol === 'https:' ? ';secure' : '') + (h ? ';domain=' + h : '');
  }
  function touch() {
    var q = null, t = { ts: new Date().toISOString().slice(0, 10), lp: clip(location.pathname, 160) }, ad = false, ext = false;
    try { q = new URLSearchParams(location.search); } catch (x) { /* noop */ }
    F.forEach(function (k) { var v = q && q.get(k); if (v) { t[k] = clip(v, /clid|braid/.test(k) ? 200 : 100); ad = true; } });
    try {
      var r = d.referrer ? new URL(d.referrer) : null;
      if (r && /^https?:$/.test(r.protocol) && r.host !== location.host && !/(^|\.)cas-develop\.com$|\.pages\.dev$/.test(r.hostname)) { t.ref = clip(r.origin + r.pathname, 200); ext = true; }
    } catch (x) { /* noop */ }
    return { t: t, ad: ad, ext: ext };
  }
  var S0 = ss(), seen = false, o, n = touch();
  try { seen = !!(S0 && S0.getItem(K)); } catch (x) { /* noop */ }
  o = read();
  if (!o) { o = { f: n.t, l: n.t }; save(o); }
  else if (n.ad || (n.ext && !seen)) { o.l = n.t; save(o); } // мітки/клік — завжди новий дотик; чужий сайт — лише на першому заході сесії
  else if (!seen) save(o); // продовжити 90 днів і покласти в sessionStorage
  W.casAttr = {
    get: function () { return read() || o; },
    // поля заявки: останній дотик пласко (utm_* CRM уже приймає; click id, сторінка входу, referrer — для n8n і майбутніх колонок CRM) + обидва дотики
    payload: function () {
      var a = W.casAttr.get() || {}, l = a.l || a.f || {}, p = {};
      F.forEach(function (k) { if (l[k]) p[k] = l[k]; });
      if (l.lp) p.landing_page = l.lp;
      if (l.ref) p.referrer = l.ref;
      p.attribution = { first: a.f || null, last: a.l || null };
      return p;
    },
    forget: wipe,
    keep: function () { save(W.casAttr.get() || o); }
  };
})(window, document);
/* Формат чисел мови сторінки — той самий, що в текстах сайту (tools/site/i18n.py: num, usd): тисячі — «,» лише en ($1,100),
   інші мови — нерозривний пробіл ($1 100, 23 000 ₴); дріб — «.» en, «,» інші; $ — перед числом у всіх мовах.
   Спільні для сцен, квізу, калькулятора й Оздоби: window.casNum(n, мова?, знаків?), window.casUsd(n, мова?). */
(function (W) {
  function lg(l) { return String(l || document.documentElement.lang || 'uk').slice(0, 2).toLowerCase(); }
  W.casNum = function (n, l, dp) {
    var en = lg(l) === 'en', p = (dp == null ? String(Math.round(+n * 1000) / 1000) : (+n).toFixed(dp)).split('.');
    return p[0].replace(/\B(?=(\d{3})+(?!\d))/g, en ? ',' : '\u00a0') + (p[1] ? (en ? '.' : ',') + p[1] : '');
  };
  // ціни: тисячі — вузький нерозривний пробіл U+202F ($1 100), en/zh — кома ($1,100) (Михайло 16.11.2026)
  W.casUsd = function (n, l) { var c = lg(l) === 'zh' ? ',' : '\u202f'; return '$' + W.casNum(Math.round(+n), l).replace(/\u00a0/g, c); };
  // друга валюта біля ціни (Михайло 18.11.2026, «$ головна + ≈€/≈₴»): de fr es pt pl — « (≈ €500)», uk ru — « (≈ 25 000 ₴)», інші — ''.
  // Курси НБУ — блок нижче пише tools/site/fx.py (--update раз на місяць); округлення те саме, що fx.approx у Python.
  /*fx*/W.casFxR = {uah: 45.202, eur: 49.5717, d: "19.11.2026"};/*/fx*/
  W.casFx = function (n, l) {
    var L = lg(l), R = W.casFxR || {}, v = +n, st, s;
    if (!(v > 0) || !R.uah) return '';
    if (/^(de|fr|es|pt|pl)$/.test(L) && R.eur) { v = v * R.uah / R.eur; st = v < 100 ? 1 : v < 1000 ? 10 : v < 1e4 ? 50 : v < 1e5 ? 100 : 1000; s = '\u20ac' + W.casNum(Math.round(v / st) * st || st, L).replace(/\u00a0/g, '\u202f'); }
    else if (/^(uk|ru)$/.test(L)) { v = v * R.uah; st = v < 1000 ? 10 : v < 1e4 ? 100 : v < 1e5 ? 500 : v < 1e6 ? 1000 : 10000; s = W.casNum(Math.round(v / st) * st || st, L).replace(/\u00a0/g, '\u202f') + '\u00a0\u20b4'; }
    else return '';
    return ' (\u2248\u00a0' + s + ')';
  };
})(window);
/* WeChat (Михайло 21.11.2026): веб-посилання на чат за номером немає, weixin:// лише відкриває застосунок. Клік по a[data-wx] (футер, картка біля
   форми #zayavka, /contact — один делегований обробник): номер — у буфер, коротка підказка мовою сторінки (fixed, aria-live — верстку не зсуває),
   на тач-пристрої далі пробуємо відкрити застосунок. Без JS — звичайне посилання weixin:// з title. */
(function (d) {
  var TX = { uk: ['Номер WeChat скопійовано:', 'WeChat:'], ru: ['Номер WeChat скопирован:', 'WeChat:'], en: ['WeChat number copied:', 'WeChat:'],
    es: ['Número de WeChat copiado:', 'WeChat:'], zh: ['微信号已复制：', '微信：'], pl: ['Numer WeChat skopiowany:', 'WeChat:'], de: ['WeChat-Nummer kopiert:', 'WeChat:'],
    fr: ['Numéro WeChat copié :', 'WeChat :'], pt: ['Número do WeChat copiado:', 'WeChat:'], ar: ['تم نسخ رقم WeChat:', 'WeChat:'] }, box, tm;
  function say(t, n) {
    if (!box) { box = d.createElement('div'); box.className = 'wx-t'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite'); d.body.appendChild(box); }
    var b = d.createElement('bdi'); b.dir = 'ltr'; b.textContent = n; box.textContent = t; box.appendChild(b); /* номер — одним рядком, LTR і в ar */ box.classList.add('on'); clearTimeout(tm); tm = setTimeout(function () { box.classList.remove('on'); }, 3500);
  }
  function legacy(s) { var t = d.createElement('textarea'), r = false; t.value = s; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    d.body.appendChild(t); t.select(); try { r = d.execCommand('copy'); } catch (e) {} t.remove(); return r; }
  function copy(s, cb) {
    try { if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(s).then(function () { cb(true); }, function () { cb(legacy(s)); }); } catch (e) {}
    cb(legacy(s));
  }
  d.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-wx]'); if (!a || e.button || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    var n = a.getAttribute('data-wx'), l = (d.documentElement.lang || 'uk').slice(0, 2).toLowerCase(), t = TX[l] || TX.en;
    copy(n, function (ok) {
      say((ok ? t[0] : t[1]) + (l === 'zh' ? '' : ' '), n);
      if (window.matchMedia && matchMedia('(pointer:coarse)').matches) setTimeout(function () { location.href = a.getAttribute('href') || 'weixin://'; }, 1200);
    });
  });
})(document);
/* Safari/WebKit запускає defer-скрипти, не дочекавшись повного site-chrome.v1.css у кінці <body> (Chrome чекає): усе нижче міряє верстку
   (стрічки, згортання data-c, сцени, ліниві фото) — тож стартує лише після цього CSS. Chrome — без змін (CSS уже готовий). */
(function (go) {
  var l = document.querySelector('link[href*="/assets/site-chrome.v1.css"]');
  if (!l || l.sheet) return go();
  var k = 0, f = function () { if (!k++) go(); };
  l.addEventListener('load', f); l.addEventListener('error', f); window.addEventListener('load', f);
})(function () {
(function () {
  var d = document, h = d.documentElement;
  var btn = d.querySelector('.sch-burger'), menu = d.getElementById('sch-menu');
  var inerted = [];
  function setInert(on) { // решта сторінки недоступна, поки відкрите меню (aria-modal)
    if (!on) { inerted.forEach(function (el) { el.inert = false; }); inerted = []; return; }
    var hdr = btn.closest('.sch'), list = [].slice.call(d.body.children);
    if (hdr) list = list.concat([].slice.call(hdr.querySelectorAll('.sch-logo,.sch-nav,.sch-tools,.sch-lang,.sch-tel,.sch-act > .sch-cta')));
    list.forEach(function (el) { if (el === hdr || el.contains(btn) || el.tagName === 'SCRIPT' || el.inert) return; el.inert = true; inerted.push(el); });
  }
  function isOpen() { return btn && btn.getAttribute('aria-expanded') === 'true'; }
  function set(open, focusBack) {
    if (!btn || !menu) return;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.setAttribute('aria-label', open ? (btn.dataset.close || 'Close') : (btn.dataset.open || 'Menu'));
    menu.hidden = !open;
    h.classList.toggle('sch-lock', open);
    setInert(open);
    if (open) { var a = menu.querySelector('a'); if (a) a.focus({ preventScroll: true }); }
    else if (focusBack) btn.focus();
  }
  if (btn && menu) {
    btn.addEventListener('click', function () { set(!isOpen()); });
    menu.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('a')) set(false); });
    d.addEventListener('keydown', function (e) {
      if (!isOpen()) return;
      if (e.key === 'Escape') { e.preventDefault(); set(false, true); return; }
      if (e.key === 'Tab') { // фокус лишається в меню і на кнопці закриття
        // по колу вручну: Safari за замовчуванням Tab пропускає <a>, і з останньої кнопки фокус тікав за межі меню
        var f = [btn].concat([].slice.call(menu.querySelectorAll('a[href],button:not([disabled])')).filter(shown));
        var i = f.indexOf(d.activeElement);
        e.preventDefault(); f[e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i < 0 || i === f.length - 1 ? 0 : i + 1)].focus();
      }
    });
    var mq = window.matchMedia && window.matchMedia('(min-width:1080px)');
    if (mq) { var on = function (e) { if (e.matches) set(false); }; mq.addEventListener ? mq.addEventListener('change', on) : mq.addListener(on); }
    window.addEventListener('pageshow', function () { if (isOpen()) set(false); });
  }
  // ── Діалоги: лайтбокси (#lb, #plb, #sdlb, .lb) і шторки Оздоби (.sheet) ─────────────────────────
  // role=dialog + aria-modal; закритий — inert; при відкритті фокус усередину, Tab не виходить за межі,
  // Esc закриває, після закриття фокус повертається туди, звідки відкрили. Alt великого фото — з мініатюри.
  var LG = (h.lang || 'uk').slice(0, 2);
  var TX = ({ uk: { close: 'Закрити', photo: 'Перегляд фото' }, ru: { close: 'Закрыть', photo: 'Просмотр фото' },
              en: { close: 'Close', photo: 'Photo viewer' }, es: { close: 'Cerrar', photo: 'Visor de fotos' },
              zh: { close: '关闭', photo: '查看照片' }, pl: { close: 'Zamknij', photo: 'Podgląd zdjęcia' }, de: { close: 'Schließen', photo: 'Fotoansicht' },
              fr: { close: 'Fermer', photo: 'Visionneuse de photos' }, pt: { close: 'Fechar', photo: 'Visualizador de fotos' }, ar: { close: 'إغلاق', photo: 'عارض الصور' } })[LG] ||
           { close: 'Закрити', photo: 'Перегляд фото' };
  var FOC = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
  var CLOSE = '[data-close],.x,#lb-close,#plb-close,#sdlb-close,button[aria-label="' + TX.close + '"]';
  var stack = [];
  function shown(el) { return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length); }
  function focusables(dl) { return [].slice.call(dl.querySelectorAll(FOC)).filter(shown); }
  function isOn(dl) { return dl.classList.contains('open') || dl.classList.contains('on'); }
  function stem(u) {
    u = (u || '').split(/[?#]/)[0]; u = u.slice(u.lastIndexOf('/') + 1).replace(/\.\w+$/, '');
    return u.replace(/-(?:r?\d+|bg\d+)$/, '');
  }
  function altFor(dl) {
    var big = dl.querySelector('img'); if (!big) return;
    var s = stem(big.getAttribute('src')); if (!s) return;
    for (var i = 0, im; (im = d.images[i]); i++) {
      if (!dl.contains(im) && im.alt && stem(im.getAttribute('src')) === s) { big.alt = im.alt; return; }
    }
    if (!big.alt) big.alt = TX.photo;
  }
  function dialog(dl) {
    if (dl._dlg) return; dl._dlg = 1;
    if (!dl.getAttribute('role')) dl.setAttribute('role', 'dialog');
    dl.setAttribute('aria-modal', 'true');
    if (!dl.hasAttribute('aria-label') && !dl.hasAttribute('aria-labelledby')) dl.setAttribute('aria-label', TX.photo);
    if (!dl.hasAttribute('tabindex')) dl.setAttribute('tabindex', '-1');
    var was = isOn(dl), back = null;
    dl.inert = !was;
    function sync() {
      var on = isOn(dl); if (on === was) return; was = on;
      if (on) {
        back = d.activeElement; dl.inert = false; dl.removeAttribute('aria-hidden'); stack.push(dl); altFor(dl);
        var tries = 0;
        (function focusIn() { // діалог може зʼявлятися з анімацією visibility — пробуємо, доки фокус не опиниться всередині
          if (!isOn(dl) || dl.contains(d.activeElement)) return;
          var c = dl.querySelector(CLOSE); if (!c || !shown(c)) c = focusables(dl)[0] || dl;
          c.focus({ preventScroll: true });
          if (!dl.contains(d.activeElement) && ++tries < 8) setTimeout(focusIn, 60);
        })();
      } else {
        dl.inert = true; stack = stack.filter(function (x) { return x !== dl; });
        if (back && back !== d.body && back.isConnected && !back.closest('[inert]')) back.focus({ preventScroll: true });
        back = null;
      }
    }
    new MutationObserver(function (ms) {
      ms.forEach(function (m) {
        if (m.target === dl && m.attributeName === 'class') sync();
        else if (m.attributeName === 'src' && m.target.tagName === 'IMG') altFor(dl);
      });
    }).observe(dl, { attributes: true, subtree: true, attributeFilter: ['class', 'src'] });
  }
  [].forEach.call(d.querySelectorAll('#lb,#plb,#sdlb,.lb,.sheet'), dialog);
  d.addEventListener('keydown', function (e) {
    var dl = stack[stack.length - 1];
    if (!dl || !isOn(dl)) return;
    if (e.key === 'Escape') {
      var c = dl.querySelector(CLOSE);
      if (c) c.click(); else { dl.classList.remove('open'); dl.classList.remove('on'); }
      e.preventDefault(); return;
    }
    if (e.key === 'Tab') {
      var f = focusables(dl), i = f.indexOf(d.activeElement);
      e.preventDefault(); // по колу вручну — Safari за замовчуванням Tab пропускає <a> (фокус тікав з діалогу)
      if (!f.length) { dl.focus(); return; }
      f[e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i < 0 || i === f.length - 1 ? 0 : i + 1)].focus();
    }
  });
  // «Усі послуги студії» — згорнуто на всіх сторінках і ширинах (Михайло 05.11.2026); посилання лишаються в DOM (SEO)
})();
// Перемикач мов у шапці (details.sch-ld): закривається кліком поза ним, Esc і після вибору мови
(function () {
  var d = document, ld = d.querySelector('.sch-ld');
  if (!ld) return;
  d.addEventListener('click', function (e) { if (ld.open && !ld.contains(e.target)) ld.open = false; });
  d.addEventListener('keydown', function (e) { if (e.key === 'Escape' && ld.open) { ld.open = false; ld.querySelector('summary').focus(); } });
})();
// ── Motion (UI-kit): поява блоків при скролі, лічильники цифр, стрічки-marquee, плавний акордеон ──────────
// Стилі — розділ «Motion» у site-chrome.v1.css, приклади — /styleguide/#motion. Доповнює reveal з блоку ui-polish
// (секції й картки), не дублює його. H1, перше фото й те, що видно при завантаженні, не ховаємо ніколи.
// prefers-reduced-motion: reduce — нічого не рухається (стрічки — звичайний горизонтальний скрол).
(function () {
  var d = document, W = window, h = d.documentElement;
  if (/^\/(?:ozdoba|kabinet)(?:[\/.]|$)/.test(location.pathname)) return; // Оздоба й кабінет — власні інтерфейси
  h.classList.add('mo');
  var RM = W.matchMedia && W.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var IO = 'IntersectionObserver' in W;
  function $$(s, r) { try { return [].slice.call((r || d).querySelectorAll(s)); } catch (e) { return []; } }
  var main = d.querySelector('main') || d.body;

  // 1. Поява при скролі прибрана (Михайло 06.11.2026, unslop): контент видно одразу, без зсуву й затемнення.

  // 2. Лічильники фактів (150+, 10+, 12 міс.) не анімуємо: count-up від нуля під час прокрутки показував хибні «12+ проєктів»,
  // «3 міс. гарантія». У HTML — одразу фінальне значення (QA 03.11.2026).

  // 3. Стрічки (marquee): галерея фото на головній (.strip) і в «Про нас» (.abg), ряди посилань «Інші послуги» (.rel, від 7),
  // «Статті по темі» (.rel.arts, від 4) і будь-який [data-marquee]. Лише якщо вміст ширший за контейнер.
  // Вимкнути на конкретному ряду: data-marquee="off"; швидкість: data-marquee-speed="40" (px/с).
  var MQ = '[data-marquee],.rel:has(>a:nth-child(7)):not(:has(>a[href^="#"])):not(.xs-all>.rel),.rel.arts:has(>a:nth-child(4)),.strip,.abg'; // «Ще послуги (N)» (.xs-all) — не стрічка, а розгортання з переносом
  var LG = (h.lang || 'uk').slice(0, 2);
  var TX = ({ uk: ['Зупинити стрічку', 'Запустити стрічку'], ru: ['Остановить ленту', 'Запустить ленту'], en: ['Pause carousel', 'Play carousel'],
              es: ['Pausar carrusel', 'Reanudar carrusel'], zh: ['暂停滚动', '继续滚动'], pl: ['Zatrzymaj pasek', 'Wznów pasek'],
              de: ['Laufband anhalten', 'Laufband starten'], fr: ['Mettre en pause', 'Relancer le défilement'], pt: ['Pausar o carrossel', 'Retomar o carrossel'], ar: ['إيقاف الشريط', 'تشغيل الشريط'] })[LG] ||
           ['Pause', 'Play'];
  var FOCUS = 'a,button,input,select,textarea,[tabindex],[onclick],[role=button]';
  function mqOn(host) {
    if (host._mq || host.getAttribute('data-marquee') === 'off' || host.closest('[aria-hidden="true"]')) return;
    var items = [].filter.call(host.children, function (c) { return c.nodeType === 1 && !/^(SCRIPT|STYLE|TEMPLATE)$/.test(c.tagName); });
    if (items.length < 2 || host.scrollWidth < host.clientWidth * 1.15) return; // усе й так видно — стрічка не потрібна
    var cs = getComputedStyle(host), gap = parseFloat(cs.columnGap) || 0;
    var st = { items: items, css: items.map(function (it) { return it.getAttribute('style'); }), w: host.clientWidth };
    // ширини у % (фото-стрічки) фіксуємо в px: у треку max-content відсотки не працюють. Спершу всі читання, потім запис —
    // без примусових перерахунків макета на кожному елементі
    var ws = items.map(function (it) { return /%/.test(getComputedStyle(it).flexBasis) ? it.getBoundingClientRect().width : 0; });
    items.forEach(function (it, i) { if (ws[i]) { it.style.flex = '0 0 ' + ws[i] + 'px'; it.style.width = ws[i] + 'px'; it.style.minWidth = '0'; } });
    var vp = d.createElement('div'), tr = d.createElement('div'), g1 = d.createElement('div');
    vp.className = 'mq-vp'; tr.className = 'mq-track'; g1.className = 'mq-g';
    items.forEach(function (it) { g1.appendChild(it); });
    var g2 = g1.cloneNode(true);
    g2.setAttribute('aria-hidden', 'true');
    $$(FOCUS, g2).forEach(function (x) { x.setAttribute('tabindex', '-1'); });
    $$('[id]', g2).forEach(function (x) { x.removeAttribute('id'); });
    $$('img', g2).forEach(function (x) { x.setAttribute('loading', 'lazy'); x.removeAttribute('fetchpriority'); });
    // клік по копії = клік по оригіналу (лайтбокс, кнопки); звичайні посилання працюють і так
    g2.addEventListener('click', function (e) {
      var t = e.target.closest && e.target.closest(FOCUS);
      if (!t || !g2.contains(t) || (t.tagName === 'A' && t.getAttribute('href'))) return;
      var o = $$(FOCUS, g1)[$$(FOCUS, g2).indexOf(t)];
      if (o) { e.preventDefault(); e.stopPropagation(); o.click(); }
    }, true);
    tr.appendChild(g1); tr.appendChild(g2); vp.appendChild(tr);
    host.insertBefore(vp, host.firstChild);
    var b = d.createElement('button');
    b.type = 'button'; b.className = 'mq-btn'; b.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-label', TX[0]); b.textContent = '❚❚';
    b.addEventListener('click', function () {
      var p = host.classList.toggle('mq-paused');
      b.setAttribute('aria-pressed', p ? 'true' : 'false'); b.setAttribute('aria-label', TX[p ? 1 : 0]); b.textContent = p ? '▶' : '❚❚';
    });
    host.appendChild(b);
    host.style.setProperty('--mq-gap', gap + 'px');
    var speed = parseFloat(host.getAttribute('data-marquee-speed')) || (host.querySelector('img') ? 32 : 38);
    function dur() { host.style.setProperty('--mq-dur', Math.max(12, Math.round(g1.getBoundingClientRect().width / speed)) + 's'); }
    dur();
    host.classList.add('mq-on');
    st.vp = vp; st.btn = b; st.g1 = g1; host._mq = st;
  }
  function mqOff(host) {
    var st = host._mq; if (!st) return;
    st.items.forEach(function (it, i) { if (st.css[i] == null) it.removeAttribute('style'); else it.setAttribute('style', st.css[i]); host.insertBefore(it, st.vp); });
    host.removeChild(st.vp); host.removeChild(st.btn);
    host.classList.remove('mq-on', 'mq-paused', 'mq-touch', 'mq-off');
    host._mq = null;
  }
  function marquee() {
    if (RM) return;
    var hosts = $$(MQ, main);
    if (!hosts.length) hosts = $$('[data-marquee],.strip,.abg', main); // браузер без :has()
    hosts.forEach(function (host) {
      // стрічку збираємо, лише коли ряд підходить до екрана (не навантажуємо завантаження сторінки)
      // після завантаження шрифтів: ширина ряду (і тривалість циклу) не зміниться посеред руху — без «смикання»
      var go = function () { if (IO) { var lz = new IntersectionObserver(function (es) { if (es[0].isIntersecting) { lz.disconnect(); mqOn(host); } }, { rootMargin: '300px 0px' }); lz.observe(host); } else mqOn(host); };
      if (d.fonts && d.fonts.status !== 'loaded' && d.fonts.ready) d.fonts.ready.then(go); else go();
      var tt;
      host.addEventListener('touchstart', function () { clearTimeout(tt); host.classList.add('mq-touch'); }, { passive: true });
      host.addEventListener('touchend', function () { clearTimeout(tt); tt = setTimeout(function () { host.classList.remove('mq-touch'); }, 2500); }, { passive: true });
      if (IO) new IntersectionObserver(function (es) { host.classList.toggle('mq-off', !es[0].isIntersecting); }, { rootMargin: '100px' }).observe(host);
      if ('ResizeObserver' in W) {
        var rt, w0 = host.clientWidth;
        new ResizeObserver(function () {
          var w = host.clientWidth; if (Math.abs(w - w0) < 2 || !host._mq) return; w0 = w;
          clearTimeout(rt); rt = setTimeout(function () { var p = host.classList.contains('mq-paused'); mqOff(host); mqOn(host); if (p && host._mq) host._mq.btn.click(); }, 200);
        }).observe(host);
      }
    });
  }

  // 4. Акордеон FAQ: у Chrome 131+ висоту плавно анімує CSS (interpolate-size, блок ui-polish); тут — те саме для решти браузерів
  function accordion() {
    if (RM || !W.Element || !Element.prototype.animate) return;
    if (W.CSS && CSS.supports && CSS.supports('interpolate-size', 'allow-keywords')) return;
    d.addEventListener('click', function (e) {
      var s = e.target.closest && e.target.closest('summary'), dt = s && s.parentElement;
      if (!dt || dt.tagName !== 'DETAILS' || !main.contains(dt) || dt._mo) return;
      e.preventDefault();
      var cs = getComputedStyle(dt), start = dt.offsetHeight, opening = !dt.open, end;
      dt.style.overflow = 'hidden'; dt.style.boxSizing = 'border-box';
      if (opening) { dt.open = true; end = dt.offsetHeight; }
      else end = s.offsetHeight + ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce(function (a, k) { return a + (parseFloat(cs[k]) || 0); }, 0);
      var an = dt.animate({ height: [start + 'px', end + 'px'] }, { duration: 450, easing: 'cubic-bezier(.2,.7,.2,1)' });
      dt._mo = an;
      an.onfinish = an.oncancel = function () { if (!opening) dt.open = false; dt.style.overflow = ''; dt.style.boxSizing = ''; dt._mo = null; };
    });
  }

  // 5. «Магнітні» головні кнопки: лише миша (hover + pointer: fine), без prefers-reduced-motion. Кнопка злегка тягнеться за курсором
  // (CSS translate — не зсуває макет, CLS 0). Автоматично — a.btn.main, a.btn-pulse, кнопка відправки форми заявки; для іншого — data-magnet.
  var MG = '[data-magnet],a.btn.main,a.btn-pulse,form#of button[type="submit"],.lq-slot button[type="submit"]';
  function magnet() {
    if (RM || !W.matchMedia || !W.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    var cur = null;
    function off() { if (cur) { cur.style.translate = ''; var c = cur; setTimeout(function () { if (c !== cur) c.classList.remove('mo-mg'); }, 350); cur = null; } }
    d.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse') return;
      var b = e.target.closest && e.target.closest(MG);
      if (b !== cur) { off(); if (b) { cur = b; b.classList.add('mo-mg'); } }
      if (!b) return;
      var r = b.getBoundingClientRect();
      b.style.translate = ((e.clientX - r.left - r.width / 2) * 0.16).toFixed(1) + 'px ' + ((e.clientY - r.top - r.height / 2) * 0.28).toFixed(1) + 'px';
    }, { passive: true });
    d.addEventListener('pointerleave', off);
  }

  [marquee, accordion, magnet].forEach(function (f) { try { f(); } catch (e) {} });
})();
// ── «Перейти до змісту» (a.skip): фокус переходить у <main> (tabindex=-1 ставимо лише тут), наступний Tab — перший елемент змісту
(function () {
  var s = document.querySelector('a.skip[href="#main"]'), m = document.getElementById('main');
  if (!s || !m) return;
  s.addEventListener('click', function () { if (!m.hasAttribute('tabindex')) m.setAttribute('tabindex', '-1'); try { m.focus({ preventScroll: true }); } catch (x) { m.focus(); } });
})();
// ── Кружечок «Зв'язатися» (.mbar[data-one] .mb-tg, tools/site/chrome.py mbar_lead; поруч — кружечок бота a.mb-bot): тап — меню (ряд іконок: Подзвонити, Telegram, WhatsApp, Viber, WeChat; «Залишити номер» — текстом);
// закривається повторним тапом, тапом поза меню, Esc і після вибору пункту. «Залишити номер» прокручує до форми — /assets/lead-form.v1.js.
(function () {
  var d = document, bar = d.querySelector('.mbar[data-one]');
  if (!bar) return;
  var tg = bar.querySelector('.mb-tg');
  function set(v) { bar.classList.toggle('open', v); tg.setAttribute('aria-expanded', v ? 'true' : 'false'); }
  tg.addEventListener('click', function () { set(!bar.classList.contains('open')); if (bar.classList.contains('open')) { var a = bar.querySelector('.mb-menu a'); if (a) try { a.focus({ preventScroll: true }); } catch (e) { } } });
  bar.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('.mb-menu a')) set(false); });
  d.addEventListener('click', function (e) { if (bar.classList.contains('open') && !bar.contains(e.target)) set(false); });
  d.addEventListener('keydown', function (e) { if (e.key === 'Escape' && bar.classList.contains('open')) { set(false); tg.focus(); } });
})();
// ── Пристрої: шапка й нижня панель (.mbar) ховаються при прокрутці вниз і повертаються при прокрутці вгору (телефон ≤767px);
// панель ховається й коли відкрита клавіатура (фокус у полі форми). Стилі — розділ «Пристрої» у site-chrome.v1.css.
(function () {
  var d = document, W = window, h = d.documentElement;
  if (!W.matchMedia) return;
  var mob = W.matchMedia('(max-width:767px)');
  var app = /^\/(?:ozdoba|kabinet|konfigurator)(?:[\/.]|$)/.test(location.pathname); // власні інтерфейси: шапку не ховаємо
  var y0 = W.pageYOffset || 0, acc = 0, raf = 0, hid = false, jump = location.hash.length > 1; // jump — сторінку відкрито з #якорем: перший стрибок не ховає шапку
  function vhNow() { return W.innerHeight || 700; }
  // відкрите меню, список мов або діалог — нічого не ховаємо. Живі колекції замість querySelector на кожному кадрі прокрутки:
  // на сторінках зі сценами (тисячі SVG-вузлів) складний селектор обходив увесь DOM (~20 мс на кадр при CPU×4)
  var cLd = d.getElementsByClassName('sch-ld'), cLb = d.getElementsByClassName('lb'), cSh = d.getElementsByClassName('sheet'), cDg = d.getElementsByTagName('dialog');
  function any(c, f) { for (var i = 0; i < c.length; i++) if (f(c[i])) return true; return false; }
  function isOpen(e) { return e.hasAttribute('open'); }
  function busy() {
    if (h.classList.contains('sch-lock')) return true;
    var ae = d.activeElement; // фокус клавіатури в шапці чи пігулці — їх не ховаємо (WCAG 2.4.7; і на ПК із зумом 200 %+)
    if (ae && ae !== d.body && ae.closest && ae.closest('.sch,.mbar')) return true;
    for (var i = 0, ids = ['lb', 'plb', 'sdlb']; i < 3; i++) { var e = d.getElementById(ids[i]); if (e && e.classList.contains('open')) return true; }
    return any(cLd, isOpen) || any(cDg, isOpen) || any(cLb, function (e) { return e.classList.contains('on'); }) || any(cSh, function (e) { return e.classList.contains('open'); });
  }
  function set(hide) {
    if (hide === hid) return; hid = hide;
    h.classList.toggle('mb-hide', hide);
    if (!app) h.classList.toggle('sch-hide', hide);
  }
  function tick() {
    raf = 0;
    if (!mob.matches) { set(false); return; }
    var y = W.pageYOffset || 0, dy = y - y0, vh = W.innerHeight || 700;
    y0 = y;
    if (jump) { acc = 0; set(false); return; } // стрибок до якоря й довантаження блоків вище — не прокрутка людини
    if (y < 80 || busy()) { acc = 0; set(false); return; }
    if (y + vh >= (d.documentElement.scrollHeight || 0) - 120) { acc = 0; set(false); return; } // кінець сторінки — контакти видно
    acc = (dy > 0) === (acc > 0) ? acc + dy : dy; // накопичуємо рух в одному напрямку (без «тремтіння» від інерції)
    if (acc > 24 && y > vh * 0.5) set(true);
    else if (acc < -36) set(false);
  }
  W.addEventListener('scroll', function () { if (!raf) raf = requestAnimationFrame(tick); }, { passive: true });
  if (jump) ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(function (e) { W.addEventListener(e, function () { jump = false; }, { capture: true, passive: true, once: true }); });
  var on = function () { if (!mob.matches) set(false); };
  mob.addEventListener ? mob.addEventListener('change', on) : mob.addListener(on);
  // фокус у текстовому полі на телефоні = відкрита клавіатура: панель звʼязку не перекриває поле
  var TXT = /^(?:text|tel|email|search|url|number|password|date|datetime-local|month|time|week)$/;
  function isField(el) { return el && (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el.tagName === 'INPUT' && TXT.test(el.type || 'text')) || el.isContentEditable); }
  d.addEventListener('focusin', function (e) { if (isField(e.target)) h.classList.add('mb-kbd'); });
  d.addEventListener('focusout', function () { setTimeout(function () { if (!isField(d.activeElement)) h.classList.remove('mb-kbd'); }, 60); });
  // якір (#zayavka тощо): після переходу шапка й панель видимі
  W.addEventListener('hashchange', function () { acc = 0; set(false); });
  // клавіатура (зокрема ПК із зумом 200 %+, де діє телефонний макет): фокус у схованій шапці чи пігулці — показуємо їх (далі тримає busy())
  d.addEventListener('focusin', function (e) { var t = e.target; if (hid && t && t.closest && t.closest('.sch,.mbar')) { acc = 0; set(false); } });
  // елемент під фокусом опинився під кружечками в куті екрана — трохи прокручуємо, щоб його було видно (WCAG 2.4.11)
  d.addEventListener('focusin', function (e) {
    var t = e.target, b = mob.matches && d.querySelector('.mbar[data-one]'); // обидва кружечки (дзвінок і бот) — прямокутник панелі без меню
    if (!b || !t || !t.getBoundingClientRect || (t.closest && t.closest('.mbar'))) return;
    requestAnimationFrame(function () { // після власної прокрутки браузера до елемента
      if (d.activeElement !== t || hid) return;
      var r = t.getBoundingClientRect(), q = b.getBoundingClientRect();
      if (r.bottom > q.top - 8 && r.top < q.bottom && r.right > q.left && r.left < q.right) W.scrollBy(0, Math.min(r.bottom - q.top + 16, vhNow() / 2));
    });
  });
})();
// ── Компактні блоки: довгі списки на телефоні згорнуті до N пунктів + кнопка «Показати ще» (плавне розкриття).
// Розмітка: data-compact="6" на контейнері (діти — пункти); також автоматично для списків з COMPACT нижче.
// Без JS і на ширших екранах — усе видно. Приклад — /styleguide/#compact.
(function () {
  var d = document, W = window, h = d.documentElement;
  if (!W.matchMedia || !('classList' in h)) return;
  var LG = (h.lang || 'uk').slice(0, 2);
  var TX = ({ uk: ['Показати ще', 'Згорнути'], ru: ['Показать ещё', 'Свернуть'], en: ['Show more', 'Show less'], es: ['Ver más', 'Ver menos'],
              zh: ['显示更多', '收起'], pl: ['Pokaż więcej', 'Zwiń'], de: ['Mehr anzeigen', 'Weniger'], fr: ['Voir plus', 'Réduire'], pt: ['Ver mais', 'Ver menos'], ar: ['عرض المزيد', 'عرض أقل'] })[LG] || ['Show more', 'Show less'];
  var mq = W.matchMedia('(max-width:767px)');
  // автоматично (лише телефон): довгі сітки/списки, що займають кілька екранів
  // фото проєкту (.pg — 20–30 фото на всю ширину), галереї лендингів (.gal), довгі сітки карток (.grid — напр. ЖК за районами)
  var COMPACT = [['main .pg', 6], ['main .gal', 4], ['main .grid:not(#grid)', 6]]; // #grid — каталог Оздоби з власною «Показати ще» (QA5: дві кнопки й CLS)
  var hosts = [];
  [].forEach.call(d.querySelectorAll('[data-compact]'), function (el) { hosts.push([el, parseInt(el.getAttribute('data-compact'), 10) || 6, el.hasAttribute('data-compact-all')]); });
  COMPACT.forEach(function (c) { [].forEach.call(d.querySelectorAll(c[0]), function (el) { if (!el.hasAttribute('data-compact') && !el.closest('[data-c]')) hosts.push([el, c[1], false]); }); });
  if (!hosts.length) return;
  var n = 0;
  function build(host, keep, all) {
    var items = [].filter.call(host.children, function (c) { return c.nodeType === 1 && !/^(SCRIPT|STYLE|TEMPLATE|BUTTON)$/.test(c.tagName) && !c.classList.contains('cmp-more'); });
    if (items.length <= keep + 2) return null; // ховати 1–2 пункти немає сенсу
    var extra = items.slice(keep);
    var id = host.id || ('cmp' + (++n)); host.id = id;
    var b = d.createElement('button');
    b.type = 'button'; b.className = 'cmp-more'; b.setAttribute('aria-controls', id); b.setAttribute('aria-expanded', 'false');
    b.textContent = TX[0] + ' (' + extra.length + ')';
    host.parentNode.insertBefore(b, host.nextSibling);
    var st = { host: host, extra: extra, btn: b, open: false };
    function apply() {
      var cut = (all || mq.matches) && !st.open;
      host.classList.toggle('cmp-cut', cut);
      extra.forEach(function (it) { it.classList.toggle('cmp-x', cut); });
      b.hidden = !(all || mq.matches);
    }
    b.addEventListener('click', function () {
      st.open = !st.open;
      b.setAttribute('aria-expanded', st.open ? 'true' : 'false');
      b.textContent = st.open ? TX[1] : TX[0] + ' (' + extra.length + ')';
      apply();
      if (st.open) {
        extra.forEach(function (it, i) { it.classList.remove('cmp-in'); void it.offsetWidth; it.style.animationDelay = Math.min(i, 8) * 40 + 'ms'; it.classList.add('cmp-in'); });
        var f = extra[0] && extra[0].querySelector('a,button,summary,[tabindex]'); if (f && d.activeElement === b) f.focus({ preventScroll: true });
      } else if (host.getBoundingClientRect().top < 0) host.scrollIntoView({ block: 'start' });
    });
    st.apply = apply; apply();
    return st;
  }
  var list = hosts.map(function (x) { try { return build(x[0], x[1], x[2]); } catch (e) { return null; } }).filter(Boolean);
  var on = function () { list.forEach(function (s) { s.apply(); }); };
  mq.addEventListener ? mq.addEventListener('change', on) : mq.addListener(on);
  W.addEventListener('beforeprint', function () { list.forEach(function (s) { s.host.classList.remove('cmp-cut'); }); });
})();

/* ── Менше стіни тексту (tools/site/ux.py, /styleguide/#ux): іконки заголовків [data-i] і згортання [data-c].
   Розмітку — атрибути — ставить ux.apply() через chrome.py; місце під іконку й кнопку резервує CSS (.js …), тож вставка тут не зсуває макет.
   Згорнутий текст лишається в DOM (пошук, читачі екрана після розгортання), кнопка — <button aria-expanded aria-controls>, Enter/Space. */
(function () {
  /*ux:i18n*/var UXS = "/assets/icons.v1.svg?v=0ad217fd", UXT = {"uk":["Читати далі","Згорнути","Усі питання ({n})","Детальніше про кожен етап","Показати ще ({n})","Весь список ({n})"],"ru":["Читать дальше","Свернуть","Все вопросы ({n})","Подробнее о каждом этапе","Показать ещё ({n})","Весь список ({n})"],"en":["Read more","Show less","All questions ({n})","Details of each stage","Show more ({n})","Full list ({n})"],"es":["Leer más","Mostrar menos","Todas las preguntas ({n})","Detalles de cada etapa","Ver más ({n})","Lista completa ({n})"],"zh":["展开全文","收起","全部问题（{n}）","查看每个阶段详情","显示更多（{n}）","完整清单（{n}）"],"pl":["Czytaj dalej","Zwiń","Wszystkie pytania ({n})","Szczegóły każdego etapu","Pokaż więcej ({n})","Cała lista ({n})"],"de":["Weiterlesen","Weniger anzeigen","Alle Fragen ({n})","Details zu jeder Etappe","Mehr anzeigen ({n})","Ganze Liste ({n})"],"fr":["Lire la suite","Réduire","Toutes les questions ({n})","Détail de chaque étape","Voir plus ({n})","Liste complète ({n})"],"pt":["Ler mais","Mostrar menos","Todas as perguntas ({n})","Detalhes de cada fase","Ver mais ({n})","Lista completa ({n})"],"ar":["اقرأ المزيد","عرض أقل","كل الأسئلة ({n})","تفاصيل كل مرحلة","عرض المزيد ({n})","القائمة كاملة ({n})"]}; /*/ux:i18n*/
  var d = document, W = window, h = d.documentElement, NS = 'http://www.w3.org/2000/svg';
  var LG = (h.lang || 'uk').slice(0, 2), T = UXT[LG] || UXT.en || ['Read more', 'Show less', 'All questions ({n})', 'Step details', 'Show more ({n})', 'Full list ({n})'];
  var RM = W.matchMedia && W.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function $$(s, r) { try { return [].slice.call((r || d).querySelectorAll(s)); } catch (e) { return []; } }
  var n = 0, CS = $$('[data-c]'), PAD = CS.map(function (c) { return getComputedStyle(c).paddingInlineStart; }); // читання — до вставок
  // 1. іконки: <svg class="ic"><use href="спрайт#ключ"> першою дитиною заголовка
  $$('[data-i]').forEach(function (el) {
    if (!/^H[23]$/.test(el.tagName) || (el.firstElementChild && el.firstElementChild.classList.contains('ic'))) return;
    var s = d.createElementNS(NS, 'svg'), u = d.createElementNS(NS, 'use');
    s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
    u.setAttribute('href', UXS + '#' + el.getAttribute('data-i'));
    s.appendChild(u); el.insertBefore(s, el.firstChild);
  });
  // 2. згортання: t — довгий текст, s — описи етапів, q — FAQ (5), g — картки (6), l — список у статті (5)
  var HIDE = { q: ['details', 5], g: ['.grid>*', 6], l: ['li', 5] };
  CS.forEach(function (c, ci) {
    var k = c.getAttribute('data-c'), cnt = 0, lab;
    if (k === 'x') return tile(c);
    if (k === 'h') return lead(c);
    if (k === 'k') return cards(c);
    if (HIDE[k]) {
      var lim = +c.getAttribute('data-cn') || HIDE[k][1]; // data-cn — скільки лишити на виду (FAQ Оздоби — 3)
      cnt = $$(HIDE[k][0], c).filter(function (x) { return k !== 'q' || x.parentNode === c || x.parentNode.parentNode === c; }).length - lim;
      if (k === 'l') cnt = c.querySelectorAll(':scope>*>li').length - HIDE[k][1];
      if (cnt < 1) { c.removeAttribute('data-c'); return; }
    }
    if (k === 't' && !c.querySelector(':scope>p:first-of-type~:is(p,ul,ol,h3,h4,blockquote,dl,.xs-vals)')) { // один абзац, що й так вміщається (широкий екран): кнопка зайва
      var p1 = c.querySelector(':scope>p'); if (p1 && p1.scrollHeight <= p1.clientHeight + 1 && c.getBoundingClientRect().top > (W.innerHeight || 0)) { c.removeAttribute('data-c'); return; }
    }
    lab = function (open) { return open ? T[1] : (k === 't' ? T[0] : k === 's' ? (c.querySelector('ol') ? T[3] : T[0]) : T[{ q: 2, g: 4, l: 5 }[k]].replace('{n}', cnt)); };
    var id = c.id || ('ux-c' + (++n)); c.id = id;
    var b = d.createElement('button');
    b.type = 'button'; b.className = 'c-b'; b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-controls', id);
    b.textContent = lab(false);
    if (PAD[ci]) b.style.insetInlineStart = PAD[ci];
    c.appendChild(b);
    b.addEventListener('click', function () {
      var open = !c.classList.contains('c-o'), h0 = c.offsetHeight;
      c.classList.toggle('c-o', open);
      b.setAttribute('aria-expanded', open ? 'true' : 'false'); b.textContent = lab(open);
      if (!RM && c.animate) {
        var h1 = c.offsetHeight;
        c.style.overflow = 'hidden';
        var an = c.animate({ height: [h0 + 'px', h1 + 'px'] }, { duration: Math.min(700, 280 + Math.abs(h1 - h0) * 0.25), easing: 'cubic-bezier(.2,.7,.2,1)' });
        an.onfinish = an.oncancel = function () { c.style.overflow = ''; };
      }
      if (!open) { var r = c.getBoundingClientRect(); if (r.top < 0) c.scrollIntoView({ block: 'start', behavior: RM ? 'auto' : 'smooth' }); }
    });
  });
  // 3. легкі сторінки: плитка [data-c=x] — H2 стає кнопкою (aria-expanded), тап по плитці розгортає її на всю ширину сітки
  function anim(el, h0) {
    if (RM || !el.animate) return;
    var h1 = el.offsetHeight; el.style.overflow = 'hidden';
    var an = el.animate({ height: [h0 + 'px', h1 + 'px'] }, { duration: Math.min(650, 260 + Math.abs(h1 - h0) * 0.2), easing: 'cubic-bezier(.2,.7,.2,1)' });
    an.onfinish = an.oncancel = function () { el.style.overflow = ''; };
  }
  function tile(c) {
    var h2 = c.querySelector('.xh, h2'); // назва плитки — h3.xh (аудит 29.11.2026; старі сторінки — h2)
    if (!h2) { c.removeAttribute('data-c'); return; }
    var id = c.id || ('ux-c' + (++n)); c.id = id;
    var sec = c.tagName === 'SECTION' ? c : c.parentNode, b = d.createElement('button');
    b.type = 'button'; b.className = 'ux-h'; b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-controls', id);
    while (h2.firstChild) b.appendChild(h2.firstChild);
    h2.appendChild(b);
    // тап (INP, 28.11.2026): перемикання .c-o перераховує стилі ~2 300 вузлів (селектори плиток з :has() і сусідами в сітці main) — на телефоні CPU ×4
    // це 60–90 мс у самому обробнику, і разом з малюванням кадр виходив 208–296 мс. Тому: одразу — лише aria-expanded (шеврон повертається, стан для
    // читача екрана), а розгортання — наступною задачею після цього кадру (як в енкодері сцен); вимір «до», перемикання й утримання заголовка під
    // пальцем — у тій самій задачі, тож сторінка не стрибає. Повторний тап до розгортання лише міняє ціль (c.uxW). Якір / друк — одразу, як і було.
    c.uxSet = function (open, tap) {
      if (tap) {
        if (c.uxW == null && open === c.classList.contains('c-o')) return;
        b.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (c.uxW != null) { c.uxW = open; return; }
        c.uxW = open;
        requestAnimationFrame(function () { setTimeout(function () { var o = c.uxW; c.uxW = null; set(o, true); }, 0); });
        return;
      }
      c.uxW = null; set(open, false);
    };
    function set(open, tap) {
      if (open === c.classList.contains('c-o')) { b.setAttribute('aria-expanded', open ? 'true' : 'false'); return; }
      var h0 = sec.offsetHeight, y0 = b.getBoundingClientRect().top;
      c.classList.toggle('c-o', open); if (sec !== c) sec.classList.toggle('ux-o', open); b.setAttribute('aria-expanded', open ? 'true' : 'false');
      // тап: плитка на всю ширину сітки переїжджає в інший ряд — тримаємо її заголовок там, де був палець (без стрибка)
      if (tap) { var dy = b.getBoundingClientRect().top - y0; if (Math.abs(dy) > 2) W.scrollTo({ top: W.scrollY + dy, behavior: 'instant' }); }
      anim(sec, h0);
      var r = sec.getBoundingClientRect();
      if (!tap && (r.top < 0 || (open && r.top > W.innerHeight * 0.75))) sec.scrollIntoView({ block: 'start', behavior: RM ? 'auto' : 'smooth' });
      else if (tap && b.getBoundingClientRect().top < 0) b.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
    b.addEventListener('click', function () { c.uxSet(!(c.uxW != null ? c.uxW : c.classList.contains('c-o')), true); });
  }
  // компактні картки [data-c=k]: назва + перший рядок; кнопка-шеврон (aria-expanded) або тап по картці — деталі
  function cards(g) {
    $$(':scope>.card', g).forEach(function (cd) {
      var h3 = cd.querySelector('h3'); if (!h3 || cd.children.length < 3) return;
      var id = cd.id || ('ux-k' + (++n)); cd.id = id;
      var b = d.createElement('button');
      b.type = 'button'; b.className = 'ux-k'; b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-controls', id);
      b.setAttribute('aria-label', T[0] + ': ' + h3.textContent.trim());
      cd.appendChild(b); cd.classList.add('ux-kc');
      var t = function () { var o = !cd.classList.contains('c-o'), h0 = cd.offsetHeight; cd.classList.toggle('c-o', o); b.setAttribute('aria-expanded', o ? 'true' : 'false'); anim(cd, h0); };
      b.addEventListener('click', t);
      cd.addEventListener('click', function (e) { if (!e.target.closest('a,button,input,select,textarea')) t(); });
    });
  }
  // лід hero [data-c=h]: один рядок; тап / Enter / Space — увесь текст
  function lead(c) {
    if (!c.closest('.card') && !c.querySelector('.ux-rest,.ux-dup')) return; // лід з одного речення — нічого згортати
    c.setAttribute('role', 'button'); c.tabIndex = 0; c.setAttribute('aria-expanded', 'false');
    var t = function (e) { if (e && e.target.closest && e.target.closest('a')) return; var o = !c.classList.contains('c-o'); c.classList.toggle('c-o', o); c.setAttribute('aria-expanded', o ? 'true' : 'false'); };
    c.addEventListener('click', t);
    c.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); t(); } });
  }
  // якір усередині згорнутої плитки (#faq, посилання «детальніше» тощо) — спершу розгорнути
  function reveal(hash) {
    var el = null; try { el = hash && hash.length > 1 && d.getElementById(decodeURIComponent(hash.slice(1))); } catch (e) { }
    var c = el && el.closest && el.closest('[data-c=x]');
    if (c && c.uxSet && !c.classList.contains('c-o')) c.uxSet(true);
  }
  d.addEventListener('click', function (e) { var a = e.target.closest && e.target.closest('a[href^="#"]'); if (a) reveal(a.getAttribute('href')); }, true);
  W.addEventListener('hashchange', function () { reveal(location.hash); });
  if (location.hash) reveal(location.hash);
  W.addEventListener('beforeprint', function () { $$('[data-c]').forEach(function (c) { c.classList.add('c-o'); if (c.getAttribute('data-c') === 'x' && c.classList.contains('w')) c.parentNode.classList.add('ux-o'); }); });
})();

/* Сцени: спільне керування (Михайло 03.11.2026 — «менш чутливі до колеса» + «самі потрішки прокручуються»).
   casDrive — прогрес sticky-сцени за прокруткою: ≥ ~50vh доріжки на етап (CSS сцен), згладжування (lerp) і обмеження швидкості
   (не швидше за етап / 320 мс), не більше одного етапу за ~330 мс (одне «клацання» колеса — максимум один етап), дрібні дельти
   трекпада (< 0.02 етапу) ігноруються; wheel не перехоплюємо — сторінка гортається як завжди. off — зсув від автопрогравання.
   casAuto — автопрогравання: сцена в кадрі (IntersectionObserver), вкладка видима, людина не чіпає — крок раз на 3.5 с;
   дія в сцені (колесо, клік, тач, клавіша) — пауза 9 с, прокрутка сторінки — 3 с; кнопка ❚❚/▶/↻ (44 px, aria-label; WCAG 2.2.2);
   на останньому етапі — стоп і «Ще раз». prefers-reduced-motion — без автопрогравання й без кнопки. */
(function () {
  var W = window, d = document;
  var RM = W.matchMedia && W.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // що оголошує aria-live енкодера після пробілу/Enter: [на паузі, грає]
  var T2 = { uk: ['Анімацію зупинено', 'Анімація грає'], ru: ['Анимация остановлена', 'Анимация воспроизводится'], en: ['Animation paused', 'Animation playing'],
    es: ['Animación en pausa', 'Animación en curso'], zh: ['动画已暂停', '动画播放中'], pl: ['Animacja wstrzymana', 'Animacja odtwarzana'], de: ['Animation angehalten', 'Animation läuft'],
    fr: ['Animation en pause', 'Animation en cours'], pt: ['Animação em pausa', 'Animação em curso'], ar: ['تم إيقاف الحركة مؤقتًا', 'الحركة قيد التشغيل'] };
  var T = { uk: ['Пауза анімації', 'Відтворити анімацію', 'Ще раз'], ru: ['Пауза анимации', 'Воспроизвести анимацию', 'Ещё раз'],
    en: ['Pause animation', 'Play animation', 'Replay'], es: ['Pausar animación', 'Reproducir animación', 'Repetir'], zh: ['暂停动画', '播放动画', '重播'],
    pl: ['Wstrzymaj animację', 'Odtwórz animację', 'Jeszcze raz'], de: ['Animation anhalten', 'Animation abspielen', 'Nochmal'],
    fr: ['Mettre l’animation en pause', 'Lire l’animation', 'Rejouer'], pt: ['Pausar a animação', 'Reproduzir a animação', 'Repetir'], ar: ['إيقاف الحركة مؤقتًا', 'تشغيل الحركة', 'إعادة'] };
  function now() { return Date.now(); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  // o: {n (число або функція), min (старт, напр. 0.6), raw() → прогрес за прокруткою в етапах або null, render(cur, act), view (елемент для IO)}
  W.casDrive = function (o) {
    var min = o.min || 0, cur = min, raw = null, off = 0, act = -1, tAct = 0, raf = 0, last = 0, live = false, snap = true;
    function N() { return typeof o.n === 'function' ? o.n() : o.n; } // n може змінитися (інша технологія стін — інша кількість етапів)
    function tgt() { return clamp((raw == null ? min : raw) + off, min, N() - 0.001); }
    function read() {
      var r = o.raw(); if (r == null) return;
      if (raw == null || snap) { raw = r; return; }
      var dr = r - raw; if (Math.abs(dr) < 0.02) return; // дрібні дельти трекпада
      raw = r;
      if (off) { var k = Math.min(Math.abs(off), Math.abs(dr) * 0.5); off -= off > 0 ? k : -k; } // зсув автопрогравання тане при прокрутці
    }
    function frame(ts) {
      raf = 0; var t = now(), dt = Math.min(64, last ? t - last : 16); last = t;
      read();
      var g = tgt();
      if (snap) { cur = g; snap = false; act = Math.floor(cur); tAct = t; o.render(cur, act); return; }
      var step = (g - cur) * 0.16, cap = dt / 320; step = clamp(step, -cap, cap);
      var c = cur + step;
      if (Math.abs(g - c) < 0.003) c = g;
      var a = Math.floor(c);
      if (a !== act) {
        if (t - tAct < 330) c = clamp(c, act, act + 0.999); // етап щойно змінився — тримаємо
        else { a = clamp(a, act - 1, act + 1); c = clamp(c, a, a + 0.999); act = a; tAct = t; }
      }
      cur = c; o.render(cur, act);
      if (cur !== g) raf = W.requestAnimationFrame(frame); else last = 0;
    }
    function kick() { if (!raf) raf = W.requestAnimationFrame(frame); }
    W.addEventListener('scroll', function () { if (live) kick(); }, { passive: true });
    W.addEventListener('resize', function () { kick(); }, { passive: true });
    if (o.view && 'IntersectionObserver' in W) new IntersectionObserver(function (es) {
      live = es[es.length - 1].isIntersecting;
      if (!live) { off = 0; snap = true; } // поза кадром — без зсуву; на вході стрибаємо одразу в положення за прокруткою
      kick();
    }).observe(o.view); else live = true;
    return {
      kick: kick,
      act: function () { return act; },
      // крок автопрогравання: +1 етап без прокрутки сторінки (зсув off); false — уже останній
      step: function () { var g = tgt(); if (Math.floor(g) >= N() - 1) return false; off += Math.floor(g) + 1.9 - g; kick(); return true; },
      restart: function () { off = min - (raw == null ? min : raw); snap = true; kick(); },
      reset: function () { off = 0; kick(); }, // перед go(): кнопки ←/→ ведуть прокруткою
      atEnd: function () { return act >= N() - 1; }
    };
  };
  // o: {root, view, host (куди кнопку), before?, cls?, step() → bool, restart(), atEnd()}
  W.casAuto = function (o) {
    if (RM || !o.root) return null;
    var lang = (d.documentElement.lang || 'uk').slice(0, 2), t = T[lang] || T.en, user = false, ended = false, live = false, quiet = now() + 3000, lastStep = 0, iv = 0;
    // компактна сцена головної (o.cmp, за замовчуванням — сторінка з .hx-home; QA 06.11: «проскролили за ~2 с — побачили 1–2 етапи»):
    // грає лише коли кадр видно ≥ 60% (від меншого з кадру й екрана), прокрутка сторінки її не ставить на паузу (сцена від прокрутки не залежить),
    // перший крок — через 1.6 с після входу в кадр; повернулися до сцени після ≥ 4 с поза кадром (або вона дограла) і не чіпали її — знову з 1-го етапу
    var cmp = o.cmp != null ? !!o.cmp : !!d.querySelector('.hx-home'), touched = false, outAt = 0;
    var b = d.createElement('button'); b.type = 'button'; b.className = 'sc-ap' + (o.cls ? ' ' + o.cls : '');
    // Михайло 24.11.2026 «лиши тільки стрілки і лінію прогресу»: видимої кнопки паузи немає (b не вставляємо в DOM);
    // пауза / відтворення / ще раз — пробіл або Enter із фокусом на енкодері (.sc-enc у o.root), стан — у його aria-live
    function enc() { return o.root.querySelector('.sc-enc'); }
    function lab() {
      var k = ended ? 2 : user ? 1 : 0; b.setAttribute('aria-label', t[k]); b.setAttribute('data-st', ended ? 'end' : user ? 'off' : 'on');
      var e = enc(); if (e) e.setAttribute('data-st', ended ? 'end' : user ? 'off' : 'on');
    }
    lab();
    function poke(ms) { quiet = Math.max(quiet, now() + ms); }
    // фаза перехоплення: енкодер (.sc-enc) і кнопки сцен зупиняють спливання своїх клавіш (stopPropagation), а дія людини має глушити автопрогравання 9 с —
    // інакше Home/End на енкодері: стрибок на етап 1, а через ~1 с автопрогравання крокувало далі (етап 2)
    ['pointerdown', 'wheel', 'keydown', 'touchstart'].forEach(function (e) { o.root.addEventListener(e, function () { touched = true; poke(9000); }, { passive: true, capture: true }); });
    if (!cmp) W.addEventListener('scroll', function () { if (live) poke(3000); }, { passive: true });
    function tog() {
      if (ended) { ended = false; user = false; o.restart(); } else user = !user;
      quiet = now() + (user ? 0 : 900); lastStep = now(); lab();
      var e = enc(), sr = e && e.parentNode && e.parentNode.querySelector('.sc-esr'); if (sr) sr.textContent = ended ? '' : user ? (T2[lang] || T2.en)[0] : (T2[lang] || T2.en)[1];
    }
    b.addEventListener('click', tog);
    o.root.addEventListener('keydown', function (e) {
      if ((e.key === ' ' || e.key === 'Enter') && e.target.classList && e.target.classList.contains('sc-enc')) { e.preventDefault(); tog(); }
    });
    function loop() {
      if (ended && !o.atEnd()) { ended = false; lab(); }
      if (!live || user || ended || d.hidden) return;
      var t0 = now(); if (t0 < quiet || t0 - lastStep < 3500) return;
      lastStep = t0;
      if (!o.step()) { ended = true; lab(); }
    }
    function run(v) {
      if (v === live) return;
      live = v; clearInterval(iv); iv = 0;
      if (!v) { outAt = now(); return; }
      if (cmp && !touched && !user && (ended || (outAt && now() - outAt > 4000)) && o.restart) { ended = false; o.restart(); lab(); }
      quiet = now() + (cmp ? 1600 : 1500); lastStep = 0; iv = setInterval(loop, 250);
    }
    if ('IntersectionObserver' in W) new IntersectionObserver(function (es) {
      var e = es[es.length - 1], h = e.boundingClientRect.height, vh = e.rootBounds ? e.rootBounds.height : W.innerHeight;
      if (!cmp) return run(e.intersectionRatio >= 0.5);
      run(e.isIntersecting && h > 0 && e.intersectionRect.height / Math.min(h, vh || h) >= 0.6);
    }, { threshold: [0, 0.25, 0.5, 0.6, 0.75, 0.9, 1] }).observe(o.view || o.root);
    d.addEventListener('visibilitychange', function () { if (!d.hidden) poke(1500); });
    return { poke: poke, btn: b, toggle: tog };
  };
  /* casGest — керування сцен мишею й пальцем (Михайло 05.11 «як тут прокручувати анімацію?», 06.11 «коли наводиш — щоб прокручувалось; коли збоку — проклацувати»):
     усі сцени — компактні на головних і повні sticky на сторінках послуг.
     • колесо/трекпад, коли курсор над кадром сцени (o.zone — сам 3D/SVG-кадр; кадр ≥ 60% видимий) — ±1 етап за жест (≥ 450 мс між кроками;
       інерцію трекпада ковтаємо, довга свідома прокрутка — ще етап раз на ≥ 1 с); на першому/останньому етапі колесо не перехоплюємо — сторінка гортається; поза кадром — теж сторінка.
       Повна sticky-сцена: крок — o.go(i), що плавно прокручує сторінку до позиції етапу на доріжці (casDrive далі веде прогрес за прокруткою, тож
       колесо над кадром і прокрутка поруч — один і той самий стан, без боротьби).
     • клік / тап у лівій або правій чверті кадру (≥ 44 px; RTL — дзеркально) — попередній / наступний етап; на миші — курсор-рука й ледь помітний
       шеврон ‹ › біля краю (reduced-motion — без анімації); кнопки, посилання, поля й панелі o.skip поверх кадру не чіпаємо; після перетягування — не клік.
     • свайп / перетягування мишею ←/→ — етап назад/вперед; ←/→ при фокусі в блоці (o.root).
     • o.orbit (сцени «Будинок/Квартира з нуля», Михайло 23.11.2026 «у кадрі — модель, не етапи»): свайп/перетягування етап НЕ крокує — обертає модель
       (build-anim.v1.js), Shift + ←/→ і Ctrl/⌘ + колесо — теж її; тап у чверті, ←/→, колесо — етапи, як і в решти сцен; шеврон не заходить на кнопки огляду внизу кадру.
     Підказка мовою сторінки — один раз (o.hint), зникає після першої дії (localStorage, з try/catch).
     o: {root, view (де слухаємо), zone? (елемент або функція → кадр; за замовчуванням view), skip? (селектор панелей поверх кадру), go(i), cur() → етап,
         n() → кількість, hint?, before?} */
  var HINT = { uk: ['Етапи: наведіть і прокрутіть колесом або клацніть збоку · програється сама', 'Етапи: свайп або торкніться краю сцени · програється сама'],
    ru: ['Этапы: наведите и прокрутите колесом или кликните сбоку · проигрывается сама', 'Этапы: свайп или коснитесь края сцены · проигрывается сама'],
    en: ['Stages: hover and scroll the wheel, or click a side · plays by itself', 'Stages: swipe or tap a side of the scene · plays by itself'],
    es: ['Etapas: pasa el cursor y gira la rueda, o haz clic en un lado · se reproduce sola', 'Etapas: desliza o toca un lado de la escena · se reproduce sola'],
    zh: ['阶段：悬停并滚动滚轮，或点击两侧 · 自动播放', '阶段：滑动或轻点场景两侧 · 自动播放'],
    pl: ['Etapy: najedź i przewiń kółkiem lub kliknij z boku · odtwarza się sama', 'Etapy: przesuń lub dotknij boku sceny · odtwarza się sama'],
    de: ['Etappen: Maus darüber und Rad drehen oder seitlich klicken · läuft von selbst', 'Etappen: wischen oder seitlich tippen · läuft von selbst'],
    fr: ['Étapes : survolez et tournez la molette, ou cliquez sur un côté · se lit toute seule', 'Étapes : glissez ou touchez un côté de la scène · se lit toute seule'],
    pt: ['Fases: passe o cursor e rode a roda, ou clique num dos lados · reproduz-se sozinha', 'Fases: deslize ou toque num dos lados da cena · reproduz-se sozinha'],
    ar: ['المراحل: مرّر المؤشر وأدر العجلة أو انقر على أحد الجانبين · تعمل تلقائيًا', 'المراحل: اسحب أو المس أحد جانبي المشهد · تعمل تلقائيًا'] };
  // o.orbit — у кадрі модель (сцена «Будинок/Квартира з нуля», build-anim.v1.js, Михайло 23.11.2026): підказка — про поворот і масштаб моделі
  var HINT_O = { uk: ['Потягніть мишкою — поверніть модель · Ctrl + колесо — наблизити', 'Потягніть — поверніть модель · щипок — наблизьте'],
    ru: ['Потяните мышью — поверните модель · Ctrl + колесо — приблизить', 'Потяните — поверните модель · щипок — приблизьте'],
    en: ['Drag with the mouse to turn the model · Ctrl + wheel to zoom', 'Drag to turn the model · pinch to zoom'],
    es: ['Arrastra con el ratón para girar el modelo · Ctrl + rueda para acercar', 'Arrastra para girar el modelo · pellizca para acercar'],
    zh: ['用鼠标拖动可旋转模型 · Ctrl + 滚轮可缩放', '拖动可旋转模型 · 双指捏合可缩放'],
    pl: ['Przeciągnij myszą, aby obrócić model · Ctrl + kółko — przybliżenie', 'Przeciągnij, aby obrócić model · zsuń lub rozsuń palce, aby przybliżyć'],
    de: ['Mit der Maus ziehen – Modell drehen · Strg + Mausrad – zoomen', 'Ziehen – Modell drehen · mit zwei Fingern zoomen'],
    fr: ['Faites glisser avec la souris pour tourner la maquette · Ctrl + molette pour zoomer', 'Faites glisser pour tourner la maquette · pincez pour zoomer'],
    pt: ['Arraste com o rato para rodar o modelo · Ctrl + roda para aproximar', 'Arraste para rodar o modelo · afaste dois dedos para aproximar'],
    ar: ['اسحب بالفأرة لتدوير النموذج · Ctrl + العجلة للتكبير', 'اسحب لتدوير النموذج · باعد بإصبعين للتكبير'] };
  var FINE = W.matchMedia && W.matchMedia('(hover: hover) and (pointer: fine)').matches, CTRL = 'button,a,input,select,textarea,label,summary,[role=button],[role=slider]';
  function seen(v) { try { if (v) W.localStorage.setItem('casScHint', '1'); return W.localStorage.getItem('casScHint') === '1'; } catch (e) { return !!v; } }
  var chev = null; // один шеврон на сторінку (position:fixed у body — без зсуву макета)
  function chv(r, side, y, dis, pad) { // pad — смуга знизу кадру без шеврона (кнопки огляду моделі)
    if (!chev) { chev = d.createElement('span'); chev.className = 'sc-chev'; chev.setAttribute('aria-hidden', 'true'); chev.dir = 'ltr'; d.body.appendChild(chev); }
    if (!r) { chev.classList.remove('is-on'); return; }
    chev.textContent = side < 0 ? '‹' : '›'; chev.classList.toggle('is-dis', !!dis);
    chev.style.left = Math.round(side < 0 ? r.left + 10 : r.right - 54) + 'px';
    chev.style.top = Math.round(Math.max(r.top + 8, Math.min(r.bottom - 52 - (pad || 0), y - 22))) + 'px';
    chev.classList.add('is-on');
  }
  W.casGest = function (o) {
    if (!o || !o.root || !o.view) return null;
    var lang = (d.documentElement.lang || 'uk').slice(0, 2), rtl = d.documentElement.dir === 'rtl', hint = null, x0 = 0, y0 = 0, pid = null, moved = false;
    var tW = 0, tStep = 0, tg = 0, pk = 0, v = o.view;
    function n() { return typeof o.n === 'function' ? o.n() : o.n; }
    function zone() { var z = typeof o.zone === 'function' ? o.zone() : o.zone; return z || v; }
    // поточний етап: одразу після кроку беремо свою ціль (повна сцена ще доїжджає плавною прокруткою — інакше подвійний крок з того самого етапу)
    function cur() { return Date.now() - tStep < 900 ? tg : o.cur(); }
    function step(k) { var c = cur(), t = Math.max(0, Math.min(n() - 1, c + k)); if (t === c) return false; tg = t; tStep = Date.now(); o.go(t); done(); return true; }
    function done() { if (hint) { hint.classList.add('is-off'); var h = hint; hint = null; setTimeout(function () { if (h.parentNode) h.parentNode.removeChild(h); }, 400); } seen(1); }
    if (o.hint && !seen()) {
      hint = d.createElement('p'); hint.className = 'sc-hint'; hint.textContent = o.orbit ? (HINT_O[lang] || HINT_O.en)[FINE ? 0 : 1] : (HINT[lang] || HINT.en)[FINE ? 0 : 1].split(RM ? ' · ' : '\u0000')[0]; // reduced-motion — без «програється сама»
      o.hint.insertBefore(hint, o.before || null);
    }
    // обʼєкти в самому SVG-кадрі з role=button (генплан «Комплексу») — не панелі керування: свайп і клік збоку з них теж крокують
    function off(t) { if (!t || !t.closest) return true; var c = t.closest(CTRL); return !!(c && !(W.SVGElement && c instanceof W.SVGElement)) || !!(o.skip && t.closest(o.skip)); }
    function inZone(t) { var z = zone(); return !!(t && (t === z || (z.contains && z.contains(t)))); }
    // −1 / +1 — лівий/правий край кадру (у напрямку етапів: RTL — дзеркально), 0 — середина
    function edge(e) {
      var r = zone().getBoundingClientRect(), w = r.width, ew = Math.max(44, w * 0.25), x = e.clientX - r.left;
      if (w < 120 || x < 0 || x > w || e.clientY < r.top || e.clientY > r.bottom) return [0, r];
      var s = x < ew ? -1 : x > w - ew ? 1 : 0; return [s, r];
    }
    v.style.touchAction = 'pan-y'; // вертикальний свайп — сторінка, горизонтальний — етапи
    v.addEventListener('pointerdown', function (e) { moved = false; if (e.button || off(e.target)) return; pid = e.pointerId; x0 = e.clientX; y0 = e.clientY; });
    function hov(e) {
      var z = zone(), s = 0, q = null;
      if (n() > 1 && inZone(e.target) && !off(e.target)) { q = edge(e); s = q[0]; }
      if (!s) { z.removeAttribute('data-scz'); chv(null); return; }
      var k = rtl ? -s : s, c = cur(), dis = (k < 0 && c <= 0) || (k > 0 && c >= n() - 1);
      z.setAttribute('data-scz', dis ? 'x' : s < 0 ? 'p' : 'n'); chv(q[1], s, e.clientY, dis, o.orbit ? 52 : 0);
    }
    v.addEventListener('pointermove', function (e) {
      if (pid === e.pointerId && Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) > 10) moved = true;
      if (e.pointerType === 'mouse') hov(e);
    });
    v.addEventListener('pointerleave', function () { zone().removeAttribute('data-scz'); chv(null); });
    W.addEventListener('scroll', function () { if (chev && chev.classList.contains('is-on')) chv(null); }, { passive: true });
    v.addEventListener('pointerup', function (e) {
      if (pid !== e.pointerId) return; pid = null;
      if (o.orbit) return; // перетягування в кадрі обертає модель (build-anim.v1.js), етапи — тап у чверті, ←/→, кнопки
      var dx = e.clientX - x0, dy = e.clientY - y0;
      if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
      step((dx < 0) !== rtl ? 1 : -1);
    });
    v.addEventListener('pointercancel', function () { pid = null; moved = true; });
    v.addEventListener('dragstart', function (e) { e.preventDefault(); });
    // клік збоку — у фазі захоплення: раніше за обробники обʼєктів у кадрі (Комплекс: клік по обʼєкту відкриває його)
    v.addEventListener('click', function (e) {
      if (moved) { moved = false; e.stopPropagation(); e.preventDefault(); return; } // після перетягування — не клік (і не відкриття обʼєкта під пальцем)
      if (n() < 2 || off(e.target) || !inZone(e.target)) return;
      var s = edge(e)[0]; if (!s) return;
      e.stopPropagation(); e.preventDefault();
      step(rtl ? -s : s);
      if (FINE) hov(e); // оновити шеврон: на краю етапів — тьмяний
    }, true);
    v.addEventListener('wheel', function (e) {
      if (e.ctrlKey || (o.orbit && e.metaKey)) return; // масштаб сторінки (o.orbit: масштаб моделі — build-anim.v1.js)
      var dl = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX * (rtl ? -1 : 1) : e.deltaY; if (!dl) return;
      if (n() < 2 || !inZone(e.target) || (o.skip && e.target.closest && e.target.closest(o.skip))) return; // панелі поверх кадру й поза ним — сторінка
      var r = zone().getBoundingClientRect(), vis = (Math.min(r.bottom, W.innerHeight) - Math.max(r.top, 0)) / Math.max(1, Math.min(r.height, W.innerHeight));
      var t = Date.now(), gap = t - tW, c = cur(), k = dl > 0 ? 1 : -1, ad = Math.abs(dl);
      if (gap > 220) pk = 0; pk = Math.max(pk, ad); // новий жест: пік дельти — щоб відрізнити інерцію (дельти згасають) від довгої свідомої прокрутки
      var tail = gap < 220 && t - tStep < 600; // той самий жест щойно зробив крок (до краю) — доковтуємо його хвіст, щоб сторінка не смикнулась
      if (vis < 0.6 || (!tail && ((k < 0 && c <= 0) || (k > 0 && c >= n() - 1)))) { tW = t; return; } // край — сторінка гортається як завжди
      e.preventDefault(); tW = t;
      if (ad < 4 && gap < 200) return; // інерційний хвіст трекпада
      // один жест — один етап; той самий безперервний жест робить ще крок лише через 1 с і лише якщо дельти не згасають (не інерція)
      if (gap > 220 ? t - tStep >= 450 : (t - tStep > 1000 && ad >= pk * 0.5)) step(k);
    }, { passive: false });
    o.root.addEventListener('keydown', function (e) {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || (e.target.closest && e.target.closest('input,select,textarea,.bz-nav,[role=slider]'))) return;
      var k = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!k || (o.orbit && e.shiftKey)) return; // Shift + ←/→ — поворот моделі
      if (rtl) k = -k;
      if (step(k)) e.preventDefault();
    });
    ['click', 'keydown'].forEach(function (t) { o.root.addEventListener(t, function (e) { if (e.target.closest && e.target.closest('button')) done(); }); });
    return { done: done };
  };
  /* casEnc — «енкодер» етапів усіх сцен (Михайло 24.11.2026: «Номери етапів під сценою… лиши тільки стрілки і лінію прогресу» →
     «Тут замість нумерації постав енкодер»): лінія прогресу — повзунок зі шкалою: N тонких поділок (пройдені — латунні), ручка 24 px
     (тап-зона 44 px), яку тягнуть пальцем або мишкою; ручка клацає по етапах (без проміжних положень), тап по лінії — етап, колесо / ←/→ /
     ↑/↓ / Home / End із фокусом — ±1 / перший / останній, пробіл або Enter — пауза автопрогравання (casAuto). role=slider + aria-valuetext
     «Етап 3 з 19: назва»; бульбашка «3 · назва» над ручкою — лише під час перетягування й фокуса з клавіатури. Горизонтальне перетягування
     не гортає сторінку (touch-action: pan-y), вертикальний свайп — прокрутка. Етап міняється лише при зміні індексу й через rAF (INP).
     Поділки й заливка — CSS-градієнти від --n / --f (без N вузлів), ручка — transform від --p. Стилі — scene-ui.v1.css (.sc-enc).
     o: {n, go(i), title(i) → назва етапу, label?}. Повертає {el, set(i, frac?), setN(n)}. */
  var ENC = { uk: ['Етап', 'з'], ru: ['Этап', 'из'], en: ['Stage', 'of'], es: ['Etapa', 'de'], zh: ['阶段', '/'], pl: ['Etap', 'z'], de: ['Etappe', 'von'], fr: ['Étape', 'sur'], pt: ['Fase', 'de'], ar: ['المرحلة', 'من'] };
  W.casEnc = function (o) {
    var lang = (d.documentElement.lang || 'uk').slice(0, 2), w = ENC[lang] || ENC.en, N = 2, cur = -1, ext = 0, extF = null, drag = 0, x0 = 0, y0 = 0, pt = '', want = -1, raf = 0, tw = 0;
    var e = d.createElement('div'), eb, sr = d.createElement('span');
    e.className = 'sc-enc'; e.setAttribute('role', 'slider'); e.tabIndex = 0; e.setAttribute('aria-valuemin', '1'); e.setAttribute('aria-label', o.label || w[0]);
    e.innerHTML = '<span class="sc-et" aria-hidden="true"><i class="sc-ef"></i></span><b class="sc-ek" aria-hidden="true"></b><span class="sc-eb" aria-hidden="true"></span>';
    eb = e.lastChild; sr.className = 'sc-esr'; sr.setAttribute('aria-live', 'polite');
    function rtl() { return d.documentElement.dir === 'rtl'; }
    function nm(i) { return (o.title && o.title(i)) || ''; }
    function setN(n) { N = Math.max(1, n | 0); e.style.setProperty('--n', Math.max(2, N)); e.setAttribute('aria-valuemax', N); cur = -1; }
    function show(i, f) {
      var p = N > 1 ? i / (N - 1) : 1, t = nm(i);
      e.style.setProperty('--p', p.toFixed(4)); e.style.setProperty('--f', Math.max(0, Math.min(1, f != null ? f : p)).toFixed(4));
      if (i === cur) return; cur = i;
      e.setAttribute('aria-valuenow', i + 1);
      e.setAttribute('aria-valuetext', w[0] + ' ' + (i + 1) + ' ' + w[1] + ' ' + N + (t ? ': ' + t : ''));
      eb.textContent = (i + 1) + (t ? ' · ' + t : '');
    }
    function set(i, f) { i = Math.max(0, Math.min(N - 1, i | 0)); ext = i; extF = f; if (!drag) show(i, f); }
    function pick(i) {
      i = Math.max(0, Math.min(N - 1, i)); if (i === cur && i === ext) return;
      show(i); want = i;
      // спершу кадр із ручкою на новому місці, а перебудова сцени — наступною задачею після нього (INP: тап далеко — багато шарів одразу)
      if (!raf) raf = requestAnimationFrame(function () { setTimeout(function () { raf = 0; if (want !== ext) o.go(want); }, 0); });
    }
    function pick2() { if (!raf) raf = requestAnimationFrame(function () { setTimeout(function () { raf = 0; o.go(want); }, 0); }); }
    function at(x) { var r = e.getBoundingClientRect(), k = 12, f = (x - r.left - k) / Math.max(1, r.width - 2 * k); /* доріжка відступає на радіус ручки (--ek) — ручка не обрізається краєм */ if (rtl()) f = 1 - f; return Math.round(Math.max(0, Math.min(1, f)) * (N - 1)); }
    e.addEventListener('pointerdown', function (ev) {
      if (ev.button) return; pt = ev.pointerType; x0 = ev.clientX; y0 = ev.clientY; drag = pt === 'mouse' ? 2 : 1; // тач: спершу 1 — чекаємо, горизонталь це чи прокрутка
      try { e.setPointerCapture(ev.pointerId); } catch (x) { }
      if (drag === 2) { e.classList.add('is-drag'); pick(at(ev.clientX)); ev.preventDefault(); try { e.focus({ preventScroll: true }); } catch (x) { } }
    });
    e.addEventListener('pointermove', function (ev) {
      if (!drag) return;
      if (drag === 1) { var dx = Math.abs(ev.clientX - x0), dy = Math.abs(ev.clientY - y0); if (dx < 6 && dy < 6) return; if (dy > dx) { drag = 0; return; } drag = 2; e.classList.add('is-drag'); }
      pick(at(ev.clientX));
    });
    function end(ev, ok) {
      if (!drag) return;
      if (ok && drag === 1) pick(at(ev.clientX)); // тап без руху — перехід на етап під пальцем
      drag = 0; e.classList.remove('is-drag'); if (want < 0 || want === ext) show(ext, extF);
    }
    e.addEventListener('pointerup', function (ev) { end(ev, 1); });
    e.addEventListener('pointercancel', function (ev) { end(ev, 0); });
    e.addEventListener('lostpointercapture', function (ev) { if (drag) end(ev, 0); });
    e.addEventListener('dragstart', function (ev) { ev.preventDefault(); });
    e.addEventListener('keydown', function (ev) {
      var k = ev.key, r = rtl(), j = k === 'ArrowRight' ? (r ? -1 : 1) : k === 'ArrowLeft' ? (r ? 1 : -1) : k === 'ArrowUp' || k === 'PageUp' ? 1 : k === 'ArrowDown' || k === 'PageDown' ? -1 : 0;
      var c = drag ? cur : ext, t = k === 'Home' ? 0 : k === 'End' ? N - 1 : j ? c + j : -1;
      if (t < 0 || ev.altKey || ev.ctrlKey || ev.metaKey) return;
      ev.preventDefault(); ev.stopPropagation(); // casGest на блоці не робить другого кроку
      if (t >= 0 && t < N && t !== c) { show(t); want = t; pick2(); }
    });
    e.addEventListener('wheel', function (ev) {
      var dl = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX * (rtl() ? -1 : 1) : ev.deltaY; if (!dl || ev.ctrlKey) return;
      var k = dl > 0 ? 1 : -1, t = ext + k; if (t < 0 || t >= N) return; // край — сторінка гортається
      ev.preventDefault(); var n0 = Date.now(); if (n0 - tw < 350) return; tw = n0; show(t); want = t; pick2();
    }, { passive: false });
    setN(o.n); show(0);
    e.__go = function (i) { show(i); want = i; o.go(i); }; // тести (interact.mjs): перейти на етап i
    return { el: e, sr: sr, set: set, setN: setN };
  };
  /* casSide — єдиний вигляд компактних сцен головних (Михайло 08.11.2026 «уніфікований вигляд»): кадр ліворуч, панель праворуч (телефон — під кадром):
     енкодер етапів (casEnc; лічильника «01 / N», рядка номерів і кнопки паузи немає з 24.11.2026), назва й текст етапу (o.cap), ← → (o.nav),
     ціна й одне посилання-заклик (o.foot). Так само виглядає «Будинок з нуля» (.bz-cmp, build-anim.v1.css); стилі — scene-ui.v1.css (.sc-*).
     Повертає upd(i, frac?) — сцена кличе його при зміні етапу.
     o: {stick (стає сіткою), cap, nav, foot?, n, go(i), title(i) → назва етапу} */
  W.casSide = function (o) {
    var side = d.createElement('div'), hd = d.createElement('div'), N = o.n;
    var en = W.casEnc({ n: N, go: o.go, title: function (i) { return o.title ? o.title(i) : ''; }, label: o.title ? o.title(-1) : '' });
    side.className = 'sc-side'; hd.className = 'sc-hd';
    hd.appendChild(en.el); hd.appendChild(en.sr);
    var bb = o.nav.querySelectorAll('button'); // ← → як у «Будинку з нуля» (RTL — віддзеркалює CSS)
    if (bb.length > 1) [[bb[0], 'sc-prev', '←'], [bb[bb.length - 1], 'sc-next', '→']].forEach(function (x) { x[0].classList.add(x[1]); x[0].innerHTML = '<span class="sc-ar" aria-hidden="true">' + x[2] + '</span>'; });
    // стрілки — в одному ряду з енкодером (← енкодер →), як у повних сценах; ряд o.nav лишається в DOM (обробники сцени), видимих кнопок у ньому немає
    if (bb.length > 1) { hd.classList.add('la-nav'); hd.insertBefore(bb[0], en.el); hd.insertBefore(bb[bb.length - 1], en.sr); }
    side.appendChild(hd); side.appendChild(o.cap); side.appendChild(o.nav); if (!o.nav.querySelector('button:not(.sc-ap)')) o.nav.style.display = 'none'; // порожній ряд — у панелі, схований (не лишається зайвим елементом сітки кадру)
    if (o.foot) {
      side.appendChild(o.foot);
      [].forEach.call(o.foot.querySelectorAll('a.btn'), function (a) { a.classList.remove('btn', 'main'); a.classList.add('sc-more'); if (!/→$/.test(a.textContent)) a.textContent += ' →'; });
    }
    o.stick.classList.add('sc-grid'); o.stick.appendChild(side);
    return function upd(i, f) {
      i = Math.max(0, Math.min(N - 1, i));
      en.set(i, f != null ? f : null);
    };
  };
})();

/* Сцени (section.bz[data-js]: «Будинок з нуля», «Ландшафт», «Комплекс», «Ресторан», «Будинок на воді»; префікс bz — .ba зайнятий слайдером «до/після»):
   спільні стилі керування /assets/scene-ui.v1.css і CSS сцен вантажимо лише після першої прокрутки (0 байтів на завантаженні), скрипт сцени — коли блок за ~1.5 екрана.
   Перемикач сцен nav.la-tab — на місці: клік підтягує блок сцени з її сторінки (fetch + DOMParser, той самий origin), ставить його замість
   поточного, переносить перемикач і вантажить JS/CSS сцени; <a href> лишаються для SEO й без JS. Показані сцени живуть у пам'яті — повернення миттєве. */
(function () {
  var W = window, d = document, ss = d.querySelectorAll('section.bz[data-js]'); // кілька сцен на сторінці — кожна свій скрипт
  if (!ss.length) return;
  /*sc:ui*/var SCUI = "/assets/scene-ui.v1.css?v=ddf0ce0a"; /*/sc:ui*/
  var on = 0;
  function css(h) { if (!h || d.querySelector('link[href="' + h + '"]')) return; var l = d.createElement('link'); l.rel = 'stylesheet'; l.href = h; d.head.appendChild(l); }
  function js(s) { var j = d.createElement('script'); j.src = s; j.async = true; j.onerror = function () { [].forEach.call(d.querySelectorAll('section.bz[data-js]'), function (x) { if (x.getAttribute('data-js') === s) x.classList.add('bz-no'); }); }; d.head.appendChild(j); } // скрипт сцени не завантажився — без резерву висоти
  // скрипт сцени (build-anim.v1.js ~50 КБ br, збірка SVG) — лише коли блок ближче ~1.5 екрана (18.11.2026: на телефоні CPU×4 він давав
  // 200–700 мс TBT одразу після першої прокрутки, навіть якщо людина до сцени не догортає); стилі — одразу після першої прокрутки (дешево):
  // скрипт збирає сцену лише після свого CSS і scene-ui.v1.css, а резерв висоти (site-chrome.v1.css) тримає CLS, поки JS ще в дорозі
  var seen = {}, io = null;
  function need(s) { var src = s.getAttribute('data-js'); if (!src || seen[src]) return; seen[src] = 1; js(src); }
  function all() { [].forEach.call(d.querySelectorAll('section.bz[data-js]'), need); }
  function go() {
    W.removeEventListener('scroll', go);
    if (on) return; on = 1;
    W.__casBAs = 1;
    css(SCUI);
    [].forEach.call(ss, function (s) { css(s.getAttribute('data-css')); });
    if (!('IntersectionObserver' in W)) return all();
    io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { io.unobserve(e.target); need(e.target); } });
    }, { rootMargin: '150% 0px 150% 0px' });
    [].forEach.call(ss, function (s) { io.observe(s); });
  }
  if ((W.pageYOffset || 0) > 0) go(); else W.addEventListener('scroll', go, { passive: true });

  var keep = {}; // url#id → блок сцени (живий: після повернення працює без повторного запуску)
  // головні (компактні сцени): перемикач не рухає сторінку — секція тримає висоту найвищої з уже показаних вкладок (H2 і панелі етапів різної
  // довжини давали стрибок до ~70 px на телефоні й ~50 px на ПК); зміна ширини вікна — відлік заново. Спільну базу дає CSS (.hx-home~.bz h2).
  var HM = d.querySelector('.hx-home') ? { w: W.innerWidth, h: 0 } : null;
  if (HM) W.addEventListener('resize', function () {
    if (W.innerWidth === HM.w) return;
    HM.w = W.innerWidth; HM.h = 0;
    [].forEach.call(d.querySelectorAll('section.bz[data-js]'), function (s) { s.style.minHeight = ''; });
  });
  function key(u) { return u.pathname.replace(/\.html$/, '').replace(/\/index$/, '/') + '#' + u.hash.slice(1); }
  function load(u) {
    var k = key(u);
    if (keep[k]) return Promise.resolve(keep[k]);
    return fetch(u.pathname, { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw 0; return r.text(); }).then(function (t) {
      var x = new DOMParser().parseFromString(t, 'text/html').getElementById(u.hash.slice(1));
      if (!x || !x.matches('section.bz[data-js]')) throw 0;
      x = d.importNode(x, true); x.setAttribute('data-sw', ''); x.__new = 1;
      return (keep[k] = x);
    });
  }
  d.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('nav.la-tab a');
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !W.fetch || !W.DOMParser || !W.Promise) return;
    var nav = a.parentNode, sec = nav.closest('section'), u = new URL(a.href, location.href);
    if (!sec || u.origin !== location.origin || !u.hash) return;
    e.preventDefault();
    if (a.hasAttribute('aria-current') || nav.getAttribute('aria-busy') === 'true') return;
    var here = new URL(location.href); here.hash = sec.id;
    if (!keep[key(here)]) keep[key(here)] = sec; // блок, з яким прийшла сторінка — для кнопки «назад» у перемикачі
    if (u.pathname.replace(/\.html$/, '') === here.pathname.replace(/\.html$/, '') && !keep[key(u)]) { var own = d.getElementById(u.hash.slice(1)); if (own && own.matches('section.bz[data-js]')) keep[key(u)] = own; }
    nav.setAttribute('aria-busy', 'true');
    go(); all(); // перемикач — уже біля сцени: її скрипт потрібен зараз
    load(u).then(function (x) {
      var top = nav.getBoundingClientRect().top;
      if (HM) { HM.h = Math.max(HM.h, sec.getBoundingClientRect().height); x.style.minHeight = Math.round(HM.h) + 'px'; }
      var old = x.querySelector('nav.la-tab'); if (old && old !== nav) old.remove();
      var w = x.querySelector('.w') || x; w.insertBefore(nav, w.firstChild);
      [].forEach.call(nav.querySelectorAll('a'), function (b) { if (b === a) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
      if (x !== sec) { sec.parentNode.replaceChild(x, sec); x.classList.remove('la-sw'); void x.offsetWidth; x.classList.add('la-sw'); }
      W.scrollBy({ top: nav.getBoundingClientRect().top - top, behavior: 'instant' }); // перемикач лишається на тому ж місці екрана
      var ar = a.getBoundingClientRect(), nr = nav.getBoundingClientRect(); // телефон: перемикач — ряд із прокруткою; після перенесення в новий блок його прокрутка скидається — активна вкладка знову в кадрі
      if (nav.scrollWidth > nav.clientWidth + 1 && (ar.left < nr.left || ar.right > nr.right)) nav.scrollLeft += ar.left + ar.width / 2 - (nr.left + nr.width / 2);
      if (x.__new) { x.__new = 0; css(x.getAttribute('data-css')); js(x.getAttribute('data-js')); }
      if (W.casLqSlots) try { W.casLqSlots(x); } catch (er) { }
      try { if (W.clarity) W.clarity('event', 'scene_tab'); } catch (er) { }
    }).catch(function () { location.href = a.href; }).then(function () { nav.removeAttribute('aria-busy'); });
  });
})();

/* Портфоліо: тип переходу між сторінками (cross-document View Transitions, Chrome 125+; інші браузери — звичайний перехід).
   /portfolio → /proekty/<slug> — «pf-in», назад — «pf-out», проєкт → проєкт — «pf-next». Анімації — у site-chrome.v1.css. */
(function () {
  var W = window;
  if (!('onpagereveal' in W)) return;
  function k(u) {
    var p = new URL(u).pathname.replace(/\.html$/, '').replace(/^\/[a-z]{2}(?=\/)/, '');
    return /^\/proekty\/[^/]+$/.test(p) ? 'p' : /^\/portfolio\/?$/.test(p) ? 'l' : '';
  }
  W.addEventListener('pagereveal', function (e) {
    var vt = e.viewTransition, a = W.navigation && W.navigation.activation;
    if (!vt || !vt.types || !a || !a.from || !a.entry) return;
    try {
      var f = k(a.from.url), t = k(a.entry.url);
      var ty = f === 'l' && t === 'p' ? 'pf-in' : f === 'p' && t === 'l' ? 'pf-out' : f === 'p' && t === 'p' ? 'pf-next' : '';
      if (ty) vt.types.add(ty);
    } catch (x) { }
  });
})();
/* Фото нижче першого екрана — лише при прокрутці (Михайло 08.11.2026): img[data-srcset] (tools/site/ux.py: плитки LIGHT крім першого ряду,
   банери, тизери; плитки — коротко data-p="<id>:<ширини>" → /img/p/<id>-<w>.webp) вантажимо, коли до кадру лишилось ~350 px, а не за ~1250 px, як нативний lazy Chrome на телефоні. Розмір кадру заданий
   CSS/width·height — CLS 0. data-av — той самий srcset в AVIF (деплой, tools/img/picture.py), якщо браузер його показує. */
(function(){
 var d=document,W=window,l=[].slice.call(d.querySelectorAll('img[data-srcset],img[data-p]'));if(!l.length)return;
 function go(av){
  // data-pn="<id>:<ширини>@<до px>|<sizes>" (tools/site/ux.py _tp_narrow): плитка широка лише на ширших вікнах — тут портретна копія того ж фото
  // коротко: data-p="tl-<id>:<ширини>*" = data-pn="<id>:600,900,1200@759|calc(50vw - 21px)"
  function set(im){var dp=im.getAttribute('data-p')||'',st=/\*$/.test(dp),n=st?[0,dp.split(':')[0].replace(/^tl-/,''),'600,900,1200','759','calc(50vw - 21px)']:
   (im.getAttribute('data-pn')||'').match(/^([^:]+):([\d,]+)@(\d+)\|(.+)$/);dp=dp.replace(/\*$/,'');var x=n&&W.matchMedia&&matchMedia('(max-width:'+n[3]+'px)').matches,
   p=x?[n[1],n[2]]:dp.split(':'),e=x&&av&&im.hasAttribute('data-avn')?'.avif ':'.webp ',
   s=x?p[1].split(',').map(function(w){return '/img/p/'+p[0]+'-'+w+e+w+'w'}).join(','):av&&im.getAttribute('data-av')||im.getAttribute('data-srcset')||
   p[1].split(',').map(function(w){var q=w.split('=');return '/img/p/'+p[0]+'-'+q[0]+'.webp '+(q[1]||q[0])+'w'}).join(',');
   if(x)im.setAttribute('sizes',n[4]);
   ['data-av','data-srcset','data-p','data-pn','data-avn'].forEach(function(a){im.removeAttribute(a)});im.setAttribute('srcset',s)}
  if(!('IntersectionObserver' in W)){l.forEach(set);W.casLazy=set;return}
  // scrollMargin — і в стрічках з горизонтальною прокруткою (портфоліо .xs-proj, 18.11.2026: data-p "<id>:<назва>[=<ширина>],…") наступні кадри — заздалегідь
  // мініатюри галереї /proekty (.pg img[data-srcset]) до цього приховані (display:none — щоб нативний lazy не тягнув малу копію з src): стежимо за клітинкою-посиланням
  var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){var t=e.target;io.unobserve(t);set(t.tagName=='IMG'?t:t.querySelector('img'))}})},{rootMargin:'350px 0px',scrollMargin:'0px 600px'});
  l.forEach(function(im){io.observe(im.parentNode.matches('.pg>a')?im.parentNode:im)});
  W.casLazy=function(im){io.observe(im)}; // копії кадрів стрічок (marquee() в ui-polish.v1.js)
 }
 if(!l.some(function(im){return im.hasAttribute('data-av')})){go(0);return}
 var t=new Image();t.onload=function(){go(t.width>0)};t.onerror=function(){go(0)};
 t.src='data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAAIQAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAAAQAAAAEAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAAKW1kYXQSAAoIGAAGiAhoNCAyExlHh4Yhh5555oAAAJBAyRxhQr4=';
})();
});
/* Теги реклами й аналітики (01.12.2026, tools/track/README.md): GA4, Google Ads, Meta Pixel — ID у блоці track:cfg нижче
   (ЗГЕНЕРОВАНО tools/track/track.py з tools/track/config.json, руками не правити). Порожні ID — нічого не вантажиться й жодного
   запиту до Google/Meta. З ID: Google Consent Mode v2 — default denied (ad_storage, ad_user_data, ad_personalization, analytics_storage);
   gtag.js вантажиться (async, після load в idle) лише після згоди: GA4 — «аналітика» (cas_ck=1), Ads і Meta — «реклама» (cas_ad=1).
   Події: заявка надіслана (cas:lead від lead-form.v1.js, лише після 2xx) → GA4 generate_lead, Ads conversion (GADS_LEAD_LABEL), Meta Lead;
   клік tel: → call_click (+ Ads conversion GADS_CALL_LABEL, якщо є) / Meta Contact; WhatsApp → whatsapp_click / Meta Contact;
   відкриття вікна заявки (cas:lead-open) → begin_lead. call_click і whatsapp_click також ідуть у Clarity (lead_submit/lead_open там уже є). */
(function (W, d) {
  /*track:cfg*/var TRK = {ga4: "", ads: "", lead: "", call: "", px: ""};/*/track:cfg*/
  var G = !!(TRK.ga4 || TRK.ads), ADS = !!(TRK.ads || TRK.px), on = { ga: 0, ads: 0, px: 0 }, gl = 0;
  W.casTrk = { any: G || !!TRK.px, ads: ADS, ga4: !!TRK.ga4 };
  function v(k) { try { return (W.localStorage.getItem(k) || '').charAt(0); } catch (e) { return k === 'cas_ck' ? (W.casCk || {}).v || '' : ''; } }
  function js(src) { var s = d.createElement('script'); s.async = true; s.src = src; d.head.appendChild(s); }
  function gt() { W.gtag.apply(W, arguments); }
  if (G) {
    W.dataLayer = W.dataLayer || [];
    if (!W.gtag) W.gtag = function () { W.dataLayer.push(arguments); };
    gt('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied', wait_for_update: 500 });
    gt('set', 'ads_data_redaction', true);
  }
  function apply() {
    var A = v('cas_ck') === '1' && !!TRK.ga4, M = v('cas_ad') === '1';
    if (G && (gl || A || (M && TRK.ads))) {
      var g = M ? 'granted' : 'denied';
      gt('consent', 'update', { analytics_storage: A ? 'granted' : 'denied', ad_storage: g, ad_user_data: g, ad_personalization: g });
      if (!gl) { gl = 1; gt('js', new Date()); js('https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(TRK.ga4 || TRK.ads)); }
      if (A && !on.ga) { on.ga = 1; gt('config', TRK.ga4); }
      if (M && TRK.ads && !on.ads) { on.ads = 1; gt('config', TRK.ads); }
    }
    on.gaOk = A; on.adsOk = M && on.ads;
    if (TRK.px) {
      if (M && !on.px) {
        on.px = 1;
        if (!W.fbq) {
          var n = W.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
          if (!W._fbq) W._fbq = n; n.push = n; n.loaded = true; n.version = '2.0'; n.queue = [];
          js('https://connect.facebook.net/en_US/fbevents.js');
        }
        W.fbq('init', TRK.px); W.fbq('track', 'PageView');
      } else if (on.px) W.fbq('consent', M ? 'grant' : 'revoke');
    }
    on.pxOk = M && on.px;
  }
  function ga(e, p) { if (on.gaOk) gt('event', e, p || {}); }
  function conv(label) { if (on.adsOk && label) gt('event', 'conversion', { send_to: TRK.ads + '/' + label }); }
  function fb(e, p) { if (on.pxOk) W.fbq('track', e, p || {}); }
  function cl(e) { try { if (W.clarity) W.clarity('event', e); } catch (x) { /* noop */ } }
  d.addEventListener('cas:lead', function (e) { var x = e.detail || {}; ga('generate_lead', { form: x.form || '', service: x.service || '' }); conv(TRK.lead); fb('Lead', { content_name: x.service || '' }); });
  d.addEventListener('cas:lead-open', function (e) { ga('begin_lead', { from: (e.detail || {}).from || '' }); });
  d.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]'); if (!a) return;
    var h = a.getAttribute('href') || '';
    if (/^tel:/i.test(h)) { cl('call_click'); ga('call_click', { link_url: h }); conv(TRK.call); fb('Contact', { method: 'call' }); }
    else if (/^(https?:\/\/(wa\.me|api\.whatsapp\.com|(www\.)?whatsapp\.com)\/|whatsapp:)/i.test(h)) { cl('whatsapp_click'); ga('whatsapp_click', { link_url: h.split('?')[0] }); fb('Contact', { method: 'whatsapp' }); }
  }, true);
  d.addEventListener('cas:consent', apply);
  if (!(G || TRK.px)) return;
  function idle() { (W.requestIdleCallback || function (f) { setTimeout(f, 200); })(apply, { timeout: 3000 }); }
  if (d.readyState === 'complete') idle(); else W.addEventListener('load', idle);
})(window, document);
/* Cookies (Михайло 22.11.2026: «додавай, але Clarity нехай і без згоди працює відразу»; 01.12.2026 — «Прийняти / Лише необхідні / Налаштувати»).
   Clarity — для всіх після першої дії (сніпет CLARITY у <head>, tools/site/chrome.py; стан — window.casCk: ua, v, n, g(), f()), не вантажиться лише
   після відмови від аналітики (cas_ck = "0|дата"). Реклама (Google Ads, Meta) — окремий вибір cas_ad = "1|0|дата", лише коли в track:cfg є їхні ID.
   Плашка: поза Україною (часовий пояс) — доки немає вибору; в Україні — лише коли заповнено хоч один ID тегів (window.casTrk.any) і вибору ще немає;
   після load в idle, position:fixed (без зсуву верстки); поки під нею опинилися б H1 чи кнопки першого екрана — схована; фокус не забирає, Esc нічого не робить.
   Кнопки «Прийняти» (усе) і «Лише необхідні» — однакові; «Налаштувати» — кнопка-посилання в тексті, відкриває перемикачі (необхідні — завжди;
   аналітика; реклама — лише з ID реклами) і «Зберегти». «Cookies» у футері (a[data-ck]) відкриває плашку з поточним станом (і в Україні).
   Сигнал згоди Clarity (consentv2) — ЛИШЕ після явного вибору з аналітикою (мовчання — не згода); відмова — consentv2 denied + consent(false),
   наші _clck/_clsk прибираємо. Після вибору — подія cas:consent (теги вище), атрибуція: «Лише необхідні» стирає постійні копії cas_at.
   Поки плашка видима, html.ck-p додає внизу сторінки місце під неї (кінець футера не ховається). */
(function (W, d) {
  // 0 текст, 1 детальніше, 2 прийняти, 3 лише необхідні, 4 стан увімкн., 5 стан вимкн., 6 налаштувати, 7 зберегти, 8 необхідні, 9 аналітика, 10 реклама, 11 текст із рекламою
  var TX = {
    uk: ['Ми використовуємо cookies для аналітики.', 'Детальніше', 'Прийняти', 'Лише необхідні', 'Аналітика ввімкнена', 'Аналітика вимкнена', 'Налаштувати', 'Зберегти вибір', 'Необхідні — завжди', 'Аналітика', 'Реклама', 'Ми використовуємо cookies для аналітики й реклами.'],
    ru: ['Мы используем cookies для аналитики.', 'Подробнее', 'Принять', 'Только необходимые', 'Аналитика включена', 'Аналитика выключена', 'Настроить', 'Сохранить выбор', 'Необходимые — всегда', 'Аналитика', 'Реклама', 'Мы используем cookies для аналитики и рекламы.'],
    en: ['We use cookies for analytics.', 'Learn more', 'Accept', 'Necessary only', 'Analytics is on', 'Analytics is off', 'Customise', 'Save choice', 'Necessary — always on', 'Analytics', 'Advertising', 'We use cookies for analytics and advertising.'],
    es: ['Usamos cookies para analítica.', 'Más información', 'Aceptar', 'Solo necesarias', 'Analítica activada', 'Analítica desactivada', 'Configurar', 'Guardar selección', 'Necesarias — siempre', 'Analítica', 'Publicidad', 'Usamos cookies para analítica y publicidad.'],
    pl: ['Używamy plików cookies do analityki.', 'Więcej', 'Akceptuję', 'Tylko niezbędne', 'Analityka włączona', 'Analityka wyłączona', 'Ustawienia', 'Zapisz wybór', 'Niezbędne — zawsze', 'Analityka', 'Reklama', 'Używamy plików cookies do analityki i reklamy.'],
    de: ['Wir verwenden Cookies für Analysen.', 'Mehr erfahren', 'Akzeptieren', 'Nur notwendige', 'Analyse aktiv', 'Analyse deaktiviert', 'Anpassen', 'Auswahl speichern', 'Notwendige — immer aktiv', 'Analyse', 'Werbung', 'Wir verwenden Cookies für Analysen und Werbung.'],
    fr: ['Nous utilisons des cookies pour la mesure d’audience.', 'En savoir plus', 'Accepter', 'Nécessaires uniquement', 'Mesure d’audience activée', 'Mesure d’audience désactivée', 'Personnaliser', 'Enregistrer', 'Nécessaires — toujours actifs', 'Mesure d’audience', 'Publicité', 'Nous utilisons des cookies pour la mesure d’audience et la publicité.'],
    pt: ['Utilizamos cookies para análise.', 'Saber mais', 'Aceitar', 'Apenas necessários', 'Análise ativada', 'Análise desativada', 'Personalizar', 'Guardar escolha', 'Necessários — sempre', 'Análise', 'Publicidade', 'Utilizamos cookies para análise e publicidade.'],
    zh: ['我们使用 cookies 进行访问分析。', '了解更多', '接受', '仅必要', '访问分析已开启', '访问分析已关闭', '设置', '保存选择', '必要 — 始终启用', '访问分析', '广告', '我们使用 cookies 进行访问分析和广告。'],
    ar: ['نستخدم ملفات تعريف الارتباط (cookies) للتحليلات.', 'المزيد', 'قبول', 'الضرورية فقط', 'التحليلات مفعّلة', 'التحليلات معطّلة', 'تخصيص', 'حفظ الاختيار', 'الضرورية — دائمًا', 'التحليلات', 'الإعلانات', 'نستخدم ملفات تعريف الارتباط (cookies) للتحليلات والإعلانات.']
  };
  var PP = { uk: '/konfidentsiinist', ru: '/ru/konfidentsialnost', en: '/en/privacy-policy', es: '/es/privacidad', pl: '/pl/polityka-prywatnosci',
    de: '/de/datenschutz', fr: '/fr/confidentialite', pt: '/pt/privacidade', zh: '/zh/privacy', ar: '/ar/privacy' };
  var T = W.casTrk || {}, ADS = !!T.ads;
  var K = 'cas_ck', KA = 'cas_ad', box = null, st = null, opt = null, auto = false, raf = 0;
  function ck() { return W.casCk || null; }
  function get() { try { return (W.localStorage.getItem(K) || '').charAt(0); } catch (e) { return (ck() || {}).v || ''; } }
  function getAd() { try { return (W.localStorage.getItem(KA) || '').charAt(0); } catch (e) { return ''; } }
  function put(k, v) { try { W.localStorage.setItem(k, v + '|' + new Date().toISOString().slice(0, 10)); } catch (e) {} }
  function lang() { var l = (d.documentElement.lang || 'uk').slice(0, 2).toLowerCase(); return TX[l] ? l : 'en'; }
  function grant(ad) { return { ad_Storage: ad && ADS ? 'granted' : 'denied', analytics_Storage: 'granted' }; }
  function el(tag, cls, txt) { var x = d.createElement(tag); if (cls) x.className = cls; if (txt != null) x.textContent = txt; return x; }
  function row(txt, k, dis) {
    var lb = el('label', 'ck-r'), i = el('input'); i.type = 'checkbox';
    if (dis) { i.checked = true; i.disabled = true; } else i.setAttribute('data-k', k);
    lb.appendChild(i); lb.appendChild(el('span', '', txt)); return lb;
  }
  function build() {
    if (box) return box;
    var l = lang(), t = TX[l], a = d.querySelector('a[data-ck]');
    box = el('div', 'ck'); box.setAttribute('role', 'region'); box.setAttribute('aria-label', 'Cookies');
    if (d.querySelector('.mbar[data-one]')) box.classList.add('ck-up'); /* телефон: над пігулкою «Звʼязатися» */
    var p = el('p'), m = el('a', '', t[1]), c = el('button', 'ck-c', t[6]);
    m.href = a ? a.getAttribute('href') : PP[l] + '#cookies';
    c.type = 'button'; c.setAttribute('aria-expanded', 'false');
    st = el('span', 'ck-st'); st.setAttribute('aria-live', 'polite');
    p.appendChild(d.createTextNode((ADS ? t[11] : t[0]) + ' ')); p.appendChild(m); p.appendChild(d.createTextNode(' · ')); p.appendChild(c); p.appendChild(st);
    opt = el('div', 'ck-o'); opt.hidden = true; opt.id = 'ck-o'; c.setAttribute('aria-controls', 'ck-o');
    opt.appendChild(row(t[8], '', true)); opt.appendChild(row(t[9], 'an'));
    if (ADS) opt.appendChild(row(t[10], 'ad'));
    var sv = el('button', 'ck-sv', t[7]); sv.type = 'button'; opt.appendChild(sv);
    sv.addEventListener('click', function () {
      var q = function (k) { var i = opt.querySelector('input[data-k="' + k + '"]'); return !!(i && i.checked); };
      choose(q('an') ? '1' : '0', q('ad'));
    });
    c.addEventListener('click', function () {
      var o = opt.hidden; opt.hidden = !o; c.setAttribute('aria-expanded', String(o));
      if (o) { var i = opt.querySelector('input[data-k]'); if (i) i.focus({ preventScroll: true }); }
      if (box.classList.contains('on')) pad(true);
    });
    var b = el('div', 'ck-b');
    [['1', t[2]], ['0', t[3]]].forEach(function (x) {
      var k = el('button', '', x[1]); k.type = 'button'; k.setAttribute('data-v', x[0]);
      k.addEventListener('click', function () { choose(x[0], x[0] === '1'); }); b.appendChild(k);
    });
    box.appendChild(p); box.appendChild(opt); box.appendChild(b); d.body.appendChild(box);
    return box;
  }
  function pad(on) {
    var h = d.documentElement;
    if (on && box) h.style.setProperty('--ckh', Math.ceil(innerHeight - box.getBoundingClientRect().top + 8) + 'px');
    h.classList.toggle('ck-p', !!on);
  }
  /* H1 і кнопки першого екрана, які плашка зараз накрила б */
  function blocks() {
    var r = box.getBoundingClientRect(), main = d.querySelector('main'), hero = main && main.firstElementChild;
    var els = [].slice.call(d.querySelectorAll('h1')).concat(hero ? [].slice.call(hero.querySelectorAll('a.btn,button,input,select,textarea')) : []);
    return els.some(function (e) {
      // H1 — рядки самого тексту (блок H1 на всю ширину, а текст коротший: hero головних на ПК з 24.11.2026 — увесь екран, H1 унизу ліворуч, плашка — праворуч)
      var qs = [e.getBoundingClientRect()];
      if (e.tagName === 'H1') { var rg = d.createRange(); rg.selectNodeContents(e); qs = [].slice.call(rg.getClientRects()); }
      return qs.some(function (q) { return q.width > 1 && q.height > 1 && q.bottom > r.top && q.top < r.bottom && q.right > r.left && q.left < r.right; });
    });
  }
  function place() {
    raf = 0; if (!box || !auto) return;
    var hide = blocks();
    box.classList.toggle('on', !hide);
  }
  function onScroll() { if (!raf) raf = requestAnimationFrame(place); }
  function sync(manual) {
    var v = get(), a = getAd(), t = TX[lang()], c = ck();
    var all = v === '1' && (!ADS || a === '1'), none = v === '0' && a !== '1';
    [].forEach.call(box.querySelectorAll('.ck-b button'), function (k) { k.setAttribute('aria-pressed', String(k.getAttribute('data-v') === '1' ? all : none)); });
    var ia = opt.querySelector('input[data-k="an"]'), id = opt.querySelector('input[data-k="ad"]');
    if (ia) ia.checked = v === '1' || (v === '' && !!(c && c.ua)); /* в Україні Clarity працює без вибору — так і показуємо */
    if (id) id.checked = a === '1';
    st.textContent = manual ? ' · ' + (v === '0' ? t[5] : t[4]) : ''; /* стан — лише коли відкрили з футера */
  }
  function close() {
    if (!box) return;
    box.classList.remove('on'); auto = false; pad(false);
    if (opt) { opt.hidden = true; box.querySelector('.ck-c').setAttribute('aria-expanded', 'false'); }
    W.removeEventListener('scroll', onScroll); W.removeEventListener('resize', onScroll);
  }
  function choose(v, ad) {
    var c = ck(), back = box && box.contains(d.activeElement);
    put(K, v);
    if (ADS) put(KA, ad ? '1' : '0');
    if (c) {
      c.v = v;
      if (v === '1') { if (W.clarity) W.clarity('consentv2', grant(ad)); c.g(); }
      else {
        c.f('remove');
        if (c.n && W.clarity) { W.clarity('consentv2', { ad_Storage: 'denied', analytics_Storage: 'denied' }); W.clarity('consent', false); }
        var dm = location.hostname.replace(/^www\./, '');
        ['_clck', '_clsk'].forEach(function (n) { ['', ';domain=' + dm, ';domain=.' + dm].forEach(function (x) { d.cookie = n + '=;path=/;max-age=0' + x; }); });
      }
    }
    try { if (W.casAttr) { if (v === '0' && !(ADS && ad)) W.casAttr.forget(); else W.casAttr.keep(); } } catch (x) { /* noop */ }
    try { d.dispatchEvent(new CustomEvent('cas:consent', { detail: { analytics: v === '1', ads: !!(ADS && ad) } })); } catch (x) { /* noop */ }
    close();
    if (back) { var a = d.querySelector('a[data-ck]'); if (a) a.focus(); }
  }
  function show(manual) {
    build(); sync(manual);
    if (manual) { auto = false; box.classList.add('on'); pad(true); var k = box.querySelector('.ck-b button'); if (k) k.focus({ preventScroll: true }); return; }
    auto = true; place(); pad(true);
    W.addEventListener('scroll', onScroll, { passive: true }); W.addEventListener('resize', onScroll, { passive: true });
  }
  d.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-ck]'); if (!a || e.button || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault(); show(true);
  });
  var c = ck();
  if (c && c.v === '1' && W.clarity) W.clarity('consentv2', grant(getAd() === '1')); /* вибір на попередній сторінці — сигнал згоди (у черзі до завантаження тегу); без вибору — жодного сигналу */
  var need = !get() || (ADS && !getAd());
  /* кабінет (свої нижні панелі), вибір уже є, або Україна без тегів реклами/GA4 — плашка лише з футера */
  if (!c || !need || /^\/kabinet/.test(location.pathname) || (c.ua && !T.any)) return;
  function idle() { (W.requestIdleCallback || function (f) { setTimeout(f, 200); })(function () { show(false); }, { timeout: 2500 }); }
  if (d.readyState === 'complete') idle(); else W.addEventListener('load', idle);
})(window, document);
/* Чат на сайті (23.11.2026; Михайло: «не віконце, а іконка»): чат — лише іконка a[data-chat] у рядах месенджерів (меню пігулки «Звʼязатися», футер,
   мобільне меню шапки; рядів під формою й біля неї з 24.11.2026 немає); панель розмови (/assets/chat.v1.{js,css}) вантажиться й відкривається тільки
   після тапу по іконці — сама ніколи. CHAT_PUBLIC (tools/site/flags.py) = True — іконки ставить генератор; поки False — нічого немає, крім
   режиму перевірки ?chat=1 (запамʼятовується в sessionStorage cas_chat): тоді іконки додає цей блок у ті самі ряди. Кабінет — без чату. */
(function (W, d) {
  /*chat:v*/var CHV = {js: "cd836113", css: "f7c4a1f9"};/*/chat:v*/
  var on = false, ss = null;
  try { ss = W.sessionStorage; } catch (e) { /* noop */ }
  if (/[?&]chat=1(?:&|$)/.test(location.search)) { on = true; try { ss.setItem('cas_chat', '1'); } catch (e) { /* noop */ } }
  else try { on = ss.getItem('cas_chat') === '1'; } catch (e) { /* noop */ }
  if (/^\/kabinet/.test(location.pathname) || (!on && !d.querySelector('a[data-chat]'))) return;
  var L = (d.documentElement.lang || 'uk').slice(0, 2).toLowerCase();
  var NAME = { uk: 'Чат з помічником', ru: 'Чат с помощником', en: 'Chat with our assistant', es: 'Chat con el asistente', zh: '与助手聊天', pl: 'Czat z asystentem',
    de: 'Chat mit dem Assistenten', fr: 'Discuter avec l’assistant', pt: 'Chat com o assistente', ar: 'الدردشة مع المساعد' }[L] || 'Chat';
  var st = null;
  function load() {
    if (st) return st;
    st = new Promise(function (ok, no) {
      var l = d.createElement('link'); l.rel = 'stylesheet'; l.href = '/assets/chat.v1.css?v=' + CHV.css; d.head.appendChild(l);
      var s = d.createElement('script'); s.src = '/assets/chat.v1.js?v=' + CHV.js; s.async = true;
      s.onload = function () { var go = function () { ok(W.casChat); }; if (l.sheet) go(); else { l.onload = go; l.onerror = go; } };
      s.onerror = function () { st = null; no(); }; d.head.appendChild(s);
    });
    return st;
  }
  // тап по іконці (делегування: іконки є й у рядах, які скрипти будують пізніше)
  d.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-chat]');
    if (!a) return;
    e.preventDefault();
    attStop();
    load().then(function (c) { if (c) c.open(a); }, function () { location.href = 'https://t.me/+380978667755'; });
  });
  // «блимає» (Михайло 24.11.2026: «іконка "чат з помічником" нехай блимає, привертає увагу»): кружечок бота й іконка чату у футері — клас .ch-on
  // (кільце-хвиля раз на 4 с, CSS «іконка чату блимає» у site-chrome.v1.css), лише поки іконку видно й вкладка активна; назавжди стоп, щойно
  // людина відкрила чат (localStorage cas_chat_seen; є розмова cas_chat — теж); reduced-motion — нічого. Старт — після load в idle.
  var SEEN = 'cas_chat_seen', seen = false, aio = null, ATT = 'a.mb-bot[data-chat],.scf-soc a[data-chat]';
  try { seen = !!(W.localStorage.getItem(SEEN) || W.localStorage.getItem('cas_chat')); } catch (e) { /* noop */ }
  function attEach(f) { [].forEach.call(d.querySelectorAll(ATT), f); }
  function attSync() { attEach(function (a) { a.classList.toggle('ch-on', !seen && !!a._chv && !d.hidden); }); }
  function attStop() {
    if (!seen) { seen = true; try { W.localStorage.setItem(SEEN, '1'); } catch (e) { /* noop */ } }
    if (aio) { aio.disconnect(); aio = null; }
    attSync();
  }
  function attStart() {
    if (seen || aio || !('IntersectionObserver' in W) || (W.matchMedia && W.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    aio = new IntersectionObserver(function (es) { es.forEach(function (x) { x.target._chv = x.isIntersecting; }); attSync(); });
    attEach(function (a) { aio.observe(a); });
    d.addEventListener('visibilitychange', attSync);
  }
  W.casChatSeen = attStop; // панель чату (chat.v1.js) і тести
  // та сама іконка в рядах месенджерів, де її ще немає: у режимі перевірки ?chat=1 — у всіх (як при CHAT_PUBLIC = True — tools/site/flags.py chat_icon),
  // при CHAT_PUBLIC — лише в рядах, які будує lead-form.v1.js (.lq-alt, .of-ct-m біля форми); статичні генератор уже має
  // circle — кружечок бота поруч із кружечком дзвінка в куті телефона (.mbar[data-one] a.mb-bot; іконка — CSS-маска), інакше — іконка ряду
  function icon(circle) {
    var a = d.createElement('a'); a.href = d.getElementById('zayavka') ? '#zayavka' : '#chat'; a.setAttribute('data-chat', ''); a.setAttribute('aria-label', NAME); a.title = NAME;
    a.className = circle ? 'mb-bot' : 'bi bi-chat';
    return a;
  }
  function put() {
    [].forEach.call(d.querySelectorAll('.scf-soc,.sch-mmsg'), function (r) { if (!r.querySelector('a[data-chat]')) r.appendChild(icon(false)); });
    var b = d.querySelector('.mbar[data-one]');
    if (b && !b.querySelector('a.mb-bot')) b.insertBefore(icon(true), b.querySelector('.mb-tg'));
  }
  function start() {
    put(); // рядів біля форми (.lq-alt, .of-ct-m) більше немає (Михайло 24.11.2026) — стежити за DOM не треба
    var go = function () { (W.requestIdleCallback || function (f) { setTimeout(f, 200); })(attStart, { timeout: 2500 }); };
    if (d.readyState === 'complete') go(); else W.addEventListener('load', go);
  }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', start); else start();
})(window, document);
