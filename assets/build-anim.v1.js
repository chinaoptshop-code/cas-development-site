/* CAS — «Будинок з нуля» / «Ремонт з нуля» v2: технологія будівництва й ремонту в ізометричній SVG-сцені за прокруткою. UI-kit: /styleguide/#build-anim-sg.
   Розмітку (section.bz з назвами/описами етапів, слот заявки) ставить tools/site/buildanim.py; тексти всіх матеріалів, етапів і «пирогів» шарів —
   /assets/build-anim.v1.<мова>.json (з tools/site/buildanim_data.py; версії — рядок VER нижче, його оновлює buildanim.py). Цей файл:
   1) коли блок за ~3 екрани — вантажить CSS і JSON, малює сцену кодом (без картинок і бібліотек) і вмикає «закріплена сцена + доріжка прокрутки»;
   2) прокрутка → прогрес 0…N етапів; деталі етапу зʼявляються по черзі (opacity/translate, згладжування rAF), стіни ростуть рядами;
      на «Інженерних мережах» стіни й дах стають напівпрозорими (видно кабелі, труби, теплу підлогу, вентиляцію);
   3) «пиріг» шарів (стіна, покрівля, підлога, фундамент, вікно): наведення / тап / Tab на шар → опис; на телефоні — кнопка «Пиріг шарів» над сценою;
   4) будинок: перемикач технології стін (газоблок / цегла / каркас / брус) — свої етапи й деталі для кожної технології (по 19 етапів — висота блоку не змінюється);
   5) prefers-reduced-motion — без доріжки й руху: статичні кадри, перемикання степером; клавіатура: «Пропустити анімацію», кнопки етапів (←/→, Home/End).
   CTA — спільний /assets/lead-form.v1.js (.lq-slot → data-source «#build-anim»). Слухач прокрутки працює лише поки блок у кадрі. На LCP не впливає. */
(function () {
  /*rates*/ /* ЗГЕНЕРОВАНО tools/site/rates.py — ставки CLAUDE.md [Україна, Європа], null — за кошторисом; руками не правити */
var CAS_RATES = {"reno":[550,850],"office":[350,null],"box":[600,900],"key":[1100,1700],"arch":[12,18],"land":[50,null],"furn":[250,400],"plan":[6,null],"dz":[30,45],"full":[40,null]}, CAS_DMIN = [2500, 4000], CAS_DZ = ["plan", "dz", "full"],
  CAS_HT = {"brick":{"box":[450,700],"key":[1100,1700]},"frame":{"box":[350,550],"key":[950,1500]},"lstk":{"box":[450,700],"key":[1150,1800]},"sip":{"box":[300,450],"key":[750,1200]},"sandwich":{"box":[250,400],"key":[450,700]},"modular":{"box":[300,450],"key":[750,1200]},"timber":{"box":[250,400],"key":[550,850]}}, /* типи будинку: свої ставки коробки / під ключ */
  CAS_LV = {"base":550,"comfort":650,"premium":750}; /* рівні ремонту квартири — лише Україна */
/* ставка регіону: тип будинку t (CAS_HT) замінює ставки коробки / під ключ своїми — і null теж; рівень ремонту t (CAS_LV) — ставку ремонту лише в Україні;
   без типу чи з невідомим — CAS_RATES */
function casRate(k, R, t) { if (k === 'reno' && !R && t && Object.prototype.hasOwnProperty.call(CAS_LV, t)) return CAS_LV[t]; var h = t && Object.prototype.hasOwnProperty.call(CAS_HT, t) ? CAS_HT[t] : null, r = h && Object.prototype.hasOwnProperty.call(h, k) ? h[k] : CAS_RATES[k], v = r ? r[R ? 1 : 0] : null; return typeof v === 'number' ? v : null; }
/* сума рядка: ставка × площа (дизайн — не менше мінімуму), округлена; null — ставки немає (за кошторисом) або площа ≤ 0; t — тип будинку */
function casCost(k, R, a, t) { var i = R ? 1 : 0, v = casRate(k, R, t); if (v == null || !(a > 0) || !isFinite(a)) return null; var s = v * a; if (CAS_DZ.indexOf(k) >= 0) s = Math.max(s, CAS_DMIN[i]); return Math.round(s); }
/* число з поля вводу: кома або крапка, пробіли між тисячами; NaN — не число */
function casParseNum(s) { s = String(s == null ? '' : s).replace(/[\s\u00a0\u202f]/g, '').replace(',', '.'); return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(s) ? +s : NaN; }
/*/rates*/
  var d = document, W = window;
  if (W.__casBA) { if (typeof W.__casBA === 'function') [].forEach.call(d.querySelectorAll('section.bz[data-bz][data-sw]'), W.__casBA); return; } // скрипт уже працює: блок, показаний перемикачем сцен на місці, — запускаємо тут
  W.__casBA = 1;
  var secs = [].slice.call(d.querySelectorAll('section.bz[data-bz]'));
  if (!secs.length || !W.fetch || !W.Promise) return;
  var VER = {"ar.flat":"dd4e8c42","ar.house":"72f5497d","de.flat":"bef66e8c","de.house":"ea8c3b75","en.flat":"d6742522","en.house":"64297f67","es.flat":"a055bd91","es.house":"2981262c","fr.flat":"ccd5f01d","fr.house":"5dcf8861","pl.flat":"095e7c40","pl.house":"eea301c3","pt.flat":"50dec566","pt.house":"7b11d901","ru.flat":"7e279bbf","ru.house":"0173dbc5","uk.flat":"9a5703ba","uk.house":"80a10b51","zh.flat":"fab61a6a","zh.house":"ebb4c404"}; /*ver*/
  var MQ = W.matchMedia && W.matchMedia('(prefers-reduced-motion: reduce)');
  // остання дія людини (тап, клавіша): фонові кроки збірки сцени й доливання шарів чекають ~0.3 с — обробник дії та її перші кадри не діляться потоком зі збіркою
  var lastIn = 0;
  ['pointerdown', 'keydown'].forEach(function (e) { W.addEventListener(e, function () { lastIn = Date.now(); }, { capture: true, passive: true }); });
  function busyIn() { var sg = navigator.scheduling; return Date.now() - lastIn < 300 || !!(sg && sg.isInputPending && sg.isInputPending()); }
  var MOB = W.matchMedia && W.matchMedia('(max-width:767px)');
  var LOW = W.matchMedia && W.matchMedia('(min-width:768px) and (max-height:640px)'); // низький екран ПК-ширини (телефон у ландшафті): налаштування — за кнопкою ⚙, як на телефоні
  // головні (.hx-home): компактна сцена в межах екрана — без довгої sticky-доріжки; етапи крокує автопрогравання (casAuto) і кнопки ←/→ (Михайло 05.11.2026)
  var CMP = !!d.querySelector('.hx-home,.hxl');
  var CZ = CMP && !!d.querySelector('.hxl'); // сторінка послуги (17.12.2026): та сама компактна сцена, а конфігуратор будинку — панеллю поверх кадру за «Налаштувати свій будинок»
  // «Налаштувати свій будинок →» під компактною сценою головної — повна сцена з конфігуратором на сторінці будівництва (tools/site/lang/clusters.json: construction)
  var CFGL = { uk: ['/budivnytstvo-budynkiv-kyiv', 'Налаштувати свій будинок →'], ru: ['/ru/stroitelstvo-domov-kiev', 'Настроить свой дом →'],
    en: ['/en/house-construction', 'Configure your house →'], es: ['/es/construccion-de-casas', 'Configura tu casa →'], zh: ['/zh/house-construction', '定制您的房子 →'],
    pl: ['/pl/budowa-domow', 'Skonfiguruj swój dom →'], de: ['/de/hausbau', 'Eigenes Haus konfigurieren →'], fr: ['/fr/construction-maison', 'Configurer votre maison →'],
    pt: ['/pt/construcao-de-moradias', 'Configurar a sua casa →'], ar: ['/ar/house-construction', 'صمّم منزلك ←'] };
  // ціна «від» у панелі компактної «Квартири» (CLAUDE.md: ремонт від $550/м² = роботи + чорнові матеріали); будинок — ui.cfg.price з даних сцени
  var EST_F = { uk: 'Ремонт — від $550/м² (роботи й чорнові матеріали)', ru: 'Ремонт — от $550/м² (работы и черновые материалы)',
    en: 'Renovation from $550/m² (labour and rough materials)', es: 'Reforma desde $550/m² (mano de obra y materiales de obra gris)', zh: '装修 $550/m² 起（人工和基础材料）',
    pl: 'Remont od $550/m² (robocizna i materiały budowlane)', de: 'Sanierung ab $550/m² (Arbeit und Rohbaumaterial)', fr: 'Rénovation dès $550/m² (main-d’œuvre et matériaux de gros œuvre)',
    pt: 'Remodelação a partir de $550/m² (mão de obra e materiais de obra bruta)', ar: 'التجديد من ‎$550/م² (الأعمال والمواد الأساسية)' };
  function rtl() { return d.documentElement.dir === 'rtl'; }
  var lang = (d.documentElement.lang || 'uk').slice(0, 2); if (!VER[lang + '.house']) lang = 'uk';
  var MATS = ['block', 'brick', 'frame', 'brus'];
  function cl(ev, v) { try { if (W.clarity) W.clarity('event', ev); if (v && W.clarity) W.clarity('set', ev, v); } catch (e) { } } // аналітика: кінець, CTA, матеріал, пиріг
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  /* ---------- ізометрія: x → вправо-вниз, y → вліво-вниз, z → вгору (1 м = K px) ---------- */
  var K = 18, CX = K * 0.8660254, SY = K * 0.5, ZK = K, bb; // квартира — диметрія «згори» (SY, ZK — у build)
  // огляд моделі (Михайло 23.11.2026 «крутити й приближати модельку»): OV — загальна ортогональна проєкція [ax, ay, bx, by, bz, ox, oy]
  // (a = x·ax + y·ay + ox, b = x·bx + y·by + z·bz + oy; рахує orbM()); null — типова ізометрія, рядки розмітки ті самі, що й без огляду.
  // wb — габарити моделі у світі (м): за ними огляд вписує повернуту модель у той самий кадр
  var OV = null, wb = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
  function P(x, y, z) {
    var a, b;
    if (OV) { a = x * OV[0] + y * OV[1] + OV[5]; b = x * OV[2] + y * OV[3] + z * OV[4] + OV[6]; }
    else {
      a = (x - y) * CX; b = (x + y) * SY - z * ZK;
      if (x < wb[0]) wb[0] = x; if (y < wb[1]) wb[1] = y; if (z < wb[2]) wb[2] = z; if (x > wb[3]) wb[3] = x; if (y > wb[4]) wb[4] = y; if (z > wb[5]) wb[5] = z;
    }
    if (a < bb[0]) bb[0] = a; if (b < bb[1]) bb[1] = b; if (a > bb[2]) bb[2] = a; if (b > bb[3]) bb[3] = b;
    return a.toFixed(1) + ',' + b.toFixed(1);
  }
  function vz() { return OV ? -OV[4] : ZK; } // px на метр по вертикалі (силуети, ялини)
  function pp(a) { var o = []; for (var i = 0; i < a.length; i += 3) o.push(P(a[i], a[i + 1], a[i + 2])); return o.join(' '); }
  function pg(c, a) { return '<polygon class="' + c + '" points="' + pp(a) + '"/>'; }
  function pl(c, a) { return '<polyline class="' + c + '" points="' + pp(a) + '"/>'; }
  function ph(c, rings) { // контур з отворами (evenodd)
    return '<path class="' + c + '" fill-rule="evenodd" d="' + rings.map(function (a) { return 'M' + pp(a).replace(/ /g, 'L') + 'Z'; }).join('') + '"/>';
  }
  // прямокутник у площині x=X (грань «r»), y=Y (грань «l»), z=Z (верх «t»)
  function rx(X, y0, y1, z0, z1) { return [X, y0, z0, X, y1, z0, X, y1, z1, X, y0, z1]; }
  function ry(Y, x0, x1, z0, z1) { return [x0, Y, z0, x1, Y, z0, x1, Y, z1, x0, Y, z1]; }
  function rz(Z, x0, x1, y0, y1) { return [x0, y0, Z, x1, y0, Z, x1, y1, Z, x0, y1, Z]; }
  function box(c, x0, x1, y0, y1, z0, z1) { return pg(c + ' t', rz(z1, x0, x1, y0, y1)) + pg(c + ' r', rx(x1, y0, y1, z0, z1)) + pg(c + ' l', ry(y1, x0, x1, z0, z1)); }
  function circ(c, x, y, z, r) { var q = P(x, y, z).split(','); return '<circle class="' + c + '" cx="' + q[0] + '" cy="' + q[1] + '" r="' + r + '"/>'; }
  function txt(c, x, y, z, rot, s) { // rot: 30 — уздовж x, −30 — уздовж y (в огляді — кут проєкції тієї осі)
    var q = P(x, y, z).split(','); if (OV && rot) rot = +(Math.atan2(rot > 0 ? OV[2] : -OV[3], rot > 0 ? OV[0] : -OV[1]) * 180 / Math.PI).toFixed(1);
    return '<text class="' + c + '" transform="translate(' + q[0] + ' ' + q[1] + ') rotate(' + rot + ')">' + esc(s) + '</text>'; }
  function tree(x, y, h, r) { return pl('tk', [x, y, 0, x, y, h]) + circ('cr', x, y, h + r / K * 0.9, r) + circ('cr2', x - 0.25, y + 0.25, h + r / K * 1.2, r * 0.55); }
  function clipO(o, z0, z1) { var a = Math.max(o[2], z0), b = Math.min(o[3], z1); return b - a > 0.02 ? [o[0], o[1], a, b] : null; }
  function range(a, b, st) { var o = []; for (var v = a; v <= b + 1e-6; v += st) o.push(+v.toFixed(3)); return o; }
  // кільце стін (x0..x1, y0..y1, товщина t): in — внутрішні грані дальніх стін (малюються перед інтерʼєром), out — верх і зовнішні грані ближніх (після)
  function ring(c, x0, x1, y0, y1, t, z0, z1, OY, OX) {
    var hy = (OY || []).map(function (o) { o = clipO(o, z0, z1); return o && ry(y1, o[0], o[1], o[2], o[3]); }).filter(Boolean);
    var hx = (OX || []).map(function (o) { o = clipO(o, z0, z1); return o && rx(x1, o[0], o[1], o[2], o[3]); }).filter(Boolean);
    return {
      i: pg(c + ' ir', rx(x0 + t, y0 + t, y1 - t, z0, z1)) + pg(c + ' il', ry(y0 + t, x0 + t, x1 - t, z0, z1)),
      o: ph(c + ' t', [rz(z1, x0, x1, y0, y1), rz(z1, x0 + t, x1 - t, y0 + t, y1 - t)]) + ph(c + ' r', [rx(x1, y0, y1, z0, z1)].concat(hx)) + ph(c + ' l', [ry(y1, x0, x1, z0, z1)].concat(hy))
    };
  }
  // ближні грані (фасадні шари) з отворами, відступ D назовні; tri — фронтон на грані x
  function skin(c, x0, x1, y0, y1, D, z0, z1, OY, OX, tri) {
    var hy = OY.map(function (o) { o = clipO(o, z0, z1); return o && ry(y1 + D, o[0], o[1], o[2], o[3]); }).filter(Boolean);
    var hx = OX.map(function (o) { o = clipO(o, z0, z1); return o && rx(x1 + D, o[0], o[1], o[2], o[3]); }).filter(Boolean);
    return ph(c + ' r', [rx(x1 + D, y0 - D, y1 + D, z0, z1)].concat(hx)) + ph(c + ' l', [ry(y1 + D, x0 - D, x1 + D, z0, z1)].concat(hy)) +
      (tri ? pg(c + ' r', [x1 + D, y0 - D, z1, x1 + D, y1 + D, z1, x1 + D, tri[0], tri[1]]) : '');
  }
  function zig(x0, x1, y0, y1, z, st) { var a = [], f = 0; for (var y = y0; y <= y1 + 1e-6; y += st) { a.push(f ? x1 : x0, y, z, f ? x0 : x1, y, z); f = !f; } return a; }
  /* ---------- деталізація (09.11.2026): накладки з власною заливкою (без класу — CSS сцени їх не перефарбовує), iso-візерунки й градієнти в площинах граней ---------- */
  function fz(f, a, o) { return '<polygon fill="' + f + '"' + (o ? ' opacity="' + o + '"' : '') + ' points="' + pp(a) + '"/>'; }
  function fh(f, rings) { return '<path fill="' + f + '" fill-rule="evenodd" d="' + rings.map(function (a) { return 'M' + pp(a).replace(/ /g, 'L') + 'Z'; }).join('') + '"/>'; }
  function ln(s, w, a) { return '<polyline fill="none" stroke="' + s + '" stroke-width="' + w + '" points="' + pp(a) + '"/>'; }
  function bxf(f, x0, x1, y0, y1, z0, z1) { return fz(f[0], rz(z1, x0, x1, y0, y1)) + fz(f[1], rx(x1, y0, y1, z0, z1)) + fz(f[2], ry(y1, x0, x1, z0, z1)); }
  function ell(f, x, y, z, r, o) { var q = P(x, y, z).split(','); return '<ellipse fill="' + f + '"' + (o ? ' opacity="' + o + '"' : '') + ' cx="' + q[0] + '" cy="' + q[1] + '" rx="' + (r * (OV ? Math.sqrt(OV[0] * OV[0] + OV[1] * OV[1]) : 1.414 * CX)).toFixed(1) + '" ry="' + (r * (OV ? Math.sqrt(OV[2] * OV[2] + OV[3] * OV[3]) : 1.414 * SY)).toFixed(1) + '"/>'; } // коло радіуса r (м) на підлозі / землі
  function dot(f, q, dx, dy, r) { return '<circle fill="' + f + '" cx="' + (+q[0] + dx).toFixed(1) + '" cy="' + (+q[1] + dy).toFixed(1) + '" r="' + r.toFixed(1) + '"/>'; }
  function mx(f, s, e) {
    var m = OV ? (f === 't' ? [OV[0], OV[2], OV[1], OV[3], OV[5], OV[6]] : (f === 'l' ? [OV[0], OV[2], 0, OV[4]] : [OV[1], OV[3], 0, OV[4]]).concat(e || [OV[5], OV[6]])) :
      f === 't' ? [CX, SY, -CX, SY, 0, 0] : f === 'l' ? [CX, SY, 0, -ZK].concat(e || [0, 0]) : [-CX, SY, 0, -ZK].concat(e || [0, 0]); return 'matrix(' + m.map(function (v, i) { return +(i < 4 ? v * s : v).toFixed(3); }).join(' ') + ')'; }
  // візерунок у площині грані: t — верх (x, y), l — y = const (x, z), r — x = const (y, z); s — метрів на одиницю візерунка
  function ip(id, f, s, w, h, body) { return '<pattern id="bz-' + id + '" width="' + w + '" height="' + h + '" patternUnits="userSpaceOnUse" patternTransform="' + mx(f, s) + '">' + body + '</pattern>'; }
  // вертикальний градієнт у площині грані (l: y = pl, r: x = pl) від z0 до z1; st — [[offset, колір, непрозорість], …]
  function lgr(id, f, pl, z0, z1, st) {
    return '<linearGradient id="bz-' + id + '" gradientUnits="userSpaceOnUse" x1="0" y1="' + z0 + '" x2="0" y2="' + z1 + '" gradientTransform="' + mx(f, 1, OV ? (f === 'l' ? [pl * OV[1] + OV[5], pl * OV[3] + OV[6]] : [pl * OV[0] + OV[5], pl * OV[2] + OV[6]]) : f === 'l' ? [-pl * CX, pl * SY] : [pl * CX, pl * SY]) + '">' +
      st.map(function (q) { return '<stop offset="' + q[0] + '" stop-color="' + q[1] + '" stop-opacity="' + q[2] + '"/>'; }).join('') + '</linearGradient>';
  }
  function spk(n, w, h, sd, cols, r0, r1) { var s = ''; for (var i = 0; i < n; i++) { var r = []; for (var j = 0; j < 3; j++) { sd = (sd * 9301 + 49297) % 233280; r.push(sd / 233280); } s += '<circle cx="' + (r[0] * w).toFixed(2) + '" cy="' + (r[1] * h).toFixed(2) + '" r="' + (r0 + (r1 - r0) * r[2]).toFixed(2) + '" fill="' + cols[i % cols.length] + '"/>'; } return s; }
  // нейтральний силует людини (без облич, без імен): h — зріст, м; v — варіант (0 — штани, 1 — пальто)
  var MAN = ['-.11,-.84 .11,-.84 .15,-.78 .155,-.5 .12,-.49 .105,-.68 .095,-.45 .075,0 .02,0 0,-.42 -.02,0 -.075,0 -.095,-.45 -.105,-.68 -.12,-.49 -.155,-.5 -.15,-.78',
    '-.1,-.84 .1,-.84 .14,-.77 .135,-.5 .112,-.5 .115,-.3 .065,-.28 .058,0 .016,0 .01,-.27 -.01,-.27 -.016,0 -.058,0 -.065,-.28 -.115,-.3 -.112,-.5 -.135,-.5 -.14,-.77'];
  function man(x, y, z, h, f, v) {
    var q = P(x, y, z).split(',');
    return ell('rgba(0,0,0,.3)', x + 0.12, y + 0.12, z, 0.22) + '<g fill="' + f + '" transform="translate(' + q[0] + ' ' + q[1] + ') scale(' + (h * vz()).toFixed(1) + ')"><circle cx="0" cy="-.925" r=".072"/><polygon points="' + MAN[v] + '"/></g>';
  }
  // дерево: тінь, стовбур, крона з кількох відтінків (світло зліва-згори); k — ялина
  function tree2(x, y, h, r, k) {
    var s = ell('rgba(0,0,0,.3)', x + 0.35, y + 0.35, 0, r / K * 0.8);
    if (k) {
      var q = P(x, y, 0).split(','), cx = +q[0], by = +q[1];
      s += ln('#3b2e22', 2, [x, y, 0, x, y, 0.5]);
      [[1, 0.42], [0.8, 0.7], [0.58, 0.98]].forEach(function (t, i) {
        var w = r * t[0], b = by - h * vz() * (0.12 + i * 0.26), tp = b - h * vz() * t[1] * 0.62;
        s += '<polygon fill="#22311f" points="' + [cx - w, b, cx + w, b + w * 0.18, cx, tp].map(function (v) { return v.toFixed(1); }).join(' ') + '"/><polygon fill="#30442b" points="' + [cx - w, b, cx - w * 0.1, b + w * 0.1, cx, tp].map(function (v) { return v.toFixed(1); }).join(' ') + '"/>';
      });
      return s;
    }
    var c = P(x, y, h + r / K * 0.9).split(',');
    return s + ln('#4a3a2a', 2.4, [x, y, 0, x, y, h + r / K * 0.4]) + dot('#26331f', c, 0, 0, r) + dot('#1f2b1b', c, r * 0.3, r * 0.28, r * 0.55) + dot('#34462d', c, -r * 0.22, -r * 0.2, r * 0.72) + dot('#46603c', c, -r * 0.38, -r * 0.4, r * 0.38) + dot('#5a744a', c, -r * 0.45, -r * 0.5, r * 0.14);
  }
  function bush(x, y, sz, fl) { // кущ: тінь і 3–4 кулі; fl — квіти
    var c = P(x, y, 0.28 * sz).split(','), r = 7 * sz;
    return ell('rgba(0,0,0,.28)', x + 0.15, y + 0.15, 0, 0.45 * sz) + dot('#24311f', c, 0, 0, r) + dot('#33452c', c, -r * 0.3, -r * 0.25, r * 0.7) + dot('#4b6440', c, -r * 0.45, -r * 0.45, r * 0.32) +
      (fl ? dot(fl, c, r * 0.3, -r * 0.3, 1.3) + dot(fl, c, -r * 0.1, r * 0.25, 1.1) + dot(fl, c, -r * 0.55, r * 0.05, 1.2) : '');
  }

  // візерунки матеріалів в ізометрії: l — грань уздовж x (skewY 30°), r — уздовж y (skewY −30°)
  // візерунок фасаду в ізометрії: l — грань уздовж x (skewY 30°), r — уздовж y (skewY −30°); в огляді — та сама грань у його проєкції
  function skw(f) { return OV ? 'matrix(' + (f === 'l' ? [OV[0], OV[2]] : [-OV[1], -OV[3]]).map(function (v) { return +(v / CX).toFixed(4); }).concat([0, +(-OV[4] / ZK).toFixed(4), +OV[5].toFixed(1), +OV[6].toFixed(1)]).join(' ') + ')' : 'skewY(' + (f === 'l' ? 30 : -30) + ')'; }
  function pats(sc) {
    var o = '';
    function p(id, w, h, fills, paths) {
      ['l', 'r'].forEach(function (f, i) {
        o += '<pattern id="bz-' + id + '-' + f + '" width="' + w + '" height="' + h + '" patternUnits="userSpaceOnUse" patternTransform="' + skw(f) + '">' +
          '<rect width="' + w + '" height="' + h + '" fill="' + fills[i] + '"/>' + paths.map(function (q) { return '<path d="' + q[0] + '" stroke="' + q[1] + '" stroke-width="' + (q[2] || 0.6) + '" fill="none"/>'; }).join('') + '</pattern>';
      });
    }
    // газоблок 600×250: ряди по 4.5 px, кожен 4-й ряд — арматура в штробі (жовта лінія)
    // (09.11: шви контрастніші, блоки різного тону, світла фаска над швом — кладку видно і на телефоні)
    p('block', 18.7, 18, ['#bdb6aa', '#9e978c'], [['M0 2.25h9.35M4.67 15.75h9.35', 'rgba(255,255,255,.08)', 4.4], ['M14 6.75h4.7M0 6.75h4.67M9.35 11.25h9.35', 'rgba(0,0,0,.06)', 4.4],
      ['M0 4.5H18.7M0 9H18.7M0 13.5H18.7M0 4.5V0M9.35 4.5V0M4.67 9V4.5M14 9V4.5M0 13.5V9M9.35 13.5V9M4.67 18V13.5M14 18V13.5', 'rgba(8,7,9,.42)', 0.7], ['M0 5H18.7M0 9.5H18.7M0 14H18.7', 'rgba(255,255,255,.16)', 0.4], ['M0 .5H18.7', '#d9a64e', 0.9]]);
    p('brick', 9, 4.5, ['#9a4a30', '#7d3b26'], [['M0 2.25H9M0 4.5H9M2 0V2.25M6.5 2.25V4.5', 'rgba(232,218,198,.6)', 0.5]]);
    p('brickf', 9, 4.5, ['#c08a5c', '#9f6f48'], [['M0 2.25H9M0 4.5H9M2 0V2.25M6.5 2.25V4.5', 'rgba(250,240,225,.75)', 0.5]]);
    p('wood', 400, 3.6, ['#b07d45', '#8f6236'], [['M0 3.3H400', 'rgba(52,28,10,.7)'], ['M0 3.6H400', 'rgba(232,206,160,.45)', 0.4]]);
    p('board', 400, 4.5, ['#8a6a4e', '#6f533c'], [['M0 4.2H400', 'rgba(20,12,6,.45)']]);
    p('osb', 22.5, 22.5, ['#c9a96e', '#a88a55'], [['M0 22.2H22.5M22.2 0V22.5', 'rgba(60,40,10,.55)'], ['M4 6l3 1M12 4l2 2M6 14l4-1M15 16l2 3M9 10l3 0', 'rgba(110,80,30,.5)', 0.5]]);
    p('wool', 18, 9, ['#d8c46a', '#b9a552'], [['M0 8.7H18M17.7 0V9', 'rgba(90,70,10,.45)'], ['M2 3h4M9 5h5M3 7h3', 'rgba(120,95,20,.35)', 0.4]]);
    p('eps', 18, 9, ['#e9e6df', '#cdc9c1'], [['M0 8.7H18M17.7 0V9', 'rgba(8,7,9,.18)']]);
    p('mb', 30, 12, ['#dfe6ea', '#c3cdd3'], [['M3 6h8M17 6h8', 'rgba(60,90,120,.45)', 0.8]]);
    p('boardv', 4.5, 400, ['#3b3a3c', '#2c2b2d'], [['M4.2 0V400', 'rgba(0,0,0,.55)']]); // барнхаус: вертикальна дошка
    p('boardl', 400, 4.5, ['#d9d6cf', '#bdb9b1'], [['M0 4.2H400', 'rgba(60,55,50,.35)']]); // сканді: світла горизонтальна
    p('stone', 18, 9, ['#8f8a83', '#76716b'], [['M0 4.5H7M10 4.5H18M0 9H18M5 0V4.5M13 0V4.5M2 4.5V9M9 4.5V9M15 4.5V9', 'rgba(30,28,26,.55)', 0.7]]); // шале: камінь по цоколю
    // реалізм: мʼяка тінь на землі, відблиск/тінь схилу покрівлі, бетон, ґрунт — напівпрозорі шари поверх матеріалу
    o += '<linearGradient id="bz-csh" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#050404" stop-opacity=".42"/><stop offset="1" stop-color="#050404" stop-opacity="0"/></linearGradient>' +
      '<linearGradient id="bz-rsh" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".09"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".22"/></linearGradient>' +
      '<pattern id="bz-cc" width="9" height="7" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r=".5" fill="#fff" fill-opacity=".12"/><circle cx="6" cy="4.5" r=".6" fill="#000" fill-opacity=".16"/><circle cx="3.5" cy="5.5" r=".35" fill="#fff" fill-opacity=".09"/></pattern>' +
      '<pattern id="bz-so" width="6" height="5" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".55" fill="#d8c3a0" fill-opacity=".12"/><circle cx="4" cy="3.3" r=".7" fill="#000" fill-opacity=".14"/></pattern>';
    // деталізація 09.11: бетон (плями), ґрунт, газон зі смугами покосу, плитка доріжок, опалубка, цоколь, штукатурка, ламінат — візерунки в площинах граней
    o += '<pattern id="bz-dz-cc" width="31" height="23" patternUnits="userSpaceOnUse">' + spk(9, 31, 23, 5, ['rgba(255,255,255,.022)', 'rgba(0,0,0,.03)', 'rgba(0,0,0,.022)'], 3, 7) + spk(14, 31, 23, 9, ['rgba(0,0,0,.18)', 'rgba(255,255,255,.12)'], 0.3, 0.6) + '</pattern>';
    if (sc === 'flat') {
      var lam = '', J = [0, 2, 4, 1, 3], TN = ['rgba(255,226,180,.065)', 'rgba(0,0,0,.07)', 'rgba(0,0,0,.025)', 'rgba(255,226,180,.035)', 'rgba(60,30,10,.08)', 'rgba(255,226,180,.09)', 'rgba(0,0,0,.05)', 'rgba(255,226,180,.02)', 'rgba(60,30,10,.05)', 'rgba(0,0,0,.095)'];
      J.forEach(function (j, k) {
        lam += '<rect x="' + j + '" y="' + k + '" width="6" height="1" fill="' + TN[k * 2] + '"/><rect x="' + (j + 6) + '" y="' + k + '" width="6" height="1" fill="' + TN[k * 2 + 1] + '"/><rect x="' + (j - 6) + '" y="' + k + '" width="6" height="1" fill="' + TN[k * 2 + 1] + '"/>' +
          '<path d="M' + j + ' ' + k + 'v1M' + (j + 6) + ' ' + k + 'v1" stroke="rgba(40,22,10,.5)" stroke-width=".13"/><path d="M' + (j + 0.6) + ' ' + (k + 0.38) + 'h3.4M' + (j + 7) + ' ' + (k + 0.66) + 'h3M' + (j + 2) + ' ' + (k + 0.8) + 'h2.2" stroke="rgba(50,26,8,.13)" stroke-width=".06"/>';
      });
      o += ip('dz-lam', 't', 0.2, 12, 5, lam + '<path d="M0 0H12M0 1H12M0 2H12M0 3H12M0 4H12" stroke="rgba(40,22,10,.42)" stroke-width=".11"/><path d="M0 .1H12M0 1.1H12M0 2.1H12M0 3.1H12M0 4.1H12" stroke="rgba(255,230,190,.08)" stroke-width=".08"/>');
      return o;
    }
    var jt = function (c, w) { return '<path d="M0 0H4M0 1H4M0 0V1M2 1V2" stroke="' + c + '" stroke-width="' + w + '" fill="none"/>'; };
    o += ip('dz-soil', 't', 0.5, 6, 6, spk(6, 6, 6, 3, ['rgba(120,90,60,.07)', 'rgba(0,0,0,.09)'], 0.5, 1.1) + spk(34, 6, 6, 11, ['rgba(216,195,160,.1)', 'rgba(0,0,0,.26)', 'rgba(160,120,80,.13)', 'rgba(0,0,0,.16)'], 0.03, 0.11)) +
      ip('dz-lawn', 't', 1, 2, 1, '<rect width="1" height="1" fill="rgba(190,230,140,.045)"/>' + spk(26, 2, 1, 5, ['rgba(140,190,100,.22)', 'rgba(0,0,0,.25)', 'rgba(170,210,120,.14)'], 0.02, 0.05)) +
      ip('dz-pave', 't', 0.2, 4, 2, '<rect x="2" width="2" height="1" fill="rgba(255,255,255,.05)"/><rect x="1" y="1" width="2" height="1" fill="rgba(0,0,0,.08)"/>' + jt('rgba(0,0,0,.42)', 0.14)) +
      ['l', 'r'].map(function (f) {
        return ip('dz-fw-' + f, f, 0.15, 24, 1, '<path d="M0 1H24" stroke="rgba(0,0,0,.2)" stroke-width=".07"/>' + spk(6, 24, 1, f === 'l' ? 3 : 7, ['rgba(0,0,0,.2)', 'rgba(255,255,255,.1)'], 0.04, 0.08)) +
          ip('dz-pl-' + f, f, 0.3, 4, 2, '<rect width="2" height="1" fill="rgba(255,255,255,.05)"/><rect x="2" y="1" width="2" height="1" fill="rgba(0,0,0,.07)"/>' + jt('rgba(0,0,0,.4)', 0.05));
      }).join('') +
      '<pattern id="bz-dz-st" width="11" height="9" patternUnits="userSpaceOnUse">' + spk(10, 11, 9, 13, ['rgba(0,0,0,.07)', 'rgba(255,255,255,.12)'], 0.3, 0.55) + '</pattern>';
    return o;
  }

  /* ---------- конфігуратор будинку: стилі (форма даху, ухил, звис, фасадна система, вікна [ширина, низ, верх від підлоги]) ---------- */
  var HS = {
    minimal: { r: 'flat', p: 0, o: 0, f: 'r', w: [2.2, 0.1, 2.5] }, barn: { r: 'gable', p: 42, o: 0.06, f: 'c', w: [1.1, 0.3, 2.45] },
    scandi: { r: 'gable', p: 35, o: 0.5, f: 'c', w: [1.4, 0.85, 2.35] }, classic: { r: 'hip', p: 30, o: 0.55, f: 'r', w: [1.0, 0.7, 2.4] },
    chalet: { r: 'gable', p: 22, o: 1.1, f: 'c', w: [1.6, 0.85, 2.3] }, aframe: { r: 'af', p: 60, o: 0.25, f: 'c', w: [0, 0, 0] }
  };
  var STY = ['minimal', 'barn', 'scandi', 'classic', 'chalet', 'aframe'], TYP = ['one', 'attic', 'two'], SZ = [80, 120, 160, 220, 300];
  // похідні параметри конфігурації (спільні для сцени, пирогів і текстів етапів)
  function hder(C) {
    var Y = HS[C.s] || HS.scandi, AF = Y.r === 'af', TY = AF ? 'attic' : C.t;
    var FS = C.m === 'brus' ? 'w' : C.m === 'frame' ? (Y.f === 'r' ? 'rnd' : 'c') : Y.f === 'c' ? 'clad' : 'r';
    var eff = AF ? 1.4 : TY === 'two' ? 2 : TY === 'attic' ? 1.6 : 1, fp = C.a / eff;
    var D = Math.min(12, Math.max(6, Math.sqrt(fp / 1.45))), W = Math.min(22, Math.max(7, fp / D));
    D = Math.round(D * 2) / 2; W = Math.round(W * 2) / 2;
    return { Y: Y, RF: Y.r, AF: AF, FL: Y.r === 'flat', TY: TY, FS: FS, W: W, D: D, fl: TY === 'two' ? 2 : 1,
      tags: [C.r && Y.r === 'flat' ? 'ter' : '', AF ? 'af' : '', Y.r === 'flat' ? 'flat_' + TY : '', Y.r === 'flat' ? 'flat' : '', TY === 'one' || TY === 'attic' ? TY : '', Y.r === 'hip' ? 'hip' : '', FS === 'clad' || FS === 'rnd' ? FS : ''].filter(Boolean) };
  }
  // сумісність: змінений параметр k має пріоритет, інший поступається (підказка — ключ ui.cfg.h)
  function hfix(C, k) {
    var hint = '', i, r;
    var R = [
      function () { if (C.s === 'aframe' && C.m !== 'frame') return k === 'm' ? ['s', 'scandi', 'af2'] : ['m', 'frame', 'af']; },
      function () { if (C.s === 'aframe' && (C.g || C.r)) return k === 'g' || k === 'r' ? ['s', 'scandi', 'af3'] : [C.g ? 'g' : 'r', C.g ? '' : 0, 'af3']; },
      function () { if (C.s === 'aframe' && C.a > 160) return k === 'a' ? ['s', 'scandi', 'af4'] : ['a', 160, 'af4']; },
      function () { if (C.s === 'aframe' && C.t !== 'attic') return k === 't' ? ['s', 'scandi', 'af5'] : ['t', 'attic', '']; },
      function () { if (C.s === 'minimal' && C.m === 'brus') return k === 'm' ? ['s', 'scandi', 'br'] : ['m', 'block', 'br']; },
      function () { if (C.s === 'minimal' && C.t === 'attic') return k === 't' ? ['s', 'scandi', 'at'] : ['t', 'two', 'at']; },
      function () { if (C.r && C.s !== 'minimal') return k === 'r' ? ['s', 'minimal', 'ter'] : ['r', 0, 'ter2']; },
      function () { if (C.t === 'two' && C.a < 120) return k === 'a' ? ['t', C.s === 'minimal' ? 'one' : 'attic', 'two_a'] : ['a', 120, 'two_t']; },
      function () { if (C.t === 'one' && C.a > 220) return k === 'a' ? ['t', 'two', 'one_a'] : ['a', 220, 'one_t']; }
    ];
    for (var n = 0; n < 6; n++) {
      var ch = 0;
      for (i = 0; i < R.length; i++) { r = R[i](); if (r) { C[r[0]] = r[1]; if (r[2]) hint = r[2]; ch = 1; } }
      if (!ch) break;
    }
    return hint;
  }

  /* ---------- сцена «будинок»: частини в порядку малювання (painter), кожна — етап (ключ + частка), режим, коли зникає ---------- */
  function house(C, S, ui) {
    var mat = C.m, L = [], H = hder(C), Y = H.Y;
    function A(key, fr, v, o) { // key — етап; fr — частка етапу; v — svg або function(k) для «росту»; o: {m:'f'|'d'|'g', h:[ключ, частка], c:'клас'}
      var i = typeof key === 'number' ? key : S(key); if (i < 0 || !v) return;
      o = o || {};
      var e = -1; if (o.h) { var j = S(o.h[0]); if (j >= 0) e = j + (o.h[1] || 0) * 0.6; }
      L.push({ s: i + (fr || 0) * 0.6, v: v, m: typeof v === 'function' ? 'g' : (o.m || 'f'), e: e, c: o.c || '' });
    }
    function B(v, c) { L.push({ s: -9, v: v, m: 'f', e: -1, c: c || '' }); }
    var plate = mat === 'block' || mat === 'frame', brus = mat === 'brus', frame = mat === 'frame', brick = mat === 'brick';
    var AF = H.AF, FL = H.FL, HIP = H.RF === 'hip', two = H.TY === 'two', attic = H.TY === 'attic', one = H.TY === 'one', CL = H.FS === 'clad' || H.FS === 'c';
    var Kk = {
      w1: { block: 'b_w1', brick: 'k_w1', frame: 'f_studs', brus: 'r_walls' }[mat], bl: { block: 'belt1', brick: 'k_belt', frame: 'f_osb', brus: 'r_slab' }[mat],
      sl: { block: 'slab', brick: 'slab', frame: 'f_osb', brus: 'r_slab' }[mat], w2: { block: 'b_w2', brick: 'k_w2', frame: 'f_w2', brus: 'r_w2' }[mat],
      raf: brus ? 'r_rafters' : 'rafters', win: brus ? 'r_win' : 'win', fac: { block: 'fac_b', brick: 'fac_k', frame: 'fac_f', brus: 'r_fin' }[mat],
      fd: plate ? 'pour' : 's_pour', scr: { block: 'screed', brick: 'screed', frame: 'f_fin', brus: 'r_fin' }[mat]
    };
    var gw = C.g ? 4.4 : 0, X0 = 3 + gw, X1 = X0 + H.W, Y0 = 3, Y1 = Y0 + H.D, GX = Math.max(X1 + 3, 20), GY = Math.max(Y1 + 3.5, 15), GZ = -1.2, T = frame ? 0.25 : 0.35;
    var ZP = 0.25, ZB1 = 3.0, ZM = 3.25, ZF2 = 3.5, ZB2 = two ? 5.75 : attic ? ZF2 + 1.0 : ZF2, ZT = two ? 6.0 : attic ? ZB2 + 0.25 : ZF2;
    var O = Y.o, pt = Math.tan((attic && !AF ? Math.max(Y.p, 40) : Y.p) * Math.PI / 180), RY = (Y0 + Y1) / 2, MZ = ZT + 0.15;
    var RZ = FL ? MZ : MZ + (RY - Y0) * pt, tg = pt, EZ = MZ - O * tg;
    if (AF) { EZ = ZP + 0.12; RZ = EZ + (RY - Y0 + O) * pt; MZ = EZ; }
    var zr = function (y) { return y < RY ? MZ + (y - Y0) * tg : MZ + (Y1 - y) * tg; };
    var cx = (X0 + X1) / 2, cy = (Y0 + Y1) / 2;
    // вікна: фасад y = Y1 (OY, двері — п'ятий елемент), бічний фасад x = X1 (OX); осі — за довжиною фасаду
    var OY = [], OX = [], GWN = [];
    if (!AF) {
      var n = Math.max(2, Math.round(H.W / (C.s === 'minimal' ? 3.4 : 2.7))); if (C.s === 'classic' && n % 2 === 0) n++; var sp = H.W / n, ww = Math.min(Y.w[0], sp - 0.6), di = C.s === 'classic' ? Math.floor(n / 2) : n > 2 ? 1 : 0;
      [ZP].concat(two ? [ZF2] : []).forEach(function (z, f) {
        var top = Math.min(z + Y.w[2], (f ? ZB2 : ZB1) - 0.3);
        for (var i = 0; i < n; i++) {
          var c = X0 + sp * (i + 0.5);
          if (!f && i === di) OY.push([c - 0.6, c + 0.6, ZP, ZP + 2.25, 1]);
          else OY.push([c - ww / 2, c + ww / 2, z + (f && C.s === 'minimal' ? 0.6 : Y.w[1]), top]);
        }
      });
      var n2 = Math.max(1, Math.round(H.D / 3.4)), s2 = H.D / n2, w2 = Math.min(Y.w[0], 1.6, s2 - 0.6);
      [ZP].concat(two ? [ZF2] : []).forEach(function (z, f) { for (var i = 0; i < n2; i++) { var c = Y0 + s2 * (i + 0.5); OX.push([c - w2 / 2, c + w2 / 2, z + Math.max(Y.w[1], C.s === 'minimal' ? 0.6 : 0), Math.min(z + Y.w[2], (f ? ZB2 : ZB1) - 0.3)]); } });
      if (attic && RZ - MZ > 1.9) GWN.push([RY - 0.65, RY + 0.65, MZ + 0.15, MZ + Math.min(1.6, RZ - MZ - 0.6)]); // вікно у фронтоні мансарди
    }
    var IX0 = X0 + T, IX1 = X1 - T, IY0 = Y0 + T, IY1 = Y1 - T, Sx0 = X0 - 0.3, Sx1 = X1 + 0.3, Sy0 = Y0 - 0.3, Sy1 = Y1 + 0.3;
    var WC = { block: 'wb', brick: 'wk', frame: 'wf', brus: 'wr' }[mat]; // клас стін за матеріалом
    var snap = { block: 0.25, brick: 0.25, frame: 0.25, brus: 0.2 }[mat];
    var dc = (OY.filter(function (o) { return o[4]; })[0] || [cx - 0.6, cx + 0.6]), dX = (dc[0] + dc[1]) / 2; // вхід
    var GA = C.g === 'g' ? [X0 - gw + 0.3, X0 - 0.12, Math.max(Y0, Y1 - 6.5), Y1, 3.0] : null; // гараж
    var CP = C.g === 'c' ? [X0 - gw + 0.3, X0 - 0.15, Math.max(Y0, Y1 - 6), Y1 + 0.2] : null; // навіс

    /* ── ділянка-діорама: ґрунт у розрізі, сітка */
    var grid = '';
    for (var g = 2; g < GX; g += 2) grid += pl('gd', [g, 0, 0, g, GY, 0]);
    for (g = 2; g < GY; g += 2) grid += pl('gd', [0, g, 0, GX, g, 0]);
    var SO = 'url(#bz-dz-soil)'; // фактура ґрунту поверх заливки
    B(pg('so r', rx(GX, 0, GY, GZ, 0)) + pg('so l', ry(GY, 0, GX, GZ, 0)) + fz('url(#bz-so)', rx(GX, 0, GY, GZ, 0)) + fz('url(#bz-so)', ry(GY, 0, GX, GZ, 0)) + pl('st', [GX, 0, -0.3, GX, GY, -0.3, 0, GY, -0.3]) + pl('st', [GX, 0, -0.85, GX, GY, -0.85, 0, GY, -0.85]) +
      pg('gr', rz(0, 0, GX, 0, GY)) + fz(SO, rz(0, 0, GX, 0, GY)) + grid);
    var ghr = AF ? pg('gh', [X0 - O, RY, RZ, X1 + O, RY, RZ, X1 + O, Y1 + O, EZ, X0 - O, Y1 + O, EZ]) + pg('gh', [X1 + O, Y0 - O, EZ, X1 + O, RY, RZ, X1 + O, Y1 + O, EZ]) :
      FL ? box('gh', X0, X1, Y0, Y1, ZT, ZT + 0.6) : pg('gh', [X0 - O, RY, RZ, X1 + O, RY, RZ, X1 + O, Y1 + O, EZ, X0 - O, Y1 + O, EZ]) + pg('gh', [X1 + O, Y0 - O, EZ, X1 + O, RY, RZ, X1 + O, Y1 + O, EZ]);
    B('<g class="ghost">' + box('gh', Sx0, Sx1, Sy0, Sy1, 0, ZP) + (AF ? '' : box('gh', X0, X1, Y0, Y1, ZP, ZT)) + ghr + (GA ? box('gh', GA[0], GA[1], GA[2], GA[3], 0, GA[4]) : '') + '</g>');

    /* ── котлован / траншеї і шари під фундаментом */
    var PD = -0.8, PX0 = X0 - 1, PX1 = X1 + 1, PY0 = Y0 - 1, PY1 = Y1 + 1;
    if (plate) {
      A('pit', 0, pg('pf', rz(PD, PX0, PX1, PY0, PY1)) + fz(SO, rz(PD, PX0, PX1, PY0, PY1)) + pg('pi r', rx(PX0, PY0, PY1, PD, 0)) + pg('pi l', ry(PY0, PX0, PX1, PD, 0)) + fz('url(#bz-so)', rx(PX0, PY0, PY1, PD, 0)) + fz('url(#bz-so)', ry(PY0, PX0, PX1, PD, 0)) +
        pl('st', [PX0, PY0, -0.3, PX0, PY1, -0.3]) + pl('st', [PX0, PY0, -0.3, PX1, PY0, -0.3]) + // тінь і AO на дні біля дальніх укосів, затемнення низу укосів
        fz('rgba(0,0,0,.22)', [PX0, PY0, PD, PX1, PY0, PD, PX1 - 0.5, PY0 + 0.9, PD, PX0 + 0.9, PY0 + 0.9, PD, PX0 + 0.9, PY1 - 0.5, PD, PX0, PY1, PD]) + fz('rgba(0,0,0,.2)', [PX0, PY0, PD, PX1, PY0, PD, PX1, PY0 + 0.3, PD, PX0 + 0.3, PY0 + 0.3, PD, PX0 + 0.3, PY1, PD, PX0, PY1, PD]) +
        fz('rgba(0,0,0,.18)', rx(PX0 + 0.002, PY0, PY1, PD, PD + 0.3)) + fz('rgba(0,0,0,.18)', ry(PY0 + 0.002, PX0, PX1, PD, PD + 0.3)));
      A('base', 0, pg('geo', rz(PD + 0.01, PX0, PX1, PY0, PY1)));
      A('base', 0.3, pg('sand', rz(-0.5, X0 - 0.8, X1 + 0.8, Y0 - 0.8, Y1 + 0.8)));
      A('base', 0.6, pg('grv', rz(-0.3, X0 - 0.7, X1 + 0.7, Y0 - 0.7, Y1 + 0.7)));
      if (!frame) {
        var hs = ''; range(X0, X1, 1).forEach(function (x) { hs += pl('hsm', [x, Y0 - 0.55, -0.2, x, Y1 + 0.55, -0.2]); });
        A('hydro', 0, pg('prep', rz(-0.23, X0 - 0.6, X1 + 0.6, Y0 - 0.6, Y1 + 0.6)));
        A('hydro', 0.35, pg('hyd', rz(-0.2, X0 - 0.55, X1 + 0.55, Y0 - 0.55, Y1 + 0.55)) + hs);
        var xg = ''; range(Sx0 + 1.2, Sx1 - 0.1, 1.2).forEach(function (x) { xg += pl('xg', [x, Sy0, -0.05, x, Sy1, -0.05]); }); range(Sy0 + 0.6, Sy1 - 0.1, 0.6).forEach(function (y) { xg += pl('xg', [Sx0, y, -0.05, Sx1, y, -0.05]); });
        A('hydro', 0.65, pg('xps', rz(-0.05, Sx0, Sx1, Sy0, Sy1)) + xg);
      } else { // УШП: XPS по дну, L-блоки по краях, труби теплої підлоги й вводи — до бетону
        A('ushp', 0, pg('xps', rz(-0.05, Sx0, Sx1, Sy0, Sy1)));
        A('ushp', 0.35, pl('loop', zig(Sx0 + 0.6, Sx1 - 0.6, Sy0 + 0.6, Sy1 - 0.6, 0, 0.35)) + pl('cwp', [X0 + 3, Sy0 + 0.5, 0, X0 + 3, Sy1 + 1.4, 0]) + pl('sw', [X0 + 6.6 < X1 ? X0 + 6.6 : cx, Sy0 + 1.2, 0, X0 + 6.6 < X1 ? X0 + 6.6 : cx, Sy1 + 1.6, 0]));
      }
      var m1 = '', m2 = '', vy = '';
      range(Sy0 + 0.15, Sy1 - 0.15, 0.4).forEach(function (y) { m1 += pl('rb', [Sx0 + 0.1, y, 0.02, Sx1 - 0.1, y, 0.02]); m2 += pl('rb', [Sx0 + 0.1, y, 0.19, Sx1 - 0.1, y, 0.19]); });
      range(Sx0 + 0.15, Sx1 - 0.15, 0.4).forEach(function (x) { m1 += pl('rb', [x, Sy0 + 0.1, 0.02, x, Sy1 - 0.1, 0.02]); m2 += pl('rb', [x, Sy0 + 0.1, 0.19, x, Sy1 - 0.1, 0.19]); });
      if (!frame) {
        range(X0 + 0.5, X1 - 0.5, 1).forEach(function (x) { vy += pl('vy', [x, Y0 + T / 2, 0.2, x, Y0 + T / 2, 0.95]) + pl('vy', [x, Y1 - T / 2, 0.2, x, Y1 - T / 2, 0.95]); });
        range(Y0 + 0.5, Y1 - 0.5, 1).forEach(function (y) { vy += pl('vy', [X0 + T / 2, y, 0.2, X0 + T / 2, y, 0.95]) + pl('vy', [X1 - T / 2, y, 0.2, X1 - T / 2, y, 0.95]); });
      }
      var fwF = pg('fw r', rx(Sx0 - 0.04, Sy0, Sy1, -0.05, ZP + 0.08)) + pg('fw l', ry(Sy0 - 0.04, Sx0, Sx1, -0.05, ZP + 0.08));
      var fwN = box('fw', Sx1, Sx1 + 0.05, Sy0 - 0.04, Sy1 + 0.05, -0.05, ZP + 0.08) + box('fw', Sx0 - 0.04, Sx1, Sy1, Sy1 + 0.05, -0.05, ZP + 0.08);
      if (frame) { var lb = ring('xpe', Sx0, Sx1, Sy0, Sy1, 0.2, -0.05, ZP, [], []); A('ushp', 0, lb.i); A('ushp', 0.6, m2); }
      else { A('rebar', 0, fwF, { h: [Kk.w1, 0] }); A('rebar', 0, m1); A('rebar', 0.35, m2); }
      A(Kk.fd, 0, function (k) { if (k <= 0) return ''; var z = -0.05 + (ZP + 0.05) * k; return frame ? pg('fd t', rz(Math.max(z, -0.04), Sx0 + 0.2, Sx1 - 0.2, Sy0 + 0.2, Sy1 - 0.2)) : box('fd', Sx0, Sx1, Sy0, Sy1, -0.05, Math.max(z, -0.04)); });
      A(Kk.fd, 0.95, pg('conc', rz(ZP + 0.003, Sx0 + (frame ? 0.2 : 0), Sx1 - (frame ? 0.2 : 0), Sy0 + (frame ? 0.2 : 0), Sy1 - (frame ? 0.2 : 0))), { h: [Kk.scr, 0.5] }); // фактура бетону
      if (!frame) A(Kk.fd, 0.95, fz('url(#bz-dz-fw-r)', rx(Sx1 + 0.003, Sy0, Sy1, -0.05, ZP)) + fz('url(#bz-dz-fw-l)', ry(Sy1 + 0.003, Sx0, Sx1, -0.05, ZP)) + fz('url(#bz-cc)', rx(Sx1 + 0.004, Sy0, Sy1, -0.05, ZP)) + fz('url(#bz-cc)', ry(Sy1 + 0.004, Sx0, Sx1, -0.05, ZP)) +
        fz('url(#bz-dz-cc)', rz(ZP + 0.004, Sx0, Sx1, Sy0, Sy1)), { h: [Kk.scr, 0.5] }); // відбитки опалубки й пори бетону
      if (frame) A('ushp', 0, lb.o); else { A('rebar', 0.65, vy, { h: [Kk.w1, 0.4] }); A('rebar', 0, fwN, { h: [Kk.w1, 0] }); }
      A(Kk.w1, 0, ph('bf', [rz(0, PX0, PX1, PY0, PY1), rz(0, Sx0, Sx1, Sy0, Sy1)]) + fh(SO, [rz(0, PX0, PX1, PY0, PY1), rz(0, Sx0, Sx1, Sy0, Sy1)]) + // засипка + AO по контакту плити з ґрунтом
        fz('rgba(0,0,0,.34)', [Sx0, Sy1, 0, Sx1, Sy1, 0, Sx1, Sy0, 0, Sx1 + 0.2, Sy0 + 0.2, 0, Sx1 + 0.2, Sy1 + 0.2, 0, Sx0 + 0.2, Sy1 + 0.2, 0]));
      B(ph('bf', [rz(0, 0, GX, 0, GY), rz(0, 0, PX1, 0, PY1)]) + fh(SO, [rz(0, 0, GX, 0, GY), rz(0, 0, PX1, 0, PY1)]) + pl('gd', [PX1, 0, 0, PX1, PY1, 0, 0, PY1, 0])); // ґрунт перед котлованом закриває нижні шари
    } else { // стрічка: траншеї, подушка, опалубка, каркас, бетон, гідроізоляція й XPS по цоколю, засипка
      var R = [X0 - 0.55, X1 + 0.55, Y0 - 0.55, Y1 + 0.55], I = [X0 + 0.55, X1 - 0.55, Y0 + 0.55, Y1 - 0.55], SR = [X0 - 0.25, X1 + 0.25, Y0 - 0.25, Y1 + 0.25];
      A('trench', 0, ph('pf', [rz(0, R[0], R[1], R[2], R[3]), rz(0, I[0], I[1], I[2], I[3])]) + pg('pi r', rx(R[0], R[2], R[3], PD, 0)) + pg('pi l', ry(R[2], R[0], R[1], PD, 0)) +
        pg('pi r', rx(I[1], I[2], I[3], PD, 0)) + pg('pi l', ry(I[3], I[0], I[1], PD, 0)));
      A('trench', 0, fh(SO, [rz(0, R[0], R[1], R[2], R[3]), rz(0, I[0], I[1], I[2], I[3])]) + fz('rgba(0,0,0,.24)', rz(0.001, R[0], R[1], R[2], R[2] + 0.3)) + fz('rgba(0,0,0,.24)', rz(0.001, R[0], R[0] + 0.3, R[2] + 0.3, R[3])), { h: ['s_hydro', 0.7] }); // дно траншеї: ґрунт і тінь від дальніх стінок
      B(ph('bf', [rz(0, 0, GX, 0, GY), rz(0, 0, R[1], 0, R[3])]) + fh(SO, [rz(0, 0, GX, 0, GY), rz(0, 0, R[1], 0, R[3])])); // ґрунт перед траншеєю: стінки траншеї не виглядають «трикутниками» за її кінцями
      A('base', 0, ph('sand', [rz(0, R[0] + 0.05, R[1] - 0.05, R[2] + 0.05, R[3] - 0.05), rz(0, I[0] - 0.05, I[1] + 0.05, I[2] - 0.05, I[3] + 0.05)]));
      A('base', 0.5, ph('grv', [rz(0, R[0] + 0.15, R[1] - 0.15, R[2] + 0.15, R[3] - 0.15), rz(0, I[0] - 0.15, I[1] + 0.15, I[2] - 0.15, I[3] + 0.15)]));
      var cg = '';
      [[-0.13, 0.05], [0.13, 0.05], [-0.13, 0.2], [0.13, 0.2]].forEach(function (q) {
        var a = X0 + q[0], b = X1 - q[0], c = Y0 + q[0], e2 = Y1 - q[0];
        cg += pl('rb', [a, c, q[1], b, c, q[1], b, e2, q[1], a, e2, q[1], a, c, q[1]]);
      });
      range(X0, X1, 0.5).forEach(function (x) { cg += pl('rb', [x, Y0 - 0.13, 0.05, x, Y0 - 0.13, 0.2]) + pl('rb', [x, Y1 + 0.13, 0.05, x, Y1 + 0.13, 0.2]); });
      range(Y0, Y1, 0.5).forEach(function (y) { cg += pl('rb', [X1 + 0.13, y, 0.05, X1 + 0.13, y, 0.2]); });
      var fwS = box('fw', SR[0] - 0.05, SR[0], SR[2], SR[3], 0, ZP + 0.08) + box('fw', SR[0], SR[1], SR[2] - 0.05, SR[2], 0, ZP + 0.08) +
        box('fw', X0 + 0.25, X1 - 0.25, Y0 + 0.25, Y0 + 0.3, 0, ZP + 0.08) + box('fw', X0 + 0.25, X0 + 0.3, Y0 + 0.3, Y1 - 0.25, 0, ZP + 0.08);
      var fwSN = box('fw', X1 - 0.3, X1 - 0.25, Y0 + 0.3, Y1 - 0.25, 0, ZP + 0.08) + box('fw', X0 + 0.25, X1 - 0.3, Y1 - 0.3, Y1 - 0.25, 0, ZP + 0.08) +
        box('fw', SR[1], SR[1] + 0.05, SR[2] - 0.05, SR[3], 0, ZP + 0.08) + box('fw', SR[0] - 0.05, SR[1] + 0.05, SR[3], SR[3] + 0.05, 0, ZP + 0.08);
      A('s_rebar', 0, fwS, { h: ['s_hydro', 0] }); A('s_rebar', 0.4, cg);
      var sr = function (k) { if (k <= 0) return ''; var z = Math.max(0.02, ZP * k), q = ring('fd', SR[0], SR[1], SR[2], SR[3], 0.5, 0, z, [], []); return q.i + q.o; };
      A('s_pour', 0, sr);
      A('s_rebar', 0, fwSN, { h: ['s_hydro', 0] });
      A('s_hydro', 0, pg('bit r', rx(SR[1] + 0.01, SR[2], SR[3] + 0.01, 0, ZP)) + pg('bit l', ry(SR[3] + 0.01, SR[0], SR[1] + 0.01, 0, ZP)));
      A('s_hydro', 0.35, pg('xpsv r', rx(SR[1] + 0.09, SR[2], SR[3] + 0.09, 0, ZP)) + pg('xpsv l', ry(SR[3] + 0.09, SR[0], SR[1] + 0.09, 0, ZP)) + pg('xpsv t', rz(ZP, SR[0], SR[1] + 0.09, SR[3], SR[3] + 0.09)) + pg('xpsv t', rz(ZP, SR[1], SR[1] + 0.09, SR[2], SR[3])));
      var bfR = [rz(0.005, R[0] - 0.05, R[1] + 0.05, R[2] - 0.05, R[3] + 0.05), rz(0.005, SR[0], SR[1] + 0.1, SR[2], SR[3] + 0.1)];
      A('s_hydro', 0.7, ph('bf', bfR) + fh(SO, bfR) + ph('bf', [rz(0.005, X0 + 0.25, X1 - 0.25, Y0 + 0.25, Y1 - 0.25)]) + fz('rgba(0,0,0,.34)', [SR[0], SR[3] + 0.1, 0.005, SR[1] + 0.1, SR[3] + 0.1, 0.005, SR[1] + 0.1, SR[2], 0.005, SR[1] + 0.3, SR[2] + 0.2, 0.005, SR[1] + 0.3, SR[3] + 0.3, 0.005, SR[0] + 0.2, SR[3] + 0.3, 0.005]));
    }
    // екскаватор і відвал ґрунту
    var hx0 = Math.max(0.4, X0 - 2.6);
    var hA = [hx0 + 0.75, Y0 - 0.7, 0.85], hN = [hx0 + 0.75, Y0 - 2.3, 0], hE = [hx0 + 1.55, Y0 - 0.7, 0], hS = [hx0 + 0.75, Y0 + 0.7, 0], hW = [hx0 - 0.05, Y0 - 0.7, 0];
    A(plate ? 'pit' : 'trench', 0, pg('heap3', hW.concat(hS, hA)) + pg('heap2', hN.concat(hE, hA)) + pg('heap', hE.concat(hS, hA)) + pg('soil', hW.concat(hN, hE, hS)), { h: [Kk.w1, 0.5] }); // відвал: горбок, схили в світлі й тіні
    /* ── благоустрій на рівні землі: газон, відмостка, доріжки */
    var lwR = [rz(0.004, 0.1, GX - 0.1, 0.1, GY - 0.1), rz(0.004, X0 - 1.0, X1 + 1.0, Y0 - 1.0, Y1 + 1.0)].concat(GA || CP ? [rz(0.004, X0 - gw + 0.1, X0 - 1.0, Y1 - 6.6 > Y0 - 1 ? Y1 - 6.6 : Y0 - 1, GY - 0.1)] : []);
    var pvR = [rz(0.02, X0 - 0.9, X1 + 0.9, Y0 - 0.9, Y1 + 0.9), rz(0.02, X0 - 0.2, X1 + 0.2, Y0 - 0.2, Y1 + 0.2)], pvP = [rz(0.02, dX - 0.8, dX + 0.8, Y1 + 0.9, GY - 0.05), GA || CP ? rz(0.021, X0 - gw + 0.2, X0 - 1.0, Y1 + 0.2, GY - 0.05) : rz(0.02, dX + 0.8, GX - 1.5, GY - 1.6, GY - 0.6)];
    A('land', 0, ph('lawn', lwR) + fh('url(#bz-dz-lawn)', lwR) + fh('rgba(0,0,0,.16)', [rz(0.004, X0 - 1.0, X1 + 1.4, Y0 - 1.0, Y1 + 1.4), rz(0.004, X0 - 1.0, X1 + 1.0, Y0 - 1.0, Y1 + 1.0)])); // газон: смуги покосу, травинки; темніше біля відмостки
    A('land', 0, ph('pave', pvR) + fh('url(#bz-dz-pave)', pvR) + pvP.map(function (r) { return pg('pave', r) + fz('url(#bz-dz-pave)', r); }).join('') + // плитка й бордюр доріжок
      ln('rgba(0,0,0,.4)', 0.9, [dX - 0.8, Y1 + 0.9, 0.02, dX - 0.8, GY - 0.05, 0.02]) + ln('rgba(255,255,255,.12)', 0.7, [dX + 0.8, Y1 + 0.9, 0.025, dX + 0.8, GY - 0.05, 0.025]) + ln('rgba(255,255,255,.1)', 0.7, [X0 - 0.9, Y1 + 0.9, 0.025, X1 + 0.9, Y1 + 0.9, 0.025, X1 + 0.9, Y0 - 0.9, 0.025]));
    A(Kk.w1, 0.2, pg('csh', rz(0.006, Sx0 + 0.4, Sx1 + 1.5, Sy1, Sy1 + 1.3)) + pg('csh', rz(0.006, Sx1, Sx1 + 1.5, Sy0 + 0.4, Sy1)));
    // огорожа по дальніх межах ділянки (ламелі на стовпах) і її тінь; дерева за будинком — до стін (painter)
    var fnc = fz('rgba(0,0,0,.25)', rz(0.008, 0.2, GX - 0.15, 0.2, 0.55)) + fz('rgba(0,0,0,.25)', rz(0.008, 0.2, 0.55, 0.55, GY - 0.15)), FW = ['#7a5a3e', '#5f452f', '#6d4f36'];
    range(0.25, GY - 0.3, 2.0).concat([GY - 0.25]).forEach(function (y) { fnc += ln('#6a655e', 2.2, [0.18, y, 0, 0.18, y, 1.55]); });
    [0.15, 0.42, 0.69, 0.96, 1.23].forEach(function (z, i) { fnc += fz(FW[i % 3], rx(0.2, 0.2, GY - 0.25, z, z + 0.2)) + ln('rgba(0,0,0,.35)', 0.5, [0.201, 0.2, z, 0.201, GY - 0.25, z]); });
    range(0.25, GX - 0.3, 2.0).concat([GX - 0.25]).forEach(function (x) { fnc += ln('#6a655e', 2.2, [x, 0.18, 0, x, 0.18, 1.55]); });
    [0.15, 0.42, 0.69, 0.96, 1.23].forEach(function (z, i) { fnc += fz(FW[(i + 1) % 3], ry(0.2, 0.25, GX - 0.2, z, z + 0.2)) + ln('rgba(0,0,0,.35)', 0.5, [0.25, 0.201, z, GX - 0.2, 0.201, z]); });
    A('land', 0.15, fnc, { m: 'd' });
    var tbx = Math.max(1.1, X0 - gw - 1.4 > 0.8 ? X0 - gw - 1.4 : 1.1);
    A('land', 0.3, tree2(1.4, 1.5, 3.2, 15, 1) + tree2(tbx, Y0 + 1.6, 1.4, 18) + tree2(X1 + 1.6, 1.3, 1.1, 12) + bush(4.2, 1.1, 1.1) + bush(X0 + 3.5, 1.2, 0.9, '#d9a64e') + bush(1.2, Y0 + 3.6, 1.0), { m: 'd' });

    /* ── геодезія: осі, обноска з причалками, тахеометр, розміри */
    var ob = '', OB = [X0 - 1.4, X1 + 1.4, Y0 - 1.4, Y1 + 1.4];
    range(OB[0], OB[1], 2.4).concat([OB[1]]).forEach(function (x) { ob += pl('stk', [x, OB[2], 0, x, OB[2], 0.8]); });
    range(OB[2], OB[3], 2.3).concat([OB[3]]).forEach(function (y) { ob += pl('stk', [OB[0], y, 0, OB[0], y, 0.8]); });
    ob += pl('obn', [OB[0], OB[2], 0.7, OB[1], OB[2], 0.7]) + pl('obn', [OB[0], OB[2], 0.7, OB[0], OB[3], 0.7]);
    [X0, X1].forEach(function (x) { ob += pl('str', [x, OB[2], 0.74, x, OB[3], 0.74]); });
    [Y0, Y1].forEach(function (y) { ob += pl('str', [OB[0], y, 0.74, OB[1], y, 0.74]); });
    var obN = pl('obn', [OB[0], OB[3], 0.7, OB[1], OB[3], 0.7]) + pl('obn', [OB[1], OB[2], 0.7, OB[1], OB[3], 0.7]);
    range(OB[0], OB[1], 2.4).concat([OB[1]]).forEach(function (x) { obN += pl('stk', [x, OB[3], 0, x, OB[3], 0.8]); });
    range(OB[2], OB[3], 2.3).forEach(function (y) { obN += pl('stk', [OB[1], y, 0, OB[1], y, 0.8]); });
    var ax = ''; [X0, X1].forEach(function (x) { ax += pl('ax', [x, 0.3, 0, x, GY - 0.3, 0]); }); [Y0, Y1].forEach(function (y) { ax += pl('ax', [0.3, y, 0, GX - 0.3, y, 0]); });
    A('geo', 0, ax, { h: [plate ? 'pit' : 'trench', 0.3] });
    A('geo', 0.3, ob + obN, { h: [Kk.fd, 0.9] });
    var nm = function (v) { return W.casNum(v, C.lang, 1); };
    A('geo', 0.5, pl('dim', [X0, GY - 0.7, 0, X1, GY - 0.7, 0]) + pl('dim', [X0, GY - 1, 0, X0, GY - 0.4, 0]) + pl('dim', [X1, GY - 1, 0, X1, GY - 0.4, 0]) + txt('dt', cx + 0.3, GY + 0.1, 0, 30, nm(H.W)) +
      pl('dim', [GX - 0.8, Y0, 0, GX - 0.8, Y1, 0]) + pl('dim', [GX - 1.1, Y0, 0, GX - 0.5, Y0, 0]) + pl('dim', [GX - 1.1, Y1, 0, GX - 0.5, Y1, 0]) + txt('dt', GX - 0.1, cy - 0.4, 0, -30, nm(H.D)), { h: ['base', 0] });

    /* ── гараж / навіс збоку (менший x — малюється перед будинком) */
    if (GA) {
      A(Kk.fd, 0.4, box('fd', GA[0] - 0.1, GA[1] + 0.05, GA[2] - 0.1, GA[3] + 0.1, -0.05, ZP), { m: 'd' });
      A(Kk.w1, 0.5, frame ? box('osb', GA[0], GA[1], GA[2], GA[3], ZP, GA[4]) : box(WC, GA[0], GA[1], GA[2], GA[3], ZP, GA[4]), { m: 'd' });
      A(Kk.sl, 0.5, box(frame || brus ? 'jst' : 'sl', GA[0] - 0.1, GA[1] + 0.05, GA[2] - 0.1, GA[3] + 0.1, GA[4], GA[4] + 0.22), { m: 'd' });
      A(Kk.fac, 0.6, pg((CL ? 'clad' : brus ? 'lz' : brick && H.FS === 'r' ? 'fbr' : 'rnd') + ' l', ry(GA[3] + 0.11, GA[0] - 0.1, GA[1] + 0.05, ZP, GA[4])) + pg('mbr', rz(GA[4] + 0.23, GA[0] - 0.1, GA[1] + 0.05, GA[2] - 0.1, GA[3] + 0.1)));
      var gd = (GA[0] + GA[1]) / 2, gdr = pg('gdr', ry(GA[3] + 0.12, gd - 1.3, gd + 1.3, ZP, ZP + 2.2)); range(ZP + 0.37, ZP + 2.1, 0.37).forEach(function (z) { gdr += pl('gdl', [gd - 1.3, GA[3] + 0.12, z, gd + 1.3, GA[3] + 0.12, z]); });
      A(Kk.win, 0.5, gdr);
    }

    /* ── 1 поверх: підлога, внутрішні грані, мережі, штукатурка, інтерʼєр */
    if (!plate) {
      if (brus) A('r_crown', 0.5, pg('dk', rz(ZP + 0.2, IX0, IX1, IY0, IY1)) + (function () { var s = ''; range(IX0 + 0.4, IX1 - 0.2, 0.4).forEach(function (x) { s += pl('dkl', [x, IY0, ZP + 0.2, x, IY1, ZP + 0.2]); }); return s; })());
      else { A('mep', 0, pg('sub', rz(ZP, IX0, IX1, IY0, IY1))); A('mep', 0.15, pg('xps', rz(ZP + 0.02, IX0, IX1, IY0, IY1))); }
    }
    if (!frame && !brus) A('mep', 0.3, pl('loop', zig(IX0 + 0.35, IX1 - 0.35, IY0 + 0.35, IY1 - 0.35, ZP + 0.04, 0.32)));
    if (!brus && !frame) A('screed', 0, pg('scr', rz(ZP + 0.07, IX0, IX1, IY0, IY1)));
    A('int', 0, (function () { var s = pg('flw', rz(ZP + 0.09, IX0, IX1, IY0, IY1)); range(IX0 + 0.5, IX1 - 0.1, 0.5).forEach(function (x) { s += pl('flwl', [x, IY0, ZP + 0.09, x, IY1, ZP + 0.09]); }); return s; })());
    var WT1 = brus ? ZM : ZB1;
    var w1i = function (k) { var z = ZP + Math.round((WT1 - ZP) * k / snap) * snap; return z > ZP + 0.01 ? ring(WC, X0, X1, Y0, Y1, T, ZP, z, OY, OX).i : ''; };
    var w1o = function (k) {
      var z = ZP + Math.round((WT1 - ZP) * k / snap) * snap; if (z <= ZP + 0.01) return '';
      var q = ring(WC, X0, X1, Y0, Y1, T, ZP, z, OY, OX).o;
      if (!brus) OY.forEach(function (o) { if (o[3] < ZB1 && z >= o[3] + 0.25) q += pg('lnt l', ry(Y1 + 0.005, o[0] - 0.25, o[1] + 0.25, o[3], o[3] + 0.25)); });
      if (!brus) OX.forEach(function (o) { if (o[3] < ZB1 && z >= o[3] + 0.25) q += pg('lnt r', rx(X1 + 0.005, o[0] - 0.25, o[1] + 0.25, o[3], o[3] + 0.25)); });
      if (brus) q += logEnds(ZP, z);
      return q;
    };
    function logEnds(z0, z1) { // кути зрубу «в чашу»: торці вінців виступають
      var s = '', r = 0;
      for (var z = z0; z < z1 - 0.01; z += 0.2, r++) {
        var a = Math.min(z + 0.2, z1);
        s += r % 2 ? box('le', X1 - T, X1, Y1, Y1 + 0.25, z, a) + box('le', X1 - T, X1, Y0 - 0.25, Y0, z, a) : box('le', X1, X1 + 0.25, Y1 - T, Y1, z, a) + box('le', X0 - 0.25, X0, Y1 - T, Y1, z, a);
      }
      return s;
    }
    // каркас: стійки (дальні — до інтерʼєру, ближні — після), обвʼязки, ригелі
    function studs(z0, z1, near, OYf, OXf) {
      var s = [], h = 0.12, w = T;
      function inO(v, os) { return os.some(function (o) { return v > o[0] - 0.05 && v < o[1] + 0.05 && o[2] < z1 && o[3] > z0; }); }
      if (!near) {
        range(X0 + 0.1, X1 - 0.1, 0.6).forEach(function (x) { s.push([x + Y0, box('stud', x - h / 2, x + h / 2, Y0, Y0 + w, z0, z1)]); });
        range(Y0 + 0.6, Y1 - 0.1, 0.6).forEach(function (y) { s.push([X0 + y, box('stud', X0, X0 + w, y - h / 2, y + h / 2, z0, z1)]); });
      } else {
        range(Y0 + 0.3, Y1 - 0.1, 0.6).forEach(function (y) { if (!inO(y, OXf)) s.push([X1 + y, box('stud', X1 - w, X1, y - h / 2, y + h / 2, z0, z1)]); });
        range(X0 + 0.3, X1 - 0.1, 0.6).forEach(function (x) { if (!inO(x, OYf)) s.push([x + Y1, box('stud', x - h / 2, x + h / 2, Y1 - w, Y1, z0, z1)]); });
        OYf.forEach(function (o) {
          if (o[3] <= z0 || o[2] >= z1) return;
          s.push([o[0] + Y1, box('stud', o[0] - 0.14, o[0], Y1 - w, Y1, z0, z1)]); s.push([o[1] + Y1, box('stud', o[1], o[1] + 0.14, Y1 - w, Y1, z0, z1)]);
          s.push([o[0] + Y1 + 0.5, box('hdr', o[0] - 0.14, o[1] + 0.14, Y1 - w, Y1, o[3], o[3] + 0.22)]);
          if (o[2] > z0 + 0.1) s.push([o[0] + Y1 + 0.5, box('hdr', o[0], o[1], Y1 - w, Y1, o[2] - 0.08, o[2])]);
        });
        OXf.forEach(function (o) {
          if (o[3] <= z0 || o[2] >= z1) return;
          s.push([X1 + o[0], box('stud', X1 - w, X1, o[0] - 0.14, o[0], z0, z1)]); s.push([X1 + o[1], box('stud', X1 - w, X1, o[1], o[1] + 0.14, z0, z1)]);
          s.push([X1 + o[1] + 0.5, box('hdr', X1 - w, X1, o[0] - 0.14, o[1] + 0.14, o[3], o[3] + 0.22)]);
          if (o[2] > z0 + 0.1) s.push([X1 + o[1] + 0.5, box('hdr', X1 - w, X1, o[0], o[1], o[2] - 0.08, o[2])]);
        });
        s.push([X1 + Y1 + 1, box('stud', X1 - 0.18, X1, Y1 - 0.18, Y1, z0, z1)]);
      }
      return s.sort(function (a, b) { return a[0] - b[0]; }).map(function (q) { return q[1]; }).join('');
    }
    var o1 = OY.filter(function (o) { return o[3] < ZB1; }), x1o = OX.filter(function (o) { return o[3] < ZB1; }), o2 = OY.filter(function (o) { return o[2] > ZF2; }), x2o = OX.filter(function (o) { return o[2] > ZF2; });
    // A-frame: схили до землі (afB — дальній, afF — ближній), рами з кроком 1,2 м
    var afB = [X0 - O, Y0 - O, EZ, X1 + O, Y0 - O, EZ, X1 + O, RY, RZ, X0 - O, RY, RZ], afF = [X0 - O, Y1 + O, EZ, X1 + O, Y1 + O, EZ, X1 + O, RY, RZ, X0 - O, RY, RZ];
    var afz = function (y) { return EZ + (y < RY ? y - (Y0 - O) : (Y1 + O) - y) * pt; };
    if (AF) {
      var bp0 = ring('pla', X0, X1, Y0, Y1, T, ZP, ZP + 0.15, [], []);
      A('f_plate', 0, bp0.i + bp0.o);
      var fr = ''; range(X0 + 0.1, X1 - 0.05, 1.2).concat([X1 - 0.1]).forEach(function (x) { fr += pl('afr', [x, Y0 - O + 0.2, EZ + 0.2 * pt, x, RY, RZ - 0.1, x, Y1 + O - 0.2, EZ + 0.2 * pt]) + pl('aft', [x, RY - (ZF2 + 1.1 - EZ) / pt * 0 - 1.6, ZF2 + 0.9, x, RY + 1.6, ZF2 + 0.9]); });
      A('f_studs', 0, fr, { m: 'd' });
      A('f_osb', 0, pg('osbs b', afB));
      A('rafters', 0, pg('mem', afB));
      A('roof', 0.35, pg('rf b', afB.map(function (v, i) { return i % 3 === 2 ? v + 0.1 : v; })));
      A('f_ins', 0, pg('woolS', afB.map(function (v, i) { return i % 3 === 1 ? v + 0.2 * (v < RY ? 1 : -1) : i % 3 === 2 ? v + 0.05 : v; })));
    } else if (frame) {
      var bp = ring('pla', X0, X1, Y0, Y1, T, ZP, ZP + 0.15, [], []);
      A('f_plate', 0, bp.i);
      A('f_ins', 0, pg('wool r', rx(IX0 - 0.05, IY0 - 0.05, IY1, ZP + 0.15, ZB1)) + pg('wool l', ry(IY0 - 0.05, IX0 - 0.05, IX1, ZP + 0.15, ZB1)));
      A('f_studs', 0, studs(ZP + 0.15, ZM - 0.15, 0, o1, x1o), { m: 'd' });
      var tp1 = ring('pla', X0, X1, Y0, Y1, T, ZM - 0.15, ZM, [], []); A('f_studs', 0.6, tp1.i);
      A('f_ins', 0.6, pg('vb', rx(IX0 + 0.01, IY0, IY1, ZP + 0.15, ZM - 0.15)) + pg('vb', ry(IY0 + 0.01, IX0, IX1, ZP + 0.15, ZM - 0.15)));
      A('f_fin', 0.4, pg('gkl r', rx(IX0 + 0.06, IY0 + 0.05, IY1, ZP + 0.15, ZM - 0.15)) + pg('gkl l', ry(IY0 + 0.06, IX0 + 0.05, IX1, ZP + 0.15, ZM - 0.15)));
    } else {
      if (brus) { var cr = ring('wr', X0, X1, Y0, Y1, T, ZP, ZP + 0.2, [], []); A('r_crown', 0, cr.i); }
      A(Kk.w1, 0, function (k) { return w1i(k); });
      if (!brus) A(Kk.bl, 0, ring('blt', X0, X1, Y0, Y1, T, ZB1, ZM, [], []).i);
    }
    // мережі в стінах (до штукатурки), штукатурка, потім прилади на стінах
    var ys = [Y0 + 1.4, Y0 + 3.2, Y0 + 5.4].filter(function (y) { return y < IY1 - 0.3; }), xs1 = [X0 + 2, X0 + 4.6, X0 + 7.2].filter(function (x) { return x < IX1 - 0.4; });
    var cab = pl('el', [IX0 + 0.01, IY0 + 0.2, ZP + 2.45, IX0 + 0.01, IY1 - 0.2, ZP + 2.45]) + pl('el', [IX0 + 0.2, IY0 + 0.01, ZP + 2.45, IX1 - 0.2, IY0 + 0.01, ZP + 2.45]);
    ys.forEach(function (y) { cab += pl('el', [IX0 + 0.01, y, ZP + 2.45, IX0 + 0.01, y, ZP + 0.35]); });
    xs1.forEach(function (x, i) { cab += pl('el', [x, IY0 + 0.01, ZP + 2.45, x, IY0 + 0.01, ZP + (i ? 1.1 : 0.35)]); });
    var px = IX1 - 1.0, pipes = pl('hw', [px, IY0 + 0.05, ZP + 1.3, px, IY0 + 0.05, ZP + 0.5, px - 1.1, IY0 + 0.05, ZP + 0.5]) + pl('cwp', [px + 0.25, IY0 + 0.05, ZP + 1.3, px + 0.25, IY0 + 0.05, ZP + 0.35, X0 + 3.2, IY0 + 0.05, ZP + 0.35, X0 + 3.2, IY0 + 0.05, ZP + 1.0]) +
      pl('sw', [X0 + 3.6, IY0 + 0.3, ZP + 0.05, X0 + 3.6, IY1 + 1.2, ZP + 0.05]);
    A('mep', 0, cab + (brus ? '' : pipes), { c: 'net' });
    if (!frame && !brus) A('screed', 0.5, pg('plw r', rx(IX0 + 0.02, IY0 + 0.02, IY1, ZP + 0.07, ZB1)) + pg('plw l', ry(IY0 + 0.02, IX0 + 0.02, IX1, ZP + 0.07, ZB1)));
    if (brus) A('r_fin', 0.3, pg('lz r', rx(IX0 + 0.01, IY0, IY1, ZP + 0.2, ZM)) + pg('lz l', ry(IY0 + 0.01, IX0, IX1, ZP + 0.2, ZM)));
    var dev = box('pan', IX0, IX0 + 0.12, Y0 + 1.2, Y0 + 1.8, ZP + 1.3, ZP + 1.95) + box('blr', IX1 - 1.3, IX1 - 0.5, IY0, IY0 + 0.35, ZP + 1.3, ZP + 2.15) + box('col', IX1 - 2.5, IX1 - 1.7, IY0, IY0 + 0.15, ZP + 0.3, ZP + 0.8);
    if (brus) dev = box('pan', IX0, IX0 + 0.12, Y0 + 1.2, Y0 + 1.8, ZP + 1.3, ZP + 1.95) + box('rad', X0 + 2, X0 + 3.6, IY0, IY0 + 0.1, ZP + 0.3, ZP + 0.8) + box('rad', IX1 - 2.6, IX1 - 1.0, IY0, IY0 + 0.1, ZP + 0.3, ZP + 0.8) + pl('cwp', [X0 + 2, IY0 + 0.12, ZP + 0.25, IX1 - 1.0, IY0 + 0.12, ZP + 0.25]);
    A('mep', 0.3, dev);
    var kx1 = IX1 - 0.4, kx0 = Math.max(IX0 + 2.6, kx1 - 3.0), tx0 = Math.max(IX0 + 3.8, kx0 - 0.6);
    A('int', 0.3, box('kb', kx0, kx1, IY0, IY0 + 0.6, ZP + 0.1, ZP + 0.95) + box('ct', kx0 - 0.05, kx1 + 0.05, IY0, IY0 + 0.65, ZP + 0.95, ZP + 1.0) + box('kw', kx0, kx1, IY0, IY0 + 0.35, ZP + 1.55, ZP + 2.3) +
      box('sf', IX0 + 0.9, IX0 + 3.3, cy + 0.1, cy + 0.9, ZP + 0.1, ZP + 0.45) + box('sf', IX0 + 0.9, IX0 + 3.3, cy - 0.1, cy + 0.1, ZP + 0.1, ZP + 0.85) +
      box('tb', tx0, tx0 + 1.8, cy - 0.5, cy + 0.5, ZP + 0.72, ZP + 0.78) + pl('lg', [tx0 + 0.2, cy + 0.4, ZP + 0.1, tx0 + 0.2, cy + 0.4, ZP + 0.72]) + pl('lg', [tx0 + 1.6, cy + 0.4, ZP + 0.1, tx0 + 1.6, cy + 0.4, ZP + 0.72]));
    // ближні стіни 1 поверху
    if (AF) { /* стін немає — рами й схили */ }
    else if (frame) {
      A('f_plate', 0, bp.o);
      A('f_studs', 0, studs(ZP + 0.15, ZM - 0.15, 1, o1, x1o), { m: 'd', c: 'ow' });
      A('f_studs', 0.6, tp1.o, { m: 'd', c: 'ow' });
      A('f_osb', 0, skin('osb', X0, X1, Y0, Y1, 0.01, ZP, ZM, o1, x1o), { c: 'ow' });
    } else {
      if (brus) A('r_crown', 0, cr.o, { c: 'ow' });
      A(Kk.w1, 0, function (k) { return w1o(k); }, { c: 'ow' });
      if (!brus) A(Kk.bl, 0, ring('blt', X0, X1, Y0, Y1, T, ZB1, ZM, [], []).o, { c: 'ow' });
    }
    /* ── перекриття (у A-frame — антресоль) */
    if (AF) {
      var my0 = Math.max(Y0, RY - 2.2), my1 = Math.min(Y1, RY + 2.2);
      A('f_osb', 0.5, box('jst', X0 + 0.2, X0 + 0.2 + H.W * 0.55, my0, my1, ZF2 - 0.2, ZF2) + pl('glp', [X0 + 0.2 + H.W * 0.55, my0, ZF2, X0 + 0.2 + H.W * 0.55, my1, ZF2]), { m: 'd' });
    } else if (frame) A('f_osb', 0.5, box('jst', X0, X1, Y0, Y1, ZM - 0.15, ZF2) + (function () { var s = ''; range(X0 + 0.6, X1 - 0.3, 0.6).forEach(function (x) { s += pl('jsl', [x, Y0, ZF2, x, Y1, ZF2]); }); return s; })(), { m: 'd' });
    else if (brus) A('r_slab', 0, box('wsl', X0, X1, Y0, Y1, ZM, ZF2) + (function () { var s = ''; range(X0 + 0.8, X1 - 0.4, 0.8).forEach(function (x) { s += pg('bme', ry(Y1 + 0.01, x - 0.1, x + 0.1, ZM + 0.02, ZF2 - 0.03)); }); return s; })(), { m: 'd' });
    else A('slab', 0, box('sl', X0, X1, Y0, Y1, ZM, ZF2) + (function () { var s = ''; range(X0 + 1.2, X1 - 0.2, 1.2).forEach(function (x) { s += pl('slj', [x, Y0, ZF2, x, Y1, ZF2]); }); return s; })(), { m: 'd' });
    /* ── 2 поверх / мансардні стінки / мауерлат (1 поверх) */
    var w2s = Kk.w2, up = !one && !AF;
    if (up && !frame && !brus) { A('screed', 0, pg('scr', rz(ZF2 + 0.06, IX0, IX1, IY0, IY1))); }
    if (up) A('int', 0, pg('flw', rz(ZF2 + 0.08, IX0, IX1, IY0, IY1)));
    var w2i = function (k) { var z = ZF2 + Math.round((ZB2 - ZF2) * k / snap) * snap; return z > ZF2 + 0.01 ? ring(WC, X0, X1, Y0, Y1, T, ZF2, z, OY, OX).i : ''; };
    var w2o = function (k) {
      var z = ZF2 + Math.round((ZB2 - ZF2) * k / snap) * snap; if (z <= ZF2 + 0.01) return '';
      var q = ring(WC, X0, X1, Y0, Y1, T, ZF2, z, OY, OX).o;
      if (!brus) o2.forEach(function (o) { if (z >= o[3] + 0.25) q += pg('lnt l', ry(Y1 + 0.005, o[0] - 0.25, o[1] + 0.25, o[3], o[3] + 0.25)); });
      if (!brus) x2o.forEach(function (o) { if (z >= o[3] + 0.25) q += pg('lnt r', rx(X1 + 0.005, o[0] - 0.25, o[1] + 0.25, o[3], o[3] + 0.25)); });
      if (brus) q += logEnds(ZF2, z);
      return q;
    };
    if (up) {
      if (frame) {
        A('f_w2', 0, ring('pla', X0, X1, Y0, Y1, T, ZF2, ZF2 + 0.15, [], []).i);
        A('f_ins', 0, pg('wool r', rx(IX0 - 0.05, IY0 - 0.05, IY1, ZF2 + 0.15, ZB2)) + pg('wool l', ry(IY0 - 0.05, IX0 - 0.05, IX1, ZF2 + 0.15, ZB2)));
        A('f_w2', 0, studs(ZF2 + 0.15, ZT - 0.15, 0, o2, x2o), { m: 'd' });
        A('f_ins', 0.6, pg('vb', rx(IX0 + 0.01, IY0, IY1, ZF2 + 0.15, ZT - 0.15)) + pg('vb', ry(IY0 + 0.01, IX0, IX1, ZF2 + 0.15, ZT - 0.15)));
        A('f_fin', 0.4, pg('gkl r', rx(IX0 + 0.06, IY0 + 0.05, IY1, ZF2 + 0.15, ZT - 0.15)) + pg('gkl l', ry(IY0 + 0.06, IX0 + 0.05, IX1, ZF2 + 0.15, ZT - 0.15)));
      } else {
        A(w2s, 0, function (k) { return w2i(k); });
        if (!brus) A(w2s, 0.75, ring('blt', X0, X1, Y0, Y1, T, ZB2, ZT, [], []).i);
        else A(w2s, 0, function (k) { return k > 0.99 ? ring('wr', X0, X1, Y0, Y1, T, ZB2, ZT, [], []).i : ''; });
      }
      var cab2 = pl('el', [IX0 + 0.01, IY0 + 0.2, ZF2 + 2.2 * (two ? 1 : 0.4), IX0 + 0.01, IY1 - 0.2, ZF2 + 2.2 * (two ? 1 : 0.4)]) + pl('el', [IX0 + 0.2, IY0 + 0.01, ZF2 + 2.2 * (two ? 1 : 0.4), IX1 - 0.2, IY0 + 0.01, ZF2 + 2.2 * (two ? 1 : 0.4)]);
      A('mep', 0, cab2, { c: 'net' });
      if (!frame && !brus) A('screed', 0.5, pg('plw r', rx(IX0 + 0.02, IY0 + 0.02, IY1, ZF2 + 0.06, ZB2)) + pg('plw l', ry(IY0 + 0.02, IX0 + 0.02, IX1, ZF2 + 0.06, ZB2)));
      if (brus) A('r_fin', 0.3, pg('lz r', rx(IX0 + 0.01, IY0, IY1, ZF2, ZT)) + pg('lz l', ry(IY0 + 0.01, IX0, IX1, ZF2, ZT)));
      // вентиляція: рекуператор і повітроводи під стелею 2 поверху
      if (two) A('mep', 0.45, box('duct', IX0 + 0.6, IX1 - 1.4, IY0, IY0 + 0.3, ZB2 - 0.45, ZB2 - 0.2) + box('rec', IX1 - 1.4, IX1 - 0.4, IY0, IY0 + 0.55, ZB2 - 0.75, ZB2 - 0.15) + box('duct', IX0 + 0.6, IX0 + 0.9, IY0, IY0 + 0.3, ZF2, ZB2 - 0.2), { c: 'net' });
      A('int', 0.3, box('bed', IX0 + 1.3, IX0 + 3.5, cy - 1.2, cy + 1.0, ZF2 + 0.1, ZF2 + 0.5) + box('bed', IX0 + 1.3, IX0 + 1.45, cy - 1.2, cy + 1.0, ZF2 + 0.1, ZF2 + 1.0) + (two ? box('wrd', IX1 - 3.2, IX1 - 0.4, IY0, IY0 + 0.6, ZF2 + 0.1, ZF2 + 2.2) : ''));
    } else if (!AF) A('mep', 0.45, box('rec', IX1 - 1.4, IX1 - 0.4, IY0, IY0 + 0.55, ZB1 - 0.75, ZB1 - 0.15), { c: 'net' });
    if (AF) A('int', 0.3, box('bed', X0 + 0.6, X0 + 2.6, RY - 1.0, RY + 1.0, ZF2 + 0.02, ZF2 + 0.4));
    if (AF) { /* ближні стіни — немає */ }
    else if (frame) {
      if (up) {
        A('f_w2', 0, ring('pla', X0, X1, Y0, Y1, T, ZF2, ZF2 + 0.15, [], []).o, { c: 'ow' });
        A('f_w2', 0, studs(ZF2 + 0.15, ZT - 0.15, 1, o2, x2o), { m: 'd', c: 'ow' });
        A('f_w2', 0.5, skin('osb', X0, X1, Y0, Y1, 0.01, ZF2 - 0.25, ZT, o2, x2o), { c: 'ow' });
      }
      A('f_w2', 0.7, (up ? ring('pla', X0, X1, Y0, Y1, T, ZT - 0.15, ZT, [], []).o : '') + (FL ? '' : box('mlt', X0 + 0.02, X1 - 0.02, Y0 + 0.03, Y0 + 0.23, ZT, MZ) + box('mlt', X0 + 0.02, X1 - 0.02, Y1 - 0.23, Y1 - 0.03, ZT, MZ)), { c: 'ow', m: 'd' });
    } else {
      if (up) A(w2s, 0, function (k) { return w2o(k); }, { c: 'ow' });
      if (!brus) {
        if (up) A(w2s, 0.75, ring('blt', X0, X1, Y0, Y1, T, ZB2, ZT, [], []).o + (FL ? '' : box('pin', X0 + 0.15, X1 - 0.15, Y0 + 0.12, Y0 + 0.14, ZT, ZT + 0.12)), { c: 'ow' });
        else if (!FL) A(w2s, 0.4, box('pin', X0 + 0.15, X1 - 0.15, Y0 + 0.12, Y0 + 0.14, ZT, ZT + 0.12), { c: 'ow' });
        else { var pv = ''; range(X0 + 0.4, X1 - 0.2, 0.8).forEach(function (x) { pv += pl('vy', [x, Y1 - T / 2, ZT, x, Y1 - T / 2, ZT + 0.5]) + pl('vy', [x, Y0 + T / 2, ZT, x, Y0 + T / 2, ZT + 0.5]); }); range(Y0 + 0.4, Y1 - 0.2, 0.8).forEach(function (y) { pv += pl('vy', [X1 - T / 2, y, ZT, X1 - T / 2, y, ZT + 0.5]); }); A(w2s, 0.3, pv, { h: [Kk.raf, 0.3] }); } // випуски під парапет
        if (!FL) A(w2s, 0.9, box('mlt', X0 + 0.02, X1 - 0.02, Y0 + 0.03, Y0 + 0.23, ZT, MZ) + box('mlt', X0 + 0.02, X1 - 0.02, Y1 - 0.23, Y1 - 0.03, ZT, MZ), { m: 'd', c: 'ow' });
      } else A(w2s, 0, function (k) { return k > 0.99 ? (up ? ring('wr', X0, X1, Y0, Y1, T, ZB2, ZT, [], []).o + logEnds(ZB2, ZT) : ring('wr', X0, X1, Y0, Y1, T, ZF2, ZF2 + 0.15, [], []).o) : ''; }, { c: 'ow' });
    }
    // фронтон (грань x = X1) — стіновий матеріал або ОСБ, потім фасад (вальма й плоский дах — без фронтону)
    var gab = [X1, Y0, MZ, X1, Y1, MZ, X1, RY, RZ - 0.15];
    if (!HIP && !FL && !AF) A(Kk.raf, 0, pg((frame ? 'osb' : WC) + ' r', gab), { c: 'ow' });
    if (AF) { // каркас фронтону: стійки до схилів
      var gs = ''; range(Y0 + 0.3, Y1 - 0.2, 0.6).forEach(function (y) { gs += box('stud', X1 - 0.12, X1, y - 0.05, y + 0.05, ZP + 0.15, Math.min(afz(y), RZ) - 0.15); });
      A('f_w2', 0, gs, { m: 'd', c: 'ow' });
    }
    /* ── вікна: склопакети, рами, стрічки теплого монтажу; світло у вікнах */
    var wn = '', tp = '', gw2 = '', ok = '';
    OY.forEach(function (o) {
      if (o[4]) { wn += pg('dr', ry(Y1 + 0.01, o[0], o[1], o[2], o[3])) + pl('mu', [o[1] - 0.2, Y1 + 0.01, o[2] + 1.0, o[1] - 0.2, Y1 + 0.01, o[2] + 1.15]); }
      else { wn += pg('gl', ry(Y1 + 0.01, o[0], o[1], o[2], o[3])) + pl('fr', [o[0], Y1 + 0.01, o[2], o[1], Y1 + 0.01, o[2], o[1], Y1 + 0.01, o[3], o[0], Y1 + 0.01, o[3], o[0], Y1 + 0.01, o[2]]) + (o[1] - o[0] > 1.5 ? pl('mu', [(o[0] + o[1]) / 2, Y1 + 0.01, o[2], (o[0] + o[1]) / 2, Y1 + 0.01, o[3]]) : ''); gw2 += pg('glw', ry(Y1 + 0.02, o[0] + 0.08, o[1] - 0.08, o[2] + 0.08, o[3] - 0.08)); }
      tp += ph('tape', [ry(Y1 + 0.015, o[0] - 0.1, o[1] + 0.1, o[2] - (o[4] ? 0 : 0.1), o[3] + 0.1), ry(Y1 + 0.015, o[0], o[1], o[2], o[3])]);
      ok += ph('oks', [ry(Y1 + 0.02, o[0] - 0.12, o[1] + 0.12, o[2] - (o[4] ? 0 : 0.12), o[3] + 0.16), ry(Y1 + 0.02, o[0], o[1], o[2], o[3])]);
    });
    OX.concat(GWN).forEach(function (o) {
      wn += pg('gl r', rx(X1 + 0.01, o[0], o[1], o[2], o[3])) + pl('fr', [X1 + 0.01, o[0], o[2], X1 + 0.01, o[1], o[2], X1 + 0.01, o[1], o[3], X1 + 0.01, o[0], o[3], X1 + 0.01, o[0], o[2]]) + pl('mu', [X1 + 0.01, (o[0] + o[1]) / 2, o[2], X1 + 0.01, (o[0] + o[1]) / 2, o[3]]);
      gw2 += pg('glw', rx(X1 + 0.02, o[0] + 0.08, o[1] - 0.08, o[2] + 0.08, o[3] - 0.08));
      tp += ph('tape', [rx(X1 + 0.015, o[0] - 0.1, o[1] + 0.1, o[2] - 0.1, o[3] + 0.1), rx(X1 + 0.015, o[0], o[1], o[2], o[3])]);
      ok += ph('oks', [rx(X1 + 0.02, o[0] - 0.12, o[1] + 0.12, o[2] - 0.12, o[3] + 0.16), rx(X1 + 0.02, o[0], o[1], o[2], o[3])]);
    });
    if (AF) { // скляний фронтон: рами, імпости, двері по центру
      var gz = function (y) { return Math.min(afz(y), RZ) - 0.25; }, gp = [X1 + 0.02, Y0 + 0.5, ZP + 0.2, X1 + 0.02, Y1 - 0.5, ZP + 0.2, X1 + 0.02, Y1 - 0.5, gz(Y1 - 0.5), X1 + 0.02, RY, RZ - 0.45, X1 + 0.02, Y0 + 0.5, gz(Y0 + 0.5)];
      wn = pg('gl r', gp); var mm = ''; range(Y0 + 0.5 + 1.0, Y1 - 0.5 - 0.1, 1.0).forEach(function (y) { mm += pl('mu', [X1 + 0.03, y, ZP + 0.2, X1 + 0.03, y, gz(y)]); });
      wn += mm + pl('mu', [X1 + 0.03, Y0 + 0.5, ZF2 + 0.9, X1 + 0.03, Y1 - 0.5, ZF2 + 0.9]) + pg('dr', rx(X1 + 0.03, RY - 0.5, RY + 0.5, ZP + 0.2, ZP + 2.3));
      gw2 = pg('glw', gp.map(function (v, i) { return i % 3 === 0 ? v + 0.01 : v; })); tp = pl('tape', gp.concat(gp.slice(0, 3)));
    }
    // рами склопакетів, імпости, відблиски на склі, підвіконня; вхідні двері — філенки, скляна вставка, поріг
    var Rf = function (f, q, a0, a1, z0, z1) { return f === 'l' ? ry(q, a0, a1, z0, z1) : rx(q, a0, a1, z0, z1); };
    var FRC = C.s === 'barn' || C.s === 'minimal' ? '#38363b' : '#e6e2da', SIL = ['#d8d4cc', '#8f8a83', '#b5afa6'];
    var wdet = function (f, q, o) {
      var a0 = o[0], a1 = o[1], z0 = o[2], z1 = o[3], w = a1 - a0, hh2 = z1 - z0, m = (a0 + a1) / 2;
      var Q = function (u, v) { var a = a0 + u * w, z = z0 + v * hh2; return f === 'l' ? [a, q, z] : [q, a, z]; };
      var s = fh(FRC, [Rf(f, q, a0, a1, z0, z1), Rf(f, q, a0 + 0.07, a1 - 0.07, z0 + 0.07, z1 - 0.07)]) + (w > 0.9 ? fz(FRC, Rf(f, q, m - 0.03, m + 0.03, z0, z1)) : '') +
        fz('rgba(255,255,255,.13)', Q(0.3, 0.92).concat(Q(0.47, 0.92), Q(0.19, 0.1), Q(0.08, 0.1))) + fz('rgba(255,255,255,.08)', Q(0.56, 0.92).concat(Q(0.61, 0.92), Q(0.36, 0.1), Q(0.31, 0.1))) +
        ln('rgba(0,0,0,.35)', 0.5, Q(0, 0).concat(Q(1, 0)));
      return s + (f === 'l' ? bxf(SIL, a0 - 0.04, a1 + 0.04, q - 0.01, q + 0.06, z0 - 0.05, z0) : bxf(SIL, q - 0.01, q + 0.06, a0 - 0.04, a1 + 0.04, z0 - 0.05, z0));
    };
    if (!AF) {
      OY.forEach(function (o) {
        var q = Y1 + 0.012;
        if (!o[4]) { wn += wdet('l', q, o); return; }
        wn += fh('rgba(0,0,0,.3)', [ry(q, o[0] + 0.4, o[1] - 0.1, o[2] + 0.12, o[3] - 0.12), ry(q, o[0] + 0.44, o[1] - 0.14, o[2] + 0.16, o[3] - 0.16)]) +
          ln('rgba(0,0,0,.3)', 0.6, [o[0] + 0.44, q, o[2] + 0.75, o[1] - 0.14, q, o[2] + 0.75]) + ln('rgba(0,0,0,.3)', 0.6, [o[0] + 0.44, q, o[2] + 1.6, o[1] - 0.14, q, o[2] + 1.6]) +
          fz('#26333c', ry(q, o[0] + 0.12, o[0] + 0.3, o[2] + 0.3, o[3] - 0.25)) + fz('rgba(255,255,255,.2)', ry(q, o[0] + 0.15, o[0] + 0.18, o[2] + 0.5, o[3] - 0.5)) +
          bxf(SIL, o[0] - 0.05, o[1] + 0.05, q - 0.01, q + 0.1, o[2] - 0.04, o[2]);
      });
      OX.concat(GWN).forEach(function (o) { wn += wdet('r', X1 + 0.012, o); });
    }
    if (brus) A('r_win', 0, ok, { c: 'ow' });
    A(Kk.win, brus ? 0.35 : 0, wn, { c: 'ow' });
    A(Kk.win, brus ? 0.6 : 0.4, tp, { c: 'ow', h: [Kk.fac, frame ? 0.45 : 0.1] });
    /* ── фасад: система за технологією й стилем (штукатурка, облицювальна цегла, вентфасад з облицюванням) */
    var D = { block: 0.12, brick: 0.2, frame: 0.1, brus: 0.005 }[mat], gt = HIP || FL ? null : [RY, RZ - 0.3], fz1 = FL ? ZT + 0.6 : MZ;
    if (AF) {
      var gpo = [X1 + 0.06, Y0 - 0.05, ZP, X1 + 0.06, Y1 + 0.05, ZP, X1 + 0.06, Y1 + 0.05, afz(Y1), X1 + 0.06, RY, RZ - 0.15, X1 + 0.06, Y0 - 0.05, afz(Y0)];
      A('fac_f', 0.45, '<path class="clad r" fill-rule="evenodd" d="M' + pp(gpo).replace(/ /g, 'L') + 'ZM' + pp(gp.map(function (v, i) { return i % 3 === 0 ? X1 + 0.06 : v; })).replace(/ /g, 'L') + 'Z"/>', { c: 'ow' });
    } else if (brus) A('r_fin', 0, skin('lz', X0, X1, Y0, Y1, D, ZP, ZT, OY, OX), { c: 'ow' });
    else if (H.FS === 'c' || H.FS === 'clad') { // вентфасад: утеплення (у каркаса — мембрана), контррейка, облицювання
      if (frame) A('f_ins', 0.3, skin('mb', X0, X1, Y0, Y1, 0.04, ZP, fz1, OY, OX, gt), { c: 'ow' });
      else A(Kk.fac, 0, skin(brick ? 'wool' : 'ins', X0, X1, Y0, Y1, 0.1, ZP + (brick ? 0 : 0.3), fz1, OY, OX, gt), { c: 'ow' });
      var bt = '', vd = C.s === 'barn', ztop = FL ? ZT + 0.6 : ZT;
      if (vd) { range(ZP + 0.4, ztop, 0.8).forEach(function (z) { bt += pl('bat', [X1 + 0.07, Y0, z, X1 + 0.07, Y1, z]) + pl('bat', [X0, Y1 + 0.07, z, X1, Y1 + 0.07, z]); }); }
      else { range(Y0 + 0.2, Y1, 0.6).forEach(function (y) { bt += pl('bat', [X1 + 0.07, y, ZP, X1 + 0.07, y, ztop]); }); range(X0 + 0.2, X1, 0.6).forEach(function (x) { bt += pl('bat', [x, Y1 + 0.07, ZP, x, Y1 + 0.07, ztop]); }); }
      A(Kk.fac, frame ? 0 : 0.3, bt, { c: 'ow' });
      A(Kk.fac, 0.45, skin('clad', X0, X1, Y0, Y1, Math.max(D, 0.14), ZP, fz1, OY, OX, gt) + (plate && !frame ? '' : pg('plt r', rx(X1 + D, Y0 - D, Y1 + D, ZP - 0.25, ZP)) + pg('plt l', ry(Y1 + D, X0 - D, X1 + D, ZP - 0.25, ZP))), { c: 'ow' });
      if (!plate || frame) {} else A(Kk.fac, 0.5, pg('xpsv r', rx(X1 + 0.15, Y0 - 0.15, Y1 + 0.15, ZP - 0.25, ZP + 0.05)) + pg('plt l', ry(Y1 + 0.15, X0 - 0.15, X1 + 0.15, ZP - 0.25, ZP + 0.05)) + pg('plt r', rx(X1 + 0.16, Y0 - 0.15, Y1 + 0.15, ZP - 0.25, ZP + 0.05)), { c: 'ow' });
    } else if (frame) { // каркас під штукатурку: мембрана, плити, армувальний шар і штукатурка
      A('f_ins', 0.3, skin('mb', X0, X1, Y0, Y1, 0.04, ZP, fz1, OY, OX, gt), { c: 'ow' });
      A('fac_f', 0.45, skin('rnd', X0, X1, Y0, Y1, D, ZP, fz1, OY, OX, gt) + pg('plt r', rx(X1 + D, Y0 - D, Y1 + D, ZP - 0.25, ZP)) + pg('plt l', ry(Y1 + D, X0 - D, X1 + D, ZP - 0.25, ZP)), { c: 'ow' });
    } else if (mat === 'block') {
      A('fac_b', 0, skin('ins', X0, X1, Y0, Y1, D, ZP + 0.3, fz1, OY, OX, gt) + pg('xpsv r', rx(X1 + D, Y0 - D, Y1 + D, ZP - 0.25, ZP + 0.3)) + pg('xpsv l', ry(Y1 + D, X0 - D, X1 + D, ZP - 0.25, ZP + 0.3)), { c: 'ow' });
      A('fac_b', 0.5, skin('rnd', X0, X1, Y0, Y1, D + 0.01, ZP + 0.3, fz1, OY, OX, gt) + pg('plt r', rx(X1 + D + 0.01, Y0 - D, Y1 + D + 0.01, ZP - 0.25, ZP + 0.3)) + pg('plt l', ry(Y1 + D + 0.01, X0 - D, X1 + D + 0.01, ZP - 0.25, ZP + 0.3)), { c: 'ow' });
    } else if (brick) {
      A('fac_k', 0, skin('wool', X0, X1, Y0, Y1, 0.1, ZP, fz1, OY, OX, gt), { c: 'ow' });
      A('fac_k', 0.45, skin('fbr', X0, X1, Y0, Y1, D, ZP - 0.1, fz1, OY, OX, gt), { c: 'ow' });
    }
    // стильові деталі фасаду: класика — карниз і обрамлення вікон; шале — камінь по цоколю; козирок над входом
    var FD = brus ? 0.01 : CL || H.FS === 'c' ? Math.max(D, 0.14) : D;
    // фасад: AO біля цоколю й під звисом (градієнт у площині грані), фактура штукатурки, відливи; ганок зі сходинкою й кронштейни козирка
    if (!AF) {
      var fq = FD + 0.012, fb = mat === 'block' && H.FS === 'r' ? ZP + 0.3 : ZP, AOs = [[0, '#000', 0.3], [0.1, '#000', 0], [0.82, '#000', 0], [1, '#000', 0.26]];
      var sk = skin('dzq', X0, X1, Y0, Y1, fq, fb, fz1, OY, OX), fo = '<defs>' + lgr('dzf-l', 'l', Y1 + fq, fb, fz1, AOs) + lgr('dzf-r', 'r', X1 + fq, fb, fz1, gt ? AOs.slice(0, 2) : AOs) + '</defs>';
      if (H.FS === 'r' || H.FS === 'rnd') fo += sk.replace(/class="dzq [lr]"/g, 'fill="url(#bz-dz-st)"');
      fo += sk.replace(/class="dzq l"/g, 'fill="url(#bz-dzf-l)"').replace(/class="dzq r"/g, 'fill="url(#bz-dzf-r)"');
      OY.forEach(function (o) { if (!o[4] && o[2] > ZP + 0.2) fo += bxf(SIL, o[0] - 0.06, o[1] + 0.06, Y1 + FD - 0.01, Y1 + FD + 0.1, o[2] - 0.05, o[2]); });
      OX.forEach(function (o) { if (o[2] > ZP + 0.2) fo += bxf(SIL, X1 + FD - 0.01, X1 + FD + 0.1, o[0] - 0.06, o[1] + 0.06, o[2] - 0.05, o[2]); });
      A(Kk.fac, 0.6, fo, { c: 'ow' });
      var py = Y1 + FD, PC3 = ['#8a857e', '#55504a', '#6a655e'], pch = '';
      [dc[0] - 0.3, dc[1] + 0.3].forEach(function (x) { pch += ln('#2c2b2f', 1.3, [x, py, ZP + 1.85, x, py + 0.8, ZP + 2.45]); });
      pch += bxf(PC3, dc[0] - 0.6, dc[1] + 0.6, py, py + 1.2, 0, ZP - 0.01) + fz('url(#bz-dz-cc)', rz(ZP - 0.008, dc[0] - 0.6, dc[1] + 0.6, py, py + 1.2)) + bxf(PC3, dc[0] - 0.45, dc[1] + 0.45, py + 1.2, py + 1.5, 0, 0.12) +
        ln('rgba(255,255,255,.18)', 0.6, [dc[0] - 0.6, py + 1.2, ZP - 0.01, dc[1] + 0.6, py + 1.2, ZP - 0.01, dc[1] + 0.6, py, ZP - 0.01]) + fz('rgba(0,0,0,.3)', rz(0.03, dc[0] - 0.45, dc[1] + 0.75, py + 1.5, py + 1.72)) + fz('#3b3530', rz(ZP - 0.005, dX - 0.45, dX + 0.45, py + 0.15, py + 0.7));
      A(Kk.fac, 0.88, pch, { m: 'd', c: 'ow' });
    }
    if (C.s === 'classic' && !brus) {
      var sur = ''; OY.forEach(function (o) { if (!o[4]) sur += ph('sur', [ry(Y1 + FD + 0.012, o[0] - 0.14, o[1] + 0.14, o[2] - 0.12, o[3] + 0.2), ry(Y1 + FD + 0.012, o[0], o[1], o[2], o[3])]); });
      OX.forEach(function (o) { sur += ph('sur', [rx(X1 + FD + 0.012, o[0] - 0.14, o[1] + 0.14, o[2] - 0.12, o[3] + 0.2), rx(X1 + FD + 0.012, o[0], o[1], o[2], o[3])]); });
      A(Kk.fac, 0.8, sur + ring('crn', X0 - FD - 0.12, X1 + FD + 0.12, Y0 - FD - 0.12, Y1 + FD + 0.12, 0.3, ZT - 0.05, ZT + 0.18, [], []).o + (two ? ring('crn', X0 - FD - 0.04, X1 + FD + 0.04, Y0 - FD - 0.04, Y1 + FD + 0.04, 0.2, ZF2 - 0.12, ZF2, [], []).o : ''), { c: 'ow' });
    }
    if (C.s === 'chalet') A(Kk.fac, 0.8, skin('stn', X0, X1, Y0, Y1, FD + 0.04, ZP - 0.25, ZP + 1.0, OY, OX), { c: 'ow' });
    if (!AF) A(Kk.fac, 0.9, box('cnp', dc[0] - 0.4, dc[1] + 0.4, Y1 + FD, Y1 + FD + (C.s === 'minimal' ? 1.4 : 1.0), ZP + 2.45, ZP + 2.6) + (C.s === 'classic' ? box('col2', dc[0] - 0.3, dc[0] - 0.12, Y1 + FD + 0.75, Y1 + FD + 0.93, ZP, ZP + 2.45) + box('col2', dc[1] + 0.12, dc[1] + 0.3, Y1 + FD + 0.75, Y1 + FD + 0.93, ZP, ZP + 2.45) : ''), { m: 'd', c: 'ow' });
    // цоколь: оздоблення поверх XPS плити / стрічки (разом із фасадом)
    var cx2 = plate ? Sx1 + (frame ? 0.02 : 0.01) : X1 + 0.35, cy2 = plate ? Sy1 + (frame ? 0.02 : 0.01) : Y1 + 0.35, c0 = plate ? Sx0 : X0 - 0.35, c1 = plate ? Sy0 : Y0 - 0.35;
    if (frame || !plate) A(Kk.fac, 0.5, pg('plt r', rx(cx2, c1, cy2, -0.03, ZP)) + pg('plt l', ry(cy2, c0, cx2, -0.03, ZP)) + pg('plt t', rz(ZP, c0, cx2, cy2 - 0.12, cy2)) + pg('plt t', rz(ZP, cx2 - 0.12, cx2, c1, cy2)), { c: 'ow' });
    // цоколь «плиткою під камінь»; бра біля входу й на розі (вдень — корпуси, ввечері — ореоли й світло по стіні)
    var PLr = frame || !plate ? [cy2, cx2, c0, c1, -0.03, ZP] : CL || H.FS === 'c' ? [Y1 + 0.15, X1 + 0.16, X0 - 0.15, Y0 - 0.15, ZP - 0.25, ZP + 0.05] : mat === 'block' ? [Y1 + D + 0.01, X1 + D + 0.01, X0 - D, Y0 - D, ZP - 0.25, ZP + 0.3] : null;
    if (PLr && !AF) A(Kk.fac, 0.62, fz('url(#bz-dz-pl-l)', ry(PLr[0] + 0.004, PLr[2], PLr[1], PLr[4], PLr[5])) + fz('url(#bz-dz-pl-r)', rx(PLr[1] + 0.004, PLr[3], PLr[0], PLr[4], PLr[5])) +
      ln('rgba(255,255,255,.2)', 0.6, [PLr[2], PLr[0] + 0.004, PLr[5], PLr[1] + 0.004, PLr[0] + 0.004, PLr[5], PLr[1] + 0.004, PLr[3], PLr[5]]), { c: 'ow' });
    var SC = AF ? [] : [['l', dc[0] - 0.62, ZP + 1.85], ['l', dc[1] + 0.62, ZP + 1.85], ['r', Y1 - 0.45, ZP + 2.05]];
    if (SC.length) {
      var scB = '', scG = '';
      SC.forEach(function (q) {
        var f = q[0], a = q[1], z = q[2], pl0 = (f === 'l' ? Y1 : X1) + FD + 0.01, Pz = function (u, zz) { return f === 'l' ? [a + u, pl0, zz] : [pl0, a + u, zz]; };
        scB += f === 'l' ? bxf(['#4a4850', '#1f1e22', '#2c2b2f'], a - 0.07, a + 0.07, pl0, pl0 + 0.13, z - 0.14, z + 0.1) : bxf(['#4a4850', '#1f1e22', '#2c2b2f'], pl0, pl0 + 0.13, a - 0.07, a + 0.07, z - 0.14, z + 0.1);
        var c = P.apply(null, Pz(0, z - 0.05)).split(',');
        scG += fz('rgba(255,206,140,.17)', Pz(-0.5, z - 1.5).concat(Pz(0.5, z - 1.5), Pz(0.08, z), Pz(-0.08, z))) + fz('rgba(255,214,150,.14)', Pz(-0.3, z + 0.12).concat(Pz(0.3, z + 0.12), Pz(0.05, z + 0.4), Pz(-0.05, z + 0.4))) +
          dot('url(#bz-rg-house)', c, 0, 0, 15) + dot('#fff1d0', c, 0, 1, 1.6);
      });
      A(Kk.fac, 0.93, scB, { m: 'd', c: 'ow' });
      A('land', 0.45, scG);
    }
    // склопакети поверх фасаду (фасад має отвори) — світло інтерʼєру; вікно у фронтоні мансарди — поверх оздоблення фронтону
    A('int', 0.6, gw2);
    // вечір: вікна різних відтінків (тепле, бурштинове, холодне від ТВ, одне темне), штори, темні рами на світлі; світло з вікон на землі
    if (!AF) {
      var TN = [['#ffd08a', 0.34], ['#ff9c48', 0.3], ['#fff2da', 0.42], ['#86a9dc', 0.32], ['#211d1a', 0.66], ['#ffc070', 0.12]], wi = 0, tnt = '', spl = '';
      var wtint = function (f, q, o) {
        var a0 = o[0] + 0.08, a1 = o[1] - 0.08, z0 = o[2] + 0.08, z1 = o[3] - 0.08, t = TN[(wi * 5 + 2) % 6], R = function (b0, b1, c0, c1) { return Rf(f, q, b0, b1, c0, c1); }, m = (a0 + a1) / 2;
        var s = fz(t[0], R(a0, a1, z0, z1), t[1]);
        if (wi % 3 === 1 && t[0] !== '#211d1a') s += fz('rgba(140,80,40,.42)', R(a0, a0 + (a1 - a0) * 0.24, z0, z1)) + fz('rgba(140,80,40,.36)', R(a1 - (a1 - a0) * 0.18, a1, z0, z1));
        s += fh('rgba(58,40,24,.6)', [R(a0, a1, z0, z1), R(a0 + 0.05, a1 - 0.05, z0 + 0.05, z1 - 0.05)]) + (a1 - a0 > 0.75 ? fz('rgba(58,40,24,.55)', R(m - 0.025, m + 0.025, z0, z1)) : '');
        if (o[2] < ZB1 && t[0] !== '#211d1a') spl += f === 'l' ? fz('rgba(255,196,120,.11)', [a0, Y1 + FD + 0.15, 0.03, a1, Y1 + FD + 0.15, 0.03, a1 + 0.35, Y1 + FD + 1.6, 0.03, a0 - 0.35, Y1 + FD + 1.6, 0.03]) :
          fz('rgba(255,196,120,.11)', [X1 + FD + 0.15, a0, 0.03, X1 + FD + 0.15, a1, 0.03, X1 + FD + 1.6, a1 + 0.35, 0.03, X1 + FD + 1.6, a0 - 0.35, 0.03]);
        wi++; return s;
      };
      OY.forEach(function (o) { if (!o[4]) tnt += wtint('l', Y1 + 0.025, o); else tnt += fz('#ffc878', ry(Y1 + 0.02, o[0] + 0.12, o[0] + 0.3, o[2] + 0.3, o[3] - 0.25), 0.8); });
      OX.concat(GWN).forEach(function (o) { tnt += wtint('r', X1 + 0.025, o); });
      A('int', 0.65, tnt);
      A('land', 0.5, spl);
    }
    if (GWN.length) A(Kk.fac, 0.95, GWN.map(function (o) { return pg('gl r', rx(X1 + FD + 0.02, o[0], o[1], o[2], o[3])) + pl('fr', [X1 + FD + 0.02, o[0], o[2], X1 + FD + 0.02, o[1], o[2], X1 + FD + 0.02, o[1], o[3], X1 + FD + 0.02, o[0], o[3], X1 + FD + 0.02, o[0], o[2]]); }).join(''), { c: 'ow' });
    /* ── дах */
    var seam = { barn: 1, scandi: 1, aframe: 1 }[C.s] || (C.s !== 'classic' && C.s !== 'chalet' && (frame || brus)), prof = '';
    if (FL) { // плоска покрівля: плита (2 пов.), парапет, ухилоутворення й утеплення, мембрана, лійки; тераса — плитка на опорах, скляне огородження, вихід на дах
      var RB = ZT, pr = ring('par', X0 - FD, X1 + FD, Y0 - FD, Y1 + FD, 0.25, RB, RB + 0.6, [], []);
      if (two) A(Kk.raf, 0, box(frame ? 'jst' : 'sl', X0, X1, Y0, Y1, ZB2 + 0.01, ZT), { m: 'd' });
      A(Kk.raf, 0.3, pr.i);
      A(Kk.raf, 0.55, pg('xps', rz(RB + 0.18, X0 - FD + 0.25, X1 + FD - 0.25, Y0 - FD + 0.25, Y1 + FD - 0.25)));
      A(Kk.raf, 0.3, pr.o, { c: 'ow' });
      A('roof', 0.35, pg('mbr', rz(RB + 0.3, X0 - FD + 0.25, X1 + FD - 0.25, Y0 - FD + 0.25, Y1 + FD - 0.25)) + pg('rsh f', rz(RB + 0.301, X0 - FD + 0.25, X1 + FD - 0.25, Y0 - FD + 0.25, Y1 + FD - 0.25)) + circ('drn2', X0 + 1, Y0 + 1, RB + 0.31, 2.5) + circ('drn2', X1 - 1, Y0 + 1, RB + 0.31, 2.5) + ring('cap', X0 - FD - 0.04, X1 + FD + 0.04, Y0 - FD - 0.04, Y1 + FD + 0.04, 0.33, RB + 0.6, RB + 0.66, [], []).o, { c: 'ow' });
      if (C.r) {
        var dk = pg('deck', rz(RB + 0.42, X0 + 0.4, X1 - 0.4, Y0 + 0.4, Y1 - 0.4)); range(X0 + 0.55, X1 - 0.5, 0.15 * 4).forEach(function (x) { dk += pl('dkl2', [x, Y0 + 0.4, RB + 0.42, x, Y1 - 0.4, RB + 0.42]); });
        A('roof', 0.6, dk + box(WC === 'wf' ? 'osb' : WC, X0 + 0.5, X0 + 2.9, Y0 + 0.5, Y0 + 2.9, RB + 0.3, RB + 2.6) + box('sl', X0 + 0.4, X0 + 3.0, Y0 + 0.4, Y0 + 3.0, RB + 2.6, RB + 2.8) + pg('dr', ry(Y0 + 2.91, X0 + 1.1, X0 + 2.0, RB + 0.42, RB + 2.4)), { m: 'd' });
        A('roof', 0.75, pg('glp', rx(X1 + FD - 0.05, Y0 - FD + 0.3, Y1 + FD - 0.3, RB + 0.66, RB + 1.6)) + pg('glp', ry(Y1 + FD - 0.05, X0 - FD + 0.3, X1 + FD - 0.3, RB + 0.66, RB + 1.6)), { c: 'ow' });
      }
    } else if (AF) {
      var rbA = ''; range(X0 - O + 0.1, X1 + O - 0.05, 0.6).forEach(function (x) { rbA += pl('cb', [x, RY, RZ + 0.05, x, Y1 + O, EZ + 0.05]); });
      A('f_osb', 0.2, pg('osbs', afF), { c: 'ow' });
      A('rafters', 0, pg('mem', afF) + rbA, { c: 'ow' });
      range(X0 - O + 0.5, X1 + O - 0.1, 0.5).forEach(function (x) { prof += pl('sm', [x, RY, RZ + 0.1, x, Y1 + O, EZ + 0.1]); });
      A('roof', 0.35, pg('rf f', afF.map(function (v, i) { return i % 3 === 2 ? v + 0.1 : v; })) + prof + pg('rsh', afF.map(function (v, i) { return i % 3 === 2 ? v + 0.11 : v; })) + pl('rk', [X1 + O, Y0 - O, EZ + 0.1, X1 + O, RY, RZ + 0.1, X1 + O, Y1 + O, EZ + 0.1]) + pl('rdg2', [X0 - O, RY, RZ + 0.16, X1 + O, RY, RZ + 0.16]), { m: 'd', c: 'ow' });
    } else {
      var hh = RY - Y0 + O, rb = '', rfr = '', xs = range(X0 - O + 0.1, X1 + O - 0.1, 0.6);
      var back, front, side = null, sideL = null;
      if (HIP) {
        back = [X0 - O, Y0 - O, EZ, X1 + O, Y0 - O, EZ, X1 + O - hh, RY, RZ, X0 - O + hh, RY, RZ]; front = [X0 - O, Y1 + O, EZ, X1 + O, Y1 + O, EZ, X1 + O - hh, RY, RZ, X0 - O + hh, RY, RZ];
        side = [X1 + O, Y0 - O, EZ, X1 + O, Y1 + O, EZ, X1 + O - hh, RY, RZ];
        sideL = [X0 - O, Y1 + O, EZ, X0 - O, Y0 - O, EZ, X0 - O + hh, RY, RZ]; // дальня вальма: при ухилі 30° її видно згори — без неї світилися крокви й карниз
        xs.forEach(function (x) { // крокви ближнього схилу й нарожники: коротші біля вальм
          var a = Math.min(1, Math.min(x - (X0 - O), (X1 + O) - x) / hh), y = Y1 + O - a * hh, z = EZ + a * (RZ - EZ);
          rfr += pl('raf', [x, Y1 + O, EZ, x, y, z]); rb += pl('raf', [x, Y0 - O, EZ, x, Y0 - O + a * hh, z]);
        });
        range(Y0 - O + 0.4, Y1 + O - 0.3, 0.6).forEach(function (y) { var a = Math.min(1, Math.min(y - (Y0 - O), (Y1 + O) - y) / hh); rfr += pl('raf', [X1 + O, y, EZ, X1 + O - a * hh, y, EZ + a * (RZ - EZ)]); });
        rfr += pl('rdg', [X1 + O, Y1 + O, EZ, X1 + O - hh, RY, RZ]) + pl('rdg', [X1 + O, Y0 - O, EZ, X1 + O - hh, RY, RZ]) + pl('rdg', [X0 - O, Y1 + O, EZ, X0 - O + hh, RY, RZ]);
      } else {
        back = [X0 - O, Y0 - O, EZ, X1 + O, Y0 - O, EZ, X1 + O, RY, RZ, X0 - O, RY, RZ]; front = [X0 - O, Y1 + O, EZ, X1 + O, Y1 + O, EZ, X1 + O, RY, RZ, X0 - O, RY, RZ];
        xs.forEach(function (x) { rb += pl('raf', [x, Y0 - O, EZ, x, RY, RZ]); rfr += pl('raf', [x, RY, RZ, x, Y1 + O, EZ]); });
      }
      var sup = ''; if (brus) xs.forEach(function (x) { sup += box('sup', x - 0.08, x + 0.08, Y1 - 0.32, Y1 - 0.08, ZT, ZT + 0.1); });
      A(Kk.raf, 0, rb + pl('rdg', [X0 - O + (HIP ? hh : 0), RY, RZ, X1 + O - (HIP ? hh : 0), RY, RZ]) + rfr + sup, { m: 'd', c: 'ow' });
      A(Kk.raf, 0.35, pg('mem', back) + (sideL ? pg('mem', sideL) : '') + pg('mem', front) + (side ? pg('mem', side) : ''), { c: 'ow' });
      var cbt = '';
      if (!HIP) xs.forEach(function (x) { cbt += pl('cb', [x, RY, RZ + 0.05, x, Y1 + O, EZ + 0.05]); });
      range(0.08, 1, 0.12).forEach(function (u) { var y = Y1 + O - u * hh, z = EZ + u * (RZ - EZ) + 0.08, e = HIP ? u * hh : 0; cbt += pl('bttn', [X0 - O + e, y, z, X1 + O - e, y, z]); });
      A(Kk.raf, 0.65, cbt, { c: 'ow' });
      var lift = function (a) { return a.map(function (v, i) { return i % 3 === 2 ? v + 0.1 : v; }); };
      // фальци з тінню збоку / ряди черепиці зі світлим краєм; снігозатримувач над карнизом
      if (seam) range(X0 - O + 0.5, X1 + O - 0.1, 0.5).forEach(function (x) { var a = HIP ? Math.min(1, Math.min(x - (X0 - O), (X1 + O) - x) / hh) : 1; prof += ln('rgba(0,0,0,.34)', 1.1, [x + 0.07, Y1 + O - a * hh, EZ + a * (RZ - EZ) + 0.1, x + 0.07, Y1 + O, EZ + 0.1]) + pl('sm', [x, Y1 + O - a * hh, EZ + a * (RZ - EZ) + 0.1, x, Y1 + O, EZ + 0.1]); });
      else range(0.06, 1, 0.075).forEach(function (u) { var y = Y1 + O - u * hh, z = EZ + u * (RZ - EZ) + 0.1, e = HIP ? u * hh : 0; prof += ln('rgba(255,255,255,.07)', 1.3, [X0 - O + e, y + 0.03, z - 0.02, X1 + O - e, y + 0.03, z - 0.02]) + pl('tl', [X0 - O + e, y, z, X1 + O - e, y, z]); if (HIP) prof += pl('tl', [X1 + O - u * hh, Y0 - O + u * hh, z, X1 + O - u * hh, Y1 + O - u * hh, z]); });
      [0.13, 0.15].forEach(function (u, i) { var y = Y1 + O - u * hh, z = EZ + u * (RZ - EZ) + 0.18, e = HIP ? u * hh + 0.1 : 0.15; prof += ln(i ? '#b7b2aa' : 'rgba(0,0,0,.4)', i ? 0.8 : 1.2, [X0 - O + e, y + (i ? 0 : 0.03), z - (i ? 0 : 0.03), X1 + O - e, y + (i ? 0 : 0.03), z - (i ? 0 : 0.03)]); });
      var vx = X0 + 1.0, vz = zr(Y0 + 0.7) + 0.12, rws = '';
      if (attic) range(X0 + 1.4, X1 - 1.0, Math.max(2.6, H.W / 4)).forEach(function (x) { var u0 = 0.3, u1 = 0.55; rws += pg('gl', [x, Y1 + O - u0 * hh, EZ + u0 * (RZ - EZ) + 0.12, x + 0.8, Y1 + O - u0 * hh, EZ + u0 * (RZ - EZ) + 0.12, x + 0.8, Y1 + O - u1 * hh, EZ + u1 * (RZ - EZ) + 0.12, x, Y1 + O - u1 * hh, EZ + u1 * (RZ - EZ) + 0.12]); });
      A('roof', 0.35, pg('rf b', lift(back)) + (sideL ? pg('rf b', lift(sideL)) : '') + box('vent', vx, vx + 0.3, Y0 + 0.55, Y0 + 0.85, vz - 0.4, vz + 0.8) + pg('rf f', lift(front)) + (side ? pg('rf s', lift(side)) : '') + prof + pg('rsh', lift(front)) + (side ? pg('rsh s', lift(side)) : '') + rws +
        (HIP ? '' : pl('rk', [X1 + O, Y0 - O, EZ + 0.1, X1 + O, RY, RZ + 0.1, X1 + O, Y1 + O, EZ + 0.1])) + pl('rdg2', [X0 - O + (HIP ? hh : 0), RY, RZ + 0.16, X1 + O - (HIP ? hh : 0), RY, RZ + 0.16]), { m: 'd', c: 'ow' });
      if (O > 0.2) { // лобова дошка, ринва з гаками, два водостоки з коліном і відливом на відмостку
        var gy = Y1 + O + 0.08, gz2 = EZ - 0.05, gtr = fz('#232226', ry(Y1 + O + 0.02, X0 - O, X1 + O, EZ - 0.14, EZ + 0.1)) + ln('rgba(255,255,255,.1)', 0.6, [X0 - O, Y1 + O + 0.02, EZ + 0.1, X1 + O, Y1 + O + 0.02, EZ + 0.1]) + pl('gut', [X0 - O, gy, gz2, X1 + O, gy, gz2]) + ln('rgba(255,255,255,.22)', 0.6, [X0 - O, gy, gz2 + 0.05, X1 + O, gy, gz2 + 0.05]);
        range(X0 - O + 0.4, X1 + O - 0.2, 0.9).forEach(function (x) { gtr += ln('#5a585e', 0.8, [x, Y1 + O + 0.02, EZ - 0.02, x, gy + 0.05, gz2 - 0.05]); });
        [X0 - O + 0.15, X1 + O - 0.15].forEach(function (x) { gtr += pl('gut', [x, gy, gz2, x, gy, 0.42, x, gy + 0.28, 0.2]) + ln('rgba(255,255,255,.2)', 0.5, [x - 0.04, gy, gz2, x - 0.04, gy, 0.45]) + fz('#6a655e', rz(0.03, x - 0.15, x + 0.15, gy + 0.2, gy + 0.65)); });
        A('roof', 0.7, gtr, { c: 'ow' });
      }
    }
    // навіс для авто: стовпи й плоский дах
    if (CP) A('roof', 0.5, box('post', CP[0], CP[0] + 0.15, CP[3] - 0.15, CP[3], ZP, 2.7) + box('post', CP[1] - 0.15, CP[1], CP[3] - 0.15, CP[3], ZP, 2.7) + box('post', CP[0], CP[0] + 0.15, CP[2], CP[2] + 0.15, ZP, 2.7) +
      box('wsl', CP[0] - 0.2, CP[1] + 0.05, CP[2] - 0.2, CP[3] + 0.3, 2.7, 2.92), { m: 'd' });
    /* ── передній план: техніка, дрон, ганок (брус), дерева, світло, людина для масштабу, гарантія */
    var tk = [GX - 1.8, GX - 0.2, GY - 1.6, GY - 0.4];
    var trk = box('trk', tk[0], tk[1], tk[2], tk[3], 0, 0.9) + box('trc', tk[0], tk[0] + 0.7, tk[3], tk[3] + 0.6, 0, 1.2);
    if (plate && !frame) A('pour', 0, trk + pl('boom', [tk[0] + 1, tk[2] + 0.6, 1.2, cx + 4.4, cy + 2.9, 5.6, cx + 0.8, cy + 0.9, 4.2, cx + 0.2, cy + 0.5, 1.2]) + pl('hose', [cx + 0.2, cy + 0.5, 1.2, cx + 0.2, cy + 0.5, 0.4]), { h: ['pour', 0.95] });
    else if (plate) A('pour', 0, trk + pl('boom', [tk[0] + 1, tk[2] + 0.6, 1.2, cx + 4.4, cy + 2.9, 4.4, cx + 0.8, cy + 0.9, 2.8, cx + 0.2, cy + 0.5, 0.9]) + pl('hose', [cx + 0.2, cy + 0.5, 0.9, cx + 0.2, cy + 0.5, 0.35]), { h: ['pour', 0.95] });
    else A('s_pour', 0, trk + pl('boom', [tk[0] + 1, tk[2] + 0.6, 1.2, X1 + 1.2, Y1 + 0.6, 2.6, X1 + 0.4, Y1 + 0.4, 0.9]) + pl('hose', [X1 + 0.4, Y1 + 0.4, 0.9, X1 + 0.4, Y1 + 0.3, 0.35]), { h: ['s_pour', 0.95] });
    if (!frame && !brus) A('slab', 0, box('trk', 0.4, 2.4, GY - 1.8, GY - 0.6, 0, 0.9) + pl('boom', [1.4, GY - 1.2, 1.0, cx + 0.2, cy, ZF2 + 6.1]) + pl('hose', [cx + 0.2, cy, ZF2 + 6.1, cx + 0.2, cy, ZF2 + 1.1]) + box('sl', cx - 0.8, cx + 1.2, cy - 1.3, cy + 1.7, ZF2 + 0.9, ZF2 + 1.12), { h: ['slab', 0.9] });
    A('geo', 0, pl('tri', [GX - 1.6, GY - 1.4, 0, GX - 1.0, GY - 1.1, 1.5, GX - 0.4, GY - 1.5, 0]) + pl('tri', [GX - 1.0, GY - 1.1, 1.5, GX - 0.8, GY - 0.5, 0]) + box('tri-h', GX - 1.2, GX - 0.8, GY - 1.3, GY - 0.9, 1.5, 1.8), { h: ['base', 0] });
    var drone = function () { var q = P(GX - 1.4, 1.6, RZ + 1.5).split(','), x = +q[0], y = +q[1]; return '<g class="drn"><path d="M' + (x - 13) + ' ' + y + 'h26M' + x + ' ' + (y - 5) + 'v10" class="dra"/><rect x="' + (x - 4) + '" y="' + (y - 2.5) + '" width="8" height="5" rx="1.5" class="drb"/>' +
      [[-13, 0], [13, 0], [0, -5], [0, 5]].map(function (q2) { return '<ellipse cx="' + (x + q2[0]) + '" cy="' + (y + q2[1]) + '" rx="5" ry="1.6" class="drr"/>'; }).join('') + '</g>'; };
    A(Kk.sl, 0.2, drone(), { h: [Kk.sl, 0.95] }); A('roof', 0.2, drone(), { h: ['roof', 0.98] });
    if (brus && !AF) {
      var pX = Math.min(X1 - 3.2, dX - 1.4);
      var por = box('post', pX + 0.4, pX + 0.56, Y1 + 1.2, Y1 + 1.36, 0.2, ZB1 - 0.15) + box('post', pX + 2.4, pX + 2.56, Y1 + 1.2, Y1 + 1.36, 0.2, ZB1 - 0.15) + box('jack', pX + 0.38, pX + 0.58, Y1 + 1.18, Y1 + 1.38, ZB1 - 0.15, ZB1) + box('jack', pX + 2.38, pX + 2.58, Y1 + 1.18, Y1 + 1.38, ZB1 - 0.15, ZB1) +
        box('wsl', pX, pX + 3.0, Y1, Y1 + 1.5, ZB1, ZB1 + 0.12);
      A('r_shrink', 0, por, { m: 'd' });
      A('r_shrink', 0.3, pl('arr', [X1 - 0.4, Y1 + 0.3, ZT - 0.3, X1 - 0.4, Y1 + 0.3, ZT - 1.2]) + pl('arr', [X1 - 0.6, Y1 + 0.3, ZT - 0.95, X1 - 0.4, Y1 + 0.3, ZT - 1.2, X1 - 0.2, Y1 + 0.3, ZT - 0.95]) + txt('dt', X1 - 0.1, Y1 + 0.3, ZT - 0.8, 0, ui.shrink), { h: ['r_win', 0.5] });
    }
    // передній план: дерева 3 розмірів, ялина, кущі різної висоти вздовж фасадів (у проходах — ні)
    var fr2 = tree2(1.4, GY - 1.4, 1.7, 21) + tree2(GX - 1, 1.6, 2.2, 25) + tree2(GX - 1.6, GY - 3.6, 1.0, 12) + tree2(Math.max(GX - 2.2, X1 + 2.1), Y0 + 3.2, 2.6, 13, 1), bi = 0;
    range(X0 + 0.7, X1 - 0.5, 1.15).forEach(function (x) { if (Math.abs(x - dX) < 1.5 || (GA || CP) && x < X0 + 0.5) return; var k = [1.05, 0.75, 1.3, 0.85, 1.15][bi % 5]; fr2 += bush(x, Y1 + 1.45 + (bi % 2) * 0.12, k, bi % 3 === 1 ? '#d98a8a' : bi % 4 === 2 ? '#e8d48a' : ''); bi++; });
    range(Y0 + 0.8, Y1 - 0.4, 1.5).forEach(function (y) { var k = [0.9, 1.25, 0.7, 1.1][bi % 4]; fr2 += bush(X1 + 1.5, y, k, bi % 3 === 2 ? '#d98a8a' : ''); bi++; });
    fr2 += bush(dX - 1.3, GY - 2.4, 0.8, '#e8d48a') + bush(dX + 1.3, GY - 3.6, 0.95) + bush(1.3, GY - 4.2, 1.2) + bush(GX - 1.0, GY - 2.0, 0.7, '#d98a8a');
    A('land', 0.3, fr2, { m: 'd' });
    A('land', 0.6, pl('lp', [dX - 1.2, GY - 0.8, 0, dX - 1.2, GY - 0.8, 1.1]) + circ('lpg', dX - 1.2, GY - 0.8, 1.15, 9) + circ('bulb', dX - 1.2, GY - 0.8, 1.15, 2) + pl('lp', [GX - 1.3, GY - 0.6, 0, GX - 1.3, GY - 0.6, 1.1]) + circ('lpg', GX - 1.3, GY - 0.6, 1.15, 9) + circ('bulb', GX - 1.3, GY - 0.6, 1.15, 2));
    // двоє нейтральних силуетів біля входу (масштаб 1,8 / 1,66 м) — зʼявляються на благоустрої
    A('land', 0.8, man(dX + 0.35, Y1 + FD + 2.6, 0.02, 1.8, '#d6d0c6', 0) + man(dX + 1.25, Y1 + FD + 2.95, 0, 1.66, '#bfb6a8', 1));
    A('done', 0, seal(GX - 0.6, Y0 + 0.4, RZ + 0.9, ui, 1.5), { m: 'd' }); // будинок у кадрі дрібніший за квартиру — печатка більша, «12» читається й на 402 px
    return { parts: L, xr: S('mep'), th: [], W: H.W, D: H.D };
  }

  function seal(x, y, z, ui, k) { // печатка «12 міс. гарантія» (k — масштаб)
    var q = P(x, y, z).split(','), a = +q[0], b = +q[1], r = 28 * (k || 1);
    bb[0] = Math.min(bb[0], a - r); bb[1] = Math.min(bb[1], b - r); bb[2] = Math.max(bb[2], a + r); bb[3] = Math.max(bb[3], b + r);
    return '<g class="seal"' + (k ? ' transform="translate(' + a + ' ' + b + ') scale(' + k + ') translate(' + (-a) + ' ' + (-b) + ')"' : '') + '><circle cx="' + a + '" cy="' + b + '" r="27" class="sl1"/><circle cx="' + a + '" cy="' + b + '" r="22" class="sl2"/>' +
      '<text x="' + a + '" y="' + (b + 1) + '" class="sl3">12</text><text x="' + a + '" y="' + (b + 11) + '" class="sl4">' + esc(ui.mo) + '</text><text x="' + a + '" y="' + (b - 12) + '" class="sl4">' + esc(ui.gar) + '</text></g>';
  }

  /* ---------- сцена «квартира» v3: ≈86 м² у «ляльковому» розрізі без стелі (задні зовнішні стіни — на всю висоту з вікнами, перегородки й передні стіни
     зрізані низько, щоб було видно кімнати). Кожна деталь — окремий шар зі своїм етапом; обʼємні шари сортуються за габаритами (painter, топологічно),
     мережі — окремою групою над сценою: «рентген» показує всі прокладені мережі крізь оздоблення. V: new — новобудова з нуля, old — вторинка з демонтажем. */
  var NETS = ['el', 'lv', 'cw', 'hw', 'sw', 'uf', 'ac'];
  function zsort(L) { // шари 0 (задні стіни) → 1 (підлога) → 2 (обʼєми, топологічно: «позаду» = розділені по x, y або z) → 3 (накладки)
    var A = L.filter(function (p) { return p.z === 2; }), n = A.length, i, j, E = 1e-4, sb = [], inD = [], adj = [], dn = [], res = [];
    A.forEach(function (p) {
      var b = p.b, a0 = 1e9, a1 = -1e9, c0 = 1e9, c1 = -1e9;
      [0, 1].forEach(function (u) { [2, 3].forEach(function (v) { [4, 5].forEach(function (w) { var a = (b[u] - b[v]) * CX, c = (b[u] + b[v]) * SY - b[w] * ZK; a0 = Math.min(a0, a); a1 = Math.max(a1, a); c0 = Math.min(c0, c); c1 = Math.max(c1, c); }); }); });
      sb.push([a0, a1, c0, c1]); inD.push(0); adj.push([]); dn.push(0);
    });
    function bh(a, b) { return a[1] <= b[0] + E || a[3] <= b[2] + E || a[5] <= b[4] + E; }
    for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) {
      if (sb[i][1] <= sb[j][0] + 0.2 || sb[j][1] <= sb[i][0] + 0.2 || sb[i][3] <= sb[j][2] + 0.2 || sb[j][3] <= sb[i][2] + 0.2) continue;
      var p = bh(A[i].b, A[j].b), q = bh(A[j].b, A[i].b);
      if (p && !q) { adj[i].push(j); inD[j]++; } else if (q && !p) { adj[j].push(i); inD[i]++; }
    }
    while (res.length < n) {
      var k = -1;
      for (i = 0; i < n && k < 0; i++) if (!dn[i] && !inD[i]) k = i;
      if (k < 0) for (i = 0; i < n; i++) if (!dn[i] && (k < 0 || A[i].b[0] + A[i].b[2] + A[i].b[4] < A[k].b[0] + A[k].b[2] + A[k].b[4])) k = i; // цикл — за глибиною
      dn[k] = 1; res.push(A[k]); adj[k].forEach(function (m) { inD[m]--; });
    }
    var o = [];
    [0, 1].forEach(function (z) { L.forEach(function (p) { if (p.z === z) o.push(p); }); });
    return o.concat(res, L.filter(function (p) { return p.z === 3; }));
  }
  // текст, що лежить на підлозі (z): d — уздовж y (читається вгору-вправо), інакше уздовж x
  function tf(c, x, y, z, s, d) {
    var q = P(x, y, z).split(','), u = d ? [CX, -SY] : [CX, SY], v = d ? [CX, SY] : [-CX, SY];
    if (OV) { u = d ? [-OV[1], -OV[3]] : [OV[0], OV[2]]; v = d ? [OV[0], OV[2]] : [OV[1], OV[3]]; }
    return '<text class="' + c + '" transform="matrix(' + [u[0] / K, u[1] / K, v[0] / K, v[1] / K, +q[0], +q[1]].map(function (t) { return +t.toFixed(3); }).join(' ') + ')">' + esc(s) + '</text>';
  }
  function flat(S, ui, V, lang) {
    var L = [], OLD = V === 'old', WX = 12, WY = 7.2, H = 2.8, T = 0.3, ZC = 1.4, ZF = 0.35;
    function I(z, key, fr, b, v, o) {
      if (!v) return; o = o || {};
      var i = key ? S(key) : -9; if (key && i < 0) return;
      var e = -1; if (o.h) { var j = S(o.h[0]); if (j >= 0) e = j + (o.h[1] || 0) * 0.6; }
      L.push({ s: key ? i + (fr || 0) * 0.6 : -9, v: v, m: typeof v === 'function' ? 'g' : (o.m || 'f'), e: e, c: (o.c || '') + (o.n ? ' net n-' + o.n : ''), b: b, z: z, n: o.n });
    }
    function bx(key, fr, c, x0, x1, y0, y1, z0, z1, o, extra) { I(2, key, fr, [x0, x1, y0, y1, z0, z1], box(c, x0, x1, y0, y1, z0, z1) + (extra || ''), o); }
    function fx(key, fr, c, X, a, b, z0, z1, o) { I(2, key, fr, [X, X, a, b, z0, z1], pg(c + ' r', rx(X, a, b, z0, z1)), o); }
    function fy(key, fr, c, Y, a, b, z0, z1, o) { I(2, key, fr, [a, b, Y, Y, z0, z1], pg(c + ' l', ry(Y, a, b, z0, z1)), o); }
    function fl(key, fr, v, o) { I(1, key, fr, null, v, o); }
    function nt(key, fr, n, s, hide) { I(3, key, fr, null, s, { n: n, h: hide }); }
    function nl(a) { return pl('nl', a); }
    function each(a, f) { a.forEach(function (r) { f.apply(null, r); }); }
    function grid(c, z, x0, x1, y0, y1, st, sy) { var s = ''; range(x0 + st, x1 - 0.05, st).forEach(function (x) { s += pl(c, [x, y0, z, x, y1, z]); }); range(y0 + (sy || st), y1 - 0.05, sy || st).forEach(function (y) { s += pl(c, [x0, y, z, x1, y, z]); }); return s; }
    function sock(X, Y, z, ax) { return pg('sb', ax ? ry(Y, X - 0.07, X + 0.07, z - 0.07, z + 0.07) : rx(X, Y - 0.07, Y + 0.07, z - 0.07, z + 0.07)); }
    var num = function (v) { return W.casNum(v, lang); };

    // ── геометрія: вікна в задніх стінах, перегородки (x0, x1, y0, y1, b — газоблок / g — гіпсокартон, прорізи)
    var WIN = [[1.0, 2.6], [3.2, 4.8], [6.6, 8.2], [9.9, 11.3]], WZ = [0.85, 2.55], WK = [5.0, 6.2], WKZ = [1.05, 2.45];
    var WALLS = [[5.6, 5.72, 0, 4, 'g'], [9.08, 9.2, 0, 4, 'g'], [3.4, 12, 4, 4.12, 'g', [[3.9, 5.3], [8.2, 9], [10, 10.8]]],
      [3.52, 5.72, 5.1, 5.22, 'b', [[4.4, 5.1]]], [8.2, 9.72, 5.1, 5.22, 'b', [[8.6, 9.3]]], [9.72, 12, 5.1, 5.22, 'g', [[10.4, 11.2]]],
      [3.4, 3.52, 4.12, 5.1, 'b'], [3.4, 3.52, 5.1, 7.2, 'b'], [5.6, 5.72, 5.22, 7.2, 'b'], [8.2, 8.32, 5.22, 7.2, 'b'], [9.6, 9.72, 5.22, 7.2, 'b']];
    var WET = [[3.52, 5.6, 5.22, 7.2], [8.32, 9.6, 5.22, 7.2]], TZ = [[0, 3.4, 4, 7.2], [5.72, 8.2, 5.1, 7.2]].concat(WET),
      PZ = [[0, 5.6, 0, 4], [5.72, 9.08, 0, 4], [9.2, WX, 0, 4], [3.52, WX, 4.12, 5.1], [9.72, WX, 5.22, WY]],
      UF = [[0.75, 3.25, 4.2, 7.05], [3.95, 5.5, 5.3, 6.35], [5.9, 8.05, 5.35, 7.0]];
    var SEG = [];
    WALLS.forEach(function (w) {
      var ax = w[1] - w[0] > w[3] - w[2], c = [ax ? w[0] : w[2]];
      (w[5] || []).forEach(function (d) { c.push(d[0], d[1]); }); c.push(ax ? w[1] : w[3]);
      for (var i = 0; i < c.length; i += 2) SEG.push(ax ? [c[i], c[i + 1], w[2], w[3], w[4], 1] : [w[0], w[1], c[i], c[i + 1], w[4], 0]);
    });
    function trim(a0, a1, pl0, ax) { // ділянки грані, закриті перпендикулярними стінами, що стоять на її площині
      SEG.forEach(function (w) {
        if (ax ? (w[5] || Math.abs(w[2] - pl0) > 0.01) : (!w[5] || Math.abs(w[0] - pl0) > 0.01)) return;
        var b0 = ax ? w[0] : w[2], b1 = ax ? w[1] : w[3];
        if (b0 <= a0 + 1e-6 && b1 > a0) a0 = b1; if (b1 >= a1 - 1e-6 && b0 < a1) a1 = b0;
      });
      return [a0, a1];
    }
    function wetF(g) { return WET.some(function (r) { return g[5] ? Math.abs(r[2] - g[3]) < 0.01 && r[0] < g[1] && r[1] > g[0] : Math.abs(r[0] - g[1]) < 0.01 && r[2] < g[3] && r[3] > g[2]; }); }

    // ── 0: плита, підлога, небо у вікнах, укоси; вікна (старі / нові) — до площини стіни; задні стіни
    var s1 = box('cut', -T, WX + T, -T, WY + T, -0.32, 0) + pg('flr', rz(0, 0, WX, 0, WY)) + fz('url(#bz-dz-cc)', rz(0, 0, WX, 0, WY)) + fz('url(#bz-cc)', rz(0, 0, WX, 0, WY)); // бетон плити: плями й пори
    WIN.forEach(function (w) { s1 += pg('sky', ry(-T, w[0], w[1], WZ[0], WZ[1])) + pg('jb r', rx(w[0], -T, 0, WZ[0], WZ[1])) + pg('jb t', rz(WZ[0], w[0], w[1], -T, 0)); });
    s1 += pg('sky', rx(-T, WK[0], WK[1], WKZ[0], WKZ[1])) + pg('jb l', ry(WK[0], -T, 0, WKZ[0], WKZ[1])) + pg('jb t', rz(WKZ[0], -T, 0, WK[0], WK[1]));
    I(0, null, 0, null, s1);
    var ow = '', nw = '', tp = '', ok = '';
    function fwin(f, q, a0, a1, z0, z1) { // біла ПВХ-рама зі стулками й відблиски на склі
      var R = function (b0, b1, c0, c1) { return f === 'l' ? ry(q, b0, b1, c0, c1) : rx(q, b0, b1, c0, c1); }, m = (a0 + a1) / 2, w = a1 - a0, h = z1 - z0;
      var Q = function (u, v) { return f === 'l' ? [a0 + u * w, q, z0 + v * h] : [q, a0 + u * w, z0 + v * h]; };
      return fh('#ece8e1', [R(a0, a1, z0, z1), R(a0 + 0.07, a1 - 0.07, z0 + 0.07, z1 - 0.07)]) + fz('#ece8e1', R(m - 0.04, m + 0.04, z0, z1)) + fz('#ece8e1', R(a0, a1, z1 - 0.5, z1 - 0.44)) +
        fz('rgba(255,255,255,.2)', Q(0.2, 0.7).concat(Q(0.3, 0.7), Q(0.16, 0.08), Q(0.08, 0.08))) + fz('rgba(255,255,255,.16)', Q(0.7, 0.7).concat(Q(0.8, 0.7), Q(0.66, 0.08), Q(0.58, 0.08))) + ln('rgba(0,0,0,.25)', 0.5, Q(0.04, 0.04).concat(Q(0.96, 0.04)));
    }
    WIN.forEach(function (w) {
      var m = (w[0] + w[1]) / 2;
      ow += pg('owf', ry(-0.1, w[0], w[1], WZ[0], WZ[1])) + pg('gl gd-l', ry(-0.11, w[0] + 0.1, w[1] - 0.1, WZ[0] + 0.1, WZ[1] - 0.1)) + pl('owm', [m, -0.1, WZ[0], m, -0.1, WZ[1]]) + pl('owm', [w[0], -0.1, 1.95, w[1], -0.1, 1.95]);
      nw += pg('gl gd-l', ry(-0.12, w[0], w[1], WZ[0], WZ[1])) + pl('fr', [w[0] + 0.03, -0.12, WZ[0] + 0.03, w[1] - 0.03, -0.12, WZ[0] + 0.03, w[1] - 0.03, -0.12, WZ[1] - 0.03, w[0] + 0.03, -0.12, WZ[1] - 0.03, w[0] + 0.03, -0.12, WZ[0] + 0.03]) + pl('fr', [m, -0.12, WZ[0], m, -0.12, WZ[1]]) + fwin('l', -0.115, w[0], w[1], WZ[0], WZ[1]);
      tp += pl('tape', [w[0] + 0.02, -0.04, WZ[0] + 0.02, w[1] - 0.02, -0.04, WZ[0] + 0.02, w[1] - 0.02, -0.04, WZ[1] - 0.02, w[0] + 0.02, -0.04, WZ[1] - 0.02, w[0] + 0.02, -0.04, WZ[0] + 0.02]);
      ok += pg('oks r', rx(w[0] + 0.004, -0.12, 0, WZ[0], WZ[1])) + pg('oks t', rz(WZ[0] + 0.004, w[0], w[1], -0.12, 0));
    });
    var mk = (WK[0] + WK[1]) / 2;
    ow += pg('owf', rx(-0.1, WK[0], WK[1], WKZ[0], WKZ[1])) + pg('gl gd-l', rx(-0.11, WK[0] + 0.1, WK[1] - 0.1, WKZ[0] + 0.1, WKZ[1] - 0.1)) + pl('owm', [-0.1, mk, WKZ[0], -0.1, mk, WKZ[1]]);
    nw += pg('gl gd-l', rx(-0.12, WK[0], WK[1], WKZ[0], WKZ[1])) + pl('fr', [-0.12, mk, WKZ[0], -0.12, mk, WKZ[1]]) + fwin('r', -0.115, WK[0], WK[1], WKZ[0], WKZ[1]);
    tp += pl('tape', [-0.04, WK[0] + 0.02, WKZ[0] + 0.02, -0.04, WK[1] - 0.02, WKZ[0] + 0.02, -0.04, WK[1] - 0.02, WKZ[1] - 0.02, -0.04, WK[0] + 0.02, WKZ[1] - 0.02, -0.04, WK[0] + 0.02, WKZ[0] + 0.02]);
    ok += pg('oks l', ry(WK[0] + 0.004, -0.12, 0, WKZ[0], WKZ[1])) + pg('oks t', rz(WKZ[0] + 0.004, -0.12, 0, WK[0], WK[1]));
    if (OLD) { I(0, null, 0, null, ow, { h: ['win', 0.1] }); I(0, 'win', 0.45, null, nw); I(0, 'win', 0.2, null, tp, { h: ['win', 0.75] }); }
    else { I(0, null, 0, null, nw); I(0, 'win', 0.1, null, tp, { h: ['win', 0.6] }); }
    I(0, 'win', 0.7, null, ok);
    function fY(o) { return [ry(o, 0, WX, 0, H)].concat(WIN.map(function (w) { return ry(o, w[0], w[1], WZ[0], WZ[1]); })); }
    function fX(o) { return [rx(o, 0, WY, 0, H), rx(o, WK[0], WK[1], WKZ[0], WKZ[1])]; }
    I(0, null, 0, null, pg('cut t', rz(H, -T, WX + T, -T, 0)) + ph('cw l', fY(0)) + pg('cut r', rx(WX + T, -T, 0, 0, H)) + pg('cut l', ry(0, WX, WX + T, ZF, H)) +
      pg('cut t', rz(H, -T, 0, 0, WY + T)) + ph('cw r', fX(0)) + pg('cut l', ry(WY + T, -T, 0, 0, H)) + pg('cut r', rx(0, WY, WY + T, ZF, H)) + fh('url(#bz-dz-cc)', fY(0.001)) + fh('url(#bz-dz-cc)', fX(0.001)));
    // оздоблення задніх стін: маяки → штукатурка → шпаклівка → фарба; фартух кухні — плитка
    var bk = ''; range(0.6, WX - 0.3, 1.3).forEach(function (x) { if (!WIN.some(function (w) { return x > w[0] - 0.1 && x < w[1] + 0.1; })) bk += pl('mk', [x, 0.01, 0.1, x, 0.01, H - 0.1]); });
    range(0.6, WY - 0.3, 1.3).forEach(function (y) { if (y < WK[0] - 0.1 || y > WK[1] + 0.1) bk += pl('mk', [0.01, y, 0.1, 0.01, y, H - 0.1]); });
    I(0, 'plaster', 0, null, bk, { h: ['plaster', 0.7] });
    I(0, 'plaster', 0.4, null, ph('pls l', fY(0.004)) + ph('pls r', fX(0.004)));
    I(0, 'paint', 0, null, ph('shp l', fY(0.005)) + ph('shp r', fX(0.005)));
    I(0, 'paint', 0.55, null, ph('pt l', fY(0.006)) + ph('pt r', fX(0.006)));
    var AOw = [[0, '#000', 0.2], [0.09, '#000', 0], [0.88, '#000', 0], [1, '#000', 0.14]]; // AO біля підлоги й стелі на пофарбованих стінах
    I(0, 'paint', 0.62, null, '<defs>' + lgr('dzw-l', 'l', 0.0065, 0, H, AOw) + lgr('dzw-r', 'r', 0.0065, 0, H, AOw) + '</defs>' + fh('url(#bz-dzw-l)', fY(0.0065)) + fh('url(#bz-dzw-r)', fX(0.0065)));
    I(0, 'tile', 0.4, null, pg('tw r', rx(0.008, 4.15, WK[0], 0.9, 1.5)) + pg('tw r', rx(0.008, WK[1], 7.15, 0.9, 1.5)) + pg('tw r', rx(0.008, WK[0], WK[1], 0.9, WKZ[0])) + grid2());
    function grid2() { var s = ''; range(4.45, 7.1, 0.3).forEach(function (y) { if (y < WK[0] || y > WK[1]) s += pl('tg', [0.009, y, 0.9, 0.009, y, 1.5]); }); s += pl('tg', [0.009, 4.15, 1.2, 0.009, WK[0], 1.2]) + pl('tg', [0.009, WK[1], 1.2, 0.009, 7.15, 1.2]); return s; }
    // старі покриття, радіатори, перегородки (вторинка) — до демонтажу
    if (OLD) {
      var od = { h: ['demo', 0.15] };
      fl(null, 0, pg('old', rz(0.04, 0.05, WX - 0.05, 0.05, WY - 0.05)) + grid('oldl', 0.045, 0.05, WX - 0.05, 0.05, WY - 0.05, 1.5, 9) + pg('oldt', rz(0.05, 5.32, 6.6, 4.42, WY)) + grid('tg', 0.055, 5.32, 6.6, 4.42, WY, 0.3), od);
      [[3.0, 3.12, 0, 3.0], [0, 3.0, 4.3, 4.42], [4.2, WX, 4.3, 4.42], [5.2, 5.32, 4.42, WY], [6.6, 6.72, 4.42, WY], [8.9, 9.02, 0, 4.3]].forEach(function (w) { bx(null, 0, 'oldw', w[0], w[1], w[2], w[3], 0, ZC, { h: ['demo', 0.3] }); });
      WIN.forEach(function (w) { var r = ''; range(w[0] + 0.35, w[1] - 0.3, 0.09).forEach(function (x) { r += pl('rib', [x, 0.16, 0.14, x, 0.16, 0.68]); }); bx(null, 0, 'rado', w[0] + 0.3, w[1] - 0.3, 0.05, 0.16, 0.12, 0.7, { h: ['demo', 0.2] }, r); });
      bx(null, 0, 'rst', 3.6, 3.72, 5.3, 5.42, 0, ZC, { h: ['demo', 0.2] }); bx(null, 0, 'rst', 8.42, 8.52, 7.0, 7.1, 0, ZC, { h: ['demo', 0.2] });
      // мішки й сміття, вивезення через вхідні двері
      bx('demo', 0.35, 'heap', 4.4, 5.4, 1.4, 2.6, 0, 0.35, { h: ['part', 0.15] });
      [[6.0, 6.5, 6.2], [6.6, 7.1, 6.0], [6.2, 6.7, 6.7], [7.2, 7.7, 6.5], [6.9, 7.4, 5.5]].forEach(function (q, i) { bx('demo', 0.4 + i * 0.05, 'bag', q[0], q[1], q[2], q[2] + 0.42, 0, 0.5, { h: ['part', 0.15], m: 'd' }); });
      I(3, 'demo', 0.6, null, pl('arr', [6.95, 6.9, 0.3, 6.95, 8.6, 0.3]) + pl('arr', [6.75, 8.25, 0.3, 6.95, 8.6, 0.3, 7.15, 8.25, 0.3]), { h: ['part', 0.15] });
    } else {
      // новобудова: приймання — лазерний рівень, перевірка площин, ґрунт по бетону
      var lz = pl('tri', [2.6, 2.1, 0, 2.9, 2.3, 1.2, 3.2, 2.0, 0]) + pl('tri', [2.9, 2.3, 1.2, 2.95, 2.7, 0]) + box('tri-h', 2.8, 3.0, 2.2, 2.4, 1.2, 1.4);
      lz += pl('lzg', [0.012, 0, 1.0, 0.012, WY, 1.0]) + pl('lzg', [0, 0.012, 1.0, WX, 0.012, 1.0]) + pl('lzg', [2.9, 0.012, 0.05, 2.9, 0.012, H - 0.05]) + pl('lzg', [0.012, 2.3, 0.05, 0.012, 2.3, H - 0.05]);
      I(3, 'demo', 0, null, lz, { h: ['part', 0] });
      fl('demo', 0.5, pg('prm', rz(0.01, 0, WX, 0, WY)), { h: ['screed', 0.6] });
    }
    // радіатори під вікнами (вторинка — нові на етапі сантехніки)
    WIN.forEach(function (w) { var r = ''; range(w[0] + 0.3, w[1] - 0.25, 0.1).forEach(function (x) { r += pl('rib2', [x, 0.125, 0.18, x, 0.125, 0.6]); }); bx(OLD ? 'plumb' : null, 0.6, 'rad', w[0] + 0.25, w[1] - 0.25, 0.04, 0.12, 0.15, 0.62, OLD ? { m: 'd' } : null, r); });

    // ── 1: дизайн-проєкт на підлозі: контури кімнат, меблі, підписи з площами
    var RM = [['liv', 2.0, 2.3, 33], ['bed', 7.4, 2.0, 13], ['kid', 10.5, 2.2, 11], ['hall', 7.2, 4.5, 13], ['bath', 4.5, 5.9, 4], ['wc', 8.85, 6.2, 2.5, 1], ['wr', 10.75, 6.2, 4.5, 1]];
    var pln = '';
    SEG.forEach(function (g) { pln += pl('pln', [g[0], g[2], 0.02, g[1], g[2], 0.02, g[1], g[3], 0.02, g[0], g[3], 0.02, g[0], g[2], 0.02]); });
    [[0, 0.62, 4.15, 7.15], [5.75, 7.8, 0.9, 2.5], [3.0, 3.9, 0.8, 3.0], [1.4, 2.4, 4.9, 6.3], [3.56, 5.3, 6.45, 7.17], [8.34, 8.9, 6.1, 6.5], [9.75, 10.3, 5.3, 7.15], [9.25, 10.15, 2.3, 3.95], [0, 0.45, 0.9, 2.9]].forEach(function (r) {
      pln += pl('plf', [r[0], r[2], 0.02, r[1], r[2], 0.02, r[1], r[3], 0.02, r[0], r[3], 0.02, r[0], r[2], 0.02]);
    });
    RM.forEach(function (r) { var sm = r[3] < 5 ? ' rs' : ''; pln += tf('rl' + sm, r[1], r[2], 0.02, ui.rm[r[0]], r[4]) + tf('ra' + sm, r[1] + (r[4] ? 0.4 : 0.32), r[2] + (r[4] ? 0 : 0.32), 0.02, num(r[3]) + ' ' + ui.m2, r[4]); });
    fl('design', 0, pln, { m: 'd', h: ['part', 0.5] });

    // ── 2: перегородки ростуть рядами: газоблок — по 0,2 м, гіпсокартон — профіль, далі листи
    SEG.forEach(function (g) {
      var b = [g[0], g[1], g[2], g[3], 0, ZC], ax = g[5];
      if (g[4] === 'b') I(2, 'part', 0, b, function (k) {
        var z = Math.min(ZC, Math.round(ZC * k / 0.2) * 0.2); if (z < 0.01) return '';
        var s = box('pw', g[0], g[1], g[2], g[3], 0, z);
        range(0.2, z - 0.05, 0.2).forEach(function (r) { s += ax ? pl('rw', [g[0], g[3] + 0.001, r, g[1], g[3] + 0.001, r]) : pl('rw', [g[1] + 0.001, g[2], r, g[1] + 0.001, g[3], r]); });
        return s;
      });
      else I(2, 'part', 0.3, b, function (k) {
        if (k <= 0) return '';
        var s = '', m = ax ? (g[2] + g[3]) / 2 : (g[0] + g[1]) / 2, a0 = ax ? g[0] : g[2], a1 = ax ? g[1] : g[3];
        [0.02, ZC].forEach(function (z) { s += ax ? pl('prf', [a0, m, z, a1, m, z]) : pl('prf', [m, a0, z, m, a1, z]); });
        range(a0 + 0.05, a1 - 0.02, 0.6).concat([a1 - 0.03]).forEach(function (a) { s += ax ? pl('prf', [a, m, 0, a, m, ZC]) : pl('prf', [m, a, 0, m, a, ZC]); });
        var z = k < 0.45 ? 0 : Math.min(ZC, Math.ceil((k - 0.45) / 0.55 * 2) * 0.7);
        return s + (z > 0 ? box('gk', g[0], g[1], g[2], g[3], 0, z) : '');
      });
      // грані: штукатурка (газоблок), шпаклівка й фарба або плитка (мокрі зони)
      var t = wetF(g), A = ax ? trim(g[0], g[1], g[3], 1) : trim(g[2], g[3], g[1], 0);
      if (A[1] - A[0] < 0.02) return;
      function face(key, fr, c, o, z1, o2) {
        if (ax) I(2, key, fr, [A[0], g[1] + o, g[3] + o, g[3] + o, 0, z1], pg(c + ' l', ry(g[3] + o, A[0], A[1], 0, z1)) + (A[1] >= g[1] - 1e-6 ? pg(c + ' r', rx(g[1] + o, g[2], g[3] + o, 0, z1)) : ''), o2);
        else I(2, key, fr, [g[1] + o, g[1] + o, A[0], g[3] + o, 0, z1], pg(c + ' r', rx(g[1] + o, A[0], A[1], 0, z1)) + (A[1] >= g[3] - 1e-6 ? pg(c + ' l', ry(g[3] + o, g[0], g[1] + o, 0, z1)) : ''), o2);
      }
      if (t) face('hydro', 0.3, 'hyw', 0.002, 0.2);
      if (g[4] === 'b') {
        var mm = ''; range(A[0] + 0.4, A[1] - 0.1, 1.2).forEach(function (a) { mm += ax ? pl('mk', [a, g[3] + 0.003, 0.08, a, g[3] + 0.003, ZC - 0.05]) : pl('mk', [g[1] + 0.003, a, 0.08, g[1] + 0.003, a, ZC - 0.05]); });
        if (mm) I(2, 'plaster', 0, ax ? [A[0], A[1], g[3] + 0.003, g[3] + 0.003, 0, ZC] : [g[1] + 0.003, g[1] + 0.003, A[0], A[1], 0, ZC], mm, { h: ['plaster', 0.7] });
        face('plaster', 0.4, 'pls', 0.004, ZC);
      }
      if (t) { face('tile', 0, 'hy2', 0.0055, ZC); face('tile', 0.35, 'tw', 0.007, ZC); }
      else { face('paint', 0, 'shp', 0.005, ZC); face('paint', 0.55, !ax && g[0] === 5.6 && g[3] === 4 ? 'pta' : 'pt', 0.006, ZC); }
    });
    // плиткова сітка на стінах мокрих зон (окремий шар поверх плитки)
    var twg = '';
    range(5.22 + 0.3, 7.15, 0.3).forEach(function (y) { twg += pl('tg', [3.528, y, 0, 3.528, y, ZC]) + pl('tg', [8.328, y, 0, 8.328, y, ZC]); });
    range(0.3, ZC - 0.05, 0.3).forEach(function (z) { twg += pl('tg', [3.528, 5.22, z, 3.528, WY, z]) + pl('tg', [8.328, 5.22, z, 8.328, WY, z]) + pl('tg', [3.52, 5.228, z, 4.4, 5.228, z]) + pl('tg', [5.1, 5.228, z, 5.6, 5.228, z]) + pl('tg', [8.32, 5.228, z, 8.6, 5.228, z]) + pl('tg', [9.3, 5.228, z, 9.6, 5.228, z]); });
    I(2, 'tile', 0.45, [3.528, 9.6, 5.228, 5.228, 0, ZC], twg);
    // передні зовнішні стіни (зрізані низько) і вхідні двері
    bx(null, 0, 'ext', 0, 6.5, WY, WY + T, 0, ZF); bx(null, 0, 'ext', 7.4, WX + T, WY, WY + T, 0, ZF); bx(null, 0, 'ext', WX, WX + T, 0, WY, 0, ZF);
    // шахти стояків (обшиваємо після випробування труб) і плитка на них
    bx('plaster', 0.15, 'shf', 3.52, 3.86, 5.22, 5.56, 0, ZC); bx('plaster', 0.15, 'shf', 8.32, 8.66, 6.86, WY, 0, ZC);
    bx('tile', 0.4, 'twb', 3.52, 3.867, 5.22, 5.567, 0, ZC); bx('tile', 0.4, 'twb', 8.32, 8.667, 6.853, WY, 0, ZC);
    // інсталяція підвісного унітаза: каркас → короб у плитці
    bx('plumb', 0.4, 'inst', 8.34, 8.5, 6.0, 6.6, 0, 1.12, { h: ['tile', 0.4] }, pg('tnk', rx(8.505, 6.12, 6.48, 0.75, 1.05)));
    bx('tile', 0.4, 'twb', 8.32, 8.56, 5.98, 6.62, 0, 1.12);
    // колектор з лічильниками й щит
    bx('plumb', 0.2, 'colb', 8.32, 8.44, 5.35, 5.95, 0.25, 0.85, null, pl('vlv', [8.445, 5.45, 0.55, 8.445, 5.85, 0.55]) + pl('vlv', [8.445, 5.45, 0.4, 8.445, 5.85, 0.4]));
    var brk = ''; range(6.4, 6.85, 0.06).forEach(function (y, i) { brk += pg(i === 5 || i === 6 ? 'rcd' : 'brk', rx(5.865, y, y + 0.045, 1.08, 1.2)); });
    bx('elec', 0.3, 'pan', 5.72, 5.86, 6.35, 6.9, 0.9, 1.35, null, brk);
    bx('elec', 0.35, 'mbx', 5.72, 5.84, 5.75, 6.15, 0.95, 1.3);

    // ── мережі (рентген): прокладка на своєму етапі, ховаються під стяжкою / штукатуркою / стелею
    // електрика: з щита в підлозі (гофра під стяжкою) до стін, далі вертикальні штроби до розеток, вимикачів і світла
    var ef = nl([5.86, 6.6, 1.0, 6.1, 6.6, 1.0, 6.1, 6.6, 0.03, 6.1, 4.55, 0.03, 0.15, 4.55, 0.03]) + nl([6.1, 4.62, 0.03, 0.2, 4.62, 0.03, 0.2, 7.0, 0.03]) +
      nl([2.9, 4.55, 0.03, 2.9, 0.15, 0.03]) + nl([2.9, 1.6, 0.03, 0.15, 1.6, 0.03]) + nl([6.0, 4.55, 0.03, 6.0, 0.6, 0.03, 5.73, 0.6, 0.03]) + nl([6.0, 2.6, 0.03, 5.73, 2.6, 0.03]) +
      nl([6.1, 4.55, 0.03, 11.7, 4.55, 0.03, 11.7, 0.15, 0.03]) + nl([8.6, 4.55, 0.03, 8.6, 0.15, 0.03]) + nl([9.5, 4.55, 0.03, 9.5, 0.15, 0.03]) + nl([9.4, 3.0, 0.03, 9.21, 3.0, 0.03]) +
      nl([5.86, 6.2, 1.0, 5.4, 6.2, 1.0, 5.4, 5.23, 1.0]);
    nt('elec', 0, 'el', ef, ['screed', 0.5]);
    var ew = '', sbx = '';
    each([[0.6, 0.3], [2.9, 0.3], [2.9, 2.6], [5.2, 0.3], [5.2, 2.6], [8.6, 0.3], [8.6, 2.6], [9.5, 0.9], [11.7, 0.3], [11.7, 2.6]], function (x, z) { ew += nl([x, 0.012, 0.03, x, 0.012, z]); sbx += sock(x, 0.012, z, 1); });
    each([[1.6, 0.3], [1.6, 1.1], [4.55, 0.3], [4.62, 1.1], [6.6, 1.1], [7.0, 0.3], [7.0, 2.2], [3.1, 2.6]], function (y, z) { ew += nl([0.012, y, 0.03, 0.012, y, z]); sbx += sock(0.012, y, z, 0); });
    each([[0.6, 0.6], [2.6, 0.6], [3.6, 0.9]], function (y, z) { ew += nl([5.732, y, 0.03, 5.732, y, z]); sbx += sock(5.732, y, z, 0); });
    ew += nl([9.212, 3.0, 0.03, 9.212, 3.0, 0.3]) + nl([5.4, 5.232, 1.0, 5.4, 5.232, 1.0]); sbx += sock(9.212, 3.0, 0.3, 0) + sock(5.4, 5.232, 1.0, 1);
    ew += nl([0.6, 0.012, 2.55, 11.7, 0.012, 2.55]) + nl([0.012, 0.4, 2.55, 0.012, 7.0, 2.55]); // освітлення під стелею
    each([[2.9, 2.55], [8.6, 2.55], [11.7, 2.55]], function (x, z) { sbx += pg('jbx', ry(0.014, x - 0.12, x + 0.12, z - 0.12, z + 0.12)); });
    each([[1.6, 2.55], [6.6, 2.55]], function (y, z) { sbx += pg('jbx', rx(0.014, y - 0.12, y + 0.12, z - 0.12, z + 0.12)); });
    nt('elec', 0.15, 'el', ew + sbx, ['plaster', 0.3]);
    // слабкі струми: медіабокс → ТБ, роутер у вітальні, стіл у дитячій
    nt('elec', 0.4, 'lv', nl([5.84, 5.9, 1.0, 5.95, 5.9, 1.0, 5.95, 5.9, 0.03, 5.95, 4.42, 0.03, 0.3, 4.42, 0.03, 0.3, 1.75, 0.03, 0.012, 1.75, 0.03, 0.012, 1.75, 1.1]) +
      nl([5.95, 4.42, 0.03, 10.3, 4.42, 0.03, 10.3, 0.15, 0.03, 10.3, 0.012, 0.03, 10.3, 0.012, 0.9]) + sock(0.012, 1.75, 1.1, 0) + sock(10.3, 0.012, 0.9, 1), ['plaster', 0.3]);
    // кондиціонери (траси на етапі електрики, ховаються в короб стелі) і короб витяжки
    nt('elec', 0.55, 'ac', nl([8.7, 0.012, 2.3, 8.7, 0.012, 2.65, 9.1, 0.012, 2.65]) + nl([8.75, 0.012, 2.3, 8.75, 0.012, 2.6, 9.1, 0.012, 2.6]) + circ('acx', 9.1, 0, 2.62, 2.4) +
      nl([11.65, 0.012, 2.3, 11.65, 0.012, 2.65, 11.95, 0.012, 2.65]) + circ('acx', 11.95, 0, 2.65, 2.4) + nl([0.012, 3.1, 2.3, 0.012, 3.1, 2.65, 0.012, 3.75, 2.65]) + circ('acx', 0, 3.75, 2.65, 2.4) +
      pl('nd', [0.2, 6.75, 2.3, 0.2, 6.75, 2.65, 0.2, 7.1, 2.65]), ['ceil', 0.5]);
    // вода й каналізація
    var cw = nl([8.42, 7.05, 0.03, 8.42, 5.65, 0.03, 8.42, 5.65, 0.3]) + nl([8.36, 5.5, 0.3, 8.36, 5.5, 0.03, 8.36, 4.7, 0.03, 3.7, 4.7, 0.03, 0.3, 4.7, 0.03, 0.3, 5.5, 0.03, 0.012, 5.5, 0.03, 0.012, 5.5, 0.5]) +
      nl([3.75, 4.7, 0.03, 3.75, 6.0, 0.03, 3.6, 6.0, 0.03, 3.53, 6.0, 0.5]) + nl([3.75, 6.0, 0.03, 3.75, 6.85, 0.03, 3.528, 6.85, 0.03, 3.528, 6.85, 0.7]) + nl([8.45, 5.95, 0.4, 8.45, 6.25, 0.4, 8.45, 6.25, 0.9]);
    var hw = nl([8.5, 7.05, 0.03, 8.5, 5.75, 0.03, 8.5, 5.75, 0.3]) + nl([8.36, 5.8, 0.3, 8.28, 5.8, 0.03, 8.28, 4.8, 0.03, 3.82, 4.8, 0.03, 0.4, 4.8, 0.03, 0.4, 5.62, 0.03, 0.012, 5.62, 0.03, 0.012, 5.62, 0.5]) +
      nl([3.82, 4.8, 0.03, 3.82, 6.1, 0.03, 3.53, 6.1, 0.5]) + nl([3.82, 6.1, 0.03, 3.82, 6.95, 0.03, 3.528, 6.95, 0.03, 3.528, 6.95, 0.7]);
    var rs = OLD ? 'plumb' : null;
    nt(rs, 0, 'cw', nl([8.42, 7.1, 0, 8.42, 7.1, ZC]), ['plaster', 0.15]); nt(rs, 0, 'hw', nl([8.5, 7.1, 0, 8.5, 7.1, ZC]), ['plaster', 0.15]);
    nt(rs, 0, 'sw', nl([8.58, 7.0, 0, 8.58, 7.0, ZC]) + nl([3.7, 5.39, 0, 3.7, 5.39, ZC]), ['plaster', 0.15]);
    nt('plumb', 0.05, 'cw', cw, ['screed', 0.5]); nt('plumb', 0.15, 'hw', hw, ['screed', 0.5]);
    var chev = ''; [0.9, 1.7, 2.5].forEach(function (x) { chev += pl('nl', [x - 0.12, 5.48, 0.05, x, 5.6, 0.05, x - 0.12, 5.72, 0.05]); });
    nt('plumb', 0.25, 'sw', nl([0.35, 5.6, 0.45, 0.35, 5.6, 0.06, 3.7, 5.6, 0.05, 3.7, 5.42, 0.05]) + nl([3.7, 6.7, 0.06, 3.7, 5.56, 0.05]) + nl([3.62, 6.0, 0.45, 3.7, 6.0, 0.06]) +
      nl([8.42, 6.3, 0.23, 8.42, 6.3, 0.06, 8.58, 6.9, 0.05, 8.58, 6.97, 0.05]) + chev + tf('slp', 1.9, 5.95, 0.05, '2–3 %'), ['screed', 0.5]);
    // тепла підлога: нагрівальний кабель змійкою по утеплювачу, датчик у гофрі, терморегулятор
    var uf = '';
    UF.forEach(function (r) { uf += pl('nl', zig(r[0], r[1], r[2], r[3], 0.04, 0.22)); });
    nt('screed', 0.15, 'uf', uf + nl([0.75, 6.0, 0.04, 0.012, 6.0, 0.04, 0.012, 6.0, 0.9]) + sock(0.012, 6.0, 0.9, 0), ['screed', 0.55]);

    // ── підлога: гідроізоляція (1-й шар) → утеплювач і демпферна стрічка → маяки → стяжка → 2-й шар → плитка / підкладка й паркет → плінтус
    WET.forEach(function (r) { fl('hydro', 0, pg('hyw', rz(0.02, r[0], r[1], r[2], r[3]))); });
    var tps = '';
    WET.forEach(function (r) { tps += pl('tp', [r[0] + 0.01, r[3] - 0.01, 0.025, r[0] + 0.01, r[2] + 0.01, 0.025, r[1] - 0.01, r[2] + 0.01, 0.025]) + pl('tp', [r[0] + 0.01, r[2] + 0.01, 0.025, r[0] + 0.01, r[2] + 0.01, 0.2]); });
    tps += circ('clr', 3.7, 5.6, 0.03, 2.6) + circ('clr', 3.75, 6.7, 0.03, 2.6) + circ('clr', 8.42, 6.3, 0.03, 2.6);
    I(3, 'hydro', 0.5, null, tps, { h: ['screed', 0.55] });
    UF.forEach(function (r) { fl('screed', 0, pg('xps', rz(0.025, r[0] - 0.1, r[1] + 0.1, r[2] - 0.1, r[3] + 0.1)) + grid('xg', 0.026, r[0] - 0.1, r[1] + 0.1, r[2] - 0.1, r[3] + 0.1, 0.6, 1.2), { h: ['screed', 0.6] }); });
    I(3, 'screed', 0, null, pl('dmp', [0.04, WY - 0.05, 0.05, 0.04, 0.04, 0.05, WX - 0.05, 0.04, 0.05]) + pl('dmp', [3.55, 5.25, 0.05, 5.56, 5.25, 0.05]) + pl('dmp', [5.76, 5.15, 0.05, 5.76, WY - 0.05, 0.05]) +
      pl('dmp', [8.36, 5.25, 0.05, 8.36, WY - 0.05, 0.05]) + pl('dmp', [5.76, 0.04, 0.05, 5.76, 3.95, 0.05]) + pl('dmp', [9.24, 0.04, 0.05, 9.24, 3.95, 0.05]), { h: ['screed', 0.65] });
    var bc = ''; range(0.9, WX - 0.3, 1.5).forEach(function (x) { bc += pl('mk', [x, 0.2, 0.065, x, WY - 0.2, 0.065]); });
    I(3, 'screed', 0.3, null, bc, { h: ['screed', 0.65] });
    var fib = ''; for (var q = 0, sd = 7; q < 70; q++) { sd = (sd * 9301 + 49297) % 233280; var fx0 = sd / 233280 * (WX - 0.4) + 0.2; sd = (sd * 9301 + 49297) % 233280; var fy0 = sd / 233280 * (WY - 0.4) + 0.2; fib += pl('fib', [fx0, fy0, 0.066, fx0 + 0.12, fy0 + 0.05, 0.066]); }
    fl('screed', 0.55, pg('scr', rz(0.065, 0, WX, 0, WY)) + fib);
    WET.forEach(function (r) { fl('tile', 0, pg('hy2', rz(0.068, r[0], r[1], r[2], r[3]))); });
    TZ.forEach(function (r, i) { var st0 = i > 1 ? 0.3 : 0.6; fl('tile', 0.25, pg('tlf' + (i > 1 ? ' tlb' : ''), rz(0.075, r[0], r[1], r[2], r[3])) + grid('tg', 0.076, r[0], r[1], r[2], r[3], st0)); });
    var crs = ''; WET.forEach(function (r) { range(r[0] + 0.3, r[1] - 0.1, 0.3).forEach(function (x) { range(r[2] + 0.3, r[3] - 0.1, 0.3).forEach(function (y) { crs += pl('crs', [x - 0.06, y, 0.077, x + 0.06, y, 0.077]) + pl('crs', [x, y - 0.06, 0.077, x, y + 0.06, 0.077]); }); }); });
    fl('tile', 0.3, crs, { h: ['tile', 0.65] });
    TZ.forEach(function (r, i) { fl('tile', 0.7, grid('tgg', 0.077, r[0], r[1], r[2], r[3], i > 1 ? 0.3 : 0.6)); });
    PZ.forEach(function (r) { fl('floor', 0, pg('ulay', rz(0.07, r[0], r[1], r[2], r[3]))); });
    PZ.forEach(function (r) {
      fl('floor', 0.35, pg('pqf', rz(0.075, r[0], r[1], r[2], r[3])) + fz('url(#bz-dz-lam)', rz(0.076, r[0], r[1], r[2], r[3]))); // ламінат: дошки 1,2 × 0,2 м уроздріб, тони й текстура
    });
    fl('floor', 0.75, pl('skr', [0.02, WY - 0.02, 0.1, 0.02, 0.02, 0.1, WX - 0.02, 0.02, 0.1]) + pl('skr', [5.74, 0.05, 0.1, 5.74, 3.98, 0.1]) + pl('skr', [9.22, 0.05, 0.1, 9.22, 3.98, 0.1]) + pl('skr', [3.55, 4.14, 0.1, 3.9, 4.14, 0.1]) + pl('skr', [5.3, 4.14, 0.1, 8.2, 4.14, 0.1]));

    // ── вікна: підвіконня (обʼєм перед стіною)
    WIN.forEach(function (w) { bx('win', 0.8, 'sill', w[0] - 0.05, w[1] + 0.05, 0, 0.22, WZ[0] - 0.04, WZ[0]); });
    bx('win', 0.8, 'sill', 0, 0.22, WK[0] - 0.05, WK[1] + 0.05, WKZ[0] - 0.04, WKZ[0]);

    // ── стелі: «голограма» каркаса на висоті стелі, короби з LED-нішами вздовж задніх стін, споти
    var cg = ''; range(0.6, WX - 0.1, 0.6).forEach(function (x) { cg += pl('cgr', [x, 0, H, x, WY, H]); }); range(1.2, WY - 0.1, 1.2).forEach(function (y) { cg += pl('cgr', [0, y, H, WX, y, H]); });
    I(3, 'ceil', 0, null, cg + pl('cgr2', [0, 0, H, WX, 0, H, WX, WY, H, 0, WY, H, 0, 0, H]), { h: ['tile', 0] });
    bx('ceil', 0.35, 'blk', 0, WX, 0, 0.45, H - 0.3, H); bx('ceil', 0.35, 'blk', 0, 0.45, 0.45, WY, H - 0.3, H);
    var spt = ''; [1.8, 4.0, 7.4, 10.6].forEach(function (x) { spt += circ('bulb', x, 0.22, H - 0.31, 1.6); }); [1.2, 5.6, 6.6].forEach(function (y) { spt += circ('bulb', 0.22, y, H - 0.31, 1.6); });
    I(3, 'ceil', 0.6, null, pl('led', [0.45, 0.46, H - 0.3, WX, 0.46, H - 0.3]) + pl('led', [0.46, 0.45, H - 0.3, 0.46, WY, H - 0.3]) + spt);

    // ── двері: приховані (врівень зі стіною) — ванна, санвузол, гардеробна; звичайні з лиштвою — спальня, дитяча; вхідні
    each([[4.4, 5.22, 0.7], [8.6, 5.22, 0.7], [10.4, 5.22, 0.8]], function (x, y, w) { bx('doors', 0.1, 'dh', x, x + 0.04, y, y + w, 0, ZC, { m: 'd' }); });
    each([[8.96, 3.2], [10.0, 3.2]], function (x, y) { bx('doors', 0.35, 'dr', x, x + 0.04, y, 4.0, 0, ZC, { m: 'd' }); });
    each([[8.2, 9.0], [10.0, 10.8]], function (a, b) { I(2, 'doors', 0.45, [a - 0.08, b + 0.08, 4.132, 4.132, 0, ZC], ph('arc l', [ry(4.132, a - 0.08, b + 0.08, 0, ZC), ry(4.132, a, b, 0, ZC)])); });
    bx('doors', 0.6, 'de', 6.5, 6.56, 6.35, WY, 0, ZF + 0.6, { m: 'd' });

    // ── меблі на замовлення: модуль за модулем (кухня, ТВ-зона, шафа в передпокої, гардеробна, дитяча)
    var fm = 0; function M(c, x0, x1, y0, y1, z0, z1, ex) { bx('furn', Math.min(0.85, fm), c, x0, x1, y0, y1, z0, z1, { m: 'd' }, ex); fm += 0.05; }
    M('kc', 0, 0.62, 4.15, 4.8, 0, 2.3, pl('hdl', [0.625, 4.72, 0.9, 0.625, 4.72, 1.5]));
    [[4.8, 5.4], [5.4, 6.0], [6.0, 6.6], [6.6, 7.15]].forEach(function (r) { M('kb', 0, 0.6, r[0], r[1], 0.1, 0.86, pl('hdl', [0.605, r[0] + 0.1, 0.78, 0.605, r[1] - 0.1, 0.78])); });
    M('ct', 0, 0.64, 4.8, 7.15, 0.86, 0.9);
    [[6.2, 6.65], [6.65, 7.15]].forEach(function (r) { M('kw', 0, 0.35, r[0], r[1], 1.55, 2.3); });
    M('kw', 0, 0.35, 4.8, 5.0, 1.55, 2.3);
    M('tvu', 0, 0.42, 0.9, 2.9, 0.12, 0.5);
    M('wrd', 5.75, 6.33, 5.25, 6.1, 0, 2.2, pl('hdl', [6.335, 5.68, 0.9, 6.335, 5.68, 1.3]));
    [[5.3, 5.9], [5.9, 6.5], [6.5, 7.15]].forEach(function (r) { var sh = ''; [0.5, 1.0, 1.5].forEach(function (z) { sh += pl('shl', [10.25, r[0] + 0.03, z, 10.25, r[1] - 0.03, z]); }); M('wro', 9.75, 10.25, r[0], r[1], 0, 2.0, sh); });
    M('dsk', 9.6, 11.6, 0.05, 0.65, 0.72, 0.76); M('wrd', 9.22, 9.55, 0.3, 1.9, 0, 1.2);
    M('tb', 1.4, 2.4, 4.9, 6.3, 0.72, 0.76, pl('lg', [1.5, 5.0, 0, 1.5, 5.0, 0.72]) + pl('lg', [2.3, 6.2, 0, 2.3, 6.2, 0.72]));

    // ── сантехприлади, техніка, кондиціонери, світло
    bx('light', 0, 'tub', 3.56, 5.3, 6.45, 7.17, 0, 0.58, { m: 'd' }, pg('tubi', rz(0.58, 3.66, 5.2, 6.55, 7.07)));
    bx('light', 0.1, 'vn', 3.55, 4.05, 5.65, 6.3, 0.4, 0.85, { m: 'd' }, pg('bwl', rz(0.851, 3.62, 3.98, 5.75, 6.2)));
    bx('light', 0.15, 'wcb', 8.56, 9.05, 6.1, 6.5, 0.32, 0.45, { m: 'd' });
    I(2, 'light', 0.2, [0, 0.64, 5.4, 6.9, 0.9, 1.25], pg('snk', rz(0.905, 0.1, 0.5, 5.35, 5.85)) + pl('tap', [0.08, 5.6, 0.9, 0.08, 5.6, 1.18, 0.25, 5.6, 1.18]) + pg('hob', rz(0.905, 0.08, 0.56, 6.45, 7.0)), { m: 'd' });
    bx('light', 0.25, 'acu', 8.4, 9.0, 0, 0.22, 2.15, 2.42, { m: 'd' }); bx('light', 0.25, 'acu', 11.3, 11.9, 0, 0.22, 2.15, 2.42, { m: 'd' }); bx('light', 0.25, 'acu', 0, 0.22, 2.6, 3.6, 2.15, 2.42, { m: 'd' });
    // вечір: тепле світло — сцена темніє, світяться LED, споти, підвіси, торшер
    var x0 = -T, x1 = WX + T, y0 = -T, y1 = WY + T;
    I(3, 'light', 0.45, null, '<polygon class="eve" points="' + [P(x0, y0, H), P(x1, y0, H), P(x1, y0, -0.32), P(x1, y1, -0.32), P(x0, y1, -0.32), P(x0, y1, H)].join(' ') + '"/>');
    var gl = '';
    [[1.6, 5.3], [2.2, 5.9]].forEach(function (p) { gl += pl('cab', [p[0], p[1], H, p[0], p[1], 1.75]) + pg('lmp', [p[0] - 0.22, p[1], 1.55, p[0] + 0.22, p[1], 1.55, p[0] + 0.08, p[1], 1.75, p[0] - 0.08, p[1], 1.75]) + circ('glo', p[0], p[1], 1.2, 26) + circ('bulb', p[0], p[1], 1.58, 2.6); });
    gl += pl('lg', [3.4, 3.4, 0.08, 3.4, 3.4, 1.55]) + pg('lmp', [3.22, 3.4, 1.45, 3.58, 3.4, 1.45, 3.48, 3.4, 1.65, 3.32, 3.4, 1.65]) + circ('glo', 3.4, 3.4, 1.1, 24);
    gl += circ('glo', 5.95, 0.5, 0.75, 16) + circ('glo', 5.95, 2.75, 0.75, 16) + circ('glo', 10.6, 0.4, 1.0, 16);
    [1.8, 4.0, 7.4, 10.6].forEach(function (x) { gl += circ('glo', x, 0.4, 1.6, 20); }); [1.2, 5.6, 6.6].forEach(function (y) { gl += circ('glo', 0.4, y, 1.6, 20); });
    I(3, 'light', 0.55, null, gl + pl('led2', [0.45, 0.46, H - 0.3, WX, 0.46, H - 0.3]) + pl('led2', [0.46, 0.45, H - 0.3, 0.46, WY, H - 0.3]) + pl('led2', [0.36, 4.8, 1.53, 0.36, 7.15, 1.53]), { c: 'lit' });

    // ── декор: диван, ліжка, килими, рослини, картини; клінінг — «блиск»
    var dc = 0; function D(c, x0, x1, y0, y1, z0, z1, ex) { bx('decor', Math.min(0.6, dc), c, x0, x1, y0, y1, z0, z1, { m: 'd' }, ex); dc += 0.04; }
    fl('decor', 0, pg('rug', rz(0.09, 1.2, 3.0, 0.9, 3.0)) + pg('rug2', rz(0.09, 6.0, 8.4, 2.6, 3.7)));
    D('sf', 3.0, 3.9, 0.8, 3.0, 0.1, 0.45); D('sf', 3.6, 3.9, 0.8, 3.0, 0.45, 0.85); D('sf', 3.0, 3.9, 0.8, 1.05, 0.45, 0.62); D('sf', 3.0, 3.9, 2.75, 3.0, 0.45, 0.62);
    D('tb', 1.9, 2.5, 1.5, 2.4, 0.3, 0.38);
    D('bed', 5.75, 7.8, 0.9, 2.5, 0.12, 0.5, pg('pil', rz(0.52, 5.85, 6.25, 1.0, 2.4)) + pg('bld', rz(0.505, 6.6, 7.78, 0.92, 2.48))); D('hb', 5.73, 5.82, 0.9, 2.5, 0.12, 1.05);
    D('ns', 5.75, 6.15, 0.35, 0.8, 0, 0.5); D('ns', 5.75, 6.15, 2.6, 3.05, 0, 0.5);
    D('bed', 9.25, 10.15, 2.3, 3.95, 0.12, 0.45, pg('bld2', rz(0.455, 9.6, 10.14, 2.32, 3.93)));
    [[1.0, 5.15], [1.0, 5.8], [2.55, 5.15], [2.55, 5.8]].forEach(function (p) { D('chr', p[0], p[0] + 0.36, p[1], p[1] + 0.36, 0, 0.45); });
    [[4.9, 0.4], [11.6, 3.6], [0.4, 3.75], [7.8, 6.8]].forEach(function (p) { D('pot', p[0] - 0.18, p[0] + 0.18, p[1] - 0.18, p[1] + 0.18, 0, 0.42, circ('cr', p[0], p[1], 0.85, 10) + circ('cr2', p[0] - 0.1, p[1] + 0.08, 1.05, 6)); });
    I(0, 'decor', 0.3, null, pg('art', ry(0.012, 2.66, 3.14, 1.15, 1.85)) + pg('art2', rx(0.012, 0.95, 2.85, 1.75, 2.15)) + pg('art', ry(0.012, 8.35, 9.0, 1.2, 1.8)), { m: 'd' });
    var spk = ''; [[2.0, 1.2, 0.5], [7.0, 1.6, 0.8], [4.6, 6.0, 0.9], [10.2, 2.4, 0.6], [1.0, 6.3, 1.1], [8.8, 6.2, 0.7], [10.8, 4.6, 0.3]].forEach(function (p) { var q = P(p[0], p[1], p[2]).split(','), x = +q[0], y = +q[1]; spk += '<path class="spk" d="M' + x + ' ' + (y - 5) + 'L' + (x + 1.2) + ' ' + (y - 1.2) + 'L' + (x + 5) + ' ' + y + 'L' + (x + 1.2) + ' ' + (y + 1.2) + 'L' + x + ' ' + (y + 5) + 'L' + (x - 1.2) + ' ' + (y + 1.2) + 'L' + (x - 5) + ' ' + y + 'L' + (x - 1.2) + ' ' + (y - 1.2) + 'Z"/>'; });
    I(3, 'decor', 0.5, null, spk, { h: ['done', 0.5] });
    // ── деталізація 09.11: тіні/AO під стінами й меблями, меблі в кімнатах, текстиль, рослини, картини в рамах, люди, вечірні відблиски на підлозі
    var ao = fz('rgba(0,0,0,.16)', [0, 0, 0.08, WX, 0, 0.08, WX, 0.4, 0.08, 0.4, 0.4, 0.08, 0.4, WY, 0.08, 0, WY, 0.08]) + fz('rgba(0,0,0,.14)', [0, 0, 0.08, WX, 0, 0.08, WX, 0.14, 0.08, 0.14, 0.14, 0.08, 0.14, WY, 0.08, 0, WY, 0.08]);
    SEG.forEach(function (g) { ao += g[5] ? fz('rgba(0,0,0,.2)', rz(0.08, g[0], g[1] + 0.12, g[3], g[3] + 0.3)) + fz('rgba(0,0,0,.12)', rz(0.08, g[0], g[1], g[3], g[3] + 0.1)) : fz('rgba(0,0,0,.2)', rz(0.08, g[1], g[1] + 0.3, g[2], g[3] + 0.12)) + fz('rgba(0,0,0,.12)', rz(0.08, g[1], g[1] + 0.1, g[2], g[3])); });
    fl('part', 0.9, ao);
    var sh = function (x0, x1, y0, y1) { return fz('rgba(0,0,0,.22)', rz(0.08, x0 + 0.06, x1 + 0.14, y0 + 0.06, y1 + 0.14)); };
    fl('furn', 0.5, sh(0, 0.64, 4.15, 7.15) + sh(5.75, 6.33, 5.25, 6.1) + sh(9.75, 10.25, 5.3, 7.15) + sh(9.22, 9.55, 0.3, 1.9) + sh(0, 0.42, 0.9, 2.9));
    fl('decor', 0, sh(3.0, 3.9, 0.8, 3.0) + sh(5.75, 7.8, 0.9, 2.5) + sh(9.25, 10.15, 2.3, 3.95) + sh(2.45, 3.05, 3.25, 3.85) + sh(5.18, 5.58, 1.0, 2.6) + sh(8.45, 9.03, 0.25, 1.35) + sh(7.88, 8.25, 1.1, 2.3) +
      ell('#7d8f99', 10.85, 2.35, 0.082, 0.62) + ell('rgba(255,255,255,.12)', 10.85, 2.35, 0.083, 0.42) + fz('#6d4a38', rz(0.082, 6.0, 8.0, 4.3, 4.9)) + ln('#c9a24e', 0.6, [6.08, 4.38, 0.083, 7.92, 4.38, 0.083, 7.92, 4.82, 0.083, 6.08, 4.82, 0.083, 6.08, 4.38, 0.083]) + fz('#cfdde3', rz(0.082, 4.2, 4.9, 5.95, 6.4)));
    var Dz = function (fr, b, v) { I(2, 'decor', fr, b, v, { m: 'd' }); }, FAB = ['#9a7a62', '#5e4b3d', '#7a604e'], WD = ['#7a5638', '#4a3322', '#5e432b'];
    Dz(0.1, [2.45, 3.05, 3.25, 3.85, 0, 0.85], bxf(FAB, 2.45, 3.05, 3.25, 3.85, 0.08, 0.42) + bxf(FAB, 2.88, 3.05, 3.25, 3.85, 0.42, 0.85) + bxf(FAB, 2.45, 2.88, 3.25, 3.36, 0.42, 0.6) + bxf(FAB, 2.45, 2.88, 3.74, 3.85, 0.42, 0.6) + bxf(['#c9a24e', '#8f7134', '#a8873f'], 2.72, 2.86, 3.4, 3.7, 0.42, 0.7)); // крісло
    Dz(0.16, [3.36, 3.6, 1.1, 2.65, 0.45, 0.8], bxf(['#c9a24e', '#8f7134', '#a8873f'], 3.42, 3.6, 1.1, 1.45, 0.45, 0.78) + bxf(['#b9643f', '#7e4129', '#9a5233'], 3.42, 3.6, 2.3, 2.65, 0.45, 0.76) + bxf(['#d8cfc0', '#a39a8c', '#bdb4a6'], 3.36, 3.58, 1.6, 2.2, 0.45, 0.5)); // подушки й плед
    Dz(0.2, [5.18, 5.58, 1.0, 2.6, 0, 1.15], bxf(WD, 5.18, 5.58, 1.0, 2.6, 0.05, 0.75) + ln('rgba(0,0,0,.35)', 0.5, [5.18, 1.8, 0.1, 5.18, 1.8, 0.7]) + bxf(['#e9e3d8', '#b3ab9e', '#cfc7ba'], 5.3, 5.42, 1.3, 1.42, 0.75, 1.0) + dot('#46603c', P(5.36, 1.36, 1.08).split(','), 0, 0, 3.4) +
      bxf(['#8b3a2c', '#5e271d', '#702f24'], 5.25, 5.5, 2.0, 2.06, 0.75, 0.95) + bxf(['#2f4f6b', '#1f3548', '#274258'], 5.25, 5.5, 2.06, 2.12, 0.75, 0.92) + bxf(['#c9a24e', '#8f7134', '#a8873f'], 5.25, 5.5, 2.12, 2.17, 0.75, 0.97)); // комод: ваза з гілкою, книги
    Dz(0.24, [8.45, 9.03, 0.25, 1.35, 0, 0.85], bxf(['#e7e1d6', '#aaa294', '#c8c0b2'], 8.45, 9.03, 0.25, 1.35, 0.05, 0.82) + ln('rgba(0,0,0,.3)', 0.5, [9.03, 0.3, 0.45, 9.03, 1.3, 0.45]) + ln('#8f7134', 0.9, [9.035, 0.6, 0.62, 9.035, 1.0, 0.62]) + ln('#8f7134', 0.9, [9.035, 0.6, 0.28, 9.035, 1.0, 0.28])); // комод у спальні
    Dz(0.28, [7.88, 8.25, 1.1, 2.3, 0, 0.45], bxf(['#8a8f7a', '#585c4c', '#6f735f'], 7.88, 8.25, 1.1, 2.3, 0.1, 0.44) + ln('#3a2a1c', 1, [8.2, 1.15, 0, 8.2, 1.15, 0.1]) + ln('#3a2a1c', 1, [8.2, 2.25, 0, 8.2, 2.25, 0.1])); // банкетка
    Dz(0.32, [5.86, 6.12, 1.15, 2.25, 0.5, 0.72], bxf(['#b9643f', '#7e4129', '#9a5233'], 5.86, 6.08, 1.18, 1.5, 0.5, 0.72) + bxf(['#c9a24e', '#8f7134', '#a8873f'], 5.86, 6.08, 1.9, 2.22, 0.5, 0.7)); // декоративні подушки на ліжку
    Dz(0.36, [10.5, 10.92, 0.72, 1.16, 0, 0.9], bxf(['#6f9fc4', '#3f6a8c', '#5585aa'], 10.5, 10.9, 0.75, 1.15, 0.42, 0.47) + bxf(['#6f9fc4', '#3f6a8c', '#5585aa'], 10.5, 10.9, 1.1, 1.16, 0.47, 0.9) + ln('#3a383d', 1, [10.7, 0.95, 0, 10.7, 0.95, 0.42])); // стілець у дитячій
    Dz(0.4, [10.6, 11.1, 3.0, 3.5, 0, 0.38], bxf(['#e8b75a', '#a87f35', '#c99a45'], 10.6, 11.1, 3.0, 3.5, 0, 0.36) + bxf(['#e9e3d8', '#b3ab9e', '#cfc7ba'], 9.3, 9.6, 2.4, 2.75, 0.45, 0.55)); // пуф і подушка
    Dz(0.44, [4.6, 4.92, 3.4, 3.72, 0, 1.75], bxf(['#d9d3c8', '#8f8880', '#a9a196'], 4.6, 4.9, 3.42, 3.72, 0, 0.45) + ln('#4a3a2a', 1.4, [4.75, 3.57, 0.45, 4.75, 3.57, 1.25]) + (function () { var c = P(4.75, 3.57, 1.35).split(','); return dot('#24311f', c, 0, 0, 7.5) + dot('#2f4429', c, -2.5, -4, 6) + dot('#33482c', c, 3, -8, 4.5) + dot('#46603c', c, -3.5, -7, 3.5) + dot('#5a744a', c, -1, -11, 2.2); })()); // висока рослина
    Dz(0.48, [5.85, 6.15, 3.4, 3.7, 0, 1.0], bxf(['#b9643f', '#7e4129', '#9a5233'], 5.85, 6.13, 3.42, 3.7, 0, 0.38) + (function () { var c = P(6.0, 3.56, 0.62).split(','); return dot('#2a3826', c, 0, 0, 8) + dot('#3d5435', c, -3, -3, 5.5) + dot('#55704a', c, -4, -5, 2.5); })()); // рослина в спальні
    Dz(0.5, [4.3, 4.56, 0.04, 0.2, 0.85, 1.15], bxf(['#e9e3d8', '#b3ab9e', '#cfc7ba'], 4.33, 4.53, 0.06, 0.18, 0.85, 1.0) + dot('#46603c', P(4.43, 0.12, 1.08).split(','), 0, 0, 3.2)); // на підвіконні
    Dz(0.52, [0.04, 0.2, 5.15, 5.75, 1.05, 1.3], bxf(['#b9643f', '#7e4129', '#9a5233'], 0.06, 0.18, 5.15, 5.3, 1.05, 1.17) + bxf(['#b9643f', '#7e4129', '#9a5233'], 0.06, 0.18, 5.55, 5.7, 1.05, 1.17) + dot('#55704a', P(0.12, 5.22, 1.22).split(','), 0, 0, 2.6) + dot('#46603c', P(0.12, 5.62, 1.22).split(','), 0, 0, 2.8)); // зелень на кухні
    Dz(0.55, [1.85, 1.99, 5.5, 5.64, 0.76, 1.1], bxf(['#e9e3d8', '#b3ab9e', '#cfc7ba'], 1.86, 1.98, 5.51, 5.63, 0.76, 0.94) + dot('#d98a8a', P(1.92, 5.57, 1.0).split(','), -1.5, 0, 2.2) + dot('#e8d48a', P(1.92, 5.57, 1.0).split(','), 2, -1, 2) + dot('#c9a24e', P(1.92, 5.57, 1.0).split(','), 0, -2.5, 1.8)); // квіти на столі
    I(2, 'decor', 0.3, [3.95, 4.3, 5.236, 5.236, 0.75, 1.25], fz('#cfdde3', ry(5.236, 3.95, 4.3, 0.75, 1.25)) + fz('#9fb6c2', ry(5.237, 3.95, 4.3, 0.85, 0.9)) + ln('#c3c9cd', 1, [3.9, 5.24, 1.25, 4.35, 5.24, 1.25]), { m: 'd' }); // рушник
    // штори обабіч вікон (тканина зі складками)
    var cur = '';
    [[0.72, 1.0], [2.6, 2.88], [2.94, 3.2], [4.8, 5.08], [6.32, 6.6], [8.2, 8.48], [9.62, 9.9], [11.3, 11.58]].forEach(function (c, i) {
      cur += fz(i % 2 ? '#cfc4b2' : '#d8cdbb', ry(0.03, c[0], c[1], 0.12, H - 0.32)) + ln('rgba(90,70,50,.28)', 0.8, [c[0] + 0.09, 0.031, 0.12, c[0] + 0.09, 0.031, H - 0.32]) + ln('rgba(90,70,50,.22)', 0.8, [c[0] + 0.19, 0.031, 0.12, c[0] + 0.19, 0.031, H - 0.32]) + ln('rgba(255,255,255,.25)', 0.6, [c[0] + 0.05, 0.031, 0.12, c[0] + 0.05, 0.031, H - 0.32]);
    });
    I(0, 'decor', 0.15, null, cur, { m: 'd' });
    // картини в рамах (паспарту, абстрактні сюжети) — на задніх стінах
    var pic = function (f, a0, a1, z0, z1, c1, c2) {
      var R = function (b0, b1, d0, d1) { return f === 'l' ? ry(0.014, b0, b1, d0, d1) : rx(0.014, b0, b1, d0, d1); }, m = (a0 + a1) / 2, zm = (z0 + z1) / 2;
      return fz('#2a2622', R(a0, a1, z0, z1)) + fz('#efe9df', R(a0 + 0.04, a1 - 0.04, z0 + 0.04, z1 - 0.04)) + fz(c1, R(a0 + 0.09, a1 - 0.09, z0 + 0.09, z1 - 0.09)) +
        fz(c2, (f === 'l' ? [a0 + 0.09, 0.014, z0 + 0.09, a1 - 0.09, 0.014, z0 + 0.09, m, 0.014, zm + 0.08] : [0.014, a0 + 0.09, z0 + 0.09, 0.014, a1 - 0.09, z0 + 0.09, 0.014, m, zm + 0.08]));
    };
    I(0, 'decor', 0.32, null, pic('l', 2.66, 3.14, 1.15, 1.85, '#c9a24e', '#8b3a2c') + pic('l', 8.35, 9.0, 1.2, 1.8, '#9fb6c2', '#2f4f6b') + pic('l', 5.88, 6.42, 1.35, 1.85, '#d8cdbb', '#6b8c6e') + pic('l', 4.98, 5.44, 1.15, 1.85, '#3a383d', '#c9a24e') +
      pic('r', 0.95, 2.85, 1.75, 2.18, '#b58a5a', '#e3dbcd') + pic('r', 3.1, 3.7, 1.15, 1.7, '#6b8c6e', '#efe9df'), { m: 'd' });
    // люди: нейтральні силуети (без облич і імен)
    I(2, 'decor', 0.7, [4.35, 4.65, 1.85, 2.15, 0, 1.78], man(4.5, 2.0, 0.08, 1.78, '#3a3430', 0), { m: 'd' });
    I(2, 'decor', 0.75, [0.9, 1.2, 6.45, 6.75, 0, 1.66], man(1.05, 6.6, 0.08, 1.66, '#4a423b', 1), { m: 'd' });
    // вечір: калюжі світла й відблиски на підлозі під світильниками (під меблями — сховані, бо підлога малюється раніше)
    var RG = 'url(#bz-rg-flat)', pool = ell(RG, 1.9, 5.6, 0.085, 1.3) + ell(RG, 3.4, 3.4, 0.085, 1.0) + ell(RG, 6.0, 0.7, 0.085, 0.7) + ell(RG, 6.0, 2.9, 0.085, 0.7) + ell(RG, 10.6, 0.8, 0.085, 0.8);
    [1.8, 4.0, 7.4, 10.6].forEach(function (x) { pool += ell(RG, x, 0.75, 0.085, 0.75); }); [1.2, 5.6, 6.6].forEach(function (y) { pool += ell(RG, 0.75, y, 0.085, 0.7); });
    pool += fz('rgba(255,214,150,.09)', [0.5, 0.48, 0.085, WX - 0.1, 0.48, 0.085, WX - 0.4, 1.1, 0.085, 1.1, 1.1, 0.085, 1.1, WY - 0.4, 0.085, 0.48, WY - 0.1, 0.085]);
    fl('light', 0.5, pool);
    I(3, 'light', 0.6, null, ell('rgba(255,236,200,.3)', 1.65, 5.35, 0.765, 0.12) + ell('rgba(255,236,200,.3)', 2.15, 5.85, 0.765, 0.12) + ell('rgba(255,236,200,.25)', 5.3, 1.8, 0.755, 0.18)); // відблиски світла на стільниці й комоді

    // ── 3D-замір: сканер на тринозі, промені до кутів і прорізів, хмара точок, розміри
    var s0 = pl('tri', [2.6, 2.0, 0, 2.9, 2.2, 1.4, 3.2, 1.9, 0]) + pl('tri', [2.9, 2.2, 1.4, 2.95, 2.6, 0]) + box('tri-h', 2.8, 3.0, 2.1, 2.3, 1.4, 1.62);
    [[0, 0, H], [WX, 0, H], [0, WY, H], [0, 0, 0], [WX, 0, 0], [0, WY, 0], [1.0, 0, WZ[1]], [4.8, 0, WZ[0]], [6.6, 0, WZ[1]], [11.3, 0, WZ[0]], [0, WK[0], WKZ[1]], [WX, WY, 0]].forEach(function (q) { s0 += pl('lzr', [2.9, 2.2, 1.55].concat(q)) + circ('dot', q[0], q[1], q[2], 2); });
    for (var c2 = 0, sd2 = 3; c2 < 46; c2++) { sd2 = (sd2 * 9301 + 49297) % 233280; var u = sd2 / 233280; sd2 = (sd2 * 9301 + 49297) % 233280; var vv = sd2 / 233280 * H; s0 += c2 % 2 ? circ('pcl', u * WX, 0.01, vv, 0.9) : circ('pcl', 0.01, u * WY, vv, 0.9); }
    s0 += pl('dim', [0, WY + 0.8, 0, WX, WY + 0.8, 0]) + pl('dim', [0, WY + 0.6, 0, 0, WY + 1.0, 0]) + pl('dim', [WX, WY + 0.6, 0, WX, WY + 1.0, 0]) + tf('dt', 6, WY + 1.35, 0, num('12.00')) +
      pl('dim', [WX + 0.8, 0, 0, WX + 0.8, WY, 0]) + pl('dim', [WX + 0.6, 0, 0, WX + 1.0, 0, 0]) + pl('dim', [WX + 0.6, WY, 0, WX + 1.0, WY, 0]) + tf('dt', WX + 1.35, 3.6, 0, num('7.20'), 1);
    I(3, 'measure', 0, null, s0, { h: ['design', 0.4] });
    I(3, 'done', 0.2, null, seal(4.71, -6.19, 0, ui), { m: 'd' }); // 09.11: печатка — у вільному верхньому правому куті кадру (≈170,−16 px), не на стіні; у межах габариту — viewBox без змін
    return { parts: zsort(L), xr: -1, net: S('elec'), th: [['p-pl', S('plaster') + 0.45], ['p-pt', S('paint') + 0.4], ['p-eve', S('light') + 0.4]] };
  }

  /* ---------- «пиріг» шарів: кольори шарів (ті самі, що в сцені) ---------- */
  var PC = {
    net: ['#e8b75a', '#6f9fc4', '#e0705a', '#9a958e', '#c3c9cd'],
    fplate: ['#8a857e', '#e8e4dc', '#8fb3c9', '#1f1d1b', '#b3ada4', '#7e7a74', '#c9a86a', '#e6e2da'], ushp: ['#8a857e', '#8fb3c9', '#7e7a74', '#c9a86a', '#e6e2da', '#5d7a8b'],
    fstrip: ['#2f3a33', '#8fb3c9', '#1f1d1b', '#8a857e', '#c9a86a'], slab: ['#b58a5a', '#9a948b', '#6b8c6e', '#b2aba0', '#e3dbcd'],
    roof: ['#3a383d', '#a87b4c', '#8f6236', '#cfd8dd', '#d8c46a', '#9fb2bd', '#e3dbcd'], win: ['#7aa6c2', '#e6d48c', '#c4705f', '#d9d6d0'],
    floor: ['#b58a5a', '#9a948b', '#d9a64e', '#cfd8dd', '#8fb3c9', '#8a857e'], w_block: ['#e2dacd', '#c9c2b5', '#d8c46a', '#9a948b', '#bdb6aa', '#efe9df'],
    w_brick: ['#c08a5c', '#2a2622', '#d8c46a', '#9a4a30', '#efe9df'], w_frame: ['#8a6a4e', '#2a2622', '#cfd8dd', '#c9a96e', '#d8c46a', '#9fb2bd', '#a87b4c', '#efe9df'],
    w_brus: ['#d9a35c', '#b07d45', '#c9a86a', '#8f6236', '#6b8c6e'], f_wet: ['#d9d6d0', '#a9a39a', '#5d8fb5', '#86807a', '#3f6f95', '#c9c2b5', '#45403a'],
    f_floor: ['#c9c6c0', '#a9a39a', '#86807a', '#f0a04b', '#8fb3c9', '#6b8c6e', '#45403a'], f_wall: ['#e3dbcd', '#efe9df', '#d9d3c8', '#a69f95', '#c9c2b5', '#5f5952'],
    f_ceil: ['#efe9df', '#ddd6ca', '#9fb2bd', '#d9a64e', '#45403a'], f_part: ['#e3dbcd', '#ddd6ca', '#d8c46a', '#cfc8bc', '#6b8c6e'],
    f_pq: ['#b58a5a', '#6b8c6e', '#c9c2b5', '#86807a', '#45403a'], f_net: ['#e8b75a', '#b08be0', '#6fa8dc', '#e0705a', '#a8a39b', '#f0a04b', '#7fd3d9'],
    w_block_v: ['#8a6a4e', '#2a2622', '#cfd8dd', '#d8c46a', '#bdb6aa', '#efe9df'], w_brick_v: ['#8a6a4e', '#2a2622', '#cfd8dd', '#d8c46a', '#9a4a30', '#efe9df'],
    roof_flat: ['#4a4d52', '#d8c46a', '#9a948b', '#1f1d1b', '#8f8a82'], roof_ter: ['#a07a52', '#cfd8dd', '#8fb3c9', '#4a4d52', '#9a948b', '#8f8a82'],
    slab_c: ['#d8c46a', '#9fb2bd', '#8f8a82', '#e3dbcd']
  };

  /* ---------- збірка блоку ---------- */
  function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function el(tag, cls, html) { var e = d.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }

  function enhance(sec, data) {
    if (sec.hasAttribute('data-bz-on')) return;
    // блок вище екрана (швидка прокрутка): після збірки він виросте на кілька екранів — тримаємо видимий вміст на місці самі,
    // якщо скрол-якоріння браузера не спрацює (Safari без overflow-anchor, анімовані reveal-вузли), інакше CLS до 1.0.
    // Вимір — до data-bz-on: з ним знімається резерв висоти (site-chrome.v1.css), і різницю «резерв → зібраний блок» теж треба компенсувати.
    var above = sec.getBoundingClientRect().bottom <= 0, nxt = sec.nextElementSibling, nxt0 = above && nxt ? nxt.getBoundingClientRect().top : 0;
    sec.setAttribute('data-bz-on', '');
    // збірка йде кількома задачами, проміжні стани нижчі за зібрану сцену (до −50 px на телефоні): на час збірки блок тримає висоту резерву —
    // вміст нижче не сіпається, коли сцена збирається в кадрі (Safari без scroll anchoring; 20.11.2026). Без резерву (reduced-motion) — не тримаємо.
    var holdOn = !(MQ && MQ.matches) && !sec.hasAttribute('data-sw'), hold0 = sec.style.minHeight;
    if (holdOn) sec.style.minHeight = sec.getBoundingClientRect().height + 'px';
    var ui = data.ui, scene = sec.getAttribute('data-bz') === 'flat' ? 'flat' : 'house';
    var ol = sec.querySelector('ol.bz-st'), cta = sec.querySelector('.bz-cta'); if (!cta) return;
    if (!ol) { ol = el('ol', 'bz-st'); cta.parentNode.insertBefore(ol, cta); } // сторінка на межі бюджету: список — лише з JSON
    var sx = secs.indexOf(sec) > 0 ? secs.indexOf(sec) + '-' : ''; // кілька блоків на сторінці (styleguide) — унікальні id
    if (!cta.id) cta.id = 'bz-cta' + (sx ? '-' + sx.slice(0, -1) : '');
    var mat = sec.getAttribute('data-bz-m'); if (MATS.indexOf(mat) < 0) mat = 'block';
    var fv = sec.getAttribute('data-bz-v') === 'old' ? 'old' : 'new', xr = false, cpt = sec.hasAttribute('data-bz-c'), hl = '';
    if (data.hs) HS = data.hs;
    // конфігурація будинку: технологія (m), тип (t), стиль (s), площа (a), гараж/навіс (g), тераса на даху (r); стартова — data-bz-cfg="тип,стиль,площа"
    var hd0 = data.hdef || { t: 'two', s: 'scandi', a: 160 }, cf0 = (sec.getAttribute('data-bz-cfg') || '').split(',');
    var C = { m: mat, t: cf0[0] || hd0.t, s: cf0[1] || hd0.s, a: +(cf0[2] || hd0.a), g: '', r: 0, lang: lang }, hint = '', cfgOpen = false;
    hfix(C, 'm'); mat = C.m;
    var seq, n, lis = [], sc, svg, layers = [], ghost, cam, sky, stars, VB, vbS = '', pLast = 0, sPrev = 0, act = -1, cur = 0, top0 = 0, rm = !!(MQ && MQ.matches), man = 0, pieKey = null, pieSel = 0;
    function S(k) { return seq.indexOf(k); }
    function pieOf(k) {
      var a = data.pieAt[scene][k]; if (a && typeof a === 'object') a = a[mat];
      if (scene === 'house') { // пироги під конфігурацію: вентфасад, плоска покрівля / тераса, горищне перекриття, схили A-frame
        var h = hder(C);
        if (h.AF && (k === 'f_ins' || a === 'w_frame')) a = 'roof';
        if (a === 'w_block' && h.FS === 'clad') a = 'w_block_v'; if (a === 'w_brick' && h.FS === 'clad') a = 'w_brick_v';
        if (a === 'roof' && h.FL) a = C.r ? 'roof_ter' : 'roof_flat';
        if (a === 'slab' && h.TY === 'one') a = h.FL ? null : 'slab_c';
      }
      return a && data.pie[a] ? a : null;
    }
    function stx(st, k, suf) { // текст етапу: квартира — варіант (_n / _o), будинок — заміни за конфігурацією (тип, дах, фасад)
      if (scene === 'flat') return st[k + suf] || st[k];
      var tg = hder(C).tags, o = data.sto || {};
      for (var i = 0; i < tg.length; i++) if (o[tg[i]] && o[tg[i]][k]) return o[tg[i]][k];
      return st[k];
    }
    ol.classList.remove('steps'); ol.classList.add('bz-on-l');

    var run = el('div', 'bz-run'), pin = el('div', 'bz-pin'), side = el('div', 'bz-side'), fig = el('div', 'bz-fig');
    var skip = el('a', 'bz-skip'); skip.href = '#' + cta.id; skip.textContent = ui.skip;
    var hd = el('div', 'bz-hd'), ct = el('p', 'bz-ct'); ct.setAttribute('aria-hidden', 'true');
    var bar = el('div', 'bz-bar', '<i></i>'), bi = bar.firstChild;
    // Михайло 24.11.2026 «лиши тільки стрілки і лінію прогресу» → «замість нумерації постав енкодер»: лічильник «01 / N», рядок номерів і пауза
    // не показуються; лінія прогресу — енкодер casEnc (site-chrome.v1.js). ct/bar/nav лишаються поза DOM (старий код їх оновлює без шкоди)
    var enc = W.casEnc ? W.casEnc({ n: 2, go: function (i) { go(i); }, title: function (i) { var li = lis && lis[i]; return i < 0 ? (sec.querySelector('h2') || {}).textContent || '' : li ? li.querySelector('b').textContent : ''; }, label: (sec.querySelector('h2') || {}).textContent || '' }) : null;
    if (enc) { hd.appendChild(enc.el); hd.appendChild(enc.sr); } else { hd.appendChild(ct); hd.appendChild(bar); }
    bar.addEventListener('click', function (e) { // прогрес-лінія клікабельна: етап за позицією
      var r = bar.getBoundingClientRect(), f = (e.clientX - r.left) / Math.max(1, r.width); if (d.documentElement.dir === 'rtl') f = 1 - f;
      go(Math.max(0, Math.min(n - 1, Math.floor(f * n))));
    });
    var ctl = el('div', 'bz-ctl'), nav = el('div', 'bz-nav'); nav.setAttribute('role', 'group'); nav.setAttribute('aria-label', ui.nav);
    var prev = el('button', 'bz-pv', '<span aria-hidden="true">←</span>'), next = el('button', 'bz-nx', '<span aria-hidden="true">→</span>');
    prev.type = next.type = 'button'; prev.setAttribute('aria-label', ui.prev); next.setAttribute('aria-label', ui.next);
    prev.addEventListener('click', function () { go(Math.max(0, act - 1)); }); next.addEventListener('click', function () { go(Math.min(n - 1, act + 1)); });
    var pb = el('button', 'bz-pb'); pb.type = 'button'; pb.setAttribute('aria-expanded', 'false');
    var pie = el('div', 'bz-pie'); pie.setAttribute('role', 'group'); pie.id = 'bz-pie-' + scene;
    pb.setAttribute('aria-controls', pie.id);
    pb.addEventListener('click', function () { setPieOpen(!fig.classList.contains('pie-open')); });
    // рентген мереж (квартира): усі прокладені мережі крізь оздоблення + легенда з підсвіткою однієї мережі
    var xb = el('button', 'bz-xb'); xb.type = 'button'; xb.setAttribute('aria-pressed', 'false'); xb.textContent = ui.xr || '';
    xb.addEventListener('click', function () { setXr(!xr, 1); });
    var lg = el('div', 'bz-lg'); lg.setAttribute('role', 'group'); lg.setAttribute('aria-label', ui.xr || '');
    lg.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('button[data-n]'); if (!b) return; var k = b.getAttribute('data-n'); setHl(hl === k ? '' : k); cl('build_anim_net', k); });
    function setHl(k) { hl = k; if (svg) { if (k) svg.setAttribute('data-hl', k); else svg.removeAttribute('data-hl'); } [].forEach.call(lg.querySelectorAll('button'), function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-n') === k ? 'true' : 'false'); }); }
    function setXr(v, user) {
      if (v === xr) return;
      xr = v; sec.classList.toggle('bz-xr', v); xb.setAttribute('aria-pressed', v ? 'true' : 'false');
      if (svg) svg.classList.toggle('xrf', v);
      if (!v) setHl('');
      layers.forEach(function (l) { l.k = -1; }); if (sc) render(cur);
      if (user) cl('build_anim_xray', v ? 'on' : 'off');
    }
    // стрілки ← → — поруч з енкодером, в одному ряду (Михайло 24.11.2026 «лиши тільки стрілки і лінію прогресу»): ← енкодер →; знизу лишається лише «Пиріг шарів» (телефон)
    if (enc) { hd.insertBefore(prev, hd.firstChild); hd.insertBefore(next, enc.sr); ctl.classList.add('bz-ctl1'); ctl.appendChild(pb); }
    else { ctl.appendChild(prev); ctl.appendChild(nav); ctl.appendChild(pb); ctl.appendChild(next); }
    var btns = [];
    nav.addEventListener('keydown', function (e) {
      var i = btns.indexOf(d.activeElement); if (i < 0) return;
      var j = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
      if (j < 0 || j >= n) return;
      e.preventDefault(); btns[j].focus(); go(j);
    });
    var ch3 = cta.querySelector('h3');
    var goA = el('a', 'bz-go'); goA.href = '#' + cta.id; goA.textContent = (ch3 ? ch3.textContent : '') + ' →'; goA.tabIndex = -1;
    goA.addEventListener('click', function (e) { // після переходу до якоря — фокус на телефон у слоті заявки
      cl('build_anim_cta');
      // одна кнопка «Порахувати…» на сцену (опитування 28.11.2026): кнопку .lq-go під сценою сховано (site-chrome.v1.css), заклик панелі
      // відкриває вікно заявки через неї — той самий контекст сцени (#oMsg, data-service, data-form), що й раніше
      var s = cta.querySelector('.lq-slot'); if (s && !s.querySelector('.lq-go') && W.casLqSlots) try { W.casLqSlots(cta); } catch (er) { }
      var g = s && s.querySelector('.lq-go'); if (g) { e.preventDefault(); g.click(); return; }
      setTimeout(function () { var i = cta.querySelector('input[type="tel"]'); if (i) try { i.focus({ preventScroll: true }); } catch (e) { i.focus(); } }, rm ? 0 : 700);
    });
    // перемикачі над сценою: сцена (головна), технологія стін (будинок) або варіант квартири (новобудова / вторинка)
    var mats = el('div', 'bz-mats');
    function grp(lbl, a, ks, cur0, nm) {
      return '<span class="bz-g" role="group"' + (lbl ? ' aria-label="' + esc(lbl) + '"><span class="bz-gl" aria-hidden="true">' + esc(lbl) + '</span>' : '>') +
        ks.map(function (k) { return '<button type="button" data-' + a + '="' + k + '" aria-pressed="' + (k === cur0) + '">' + esc(nm[k]) + '</button>'; }).join('') + '</span>';
    }
    function chips() {
      mats.innerHTML = (cpt && ui.sc ? grp('', 's', ['house', 'flat'], scene, ui.sc) : '') +
        (scene === 'house' ? (ui.cfg ? '<button type="button" class="bz-cb" aria-expanded="' + cfgOpen + '" aria-controls="' + cfg.id + '"><span aria-hidden="true">⚙</span> ' + esc(summ()) + '</button>' : grp(ui.mat, 'm', MATS, mat, ui.m)) :
          ui.fl ? grp(ui.fl.v, 'v', data.fv || ['new', 'old'], fv, ui.fl) : '');
      // «Рентген мереж» — у тому самому ряду налаштувань сцени, не біля лінії прогресу (Михайло 24.11.2026 «окремі налаштування фічі на усі сторінки»)
      mats.appendChild(xb);
      cfgHtml();
    }
    // конфігуратор будинку: технологія, тип, опції, стиль, площа + підказка про сумісність і орієнтир цін (лише «від» з CLAUDE.md)
    var cfg = el('div', 'bz-cfg'); cfg.id = 'bz-cfg' + sx; cfg.setAttribute('role', 'group'); cfg.setAttribute('aria-label', ui.mat || '');
    var cap = el('p', 'bz-cap'); cap.setAttribute('aria-live', 'polite');
    function flL(h) { var u = ui.cfg; return h.AF ? u.fl.af : u.fl[h.TY]; }
    // орієнтир для обраної площі — ті самі ставки й математика, що в калькуляторі (casCost, rates-блок): коробка / під ключ
    function hUsd(n) { return W.casUsd ? W.casUsd(n, lang) : '$' + n; }
    function hEst(full) { var b = casCost('box', 0, C.a), k = casCost('key', 0, C.a); return full ? hUsd(CAS_RATES.box[0]) + '×' + C.a + ' = ' + hUsd(b) + ' / ' + hUsd(CAS_RATES.key[0]) + '×' + C.a + ' = ' + hUsd(k) : '≈' + C.a + ' ' + ui.cfg.m2 + ': ' + hUsd(b) + ' / ' + hUsd(k); }
    function summ() { var u = ui.cfg, h = hder(C); return ui.m[C.m] + ' · ' + (h.AF ? '' : u.tn[h.TY] + ' · ') + u.sn[C.s] + ' · ' + C.a + ' ' + u.m2; }
    function cfgHtml() {
      var u = ui.cfg; if (!u) return;
      cfg.hidden = scene !== 'house'; cap.hidden = scene !== 'house';
      if (scene !== 'house') return;
      var h = hder(C), ex = ['g', 'c', 'r'].map(function (k) { var on = k === 'r' ? !!C.r : C.g === k; return '<button type="button" data-x="' + k + '" aria-pressed="' + on + '">' + esc(u.xn[k]) + '</button>'; }).join('');
      var szn = {}; SZ.forEach(function (a) { szn[a] = a + ' ' + u.m2; });
      cfg.innerHTML = '<div class="bz-cr">' + grp(ui.mat, 'm', MATS, C.m, ui.m) + '</div><div class="bz-cr">' + grp(u.t, 't', TYP, h.AF ? '' : h.TY, u.tn) +
        '<span class="bz-g" role="group" aria-label="' + esc(u.x) + '"><span class="bz-gl" aria-hidden="true">' + esc(u.x) + '</span>' + ex + '</span></div>' +
        '<div class="bz-cr">' + grp(u.s, 'y', STY, C.s, u.sn) + '</div><div class="bz-cr">' + grp(u.a, 'a', SZ, C.a, szn) + '</div>' +
        '<p class="bz-hint" aria-live="polite">' + esc(hint ? u.h[hint] || u.h[hint.replace(/_[at]$/, '')] || '' : '') + '</p><p class="bz-prc">' + esc(u.price) + '<br><b>' + esc(hEst()) + '</b></p>' +
        '<button type="button" class="bz-cx">' + esc(u.done) + '</button>';
      var dm = function (v) { return W.casNum(v, lang); };
      cap.textContent = '≈ ' + C.a + ' ' + u.m2 + ' · ' + flL(h) + ' · ' + dm(h.W) + ' × ' + dm(h.D) + ' м'.replace('м', lang === 'en' ? 'm' : 'м') + (C.g ? ' · ' + (C.g === 'g' ? u.gar : u.car) : '') + (C.r ? ' · ' + u.ter : '');
    }
    function setCfgOpen(v) {
      cfgOpen = v; fig.classList.toggle('cfg-open', v);
      var b = CZ ? sec.querySelector('.bz-cz-b') : mats.querySelector('.bz-cb'); if (b) b.setAttribute('aria-expanded', v ? 'true' : 'false');
      if (v) { var f = cfg.querySelector('button[aria-pressed="true"]'); if (f) try { f.focus({ preventScroll: true }); } catch (x) { } } else if (b) try { b.focus({ preventScroll: true }); } catch (x) { }
    }
    cfg.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('button'); if (!b) return;
      if (b.classList.contains('bz-cx')) { setCfgOpen(false); return; }
      var k = '', v, at = '';
      if (b.hasAttribute('data-m')) { k = 'm'; at = 'm'; v = b.getAttribute('data-m'); }
      else if (b.hasAttribute('data-t')) { k = 't'; at = 't'; v = b.getAttribute('data-t'); }
      else if (b.hasAttribute('data-y')) { k = 's'; at = 'y'; v = b.getAttribute('data-y'); } // стиль: data-y, не data-c — той зайнятий згортанням ux.py
      else if (b.hasAttribute('data-a')) { k = 'a'; at = 'a'; v = +b.getAttribute('data-a'); }
      else if (b.hasAttribute('data-x')) { at = 'x'; v = b.getAttribute('data-x'); if (v === 'r') { k = 'r'; v = C.r ? 0 : 1; } else { k = 'g'; v = C.g === v ? '' : v; } }
      if (!k || C[k] === v) return;
      var key = b.getAttribute('data-' + at);
      C[k] = v; hint = hfix(C, k); mat = C.m; fade = 1;
      build(); render(cur); placeCfg();
      cl('build_anim_cfg', [C.m, C.t, C.s, C.a, C.g || '-', C.r ? 'ter' : '-'].join('|'));
      var f = cfg.querySelector('button[data-' + at + '="' + key + '"]'); if (f) try { f.focus({ preventScroll: true }); } catch (x) { }
    });
    cfg.addEventListener('keydown', function (e) { if (e.key === 'Escape' && cfgOpen) setCfgOpen(false); });
    function placeCfg() { // десктоп: панель над сценою, сцена — нижче (padding у межах fig, висота блоку та сама); телефон — панель за кнопкою поверх сцени
      var mob = CZ || !!(MOB && MOB.matches) || !!(LOW && LOW.matches), on = scene === 'house' && !!ui.cfg && !mob;
      cfg.style.top = on && cpt ? (mats.offsetHeight + 8) + 'px' : '';
      fig.style.paddingTop = on ? (cfg.offsetTop + cfg.offsetHeight + 4) + 'px' : '';
      if (!mob && cfgOpen) setCfgOpen(false);
    }
    mats.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('button'); if (!b || b === xb || b.getAttribute('aria-pressed') === 'true') return;
      if (b.hasAttribute('data-m') && scene === 'house') { C.m = b.getAttribute('data-m'); hint = hfix(C, 'm'); mat = C.m; fade = 1; rebuild(); cl('build_anim_mat', mat); return; }
      if (b.hasAttribute('data-m')) setMat(b.getAttribute('data-m'), 1);
      else if (b.hasAttribute('data-v')) { fv = b.getAttribute('data-v'); rebuild(); cl('build_anim_var', fv); }
      else if (b.hasAttribute('data-s')) {
        var ns = b.getAttribute('data-s');
        W.__casBAd(ns).then(function (d2) { // друга сцена: дані дотягуємо й домішуємо
          ['st', 'pieAt', 'pie'].forEach(function (k) { for (var q in d2[k]) data[k][q] = d2[k][q]; });
          ['flat', 'fv', 'mats', 'hs', 'hdef', 'sto'].forEach(function (k) { if (d2[k] && !data[k]) data[k] = d2[k]; });
          if (data.hs) HS = data.hs;
          scene = ns; fade = 1; rebuild(); placePie(); placeCfg(); cl('build_anim_scene', scene); if (sec.__cfgl) sec.__cfgl.hidden = scene !== 'house';
        }).catch(function () { });
      }
      else if (b.classList.contains('bz-cb')) { setCfgOpen(!cfgOpen); return; }
      var f = mats.querySelector('button[aria-pressed="true"]' + (b.hasAttribute('data-s') ? '[data-s]' : '')); if (f) try { f.focus({ preventScroll: true }); } catch (x) { }
    });
    function rebuild() { build(); render(cur); }
    side.appendChild(hd); side.appendChild(ol); side.appendChild(pie); side.appendChild(ctl); side.appendChild(goA);
    fig.appendChild(mats); fig.appendChild(cfg); fig.appendChild(cap); fig.appendChild(lg);
    pin.appendChild(skip); pin.appendChild(fig); pin.appendChild(side);
    run.appendChild(pin);
    if (CMP) sec.classList.add('bz-cmp'); if (CZ) sec.classList.add('bz-cz'); // компактна — до вставки: між вставкою й mode() (наступний кадр) кадр уже має свою висоту (CLS, коли блок у кадрі під час збірки)
    cta.parentNode.insertBefore(run, cta);
    sec.classList.add('bz-on');
    // збірка йде трьома задачами: проміжні кадри (панель без сцени, сцена без пирога) мали іншу висоту колонки — на ПК вона «їхала»
    // (CLS 0.016–0.024, коли блок уже в кадрі). Доріжка до кінця збірки невидима: місце те саме (висота .bz-run — з CSS), зсувів немає
    if (!sec.hasAttribute('data-sw')) run.classList.add('bz-wip');

    // «пиріг»: список шарів з товщинами; наведення / фокус / тап — опис шару (aria-live)
    function renderPie(k, into) {
      var p = data.pie[k], o = p[1] === 'h' ? ui.h : p[1] === 'v' ? ui.v : p[1] === 's' && ui.s ? ui.s : ['', ''], cs = PC[k] || [];
      into.setAttribute('aria-label', p[0]);
      into.innerHTML = '<p class="bz-pt"><b>' + esc(p[0]) + '</b>' + (o[0] ? '<span>' + esc(ui.typ) + '</span>' : '') + '</p>' + (o[0] ? '<p class="bz-pe">' + esc(o[0]) + '</p>' : '') + '<ul>' +
        p[2].map(function (l, i) { return '<li style="--i:' + i + '"><button type="button" data-i="' + i + '" aria-pressed="' + (i === 0) + '"><i style="background:' + (cs[i] || '#888') + '"></i><span>' + esc(l[0]) + '</span><em>' + esc(l[1]) + '</em></button></li>'; }).join('') +
        '</ul>' + (o[1] ? '<p class="bz-pe">' + esc(o[1]) + '</p>' : '') + '<p class="bz-pd" aria-live="polite">' + esc(p[2][0][2]) + '</p>' +
        '<button type="button" class="bz-px" aria-label="' + esc(ui.close) + '">×</button>';
    }
    function selLayer(i, user) {
      if (!pieKey) return;
      var p = data.pie[pieKey]; if (!p[2][i]) return;
      pieSel = i;
      [].forEach.call(pie.querySelectorAll('ul button'), function (b, j) { b.setAttribute('aria-pressed', j === i ? 'true' : 'false'); });
      var pd = pie.querySelector('.bz-pd'); if (pd) pd.textContent = p[2][i][2];
      if (user) cl('build_anim_pie', pieKey);
    }
    pie.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('button'); if (!b) return;
      if (b.classList.contains('bz-px')) { setPieOpen(false); pb.focus(); return; }
      if (b.hasAttribute('data-i')) selLayer(+b.getAttribute('data-i'), 1);
    });
    pie.addEventListener('pointerover', function (e) { if (e.pointerType !== 'mouse') return; var b = e.target.closest && e.target.closest('button[data-i]'); if (b) selLayer(+b.getAttribute('data-i')); });
    pie.addEventListener('focusin', function (e) { var b = e.target.closest && e.target.closest('button[data-i]'); if (b) selLayer(+b.getAttribute('data-i')); });
    pie.addEventListener('keydown', function (e) { if (e.key === 'Escape' && fig.classList.contains('pie-open')) { setPieOpen(false); pb.focus(); } });
    function setPieOpen(v) { fig.classList.toggle('pie-open', v); pb.setAttribute('aria-expanded', v ? 'true' : 'false'); if (v) { var f = pie.querySelector('ul button'); if (f) try { f.focus({ preventScroll: true }); } catch (e) { } } }
    function setPie(k) {
      if (k === pieKey) return;
      pieKey = k; pieSel = 0;
      if (k) { renderPie(k, pie); pie.classList.add('is-x'); /* нові li — анімація шарів стартує сама, без примусової верстки (void offsetWidth) посеред кадру прокрутки */ pb.textContent = ui.pie + ' (' + data.pie[k][2].length + ')'; }
      else { pie.innerHTML = ''; if (fig.classList.contains('pie-open')) setPieOpen(false); }
      pie.classList.toggle('is-on', !!k); pb.classList.toggle('is-on', !!k); pb.disabled = !k;
    }
    function placePie() { // телефон — пиріг над сценою за кнопкою; десктоп — у колонці під описом (місце зарезервоване: CLS 0)
      var mob = !!(MOB && MOB.matches);
      if (mob && pie.parentNode !== fig) fig.appendChild(pie); else if (!mob && pie.parentNode !== side) { side.insertBefore(pie, ctl); setPieOpen(false); }
      reserve();
    }
    function reserve() { // мінімальна висота пирога = найбільший пиріг поточної технології
      pie.style.minHeight = '';
      if (MOB && MOB.matches) return;
      var tmp = el('div', 'bz-pie is-on'); tmp.style.cssText = 'position:absolute;visibility:hidden;left:0;right:0;top:0'; side.appendChild(tmp);
      var mx = 0; seq.forEach(function (k) { var p = pieOf(k); if (p) { renderPie(p, tmp); mx = Math.max(mx, tmp.offsetHeight); } });
      side.removeChild(tmp);
      pie.style.minHeight = mx ? mx + 'px' : '';
    }

    var fade = 0;
    // Перша збірка — дрібнішими задачами (INP, 20.11.2026: тап по плитці поруч чекав на задачу збірки 80–140 мс, телефон CPU×4):
    // геометрію сцени (flat()/house() — половина часу build()) рахує окрема задача pregen(), build() бере готову, якщо конфігурація та сама.
    var pre = null;
    function preKey() { return scene + '|' + fv + '|' + mat + '|' + JSON.stringify(C); }
    function pregen() {
      seq = scene === 'flat' ? data.flat : data.mats[mat]; n = seq.length; // як на початку build(): S(k) шукає етап у seq
      if (scene === 'flat') { SY = K * 0.6; ZK = K * 0.8; } else { SY = K * 0.5; ZK = K; }
      C.m = mat; bb = [1e9, 1e9, -1e9, -1e9]; OV = null; wb = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; // геометрія й габарити — завжди в типовому вигляді (огляд — orbRe після збірки)
      var g = scene === 'flat' ? flat(S, ui, fv, lang) : house(C, S, ui);
      pre = { k: preKey(), sc: g, bb: bb, wb: wb };
    }
    function build() { // текст етапів (JSON = той самий текст, що в HTML для стартового матеріалу), кнопки, сцена
      seq = scene === 'flat' ? data.flat : data.mats[mat]; n = seq.length;
      if (scene === 'flat') { SY = K * 0.6; ZK = K * 0.8; } else { SY = K * 0.5; ZK = K; } // квартира — трохи «згори»: низькі перегородки не ховають кімнати
      var st = data.st[scene], suf = fv === 'new' ? '_n' : '_o';
      ol.innerHTML = seq.map(function (k, i) { var s = stx(st, k, suf) || ['', '']; return '<li id="bz-s' + sx + i + '"><div><b>' + esc(s[0]) + '</b><span>' + esc(s[1]) + '</span></div></li>'; }).join('');
      lis = [].slice.call(ol.children);
      nav.innerHTML = '';
      btns = lis.map(function (li, i) {
        var b = el('button', 'bz-b'); b.type = 'button';
        b.innerHTML = '<span>' + (i + 1) + '</span>';
        b.setAttribute('aria-label', ui.st + ' ' + (i + 1) + ': ' + li.querySelector('b').textContent);
        b.setAttribute('aria-controls', li.id);
        b.addEventListener('click', function () { go(i); });
        nav.appendChild(b);
        return b;
      });
      run.style.setProperty('--n', n); if (enc) enc.setN(n);
      C.m = mat;
      OV = null; // кадр (viewBox, резерв) — завжди з типового вигляду; повернутий огляд накладає orbRe() у кінці build()
      if (pre && pre.k === preKey()) { sc = pre.sc; bb = pre.bb; wb = pre.wb; } // геометрію вже пораховано окремою задачею (pregen)
      else { bb = [1e9, 1e9, -1e9, -1e9]; wb = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; sc = scene === 'flat' ? flat(S, ui, fv, lang) : house(C, S, ui); }
      pre = null;
      var body = '', nb = '', lz = {}, nlz = 0;
      // перша збірка частинами (TBT/INP, телефон CPU×4): одразу — лише шари до поточного етапу (+1), решта — порожні <g> на своєму місці (z-порядок той самий),
      // вміст доливає fillLazy() у простої; шар, до якого дійшов прогрес раніше, render() доливає сам (lazyNow)
      var s0 = rm && !CMP && !man ? n : Math.max(cur || 0, rm ? man : 0, 0.85);
      sc.parts.forEach(function (p, i) {
        var v = typeof p.v === 'function' ? '' : p.v;
        if (typeof p.v === 'function') p.v(1); // габарити з урахуванням повної висоти
        var st = p.s < -1 && p.e < 0 && !p.c, lazy = !st && v && p.s >= Math.floor(s0) + 1;
        if (lazy) { lz[i] = 1; nlz++; }
        var h = st ? v : '<g class="bz-l' + (p.c ? ' ' + p.c : '') + '" data-i="' + i + '">' + (lazy ? '' : v) + '</g>';
        if (p.n) nb += h; else body += h;
      });
      if (scene === 'flat') body = '<g class="bz-sc">' + body + '</g><g class="bz-nt">' + nb + '</g>'; else body += nb;
      var pad = 12, vb = [bb[0] - pad, bb[1] - pad - 30, bb[2] - bb[0] + pad * 2, bb[3] - bb[1] + pad * 2 + 30].map(function (v) { return v.toFixed(0); }).join(' ');
      var h2 = sec.querySelector('h2'), old = fig.querySelector('svg:not(.bz-out)');
      VB = vb.split(' ').map(Number); vbS = vb;
      var skyH = '';
      if (scene !== 'flat') { // небо: день → вечір за прокруткою (зорі на останньому етапі)
        skyH = '<rect class="bz-sky" x="' + VB[0] + '" y="' + VB[1] + '" width="' + VB[2] + '" height="' + VB[3] + '" fill="url(#bz-sk-' + scene + ')"/><g class="bz-stars">';
        for (var si = 0; si < 26; si++) { var rr = Math.sin(si * 91.7 + 7.3) * 4375.85, fx = rr - Math.floor(rr), ry2 = Math.sin(si * 37.1 + 1.9) * 9137.3, fy = ry2 - Math.floor(ry2); skyH += '<circle cx="' + (VB[0] + fx * VB[2]).toFixed(0) + '" cy="' + (VB[1] + fy * VB[3] * 0.35).toFixed(0) + '" r="' + (si % 3 ? 0.9 : 1.4) + '" style="animation-delay:' + (si % 7) * 0.4 + 's"/>'; }
        skyH += '</g>';
      }
      var html = '<svg viewBox="' + vb + '" role="img" aria-label="' + esc(ui.fig + (h2 ? h2.textContent : '')) + '" focusable="false" preserveAspectRatio="xMidYMid meet" class="' + (scene === 'flat' ? 'f-' + fv : 'm-' + mat + ' st-' + C.s) + '">' +
        '<defs><linearGradient id="bz-gw-' + scene + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe2a8"/><stop offset="1" stop-color="#e2a24f"/></linearGradient>' +
        '<radialGradient id="bz-rg-' + scene + '"><stop offset="0" stop-color="#f6c978" stop-opacity=".55"/><stop offset="1" stop-color="#f6c978" stop-opacity="0"/></radialGradient>' +
        '<radialGradient id="bz-sk-' + scene + '" cx=".5" cy=".55" r=".6"><stop offset="0" stop-color="#8fb4d4" stop-opacity=".2"/><stop offset="1" stop-color="#8fb4d4" stop-opacity="0"/></radialGradient>' + pats(scene) + '</defs>' + skyH + '<g class="bz-cam">' + body + '</g></svg>';
      var tmp = el('div', '', html), nsvg = tmp.firstChild;
      if (old && fade && !rm) { // перехід між конфігураціями: стара сцена гасне поверх нової (без зсуву макета — absolute у межах fig)
        var fr = fig.getBoundingClientRect(), orc = old.getBoundingClientRect();
        [].forEach.call(fig.querySelectorAll('svg.bz-out'), function (x) { x.parentNode.removeChild(x); });
        old.classList.add('bz-out'); old.style.cssText = 'position:absolute;left:' + (orc.left - fr.left) + 'px;top:' + (orc.top - fr.top) + 'px;width:' + orc.width + 'px;height:' + orc.height + 'px;transform:none';
        fig.insertBefore(nsvg, old); nsvg.classList.add('bz-in');
        W.requestAnimationFrame(function () { old.style.opacity = '0'; });
        setTimeout(function () { if (old.parentNode) old.parentNode.removeChild(old); nsvg.classList.remove('bz-in'); }, 520);
      } else if (old) fig.replaceChild(nsvg, old); else fig.insertBefore(nsvg, fig.firstChild);
      fade = 0;
      svg = nsvg;
      svg.style.setProperty('--gw', 'url(#bz-gw-' + scene + ')'); svg.style.setProperty('--rg', 'url(#bz-rg-' + scene + ')');
      var gs = svg.querySelectorAll('g.bz-l[data-i]');
      layers = [].map.call(gs, function (g) { var i = +g.getAttribute('data-i'), p = sc.parts[i]; if (!lz[i] && typeof p.v === 'string') g.__h = p.v; return { g: g, p: p, i: i, k: -1, z: lz[i] ? 1 : 0 }; });
      fillLazy(nlz);
      ghost = svg.querySelector('.ghost'); cam = svg.querySelector('g.bz-cam'); sky = svg.querySelector('.bz-sky'); stars = svg.querySelector('.bz-stars');
      act = -1; pieKey = undefined;
      chips();
      xb.hidden = lg.hidden = scene !== 'flat';
      if (scene === 'flat' && data.pie.f_net) lg.innerHTML = data.pie.f_net[2].map(function (l, i) { return '<button type="button" data-n="' + NETS[i] + '" aria-pressed="false"><i style="background:' + PC.f_net[i] + '"></i>' + esc(l[0]) + '</button>'; }).join('');
      if (xr) { svg.classList.add('xrf'); if (scene !== 'flat') setXr(false); }
      setHl('');
      msg();
      reserve();
      orbRe();
    }
    function msg() { // конфігурація → коментар заявки (lead-form.v1.js читає data-msg найближчого предка форми)
      if (cpt && data.cta) { // головна: перемикач сцени міняє заклик і послугу заявки
        if (ch3) ch3.textContent = data.cta[scene]; goA.textContent = data.cta[scene] + ' →';
        var sv = data.svc && data.svc[scene], s2 = cta.querySelector('.lq-slot');
        if (sv && s2) { s2.setAttribute('data-service', sv); var f2 = s2.querySelector('form'); if (f2) f2.setAttribute('data-service', sv); }
      }
      var sl = cta.querySelector('.lq-slot'); if (!sl) return;
      var u = ui.cfg, h = hder(C);
      if (scene === 'house' && u) sl.setAttribute('data-est', hEst(1)); else sl.removeAttribute('data-est');
      sl.setAttribute('data-msg', scene === 'flat' ? (ui.sc ? ui.sc.flat + ': ' : '') + (ui.fl ? ui.fl[fv] : fv) :
        (ui.sc ? ui.sc.house + ': ' : '') + (u ? [ui.m[C.m], flL(h), u.sn[C.s], '≈' + C.a + ' ' + u.m2].concat(C.g ? [C.g === 'g' ? u.gar : u.car] : [], C.r ? [u.ter] : []).join(' / ') + ' · ' + hEst(1) : ui.m[mat]));
    }
    function setMat(m, user) {
      mat = m; build(); render(cur);
      if (user) cl('build_anim_mat', mat);
    }

    // плавна камера: на старті — ближче до землі (фундамент, кладка), далі відʼїжджає до цілого будинку; s уже згладжений rAF
    function camera(s) {
      if (!cam || !VB) return;
      var t = rm ? 1 : clamp(s / (n * 0.5)), z = 1 + 0.12 * (1 - t) * (1 - t), cx = VB[0] + VB[2] / 2, cy = VB[1] + VB[3] * (0.62 - 0.12 * t);
      var tr = z > 1.001 ? 'translate(' + cx.toFixed(1) + ' ' + cy.toFixed(1) + ') scale(' + z.toFixed(4) + ') translate(' + (-cx).toFixed(1) + ' ' + (-cy).toFixed(1) + ')' : '';
      if (tr !== cam.__t) { cam.__t = tr; cam.setAttribute('transform', tr); } // той самий кадр — без запису (менше перерахунку стилів)
      if (sky) {
        var e = clamp((s - (n - 1.8)) / 1.4), so = clamp((s - (n - 1)) / 0.8); sky.style.opacity = (1 - e).toFixed(3); stars.style.opacity = so.toFixed(3);
        if ((so > 0) !== stars.classList.contains('is-on')) stars.classList.toggle('is-on', so > 0); // зорі мерехтять лише видимі (CSS-анімація 26 кіл щокадру перераховувала стилі сцени)
      }
    }
    // частинки: пил при кладці рядів і появі деталей, іскри — на мережах; лише при прокрутці вперед і без reduced-motion
    function puff(g, kind, row) {
      if (rm || !cam || !g.firstChild) return;
      var now = Date.now(); if (now - pLast < (row ? 70 : 140)) return; pLast = now;
      // частинки — після відмалювання кадру (зʼявляються на ~16 мс пізніше, оку непомітно): кадр прокрутки не росте
      W.requestAnimationFrame(function () { setTimeout(function () { puffNow(g, kind, row); }, 0); });
    }
    // габарити шару — з рядка його розмітки (точки polygon/path «x,y» і cx/cy кіл), без getBBox: той у задачі після кадру змушував
    // перераховувати стилі й верстку всієї SVG-сцени (60–90 мс на телефоні CPU×4 на кожну хмарку пилу); кеш — за рядком
    var bbC = { s: null, b: null };
    function bbOf(h) {
      if (bbC.s === h) return bbC.b;
      var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, m, re = /(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)|cx="(-?[\d.]+)" cy="(-?[\d.]+)"/g;
      while ((m = re.exec(h))) { var x = +(m[1] != null ? m[1] : m[3]), y = +(m[1] != null ? m[2] : m[4]); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      bbC.s = h; return (bbC.b = x1 > x0 ? { x: x0, y: y0, width: x1 - x0, height: Math.max(0, y1 - y0) } : null);
    }
    // Хмарки — з пулу груп, створеного однією вставкою на збірку сцени (19.11.2026). Раніше кожна хмарка — це appendChild у g.bz-cam і removeChild
    // через 1,3 с: вставка/видалення дитини камери змушувала браузер перерахувати стилі ВСЬОГО її піддерева (~2000 елементів сцени) через
    // правила сайту з сусідніми комбінаторами й універсальним субʼєктом («> * + *», «~ *», «+ :not(…)») — 70–85 мс на телефоні CPU ×4 двічі на
    // хмарку: найбільша причина довгих задач сцени. Тепер у дереві нічого не додається: колам ставимо координати, рух і згасання групи —
    // Web Animations (без класів і перезапуску CSS-анімації). Одна анімована група на хмарку, а не 5–7 кіл.
    var PF_N = 10, PF_C = 7, pfPool = null;
    function puffNow(g, kind, row) {
      if (!g.isConnected || !g.firstChild || !cam.animate) return;
      var b = bbOf(g.__h != null ? g.__h : g.innerHTML); if (!b || !b.width) return;
      if (!pfPool || pfPool.cam !== cam) {
        var h = '', one = '<g class="bz-pf">' + new Array(PF_C + 1).join('<circle r="0"/>') + '</g>';
        for (var q = 0; q < PF_N; q++) h += one;
        var box = d.createElementNS('http://www.w3.org/2000/svg', 'g'); box.setAttribute('class', 'bz-pfs'); box.innerHTML = h; cam.appendChild(box);
        pfPool = { cam: cam, g: [].slice.call(box.children), i: 0 };
      }
      var pg2 = pfPool.g[pfPool.i++ % PF_N], cs = pg2.childNodes, nn = row ? 5 : 7;
      if (pg2.__a) pg2.__a.cancel();
      pg2.setAttribute('fill', kind === 2 ? '#ffe9a0' : '#d8cdb8');
      for (var i = 0; i < cs.length; i++) {
        if (i >= nn) { cs[i].setAttribute('r', '0'); continue; }
        var x = b.x + b.width * (0.15 + 0.7 * Math.random()), y = row ? b.y + 2 : b.y + b.height * (0.2 + 0.5 * Math.random());
        cs[i].setAttribute('cx', x.toFixed(1)); cs[i].setAttribute('cy', y.toFixed(1)); cs[i].setAttribute('r', (1 + Math.random() * 1.6).toFixed(1));
      }
      var an = pg2.__a = pg2.animate([{ opacity: 0.85, transform: 'translate(0,0) scale(1)' },
        { opacity: 0, transform: 'translate(' + ((Math.random() - 0.5) * 8).toFixed(1) + 'px,' + (-8 - Math.random() * 10).toFixed(1) + 'px) scale(1.55)' }],
        { duration: kind === 2 ? 700 : 1050, easing: 'ease-out' });
      an.onfinish = function () { if (pg2.__a === an) pg2.__a = null; }; // далі — opacity:0 з CSS (.bz-pf), анімація не тримається
    }
    var fTok = 0;
    function lazyNow(Ly) { Ly.z = 0; Ly.g.innerHTML = Ly.g.__h = Ly.p.v; }
    function fillLazy(cnt) { // вміст відкладених шарів — порціями у простої, не більше порції на кадр (верстка нових вузлів — у своєму кадрі)
      var tok = ++fTok, j = 0; if (!cnt) return;
      var ric = function (f) { W.requestAnimationFrame(function () { if (W.requestIdleCallback) W.requestIdleCallback(f, { timeout: 150 }); else setTimeout(f, 0); }); };
      // порція — ≤ ~6 мс JS і ≤ ~120 нових вузлів: стилі й розкладка вставлених вузлів у наступному кадрі коштують у кілька разів більше за сам JS
      // (було 280–660 вузлів на кадр = задачі 35–75 мс на телефоні CPU×4 протягом ~1 с після збірки; 20.11.2026)
      function chunk() {
        if (tok !== fTok) return;
        if (busyIn()) return ric(chunk); // людина щойно торкнулась екрана — порція зачекає
        var t0 = Date.now(), nn = 0;
        for (; j < layers.length && Date.now() - t0 < 6 && nn < 120; j++) if (layers[j].z) { var v = layers[j].p.v; if (typeof v === 'string') nn += v.split('<').length; lazyNow(layers[j]); }
        if (j < layers.length) ric(chunk);
      }
      ric(chunk);
    }
    function render(s) {
      if (!sc) return; // сцена ще збирається (жест, resize, casAuto до кінця збірки)
      useV(); // ріст рядів (p.m 'g') малюємо в проєкції цієї сцени й поточному огляді
      for (var j = 0; j < layers.length; j++) {
        var Ly = layers[j], p = Ly.p, k = p.s < -1 ? 1 : clamp((s - p.s) / 0.25);
        if (p.e >= 0) k *= 1 - clamp((s - p.e) / 0.25);
        k = Math.round(k * 100) / 100;
        if (p.e >= 0 && xr && p.n) k = p.s < -1 ? 1 : clamp((s - p.s) / 0.25); // рентген: прокладені мережі видно й під оздобленням
        if (Ly.z && k > 0) lazyNow(Ly);
        if (Ly.o && k > 0) orbFix(Ly); // шар був невидимий, коли повернули модель, — переводимо в поточний огляд, щойно він зʼявляється
        if (k === Ly.k) continue;
        var was = Ly.k; Ly.k = k;
        if (p.m === 'g') { var h = p.v(k); if (h !== Ly.h) { var grew = Ly.h != null && h.length > Ly.h.length; Ly.h = h; Ly.g.innerHTML = Ly.g.__h = h; if (grew && s > sPrev) puff(Ly.g, 0, 1); } continue; }
        if (was === 0 && k > 0 && s > sPrev) puff(Ly.g, p.n ? 2 : 0, 0);
        Ly.g.style.opacity = p.m === 'd' ? Math.min(1, k * 1.8) : k;
        if ((k === 0) !== (was === 0)) Ly.g.classList.toggle('bz-0', k === 0); // невидимий шар: його нескінченні анімації (дрон, іскри) — на паузі
        // монтаж: деталь зʼявляється майже на місці й коротко «сідає» (кран опускає) — не висить над будинком
        if (p.m === 'd') { var dk = 1 - k; Ly.g.setAttribute('transform', k < 1 ? 'translate(0 ' + (-dk * dk * 10).toFixed(1) + ')' : ''); }
      }
      if (ghost) ghost.style.opacity = (0.35 * (1 - clamp(s / (n * 0.16)))).toFixed(3); // контур майбутнього обʼєму — лише на розмітці й котловані, далі не «висить» над будинком
      camera(s); sPrev = s;
      if (sc.xr >= 0) svg.classList.toggle('xr', s >= sc.xr + 0.08 && s < sc.xr + 1);
      sc.th.forEach(function (q) { svg.classList.toggle(q[0], q[1] >= 0 && s >= q[1]); });
      var end = s >= n - 0.25;
      if (end !== sec.classList.contains('bz-end')) {
        sec.classList.toggle('bz-end', end); goA.tabIndex = end || rm ? 0 : -1;
        if (end && !rm && !sec.__baSeen) { sec.__baSeen = 1; cl('build_anim_end'); }
      }
      bi.style.transform = 'scaleX(' + clamp(s / n).toFixed(4) + ')';
      var a = Math.min(n - 1, Math.max(0, Math.floor(s)));
      if (enc) enc.set(a, n > 1 ? clamp(s / (n - 1)) : 1);
      if (a !== act) {
        act = a;
        ct.innerHTML = '<b>' + ('0' + (a + 1)).slice(-2) + '</b> / ' + ('0' + n).slice(-2);
        lis.forEach(function (li, i) { li.classList.toggle('is-on', i === a); li.classList.toggle('is-done', i < a); });
        btns.forEach(function (b, i) { b.classList.toggle('is-done', i < a); if (i === a) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
        prev.disabled = a === 0; next.disabled = a === n - 1;
        setPie(pieOf(seq[a]));
        if (scene === 'flat') { xb.disabled = a < sc.net; if (xb.disabled && xr) setXr(false); }
      }
    }
    // висота доріжки: кеш (offsetHeight на кожному кадрі прокрутки змушував перераховувати верстку); скидається на resize/measure і зміну розмірів блоку
    var spC = null;
    function span() { if (spC == null) spC = run.offsetHeight - pin.offsetHeight; return spC; }
    if (W.ResizeObserver) { var spRO = new ResizeObserver(function () { spC = null; }); spRO.observe(run); spRO.observe(pin); }
    // прогрес 0…1 → етап: старт із 0.6 (на вході в блок перший етап уже намальований)
    function target() {
      if (rm) return man;
      var sp = span(); if (sp <= 0) return n;
      return 0.6 + clamp((top0 - run.getBoundingClientRect().top) / sp) * (n - 0.6);
    }
    // прокрутка → прогрес: casDrive (site-chrome.v1.js) — згладжування, ліміт швидкості, не більше етапу за «клацання» колеса, зсув автопрогравання
    // casDrive — лише після збірки й mode(): інакше його перший кадр (IO на вході) «знімає» прогрес до кінця збірки й потім повзе від 0.6
    var drive = null;
    function mkDrive() {
      // компактна (головні) і reduced-motion — етапи ставить go() одразу (man), без прогресу за прокруткою: drive не потрібен. Інакше його застарілий
      // внутрішній прогрес «доїжджав» до man після кожного go() — на рестарті автопрогравання сцена перемотувалась назад 05 → 01 за ~1.5 с (QA 18.11.2026)
      drive = W.casDrive && !CMP ? W.casDrive({ n: function () { return n; }, min: 0.6, raw: target, view: run, render: function (c) { if (rm) return; cur = c; render(c); } }) : null;
      }
    function kick() { if (drive) drive.kick(); else { cur = target(); render(cur); } }
    function measure() { spC = null; top0 = parseFloat(W.getComputedStyle(pin).top) || 0; kick(); }
    function go(i) {
      if (!sc) return;
      if (rm) { man = i + 0.85; cur = man; render(cur); return; }
      if (drive) drive.reset();
      var r = run.getBoundingClientRect(), y = W.pageYOffset + r.top - top0 + span() * clamp((i + 0.85 - 0.6) / (n - 0.6));
      W.scrollTo({ top: Math.round(y), behavior: 'smooth' });
    }
    function mode() {
      rm = !!(MQ && MQ.matches) || CMP;
      sec.classList.toggle('bz-rm', rm && !CMP); sec.classList.toggle('bz-cmp', CMP);
      if (rm) { if (!man) man = CMP ? 0.85 : n - 0.02; cur = man; render(cur); } else { cur = target(); render(cur); }
      measure();
    }
    W.addEventListener('resize', function () { measure(); placeCfg(); }, { passive: true });
    if (MQ) { if (MQ.addEventListener) MQ.addEventListener('change', mode); else if (MQ.addListener) MQ.addListener(mode); }
    if (LOW) { if (LOW.addEventListener) LOW.addEventListener('change', placeCfg); else if (LOW.addListener) LOW.addListener(placeCfg); }
    if (MOB) { if (MOB.addEventListener) { MOB.addEventListener('change', placePie); MOB.addEventListener('change', placeCfg); } else if (MOB.addListener) { MOB.addListener(placePie); MOB.addListener(placeCfg); } }
    // Шари сцени (g.bz-l, ~225) мають will-change:opacity — кожен окремий шар композитора: під час прокрутки сцени зміна opacity не перемальовує SVG.
    // Поки сцена поза екраном, ці шари лише обтяжують кожен кадр сторінки (Layerize/PrePaint: розгортання плитки поруч — +40 мс на телефоні CPU×4):
    // поза кадром (із запасом 25 % екрана) клас .bz-far знімає will-change, на підході — повертає. Вигляд сцени не змінюється.
    if ('IntersectionObserver' in W) new IntersectionObserver(function (es) { sec.classList.toggle('bz-far', !es[es.length - 1].isIntersecting); }, { rootMargin: '25% 0px 25% 0px' }).observe(fig);
    if (CMP && W.casAuto) W.casAuto({ root: run, view: fig, host: ctl, before: next, cls: 'bz-ap', // компактна: крок — go() без прокрутки сторінки
      step: function () { var a = Math.floor(man); if (a >= n - 1) return false; go(a + 1); return true; }, restart: function () { go(0); }, atEnd: function () { return Math.floor(man) >= n - 1; } });
    // жести (Михайло 05.11 «як тут прокручувати?», 06.11 «наводиш — прокручується; збоку — проклацувати»): колесо над кадром ±1 етап, клік/тап у лівій/правій
    // чверті кадру, свайп, ←/→; компактна — ще й підказка один раз. Повна sticky: крок — go(), тобто плавна прокрутка до етапу (casDrive веде далі)
    // orbit: 1 — у кадрі модель, а не етапи: перетягування обертає її (див. «огляд моделі» нижче), етапи — тап у чверті кадру, ←/→, кнопки й номери
    var gest = W.casGest ? W.casGest({ root: run, view: fig, zone: function () { return fig.querySelector('svg:not(.bz-out)'); }, go: go,
      cur: function () { return CMP ? Math.floor(man) : Math.max(0, act); }, n: function () { return n; }, hint: CMP ? side : null, before: ctl, orbit: 1 }) : null;
    /* ---------- огляд моделі (Михайло 23.11.2026: «пальчиком або мишкою крутити… і приближати саму модельку, …де там ці всі елементи встановлюються») ----------
       Модель — справжні 3D-координати (м) через одну проєкцію P(): огляд міняє її кут (азимут ± ORB_T від типового, нахил ORB_PA…ORB_PB) і перепроєктовує
       наявні вузли НА МІСЦІ — лише атрибути геометрії (points, d, cx…), без вставки й видалення вузлів (див. puffNow: вставка перераховує стилі всієї сцени);
       масштаб і зсув — viewBox (вектор, різко на будь-якому масштабі). Малюються лише грані, видимі з типового кута (верх, +x, +y), і порядок «художника» під нього —
       тож поворот обмежено передньою чвертю, де ті самі грані видимі й порядок той самий (повні 360° — інша модель сцени: усі грані й сортування за глибиною).
       Типовий вигляд — рівно та сама розмітка й viewBox (OV = null). Шари майбутніх етапів переходять у поточний кут, коли зʼявляються (orbFix у render), —
       сцена й далі будується в повернутому вигляді. Нічого не рахується до першого жесту. Жести: перетягування (миша — поворот і нахил, Shift / середня кнопка — зсув;
       палець — горизонтально поворот, вертикально — прокрутка сторінки), два пальці — щипок (масштаб + зсув) або паралельно (нахил/поворот), Ctrl/⌘ + колесо,
       подвійний клік/тап у середині кадру, кнопки «+ − ↺» у куті кадру, клавіші з фокусом на кадрі: Shift + ←/→/↑/↓, +, −, 0. Етапи — тап у чверті кадру, ←/→, кнопки, номери. */
    var ORB_T = 0.66, ORB_PA = scene === 'flat' ? 0.5 : 0.36, ORB_PB = 1.05, ZMAX = 4; // ±38°, нахил ~21…60° (квартира ~29…60°), масштаб 1…4
    var SY0 = scene === 'flat' ? K * 0.6 : K * 0.5, ZK0 = scene === 'flat' ? K * 0.8 : K, P0 = Math.asin(SY0 / CX);
    var vw = { t: 0, p: P0, z: 1, vx: 0, vy: 0, M: null }, oWb = null, oS = null, oUsed = 0, oRaf = 0, oDirty = 0, oTw = 0;
    function RMq() { return !!(MQ && MQ.matches); }
    function useV() { if (scene === 'flat') { SY = K * 0.6; ZK = K * 0.8; } else { SY = K * 0.5; ZK = K; } OV = vw ? vw.M : null; }
    function clampT(v) { return Math.max(-ORB_T, Math.min(ORB_T, v)); }
    function clampP(v) { return Math.max(ORB_PA, Math.min(ORB_PB, v)); }
    // проєкція огляду: ортогональна, азимут 45° + t, нахил p; той самий масштаб, що й типова (s), вписана в її габарити (f ≤ 1) і з тим самим екранним центром моделі
    function orbM() {
      if (Math.abs(vw.t) < 1e-3 && Math.abs(vw.p - P0) < 1e-3) { vw.t = 0; vw.p = P0; return null; }
      var w = oWb || wb, s = CX * Math.SQRT2, kz = ZK0 / (s * Math.cos(P0)), th = Math.PI / 4 + vw.t, st = Math.sin(th), ct = Math.cos(th), sp = Math.sin(vw.p), cp = Math.cos(vw.p);
      var u = [s * st, -s * ct, s * sp * ct, s * sp * st, -s * cp * kz], e0 = [1e9, 1e9, -1e9, -1e9], e1 = [1e9, 1e9, -1e9, -1e9];
      function ex(e, a, b) { if (a < e[0]) e[0] = a; if (b < e[1]) e[1] = b; if (a > e[2]) e[2] = a; if (b > e[3]) e[3] = b; }
      for (var i = 0; i < 8; i++) {
        var x = w[i & 1 ? 3 : 0], y = w[i & 2 ? 4 : 1], z = w[i & 4 ? 5 : 2];
        ex(e0, (x - y) * CX, (x + y) * SY0 - z * ZK0); ex(e1, x * u[0] + y * u[1], x * u[2] + y * u[3] + z * u[4]);
      }
      // вписування — з кожного боку від центру моделі окремо: повернута модель не виходить за типові габарити ні вліво, ні вправо, ні вгору, ні вниз
      var cx = (w[0] + w[3]) / 2, cy = (w[1] + w[4]) / 2, cz = (w[2] + w[5]) / 2, ca = (cx - cy) * CX, cb = (cx + cy) * SY0 - cz * ZK0, ua = cx * u[0] + cy * u[1], ub = cx * u[2] + cy * u[3] + cz * u[4];
      var f = Math.min(1, (ca - e0[0]) / Math.max(1, ua - e1[0]), (e0[2] - ca) / Math.max(1, e1[2] - ua), (cb - e0[1]) / Math.max(1, ub - e1[1]), (e0[3] - cb) / Math.max(1, e1[3] - ub));
      var m = u.map(function (v) { return v * f; });
      return m.concat([ca - (cx * m[0] + cy * m[1]), cb - (cx * m[2] + cy * m[3] + cz * m[4])]);
    }
    // нова розмітка тієї самої будови → лише змінені атрибути геометрії. «Слоти» — [елемент, атрибут, значення] у порядку рядка (порядок атрибутів
    // у DOM = порядок у розмітці), знімаються з DOM один раз на вміст шару; далі кадр — один прохід регулярним виразом по новому рядку й setAttribute
    // лише зміненого. false — будова інша (тоді шар — innerHTML, як і раніше)
    var GEO = { points: 1, d: 1, cx: 1, cy: 1, r: 1, rx: 1, ry: 1, x: 1, y: 1, x1: 1, y1: 1, x2: 1, y2: 1, transform: 1, patternTransform: 1, gradientTransform: 1 },
      GRE = / (points|d|cx|cy|r|rx|ry|x|y|x1|y1|x2|y2|transform|patternTransform|gradientTransform)="([^"]*)"/g;
    function slots(els) {
      var o = [];
      for (var i = 0; i < els.length; i++) { var e = els[i], at = e.attributes; if (e.hasAttribute('data-i')) continue; for (var j = 0; j < at.length; j++) if (GEO[at[j].name] === 1) o.push(e, at[j].name, at[j].value); }
      return o;
    }
    function morph(sl, h) {
      var m, i = 0; GRE.lastIndex = 0;
      while ((m = GRE.exec(h))) {
        if (sl[i + 1] !== m[1]) return false;
        if (sl[i + 2] !== m[2]) { sl[i].setAttribute(m[1], m[2]); sl[i + 2] = m[2]; }
        i += 3;
      }
      return i === sl.length;
    }
    // «скелет» камери, як у build(): статичні частини — розмітка, шари — порожні <g data-i> (їх вміст — orbFix); пул частинок пропускаємо
    function skel(ps) {
      var b = '', nb = '';
      ps.forEach(function (p, i) { var h = p.s < -1 && p.e < 0 && !p.c ? (typeof p.v === 'function' ? '' : p.v) : '<g data-i="' + i + '"></g>'; if (p.n) nb += h; else b += h; });
      return scene === 'flat' ? '<g class="bz-sc">' + b + '</g><g class="bz-nt">' + nb + '</g>' : b + nb;
    }
    function skelEls(e, o) { for (var c = e.firstElementChild; c; c = c.nextElementSibling) { if (c.getAttribute('class') === 'bz-pfs') continue; o.push(c); if (!c.hasAttribute('data-i')) skelEls(c, o); } return o; }
    function orbFix(Ly) {
      Ly.o = 0; useV();
      var p = Ly.p, h = p.m === 'g' ? p.v(Ly.k) : p.v;
      if (p.m === 'g') Ly.h = h;
      if (!Ly.sl || Ly.slH !== Ly.g.__h) Ly.sl = slots(Ly.g.getElementsByTagName('*')); // вміст шару змінився (ріст рядів, доливання) — слоти заново
      if (!morph(Ly.sl, h)) { Ly.g.innerHTML = h; Ly.sl = null; }
      Ly.g.__h = Ly.slH = h;
    }
    function reproj() {
      if (!sc || !svg || !cam) return;
      useV(); if (!oS) oS = {};
      var b0 = bb; bb = [1e9, 1e9, -1e9, -1e9];
      var g = scene === 'flat' ? flat(S, ui, fv, lang) : house(C, S, ui);
      bb = b0;
      if (g.parts.length !== sc.parts.length) return;
      if (!oS.pt) { // візерунки матеріалів у <defs>: грань і масштаб — з типового patternTransform (skewY — pats(), matrix — ip()/mx()); далі — ті самі skw()/mx() в огляді
        oS.pt = []; var OV0 = OV; OV = null;
        [].forEach.call(svg.querySelectorAll('defs > pattern'), function (e) {
          var t = e.getAttribute('patternTransform'), q = t && /^matrix\(([^)]+)\)$/.exec(t), a = q && q[1].split(' ').map(Number);
          if (t === skw('l')) oS.pt.push([e, t, 'l']); else if (t === skw('r')) oS.pt.push([e, t, 'r']);
          else if (a && a.length === 6) { var f = a[2] ? 't' : a[0] > 0 ? 'l' : 'r', sc0 = Math.abs(a[0]) / CX; if (mx(f, sc0) === t) oS.pt.push([e, t, f, sc0]); }
        });
        OV = OV0;
      }
      oS.pt.forEach(function (q) { var v = q.length > 3 ? mx(q[2], q[3]) : skw(q[2]); if (q[1] !== v) { q[0].setAttribute('patternTransform', v); q[1] = v; } });
      if (!oS.st) oS.st = slots(skelEls(cam, []));
      if (!morph(oS.st, skel(g.parts))) oS.st = null;
      // видимі шари — зараз; майбутні (k = 0) — коли зʼявляться; ще не залиті (z) — fillLazy/lazyNow візьмуть нову розмітку з Ly.p
      for (var j = 0; j < layers.length; j++) { var Ly = layers[j]; Ly.p = g.parts[Ly.i]; if (Ly.z) continue; if (Ly.k > 0) orbFix(Ly); else Ly.o = 1; }
    }
    // масштаб і зсув — viewBox у межах типового кадру (VB); 1× — рівно типовий рядок viewBox
    function vbSet() {
      if (!svg || !VB) return;
      if (vw.z <= 1.001) { vw.z = 1; vw.vx = VB[0] + VB[2] / 2; vw.vy = VB[1] + VB[3] / 2; if (svg.getAttribute('viewBox') !== vbS) svg.setAttribute('viewBox', vbS); }
      else {
        var w = VB[2] / vw.z, h = VB[3] / vw.z;
        vw.vx = Math.max(VB[0] + w / 2, Math.min(VB[0] + VB[2] - w / 2, vw.vx)); vw.vy = Math.max(VB[1] + h / 2, Math.min(VB[1] + VB[3] - h / 2, vw.vy));
        svg.setAttribute('viewBox', [vw.vx - w / 2, vw.vy - h / 2, w, h].map(function (v) { return v.toFixed(1); }).join(' '));
      }
      var ov = vw.M || vw.z > 1 ? 'hidden' : ''; if (svg.style.overflow !== ov) svg.style.overflow = ov; // повернута / наближена модель — у межах кадру (повна сцена: svg з overflow:visible); запис лише при зміні — інакше перерахунок стилів усієї сцени
    }
    // точка екрана → координати viewBox (preserveAspectRatio meet) і навпаки: точку q моделі — під точку екрана (щипок, колесо)
    function vbK() { var r = svg.getBoundingClientRect(), w = VB[2] / vw.z, h = VB[3] / vw.z, k = Math.min(r.width / w, r.height / h); return { r: r, w: w, h: h, k: k, l: r.left + (r.width - w * k) / 2, t: r.top + (r.height - h * k) / 2 }; }
    function toVB(x, y) { var q = vbK(); return [vw.vx - q.w / 2 + (x - q.l) / q.k, vw.vy - q.h / 2 + (y - q.t) / q.k]; }
    function pin2(p, x, y) { var q = vbK(); vw.vx = p[0] - (x - q.l) / q.k + q.w / 2; vw.vy = p[1] - (y - q.t) / q.k + q.h / 2; }
    function zoomAt(z2, x, y) {
      var p = x == null ? null : toVB(x, y);
      vw.z = Math.max(1, Math.min(ZMAX, z2));
      if (p) pin2(p, x, y);
      oAsk(2);
    }
    function oApply(k) {
      if (!svg) return;
      if (k & 1) { var was = !!vw.M; vw.M = orbM(); if (vw.M || was) reproj(); }
      vbSet(); oUpd();
    }
    function oFrame() { oRaf = 0; var k = oDirty; oDirty = 0; if (k) oApply(k); }
    function oAsk(k) { oDirty |= k; if (!oRaf) oRaf = W.requestAnimationFrame(oFrame); }
    // плавний перехід (кнопки, скидання); reduced-motion — одразу
    function tween(to, ms) {
      if (oTw) W.cancelAnimationFrame(oTw); oTw = 0;
      var fr = { t: vw.t, p: vw.p, z: vw.z, vx: vw.vx, vy: vw.vy }, t0 = Date.now(), keys = ['t', 'p', 'z', 'vx', 'vy'];
      var rot = Math.abs(to.t - vw.t) > 1e-4 || Math.abs(to.p - vw.p) > 1e-4;
      function fin() { keys.forEach(function (q) { vw[q] = to[q]; }); oTw = 0; oApply(rot ? 3 : 2); }
      if (RMq() || !ms) return fin();
      (function stp() {
        oTw = W.requestAnimationFrame(function () {
          var e = Math.min(1, (Date.now() - t0) / ms); if (e >= 1) return fin();
          e = 1 - Math.pow(1 - e, 3); keys.forEach(function (q) { vw[q] = fr[q] + (to[q] - fr[q]) * e; });
          oApply(rot ? 3 : 2); stp();
        });
      })();
    }
    function oReset() { oStart(); tween({ t: 0, p: P0, z: 1, vx: VB ? VB[0] + VB[2] / 2 : 0, vy: VB ? VB[1] + VB[3] / 2 : 0 }, 420); }
    function zoomBtn(f) { oStart(); var z2 = Math.max(1, Math.min(ZMAX, vw.z * f)); tween({ t: vw.t, p: vw.p, z: z2, vx: vw.vx, vy: vw.vy }, 220); }
    // перша дія огляду: підказка зникає, нахил кадру за курсором (мікровзаємодія) вимикається, аналітика — один раз
    function oStart() {
      if (oUsed) return; oUsed = 1;
      if (svg) svg.style.transform = '';
      if (gest && gest.done) gest.done();
      cl('build_anim_orbit');
    }
    // кнопки в куті кадру (absolute — висота кадру та сама; RTL — дзеркально, CSS)
    var OL = { uk: ['Наблизити модель', 'Віддалити модель', 'Скинути вигляд', 'Огляд моделі'], ru: ['Приблизить модель', 'Отдалить модель', 'Сбросить вид', 'Просмотр модели'],
      en: ['Zoom in', 'Zoom out', 'Reset view', 'Model view'], es: ['Acercar el modelo', 'Alejar el modelo', 'Restablecer la vista', 'Vista del modelo'],
      zh: ['放大模型', '缩小模型', '重置视图', '模型视图'], pl: ['Przybliż model', 'Oddal model', 'Przywróć widok', 'Widok modelu'],
      de: ['Modell vergrößern', 'Modell verkleinern', 'Ansicht zurücksetzen', 'Modellansicht'], fr: ['Zoomer sur la maquette', 'Dézoomer la maquette', 'Réinitialiser la vue', 'Vue de la maquette'],
      pt: ['Aproximar o modelo', 'Afastar o modelo', 'Repor a vista', 'Vista do modelo'], ar: ['تكبير النموذج', 'تصغير النموذج', 'إعادة ضبط العرض', 'عرض النموذج'] }[lang];
    var ob = el('div', 'bz-ob'); ob.setAttribute('role', 'group'); ob.setAttribute('aria-label', OL[3]);
    function oBtn(c, i, f) { var b = el('button', c, '<i aria-hidden="true"></i>'); b.type = 'button'; b.setAttribute('aria-label', OL[i]); b.title = OL[i]; b.addEventListener('click', f); ob.appendChild(b); return b; }
    var bIn = oBtn('bz-zi', 0, function () { zoomBtn(1.6); }), bOut = oBtn('bz-zo', 1, function () { zoomBtn(1 / 1.6); }), bRs = oBtn('bz-zr', 2, function () { oReset(); });
    function dis(b, v) { if (b.disabled !== v) b.disabled = v; }
    function oUpd() {
      var a = d.activeElement, z1 = vw.z <= 1.001;
      dis(bOut, z1); dis(bIn, vw.z >= ZMAX - 0.01); dis(bRs, z1 && !vw.M && !oTw);
      if (a && a.disabled && ob.contains(a)) try { fig.focus({ preventScroll: true }); } catch (e) { } // кнопка щойно вимкнулась — фокус на кадр (клавіші огляду працюють далі)
    }
    oUpd();
    fig.appendChild(ob);
    var gc = el('span', 'bz-gc'); gc.setAttribute('aria-hidden', 'true'); fig.appendChild(gc);
    sec.__bzOrb = function () { return { t: vw.t, p: vw.p, p0: P0, z: vw.z, rot: !!vw.M }; }; // стан огляду — для тестів (tools/tests/interact.mjs «модель: …»)
    if (!CMP) { fig.tabIndex = 0; fig.setAttribute('role', 'group'); fig.setAttribute('aria-label', ui.nav || ''); } // повна сцена: кадр у фокусі — клавіші етапів і огляду
    // після кожної збірки (інша технологія, конфігурація): огляд — у новій сцені, габарити — нові
    function orbRe() {
      oS = null; oWb = wb.slice();
      if (!svg) return;
      if (oUsed) svg.style.transform = '';
      var was = !!vw.M; vw.M = orbM(); if (vw.M || was) reproj();
      vbSet(); oUpd();
    }
    // жести в кадрі: лише над самою моделлю (не над кнопками й панелями поверх кадру)
    var OSKIP = '.bz-ob,.bz-mats,.bz-pie,.bz-lg,.bz-cfg,.bz-cap,button,a,input,select,textarea,label,summary';
    function inZ(t) { return !!(t && svg && (t === svg || svg.contains(t)) && !(t.closest && t.closest(OSKIP))); }
    function midZone(x) { var r = svg.getBoundingClientRect(), ew = Math.max(44, r.width * 0.25); return x - r.left > ew && x - r.left < r.width - ew; } // чверті кадру — етапи (casGest)
    var oP = null, tch = null, lastTap = null;
    fig.addEventListener('pointerdown', function (e) {
      if (!sc || tch || oP || !inZ(e.target) || (e.button && e.button !== 1)) return;
      oP = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, m: e.button === 1 || e.shiftKey ? 'p' : 'r', on: false, tp: e.pointerType };
      if (e.button === 1) e.preventDefault(); // середня кнопка — без автопрокрутки браузера
    });
    fig.addEventListener('pointermove', function (e) {
      if (!oP || e.pointerId !== oP.id) return;
      var ax = Math.abs(e.clientX - oP.x0), ay = Math.abs(e.clientY - oP.y0);
      if (!oP.on) {
        if (ax + ay <= 10) return; // ≤ 10 px — ще тап (casGest: тап у чверті — етап)
        if (oP.tp === 'touch' && ay > ax) { oP = null; return; } // вертикально пальцем — прокрутка сторінки (touch-action: pan-y), людина не «застрягає» в кадрі
        oP.on = true; oP.r = svg.getBoundingClientRect(); oStart();
        if (oP.tp === 'mouse') gc.style.display = 'block'; // курсор «стиснута рука» — окремий шар поверх кадру: курсор самого SVG успадковують ~2000 вузлів сцени (перерахунок стилів)
        try { fig.setPointerCapture(e.pointerId); } catch (er) { }
      }
      var dx = e.clientX - oP.x, dy = e.clientY - oP.y, r = oP.r; oP.x = e.clientX; oP.y = e.clientY;
      if (oP.m === 'p') { if (vw.z > 1) { var q = vbK(); vw.vx -= dx / q.k; vw.vy -= dy / q.k; oAsk(2); } return; }
      vw.t = clampT(vw.t + dx / Math.max(200, r.width) * 1.6); // через увесь кадр ≈ 90°
      if (oP.tp !== 'touch') vw.p = clampP(vw.p + dy / Math.max(160, r.height) * 1.2); // миша: вниз — погляд вище (як «взяти» модель)
      oAsk(1);
    });
    function oEnd(e) {
      if (!oP || (e && e.pointerId !== oP.id)) return;
      var was = oP.on, tp = oP.tp; oP = null; if (gc.style.display) gc.style.display = '';
      if (was || !e || e.type !== 'pointerup' || tp !== 'touch' || !midZone(e.clientX) || !inZ(e.target)) return;
      // подвійний тап у середині кадру — наблизити в точку / повернути 1×
      var t = Date.now();
      if (lastTap && t - lastTap.t < 320 && Math.abs(e.clientX - lastTap.x) + Math.abs(e.clientY - lastTap.y) < 40) { lastTap = null; dbl(e.clientX, e.clientY); }
      else lastTap = { t: t, x: e.clientX, y: e.clientY };
    }
    fig.addEventListener('pointerup', oEnd); fig.addEventListener('pointercancel', oEnd); fig.addEventListener('lostpointercapture', function (e) { if (oP && oP.on && e.target === fig) oEnd(e); }); // палець: неявне захоплення SVG переходить на кадр — це не кінець жесту
    function dbl(x, y) { oStart(); if (vw.z > 1.05) tween({ t: vw.t, p: vw.p, z: 1, vx: vw.vx, vy: vw.vy }, 260); else { var p = toVB(x, y), z0 = vw.z; vw.z = 2.2; pin2(p, x, y); var to = { t: vw.t, p: vw.p, z: 2.2, vx: vw.vx, vy: vw.vy }; vw.z = z0; vbSet(); tween(to, 260); } }
    fig.addEventListener('dblclick', function (e) { if (e.pointerType === 'touch' || !inZ(e.target) || !midZone(e.clientX)) return; e.preventDefault(); dbl(e.clientX, e.clientY); });
    // Ctrl/⌘ + колесо (і щипок трекпада — це теж ctrl+wheel) над моделлю — масштаб у точку курсора; звичайне колесо — як було (casGest: етапи / сторінка)
    fig.addEventListener('wheel', function (e) {
      if (!(e.ctrlKey || e.metaKey) || !inZ(e.target)) return;
      e.preventDefault(); oStart();
      var dy = e.deltaMode ? e.deltaY * 33 : e.deltaY; dy = Math.max(-40, Math.min(40, dy));
      zoomAt(vw.z * Math.exp(-dy * 0.006), e.clientX, e.clientY);
    }, { passive: false });
    // два пальці (Touch Events: pointer-події з touch-action: pan-y для щипка ненадійні): щипок — масштаб навколо середини й зсув за нею;
    // паралельний рух без щипка на 1× — нахил (вертикаль) і поворот (горизонталь). Масштаб сторінки поза кадром — як завжди (viewport не чіпаємо)
    function tPts(e) { var a = e.touches[0], b = e.touches[1]; return { d: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)), x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }; }
    fig.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 2 || !sc || !inZ(e.target)) return;
      if (oP) { oP = null; gc.style.display = ''; }
      var q = tPts(e); tch = { d: q.d, x: q.x, y: q.y, z: vw.z, t: vw.t, p: vw.p, q: toVB(q.x, q.y), m: '' };
    }, { passive: true });
    fig.addEventListener('touchmove', function (e) {
      if (!tch) return;
      if (e.touches.length !== 2) { tch = null; return; }
      if (e.cancelable) e.preventDefault();
      var q = tPts(e), r = svg.getBoundingClientRect();
      if (!tch.m) {
        var dd = Math.abs(q.d - tch.d), dm = Math.hypot(q.x - tch.x, q.y - tch.y); if (dd < 10 && dm < 10) return;
        tch.m = dd >= dm * 0.6 || tch.z > 1.05 ? 'z' : 'o'; oStart();
      }
      if (tch.m === 'z') { vw.z = Math.max(1, Math.min(ZMAX, tch.z * q.d / tch.d)); pin2(tch.q, q.x, q.y); oAsk(2); return; }
      vw.t = clampT(tch.t + (q.x - tch.x) / Math.max(200, r.width) * 1.6); vw.p = clampP(tch.p + (q.y - tch.y) / Math.max(160, r.height) * 1.2); oAsk(1);
    }, { passive: false });
    fig.addEventListener('touchend', function (e) { if (tch && e.touches.length < 2) tch = null; }, { passive: true });
    fig.addEventListener('touchcancel', function () { tch = null; }, { passive: true });
    fig.addEventListener('gesturestart', function (e) { if (inZ(e.target)) e.preventDefault(); }); // Safari iOS: щипок у кадрі — модель, не сторінка
    fig.addEventListener('selectstart', function (e) { if (oP || (e.target && e.target.nodeType === 1 && inZ(e.target))) e.preventDefault(); }); // перетягування не виділяє текст сторінки
    // клавіші з фокусом на кадрі (або на кнопках огляду): Shift + ←/→ — поворот, Shift + ↑/↓ — нахил, + / − — масштаб, 0 — типовий вигляд; ←/→ без Shift — етапи (casGest)
    run.addEventListener('keydown', function (e) {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || !fig.contains(e.target) || (e.target.closest && e.target.closest('input,select,textarea,.bz-pie,.bz-cfg,.bz-mats,.bz-lg'))) return;
      var k = e.key, a = 0;
      if (e.shiftKey && (k === 'ArrowLeft' || k === 'ArrowRight')) { vw.t = clampT(vw.t + (k === 'ArrowRight' ? 0.13 : -0.13)); a = 1; }
      else if (e.shiftKey && (k === 'ArrowUp' || k === 'ArrowDown')) { vw.p = clampP(vw.p + (k === 'ArrowDown' ? 0.09 : -0.09)); a = 1; }
      else if (k === '+' || k === '=') { e.preventDefault(); return zoomBtn(1.4); }
      else if (k === '-' || k === '_' || k === '−') { e.preventDefault(); return zoomBtn(1 / 1.4); }
      else if (k === '0') { e.preventDefault(); return oReset(); }
      if (a) { e.preventDefault(); oStart(); oAsk(1); }
    });
    // низ панелі компактної сцени — як у решти вкладок (casSide: .la-foot): ціна «від» + одне посилання-заклик (аудит 11.11.2026: у «Квартири» не було ні ціни, ні заклику в панелі,
    // а під сценою стояв окремий блок .bz-cta — тепер він схований на головних, контекст сцени у форму переносить той самий .lq-go)
    // кадр компактної сцени фокусується кліком/Tab — ←/→ крокують, як у решти вкладок (у тих фокус бере сам SVG; аудит 11.11.2026)
    if (CMP) { fig.tabIndex = 0; fig.setAttribute('role', 'group'); fig.setAttribute('aria-label', ui.nav || ''); }
    if (CMP) {
      var foot = el('div', 'bz-foot'), est = el('p', 'bz-est'), cfgl = el('a', 'bz-cfgl');
      est.textContent = scene === 'house' ? (ui.cfg && ui.cfg.price) || '' : EST_F[lang] || '';
      if (CZ && scene === 'house' && ui.cfg && CFGL[lang]) { // кнопка відкриває панель; заклик «Порахувати…» — поруч
        var czb = el('button', 'bz-cfgl bz-cz-b'); czb.type = 'button'; czb.setAttribute('aria-expanded', 'false'); czb.setAttribute('aria-controls', cfg.id);
        czb.textContent = CFGL[lang][1].replace(/\s*[→←]$/, ''); czb.addEventListener('click', function () { setCfgOpen(!cfgOpen); if (cfgOpen) { fig.style.scrollMarginTop = '80px'; fig.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } }); // телефон: кадр з панеллю — у вікно
      }
      if (!czb && scene === 'house' && CFGL[lang]) { cfgl.href = CFGL[lang][0] + '#build-anim'; cfgl.textContent = CFGL[lang][1]; }
      else {
        cfgl.href = d.getElementById('zayavka') ? '#zayavka' : '#' + cta.id; cfgl.textContent = ((data.cta && data.cta[scene]) || (ch3 ? ch3.textContent : '')) + (rtl() ? ' ←' : ' →');
        cfgl.addEventListener('click', function (e) { // контекст сцени (послуга, «Порахувати мою квартиру») — через кнопку .lq-go схованого блоку
          var s = cta.querySelector('.lq-slot'); if (s && !s.querySelector('.lq-go') && W.casLqSlots) try { W.casLqSlots(cta); } catch (er) { }
          var g = s && s.querySelector('.lq-go'); if (g) { e.preventDefault(); g.click(); }
          cl('build_anim_cta');
        });
      }
      if (est.textContent) foot.appendChild(est);
      if (czb) foot.appendChild(czb);
      foot.appendChild(cfgl); side.insertBefore(foot, goA);
    }
    // мікровзаємодії (лише миша, без prefers-reduced-motion): легкий нахил сцени за курсором і «магнітна» кнопка CTA
    if (W.matchMedia && W.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      fig.addEventListener('pointermove', function (e) {
        if (rm || oUsed || oP || e.target.closest('.bz-mats,.bz-pie,.bz-lg,.bz-cfg,.bz-ob')) return; // огляд моделі — без нахилу кадру за курсором
        var r = fig.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
        svg.style.transform = 'perspective(1600px) rotateX(' + (-y * 5).toFixed(2) + 'deg) rotateY(' + (x * 7).toFixed(2) + 'deg)';
      });
      fig.addEventListener('pointerleave', function () { svg.style.transform = ''; });
      goA.addEventListener('pointermove', function (e) {
        if (rm) return;
        var r = goA.getBoundingClientRect();
        goA.style.translate = ((e.clientX - r.left - r.width / 2) * 0.18).toFixed(1) + 'px ' + ((e.clientY - r.top - r.height / 2) * 0.3).toFixed(1) + 'px';
      });
      goA.addEventListener('pointerleave', function () { goA.style.translate = ''; });
    }
    // збірка трьома задачами (телефон CPU×4: жодної > 150 мс): панель етапів уже в DOM → кадр → сцена (лише шари поточного етапу) → кадр → заміри й прогрес;
    // блок у цей час поза кадром (start() чекає виходу з кадру) або щойно перемкнений на місці — проміжний кадр без сцени непомітний
    var nx = function (f) { if (W.requestAnimationFrame) W.requestAnimationFrame(function () { setTimeout(f, 0); }); else setTimeout(f, 16); };
    // Вміст під блоком тримаємо на місці окремо в кожній із трьох задач: вимір «до» і компенсація — в одній задачі. Раніше «до» знімали на початку,
    // а компенсували в кінці третьої задачі — різниця включала прокрутку людини за цей час, і scrollBy повертав сторінку назад (стрибок на тисячі px
    // після швидкої прокрутки повз сцену й назад; аудит 20.11.2026).
    var isUp = function () { return !!nxt && sec.getBoundingClientRect().bottom <= 0; };
    var comp = function (t0) { var dy = nxt.getBoundingClientRect().top - t0; if (Math.abs(dy) > 1) { var hs = d.documentElement.style; hs.scrollBehavior = 'auto'; W.scrollBy(0, dy); hs.scrollBehavior = ''; } }; // без smooth з CSS
    if (above && nxt) comp(nxt0);
    // людина щойно торкнулась екрана (тап по плитці, кнопці) — крок збірки чекає ~0.3 с: обробник дії та її перші кадри не діляться потоком зі збіркою
    var calm = function (f, k) {
      if (busyIn() && (k || 0) < 6) return setTimeout(function () { calm(f, (k || 0) + 1); }, 120);
      f();
    };
    var nxc = function (f) { nx(function () { calm(f); }); };
    nxc(function () {
      try { pregen(); } catch (e) { pre = null; }
      nxc(function () {
        var up = isUp(), t0 = up ? nxt.getBoundingClientRect().top : 0;
        build();
        if (up) comp(t0);
        nxc(function () {
          var up2 = isUp(), t2 = up2 ? nxt.getBoundingClientRect().top : 0;
          mkDrive();
          placePie();
          placeCfg();
          render(0.6);
          mode();
          run.classList.remove('bz-wip');
          if (holdOn) sec.style.minHeight = hold0;
          if (up2) comp(t2);
        });
      });
    });
  }

  /* ---------- ліниве завантаження: CSS + JSON → сцена, за ~3 екрани до блоку ---------- */
  var cssP = null, dataP = null;
  function css() {
    if (!cssP) cssP = new Promise(function (res) {
      var s0 = d.querySelector('section.bz[data-css]'), href = (s0 && s0.getAttribute('data-css')) || '/assets/build-anim.v1.css';
      var l0 = d.querySelector('link[href="' + href + '"]');
      if (l0) { if (l0.sheet) return res(); l0.addEventListener('load', res); l0.addEventListener('error', res); return; }
      var l = d.createElement('link'); l.rel = 'stylesheet'; l.href = href;
      l.onload = l.onerror = function () { res(); };
      d.head.appendChild(l);
    }).then(function () { // і спільний scene-ui.v1.css (перемикач сцен, керування la-*): без нього компактна сцена головної збирається й потім змінює висоту
      var u = d.querySelector('link[href^="/assets/scene-ui."]');
      return u && !u.sheet ? new Promise(function (res) { var f = 0, k = function () { if (!f) { f = 1; res(); } }; u.addEventListener('load', k); u.addEventListener('error', k); setTimeout(k, 8000); }) : 0;
    });
    return cssP;
  }
  function data(sc) { // дані сцени (house / flat) — кожна сторінка тягне лише свою; головна дотягує другу при перемиканні
    dataP = dataP || {};
    if (!dataP[sc]) dataP[sc] = fetch('/assets/build-anim.v1.' + lang + '.' + sc + '.json?v=' + VER[lang + '.' + sc], { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw r; return r.json(); });
    return dataP[sc];
  }
  W.__casBAd = data;
  // Збираємо одразу, щойно є CSS і дані, — і коли людина вже всередині блоку (верх вище екрана, блок тягнеться до низу екрана чи далі): висоту до
  // збірки тримає резерв (site-chrome.v1.css «Резерв висоти сцен»), а що резерв компактної сцени на телефоні наближений (± до 40 px залежно від мови) —
  // зміна висоти лишається нижче екрана. Раніше сцена завжди чекала, доки блок вийде з кадру: на телефоні блок головної вищий за екран — при повільній
  // мережі людина бачила лише список етапів, а сцена не зʼявлялась, доки не прогорнеш повз (так само падав sceneReady у perf.mjs --inp; 20.11.2026).
  // Чекаємо лише коли збірка зсунула б те, що людина бачить: видно низ блоку й вміст під ним (верх вище екрана) — до першої прокрутки, після якої це вже
  // не так; без резерву (prefers-reduced-motion: список етапів природної висоти) — доки блок не вийде з кадру.
  function inView(sec) { var r = sec.getBoundingClientRect(); return r.top < 0 && r.bottom > 0; }
  function tail(sec) { var r = sec.getBoundingClientRect(); return r.top < 0 && r.bottom > 0 && r.bottom < (W.innerHeight || 0); }
  function start(sec) {
    Promise.all([css(), data(sec.getAttribute('data-bz') === 'flat' ? 'flat' : 'house')]).then(function (r) {
      var dt = r[1], rmq = !!(MQ && MQ.matches);
      if (sec.hasAttribute('data-sw') || !(rmq ? inView(sec) && 'IntersectionObserver' in W : tail(sec))) return enhance(sec, dt); // data-sw — перемикач сцен на місці
      if (!rmq) { // видно низ блоку: чекаємо прокрутки, після якої блок або поза кадром, або закриває низ екрана
        var tk = 0, chk = function () { tk = 0; if (tail(sec)) return; W.removeEventListener('scroll', on); W.removeEventListener('resize', on); enhance(sec, dt); },
          on = function () { if (!tk) tk = W.requestAnimationFrame(chk); };
        W.addEventListener('scroll', on, { passive: true }); W.addEventListener('resize', on, { passive: true });
        return;
      }
      var o = new IntersectionObserver(function (es) { if (!es[es.length - 1].isIntersecting) { o.disconnect(); enhance(sec, dt); } });
      o.observe(sec);
    }).catch(function () { sec.classList.add('bz-no'); }); // без даних — лишається звичайний список етапів (bz-no знімає резерв висоти з site-chrome.v1.css)
  }
  W.__casBA = function (s) { if (!s.__bzs && secs.indexOf(s) < 0) { s.__bzs = 1; start(s); } };
  // нуль роботи на завантаженні (TBT/LCP): спостерігач вмикається лише після першої прокрутки сторінки
  function arm() {
    W.removeEventListener('scroll', arm);
    if (!('IntersectionObserver' in W)) return secs.forEach(start);
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { io.unobserve(e.target); start(e.target); } });
    }, { rootMargin: '300% 0px 300% 0px' });
    secs.forEach(function (s) { io.observe(s); });
  }
  if ((W.pageYOffset || 0) > 0 || W.__casBAs) arm(); else W.addEventListener('scroll', arm, { passive: true });
})();
