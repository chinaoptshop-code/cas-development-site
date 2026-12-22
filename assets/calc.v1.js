/* Калькулятор вартості (10 мов) — логіка; розмітку й конфіг (підписи, позиції, ключі ставок) генерує tools/site/calc.py, конфіг — <script type="application/json" id="cCfg">.
   Кілька позицій одразу (Михайло 20.11.2026): плитки #cIt (aria-pressed, можна кілька) → уточнення вибраних #cV → площа (м²) і сотки для ландшафту → сума й рядки.
   «Коробка + ремонт» разом і комерція (ресторан / кафе, готель, магазин / салон — без ставки, «за кошторисом») — Михайло 23.11.2026; несумісне — C.xk (casCalcOff).
   «Інша комерція» (comm) і плитка «Комплектація з Китаю» (china) — Михайло 29.11.2026: без ставки, «за кошторисом»; назви рядків — CAS_CI[мова].rl (casCalcRl),
   площа < C.cm (300 м²) — примітка під рядком Китаю CAS_CI cn (місце зарезервоване завжди: висота не стрибає); сталий підпис плитки — small[data-fix].
   Тип будинку (Михайло 21.11.2026): ряд #cHt [data-t] під «Коробка / Під ключ» (кнопки — з C.ht = [[ключ, назва], …] і C.hn, C.hi — позиція будівництва); ставки типів — CAS_HT
   у rates-блоці (null — «за кошторисом»); без типу («ще не визначились») — базові ставки, суми як раніше. Посилання: ?k=house&t=<ключ типу>.
   Рівень ремонту (ПРОТОТИП 30.11.2026, гілка feat/reno-tiers — на сайт після «так» власника): ряд #cLv [data-v] під «Ремонт → Квартира / будинок» —
   Базовий / Комфорт / Преміум (C.lv = [[ключ, назва], …] з CAS_CI lv, лише мови з рівнями), один вибір, типово — перший; ставки — CAS_LV у rates-блоці, лише Україна
   (Європа, офіс і комерція — ряд невидимий, місце те саме; ставка ремонту в Європі — $850). Посилання: ?k=remont&lv=comfort.
   Ставки й математика рядка — rates-блок нижче (ЗГЕНЕРОВАНО tools/site/rates.py, той самий у квізі й сценах). Тести — node tools/tests/calc.mjs, interact.mjs.
   Запуск після DOMContentLoaded: casUsd з site-chrome.v1.js (defer) уже є. */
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
/*calc-i18n*/ /* ЗГЕНЕРОВАНО tools/site/calc.py (INC, PACKAGES у landing.py) — «що входить у ціну» під назвою рядка й схеми оплати, 10 мов; руками не правити */
var CAS_CI = {"uk":{"reno":"роботи + чорнові матеріали; чистові матеріали, меблі й техніка — окремо, за кошторисом","office":"роботи + чорнові матеріали; чистові матеріали, меблі й техніка — окремо, за кошторисом","furn":"меблі й комплектація; побутова техніка входить","box":"фундамент, несучі стіни й перегородки, перекриття, покрівля, закладні під мережі","key":"коробка й тепловий контур, внутрішні інженерні мережі, чорнове й чистове оздоблення; меблі й техніка — окремо","arch":"ескізний + робочий АР і КР; ОВ, ВК, ЕО, генплан — за завданням","plan":"обмірний план приміщення, 2–3 варіанти планування, план розстановки меблів, експлікація приміщень","dz":"+ 3D-візуалізації всіх приміщень, робочі креслення для ремонту, специфікації матеріалів і меблів, підбір меблів","full":"+ розгортки стін, креслення меблів, підбір світла й декору, авторський нагляд під час ремонту","pay":"Оплата частинами: 50/50, 50/30/20, 50/40/10 або свій графік; старт — від 10% авансу.","rl":{"china":"Комплектація напряму з фабрик Китаю","comm":"Ремонт іншого комерційного обʼєкта"},"cn":"Комплектацію напряму з фабрик Китаю робимо для обʼєктів від 300–500 м². Для меншої площі — меблювання й комплектація від {m}.","lv":{"n":"Рівень","k":[["base","Базовий"],["comfort","Комфорт"],["premium","Преміум"]],"i":{"base":"стіни під фарбування, типові стелі, стандартна розкладка плитки й підлоги","comfort":"+ приховані двері й плінтус, тіньові шви, стелі з підсвіткою, тепла підлога, більше сценаріїв світла","premium":"+ великоформатний керамограніт і камінь, декоративні покриття й панелі, приховане кондиціонування й вентиляція, розумний дім"}}},"ru":{"reno":"работы + черновые материалы; чистовые материалы, мебель и техника — отдельно, по смете","office":"работы + черновые материалы; чистовые материалы, мебель и техника — отдельно, по смете","furn":"мебель и комплектация; бытовая техника входит","box":"фундамент, несущие стены и перегородки, перекрытия, кровля, закладные под сети","key":"коробка и тепловой контур, внутренние инженерные сети, черновая и чистовая отделка; мебель и техника — отдельно","arch":"эскизный + рабочий АР и КР; ОВ, ВК, ЭО, генплан — по заданию","plan":"обмерный план помещения, 2–3 варианта планировки, план расстановки мебели, экспликация помещений","dz":"+ 3D-визуализации всех помещений, рабочие чертежи для ремонта, спецификации материалов и мебели, подбор мебели","full":"+ развёртки стен, чертежи мебели, подбор света и декора, авторский надзор во время ремонта","pay":"Оплата частями: 50/50, 50/30/20, 50/40/10 или свой график; старт — от 10% аванса.","rl":{"china":"Комплектация напрямую с фабрик Китая","comm":"Ремонт другого коммерческого объекта"},"cn":"Комплектацию напрямую с фабрик Китая делаем для объектов от 300–500 м². Для меньшей площади — меблировка и комплектация от {m}."},"en":{"reno":"works + rough materials; finishing materials, furniture and appliances priced separately","office":"works + rough materials; finishing materials, furniture and appliances priced separately","furn":"furniture and procurement; household appliances included","box":"foundation, load-bearing walls and partitions, floor slabs, roof, sleeves for utilities","key":"shell and thermal envelope, internal utilities, rough and fine finishing; furniture and appliances separately","arch":"concept + working drawings (architecture, structure); engineering sections and site plan as specified","plan":"measured survey plan, 2–3 layout options, furniture arrangement plan, room schedule","dz":"+ 3D visualisations of every room, working drawings for the renovation, material and furniture specifications, furniture selection","full":"+ wall elevations, furniture drawings, lighting and decor selection, designer supervision during renovation","pay":"Pay in stages: 50/50, 50/30/20, 50/40/10 or your own schedule; start from a 10% advance.","rl":{"china":"Procurement direct from factories in China","comm":"Other commercial renovation"},"cn":"We procure direct from factories in China for projects from 300–500 m². For a smaller area — furnishing and procurement from {m}."},"es":{"reno":"mano de obra + materiales básicos; acabados, muebles y electrodomésticos aparte, según presupuesto","office":"mano de obra + materiales básicos; acabados, muebles y electrodomésticos aparte, según presupuesto","furn":"muebles y equipamiento; electrodomésticos incluidos","box":"cimentación, muros de carga y tabiques, forjados, cubierta, pasos para instalaciones","key":"estructura y envolvente térmica, instalaciones interiores, acabados básicos y finales; muebles y electrodomésticos aparte","arch":"básico + de ejecución (arquitectura, estructura); instalaciones y plano de parcela según encargo","plan":"plano de medición del espacio, 2–3 opciones de distribución, plano de mobiliario, cuadro de superficies","dz":"+ visualizaciones 3D de todas las estancias, planos de ejecución para la reforma, especificaciones de materiales y muebles, selección de muebles","full":"+ alzados de paredes, planos de muebles, selección de iluminación y decoración, supervisión del diseñador durante la reforma","pay":"Pago por fases: 50/50, 50/30/20, 50/40/10 o su propio calendario; inicio desde un 10% de anticipo.","rl":{"china":"Equipamiento directo de fábricas de China","comm":"Reforma de otro local comercial"},"cn":"El equipamiento directo de fábricas de China lo hacemos para proyectos desde 300–500 m². Para una superficie menor: amueblamiento y equipamiento desde {m}."},"zh":{"reno":"施工 + 基础辅材；饰面主材、家具和家电另计，以预算为准","office":"施工 + 基础辅材；饰面主材、家具和家电另计，以预算为准","furn":"家具与配套；含家用电器","box":"基础、承重墙和隔墙、楼板、屋面、管线预埋","key":"主体结构与保温外壳、室内机电管线、基础装修和精装修；家具和家电另计","arch":"方案 + 施工图（建筑、结构）；机电专业和总平面按任务书","plan":"现场测量图、2–3 种布局方案、家具布置图、房间面积表","dz":"+ 所有房间的 3D 效果图、装修施工图、材料与家具清单、家具选配","full":"+ 墙面立面图、家具图纸、灯具与软装选配、装修期间的设计师现场监督","pay":"分期付款：50/50、50/30/20、50/40/10 或自定计划；预付 10% 即可开工。","rl":{"china":"中国工厂直采配套","comm":"其他商业空间装修"},"cn":"中国工厂直采配套适用于 300–500 m² 以上的项目。面积较小时，可选家具与配套，{m} 起。"},"pl":{"reno":"prace + materiały podstawowe; materiały wykończeniowe, meble i AGD — osobno, według kosztorysu","office":"prace + materiały podstawowe; materiały wykończeniowe, meble i AGD — osobno, według kosztorysu","furn":"meble i kompletacja; AGD w cenie","box":"fundament, ściany nośne i działowe, stropy, dach, przepusty pod instalacje","key":"stan surowy i izolacja termiczna, instalacje wewnętrzne, wykończenie podstawowe i końcowe; meble i AGD — osobno","arch":"koncepcja + projekt wykonawczy (architektura, konstrukcja); branże instalacyjne i plan działki — według zadania","plan":"inwentaryzacja pomieszczenia, 2–3 warianty układu, plan rozmieszczenia mebli, zestawienie pomieszczeń","dz":"+ wizualizacje 3D wszystkich pomieszczeń, rysunki wykonawcze do remontu, specyfikacje materiałów i mebli, dobór mebli","full":"+ rozwinięcia ścian, rysunki mebli, dobór oświetlenia i dekoracji, nadzór autorski w trakcie remontu","pay":"Płatność w ratach: 50/50, 50/30/20, 50/40/10 lub własny harmonogram; start od 10% zaliczki.","rl":{"china":"Kompletacja bezpośrednio z fabryk w Chinach","comm":"Remont innego lokalu komercyjnego"},"cn":"Kompletację bezpośrednio z fabryk w Chinach realizujemy dla obiektów od 300–500 m². Dla mniejszej powierzchni — umeblowanie i kompletacja od {m}."},"de":{"reno":"Arbeiten + Grundmaterialien; Endoberflächen, Möbel und Geräte separat, nach Kostenvoranschlag","office":"Arbeiten + Grundmaterialien; Endoberflächen, Möbel und Geräte separat, nach Kostenvoranschlag","furn":"Möbel und Ausstattung; Haushaltsgeräte inklusive","box":"Fundament, tragende Wände und Trennwände, Decken, Dach, Leerrohre für die Haustechnik","key":"Rohbau und Wärmedämmhülle, Haustechnik innen, Grund- und Endausbau; Möbel und Geräte separat","arch":"Entwurfs- + Ausführungsplanung (Architektur, Tragwerk); Haustechnik und Lageplan nach Aufgabenstellung","plan":"Aufmaßplan der Räume, 2–3 Grundrissvarianten, Möblierungsplan, Raumliste","dz":"+ 3D-Visualisierungen aller Räume, Ausführungszeichnungen für die Renovierung, Material- und Möbelspezifikationen, Möbelauswahl","full":"+ Wandabwicklungen, Möbelzeichnungen, Auswahl von Licht und Dekor, Künstlerische Oberleitung während der Renovierung","pay":"Zahlung in Raten: 50/50, 50/30/20, 50/40/10 oder eigener Plan; Start ab 10 % Anzahlung.","rl":{"china":"Ausstattung direkt ab Fabriken in China","comm":"Renovierung sonstiger Gewerbefläche"},"cn":"Ausstattung direkt ab Fabriken in China übernehmen wir für Objekte ab 300–500 m². Für kleinere Flächen: Einrichtung und Ausstattung ab {m}."},"fr":{"reno":"travaux + matériaux de base ; finitions, mobilier et électroménager à part, sur devis","office":"travaux + matériaux de base ; finitions, mobilier et électroménager à part, sur devis","furn":"mobilier et équipement ; électroménager inclus","box":"fondations, murs porteurs et cloisons, planchers, toiture, réservations pour les réseaux","key":"gros œuvre et enveloppe thermique, réseaux intérieurs, finitions de base et finales ; mobilier et électroménager à part","arch":"esquisse + plans d’exécution (architecture, structure) ; lots techniques et plan de masse selon la mission","plan":"relevé des lieux, 2–3 variantes d’aménagement, plan d’implantation du mobilier, tableau des surfaces","dz":"+ visualisations 3D de toutes les pièces, plans d’exécution des travaux, spécifications des matériaux et du mobilier, choix du mobilier","full":"+ élévations des murs, plans de meubles, choix de l’éclairage et de la déco, suivi de l’auteur pendant la rénovation","pay":"Paiement échelonné : 50/50, 50/30/20, 50/40/10 ou votre calendrier ; démarrage dès 10 % d’acompte.","rl":{"china":"Équipement en direct des usines en Chine","comm":"Rénovation d’un autre local commercial"},"cn":"L’équipement en direct des usines en Chine est proposé pour les projets dès 300–500 m². Pour une surface plus petite : ameublement et équipement dès {m}."},"pt":{"reno":"trabalhos + materiais de obra bruta; acabamentos, móveis e eletrodomésticos à parte, segundo orçamento","office":"trabalhos + materiais de obra bruta; acabamentos, móveis e eletrodomésticos à parte, segundo orçamento","furn":"mobiliário e equipamento; eletrodomésticos incluídos","box":"fundações, paredes resistentes e divisórias, lajes, cobertura, negativos para as redes","key":"estrutura e envolvente térmica, redes interiores, acabamentos base e finais; móveis e eletrodomésticos à parte","arch":"estudo prévio + projeto de execução (arquitetura, estruturas); especialidades e planta de implantação segundo o caderno de encargos","plan":"levantamento do espaço, 2–3 opções de planta, planta de disposição do mobiliário, quadro de áreas","dz":"+ visualizações 3D de todas as divisões, desenhos de execução para a remodelação, especificações de materiais e mobiliário, seleção de móveis","full":"+ alçados das paredes, desenhos de móveis, seleção de iluminação e decoração, acompanhamento do designer durante a remodelação","pay":"Pagamento faseado: 50/50, 50/30/20, 50/40/10 ou o seu calendário; início a partir de 10% de adiantamento.","rl":{"china":"Equipamento direto de fábricas na China","comm":"Remodelação de outro espaço comercial"},"cn":"O equipamento direto de fábricas na China é feito para projetos a partir de 300–500 m². Para uma área menor — mobiliário e equipamento a partir de {m}."},"ar":{"reno":"الأعمال + المواد الأساسية؛ مواد التشطيب والأثاث والأجهزة بشكل منفصل وفق التقدير","office":"الأعمال + المواد الأساسية؛ مواد التشطيب والأثاث والأجهزة بشكل منفصل وفق التقدير","furn":"الأثاث والتجهيز؛ الأجهزة المنزلية مشمولة","box":"الأساسات والجدران الحاملة والفواصل والأسقف والسطح وتمديدات الشبكات","key":"الهيكل والعزل الحراري والشبكات الداخلية والتشطيب الأساسي والنهائي؛ الأثاث والأجهزة بشكل منفصل","arch":"مخطط أولي + مخططات تنفيذية (معماري وإنشائي)؛ الأقسام الهندسية والمخطط العام حسب المهمة","plan":"مخطط الرفع المساحي للمكان، 2–3 خيارات للتخطيط، مخطط توزيع الأثاث، جدول المساحات","dz":"+ تصورات ثلاثية الأبعاد لجميع الغرف، رسومات تنفيذية للتشطيب، مواصفات المواد والأثاث، اختيار الأثاث","full":"+ مساقط الجدران ورسومات الأثاث، اختيار الإضاءة والديكور، إشراف المصمم أثناء التشطيب","pay":"الدفع على مراحل: 50/50 أو 50/30/20 أو 50/40/10 أو جدولك الخاص؛ البدء من دفعة مقدمة 10%.","rl":{"china":"التجهيز مباشرة من مصانع الصين","comm":"تجديد منشأة تجارية أخرى"},"cn":"نوفّر التجهيز مباشرة من مصانع الصين للمشاريع من 300–500 م². للمساحات الأصغر — التأثيث والتجهيز من {m}."}};
/*/calc-i18n*/

/* Несумісні варіанти C.xk = [[позиція, інша позиція, її варіант, запасний варіант], …] (Михайло 23.11.2026): ремонт не поєднується лише з «під ключ»
   (оздоблення вже в ньому), «коробка + ремонт» — разом. У виборі sel з обома — позиція [0] (ремонт) не рахується. → {позиція: 1} */
function casCalcOff(C, sel) {
  var off = {}; (C.xk || []).forEach(function (x) { if (sel[x[0]] && sel[x[1]] === x[2]) off[x[0]] = 1; }); return off;
}
/* Чиста функція розрахунку (без DOM). C — конфіг cCfg: it = [[позиція, [ключі ставок-варіанти], типовий], …], xk — несумісні варіанти (casCalcOff).
   o = {R: 0 Україна | 1 Європа, sel: {позиція: ключ ставки вибраного варіанта}, a: площа м² (усі позиції, крім ландшафту), s: сотки (ландшафт),
        t: ключ типу будинку (C.ht) або '' — діє лише на позицію C.hi (будівництво): ставка типу замість базової, null — «за кошторисом»}.
   Кожна позиція — один рядок (варіанти взаємовиключні); коробка + ремонт — два рядки на ту саму площу, під ключ + ремонт — лише під ключ; мінімум дизайну — лише на його рядок.
   → {rows: [{id, key, u: 'm'|'s', r: ставка|null, a, v: сума|null, min: діє мінімум, t: тип будинку — лише коли вибрано}], s: сума відомих рядків,
      est: є рядки «за кошторисом», n: вибрано позицій} */
function casCalcRows(C, o) {
  var rows = [], i = o.R ? 1 : 0, sel = o.sel || {}, n = 0, s = 0, est = false, off = casCalcOff(C, sel), ht = casCalcType(C, o.t), lv = o.R ? '' : casCalcLv(C, o.lv);
  C.it.forEach(function (t) {
    var id = t[0], key = sel[id]; if (!key || off[id] || t[1].indexOf(key) < 0) return;
    n++;
    var u = id === 'land' ? 's' : 'm', a = u === 's' ? o.s : o.a; if (!(a > 0) || !isFinite(a)) return;
    var l = key === 'reno' ? lv : '', t = id === C.hi ? ht : l, r = casRate(key, o.R, t), v = casCost(key, o.R, a, t),
      row = { id: id, key: key, u: u, r: r, a: a, v: v, min: v != null && CAS_DZ.indexOf(key) >= 0 && r * a < CAS_DMIN[i] };
    if (l) row.lv = l; else if (t) row.t = t;
    rows.push(row);
    if (v == null) est = true; else s += v;
  });
  return { rows: rows, s: s, est: est, n: n };
}
/* Поле площі: кома/крапка; NaN або < 0 — помилка; округлення (м² — ціле, сотки — 0,1) і стеля. → {a, bad, cut} */
function casCalcArea(raw, sot, max) {
  var s = String(raw == null ? '' : raw).trim();
  if (!s) return { a: 0, bad: false, cut: false };
  var v = casParseNum(s);
  if (!isFinite(v) || v < 0) return { a: 0, bad: true, cut: false };
  v = sot ? Math.round(v * 10) / 10 : Math.round(v);
  return v > max ? { a: max, bad: false, cut: true } : { a: v, bad: false, cut: false };
}
/* Параметр посилання ?k=…: старі значення списку (remont, office, house, housekey, design, arch, land) або кілька через кому
   (позиції design, reno, furn, build, arch, land чи варіанти plan, dz, full, box, key, rest, hotel, shop). → {позиція: ключ ставки} у порядку параметра;
   сміття ігнорується; ?k=remont,house — коробка + ремонт, ?k=remont,housekey — лише під ключ (casCalcOff) */
function casCalcPick(C, q) {
  var OLD = { remont: 'reno', house: 'box', housekey: 'key' }, sel = {};
  String(q == null ? '' : q).split(',').forEach(function (t) {
    t = t.trim().toLowerCase(); t = OLD[t] || t; if (!t) return;
    C.it.forEach(function (it) { if (it[1].indexOf(t) >= 0) sel[it[0]] = t; else if (it[0] === t && !sel[t]) sel[t] = it[1][it[2]]; });
  });
  var off = casCalcOff(C, sel); for (var id in off) delete sel[id];
  return sel;
}
/* Тип будинку з параметра ?t=… або кнопки: ключ зі списку C.ht ([[ключ, назва], …]) або '' (не вибрано / невідомий — базові ставки) */
function casCalcType(C, q) {
  var t = String(q == null ? '' : q).trim().toLowerCase(), r = '';
  (C.ht || []).forEach(function (h) { if (h[0] === t) r = t; });
  return r;
}
/* Рівень ремонту з параметра ?lv=… або кнопки: ключ зі списку C.lv ([[ключ, назва], …]); невідомий — перший (базовий); без C.lv (мова без рівнів) — '' */
function casCalcLv(C, q) {
  var t = String(q == null ? '' : q).trim().toLowerCase(), l = C.lv || [], r = l.length ? l[0][0] : '';
  l.forEach(function (h) { if (h[0] === t) r = t; });
  return r;
}
/* Назва позиції для рядка результату й заявки: назва ставки + тип будинку чи рівень ремонту, коли вибрано — «Будівництво будинку (коробка) · СІП-панелі»,
   «Ремонт квартири / будинку · Комфорт» */
function casCalcName(C, key, t) {
  var n = ''; (C.ht || []).concat(key === 'reno' ? C.lv || [] : []).forEach(function (h) { if (h[0] === t) n = h[1]; });
  return C.rl[key] + (n ? ' · ' + n : '');
}
/* Назви рядків, яких немає в конфігу сторінки (бюджет HTML): «Комплектація з Китаю», «Інша комерція» — з CAS_CI мови (ci.rl) у C.rl */
function casCalcRl(C, ci) { var r = (ci && ci.rl) || {}; for (var k in r) if (Object.prototype.hasOwnProperty.call(r, k) && !C.rl[k]) C.rl[k] = r[k]; if (ci && ci.lv && !C.lv) C.lv = ci.lv.k; return C; }
/* Послуга заявки (data-service): «Калькулятор: основна позиція + решта · регіон»; задовге — «основна +N» (сервер бере ≤ 200 знаків) */
function casCalcSvc(C, names, rg) {
  var svc = names.join(' + '); if (svc.length > 150) svc = names[0] + ' +' + (names.length - 1);
  return C.sv + ': ' + (svc ? svc + ' · ' : '') + rg;
}

function casCalcInit() {
  var D = document.getElementById('cCfg'); if (!D) return;
  var C = JSON.parse(D.textContent), $ = function (i) { return document.getElementById(i); }, f = function (n) { return casUsd(n); },
    R = 0, S = {}, V = {}, ord = [], IT = $('cIt'), VV = $('cV'), H = '', L = ''; /* H — вибраний тип будинку ('' — «ще не визначились»), L — рівень ремонту */
  /* RTL (ar): «$2 500» одразу після арабських літер bidi показує як «2 500$» (цифри стають «арабським числом», «$» — нейтральний).
     У видимих рядках результату й примітці ціна йде в ізоляті LTR (U+2066…U+2069) — «$» ліворуч від числа, як у casUsd і на плитках; у заявку — без них. */
  var RTL = (document.documentElement.getAttribute('dir') || '') === 'rtl';
  /* «що входить у ціну» й схеми оплати (Михайло, опитування 28.11.2026): тексти мови — CAS_CI (блок calc-i18n вище, пише calc.py); рядок оплати під сумою
     будується один раз і стоїть завжди (без ремонту / будівництва — невидимий): висота блоку не змінюється від вибору */
  var CI = (typeof CAS_CI !== 'undefined' && CAS_CI[C.lg]) || {}, PAY = null; casCalcRl(C, CI);
  if (CI.pay) { PAY = document.createElement('p'); PAY.id = 'cPay'; PAY.textContent = CI.pay; $('cNote').parentNode.insertBefore(PAY, $('cNote')); }
  function iso(s) { return RTL ? String(s).replace(/\$\d[\d\u202f\u00a0,.]*\d|\$\d/g, function (m) { return '\u2066' + m + '\u2069'; }) : s; }
  C.it.forEach(function (t) { V[t[0]] = t[1][t[2]]; });
  function on(id, key) { /* вибрати позицію (key — явно обраний варіант); несумісне (C.xk) виправити → позиція, яку змінили ('' — нічого) */
    if (key) V[id] = key; S[id] = V[id]; if (ord.indexOf(id) < 0) ord.push(id);
    var ch = '';
    (C.xk || []).forEach(function (x) {
      if (!S[x[0]] || S[x[1]] !== x[2]) return;
      if (id === x[1] && key) { off(x[0]); ch = x[0]; } /* явно обрали «Під ключ» — ремонт знімаємо (оздоблення вже в ньому) */
      else { V[x[1]] = S[x[1]] = x[3]; ch = x[1]; } /* увімкнули ремонт (чи будівництво з памʼяттю «під ключ») — будівництво стає «коробкою» */
    });
    return ch;
  }
  function off(id) { delete S[id]; var i = ord.indexOf(id); if (i >= 0) ord.splice(i, 1); }
  var q = '', pk; try { q = new URLSearchParams(location.search).get('k') || ''; } catch (e) {}
  pk = casCalcPick(C, q); if (!Object.keys(pk).length) { pk = {}; C.df.forEach(function (id) { pk[id] = V[id]; }); }
  Object.keys(pk).forEach(function (id) { on(id, pk[id]); });
  try { H = casCalcType(C, new URLSearchParams(location.search).get('t')); } catch (e) {}
  L = casCalcLv(C, ''); try { L = casCalcLv(C, new URLSearchParams(location.search).get('lv')); } catch (e) {}
  var LB = $('cLv'); /* ряд «Рівень» (лише мови з CAS_CI lv): кнопки з C.lv, підпис — ставка рівня (data-nofx) */
  if (LB && C.lv && !LB.firstChild) C.lv.forEach(function (h) {
    var b = document.createElement('button'), sm = document.createElement('small');
    b.type = 'button'; b.setAttribute('data-v', h[0]); b.setAttribute('aria-pressed', String(h[0] === L)); b.textContent = h[1];
    sm.setAttribute('data-nofx', ''); sm.textContent = iso(C.frm + '\u00a0' + f(casRate('reno', 0, h[0])) + '/' + C.m2); b.appendChild(sm); LB.appendChild(b);
  });
  /* кнопки ряду «Тип будинку» — з конфігу (у розмітці лише порожній #cHt: бюджет HTML); блок до вибору будівництва прихований — будуємо один раз тут.
     Перша — «ще не визначились» (data-t=""); підпис small (ставка типу або «за кошторисом») ставить sync(); data-nofx — як на плитках */
  var HB = $('cHt');
  if (HB && C.ht && !HB.firstChild) [['', C.hn]].concat(C.ht).forEach(function (h) {
    var b = document.createElement('button'), sm = document.createElement('small');
    b.type = 'button'; b.setAttribute('data-t', h[0]); b.setAttribute('aria-pressed', String(h[0] === H)); b.textContent = h[1];
    sm.setAttribute('data-nofx', ''); b.appendChild(sm); HB.appendChild(b);
  });
  function ht(id) { return id === C.hi && S[id] ? H : id === 'reno' && V[id] === 'reno' && !R ? L : ''; } /* тип будинку — лише на позицію будівництва; рівень — на ремонт квартири в Україні */
  function nm(id) { return casCalcName(C, S[id], ht(id)); } /* назва вибраної позиції для заявки */
  function rl(key, u, t) { var r = casRate(key, R, t); return r == null ? C.est : iso(C.frm + '\u00a0' + f(r) + '/' + u); } /* ar: «$…» в ізоляті LTR, як у розмітці (chrome.price_iso) */ /* нерозривний пробіл — як у розмітці (chrome.price_fmt): текст плитки не змінюється після старту */
  function sync() {
    var b = IT.querySelectorAll('button'), i, j, id, g, vb, p, sm;
    for (i = 0; i < b.length; i++) {
      id = b[i].getAttribute('data-k'); b[i].setAttribute('aria-pressed', String(!!S[id]));
      sm = b[i].querySelector('small'); if (sm && !sm.hasAttribute('data-fix')) sm.textContent = rl(V[id], id === 'land' ? C.sot : C.m2, ht(id));
    }
    g = VV.children; var vis = false, r;
    for (i = 0; i < g.length; i++) {
      var hg = g[i].hasAttribute('data-h'); /* ряд «Тип будинку»: кнопки data-t, підпис — ставка типу для вибраного варіанта (коробка / під ключ) */
      if (g[i].hasAttribute('data-l')) { /* ряд «Рівень»: з ремонтом; квартира / будинок в Україні — видно, інакше невидимий на тому ж місці */
        id = g[i].getAttribute('data-l'); g[i].hidden = !S[id]; var lo = !!S[id] && V[id] === 'reno' && !R;
        g[i].classList.toggle('gh', !lo); if (lo) g[i].removeAttribute('aria-hidden'); else g[i].setAttribute('aria-hidden', 'true');
        vb = g[i].querySelectorAll('button'); for (j = 0; j < vb.length; j++) vb[j].setAttribute('aria-pressed', String(vb[j].getAttribute('data-v') === L));
        continue;
      }
      id = g[i].getAttribute(hg ? 'data-h' : 'data-k'); g[i].hidden = !S[id]; if (S[id]) vis = true; vb = g[i].querySelectorAll('button');
      for (j = 0; j < vb.length; j++) {
        sm = vb[j].querySelector('small');
        if (hg) { p = vb[j].getAttribute('data-t'); vb[j].setAttribute('aria-pressed', String(p === H)); if (sm) sm.textContent = rl(V[id], C.m2, p); continue; }
        p = vb[j].getAttribute('data-p'); vb[j].setAttribute('aria-pressed', String(p === V[id]));
        r = casRate(p, R, p === 'reno' && !R ? L : id === C.hi ? ht(id) : ''); if (sm) sm.textContent = r == null ? C.est : iso(f(r) + '/' + C.m2);
      }
    }
    VV.hidden = !vis; /* порожній блок уточнень не лишає зайвого проміжку */
    b = $('cReg').querySelectorAll('button'); for (i = 0; i < b.length; i++) b[i].setAttribute('aria-pressed', String(+b[i].getAttribute('data-r') === R));
    var m2 = false, any = false; for (id in S) { any = true; if (id !== 'land') m2 = true; }
    $('cLandW').hidden = !S.land; $('cAreaW').hidden = any && !m2; /* лише ландшафт — лише поле соток */
  }
  function area(inp, E, sot, use) { /* поле → площа; помилка й стеля — під полем */
    var ar = casCalcArea(inp.value, sot, C.mx[sot ? 's' : 'm']), show = use && (ar.bad || ar.cut);
    inp.setAttribute('aria-invalid', String(use && ar.bad)); E.hidden = !show; E.className = 'ce' + (ar.bad ? ' er' : '');
    E.textContent = !show ? '' : ar.bad ? C.bad : C.mxn.replace('{m}', casNum(ar.a) + ' ' + (sot ? C.ss : C.m2));
    return ar.a;
  }
  function line(x) {
    var lab = casCalcName(C, x.key, x.lv || x.t), u = x.u === 's' ? C.sot : C.m2, au = x.u === 's' ? C.ss : C.m2;
    if (x.v == null) return [lab, C.est];
    if (x.min) return [lab, C.mn + ' ' + f(x.v)];
    return [lab + ' · ' + casNum(x.a) + ' ' + au + ' × ' + f(x.r) + '/' + u, f(x.v)];
  }
  function note(ns, est) { /* сума лише «за кошторисом» — без речення про нижню межу (C.nb, перше); висота — як з ним: невидимий шар повного тексту в тій самій клітинці сітки */
    var N = $('cNote'), full = iso(ns.join(' ')); N.className = est ? 'gx' : '';
    if (!est) { N.textContent = full; return; }
    N.textContent = ''; [iso(ns.slice(1).join(' ')), full].forEach(function (t, i) { var e = document.createElement('span'); e.textContent = t; if (i) { e.className = 'gh'; e.setAttribute('aria-hidden', 'true'); } N.appendChild(e); });
  }
  function calc() {
    sync();
    var a = area($('cArea'), $('cAreaE'), false, !$('cAreaW').hidden), sq = area($('cLand'), $('cLandE'), true, !!S.land), notes = [C.nb];
    var res = casCalcRows(C, { R: R, sel: S, a: a, s: sq, t: H, lv: L }), labs = res.rows.map(line), has = res.rows.length > 0;
    res.rows.forEach(function (x) { if (x.id === 'design' && x.v != null) notes.push(C.nm.replace('{m}', f(CAS_DMIN[R]))); });
    if (S.reno) notes.push(C.n5); if (R) notes.push(C.ne); /* склад ставок ремонту й архпроєкту — підписи «що входить» у рядках (CI) */
    if (PAY) { var pv = !!(S.reno || S.build); PAY.className = pv ? '' : 'gh'; if (pv) PAY.removeAttribute('aria-hidden'); else PAY.setAttribute('aria-hidden', 'true'); } /* схеми оплати — лише з ремонтом / будівництвом; місце зарезервоване */
    var s = res.s, ok = !!s, st = !has ? '—' : s ? f(s) : C.est;
    $('cSumL').hidden = !ok; $('cSum').hidden = !res.n; $('cPick').hidden = !!res.n; $('cSum').textContent = st;
    var X = $('cSumX'); if (!X) { X = document.createElement('span'); X.id = 'cSumX'; $('cSum').parentNode.insertBefore(X, $('cSum').nextSibling); } X.textContent = ok && window.casFx ? casFx(s) : ''; /* ≈ €/₴ — fx.py */ $('cPlus').hidden = !(ok && res.est);
    var ul = $('cRows'); ul.textContent = '';
    labs.forEach(function (l, i) { var li = document.createElement('li'), sp = document.createElement('span'), em = document.createElement('em'), x = res.rows[i], ci = x.v != null && CI[x.key]; sp.textContent = iso(l[0]); em.textContent = iso(l[1]);
      if (ci && x.lv && CI.lv && CI.lv.i[x.lv]) ci += '; ' + CI.lv.i[x.lv]; /* рівень ремонту — що додає до попереднього */
      if (ci) { var sm = document.createElement('small'); sm.className = 'ci'; sm.textContent = ci; sp.appendChild(sm); } /* що входить — лише для рядка зі ставкою */
      var cn = null, lo; if (x.id === 'china' && CI.cn) { cn = document.createElement('small'); lo = x.a < (C.cm || 300); cn.className = lo ? 'ci' : 'ci gh'; if (!lo) cn.setAttribute('aria-hidden', 'true');
        cn.textContent = iso(CI.cn.replace('{m}', f(casRate('furn', R)) + '/' + C.m2)); } /* Китай: площа < 300 м² — примітка; інакше невидима (місце те саме) */
      li.appendChild(sp); li.appendChild(em); if (cn) li.appendChild(cn); ul.appendChild(li); }); /* примітка Китаю — окремим рядком після суми: «за кошторисом» стоїть одразу біля назви, без порожнечі над ним (30.11.2026) */
    ul.hidden = !has; note(notes, !ok && res.est);
    var main = null; ord.forEach(function (id) { if (!main && S[id]) main = id; });
    return { a: a, sq: sq, rows: res.rows, t: labs.map(function (l) { return l[0] + ': ' + l[1]; }).join(' · '), s: st, ok: ok, est: res.est, has: has, n: res.n, main: main };
  }
  $('cReg').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { R = +b.getAttribute('data-r'); calc(); } });
  /* пояснення під плитками: несумісний вибір (C.xk) змінив іншу позицію — data-x = яку: build — «перемкнули на коробку», reno — «ремонт зняли»
     (місце в розмітці зарезервоване, висота блоку не змінюється; #cEx — aria-live для читача екрана). Наступна дія з плитками чи варіантами його прибирає. */
  function excl(id) {
    var ps = document.querySelectorAll('#calc .cx>[data-x]'), L = $('cEx'), i, t = '';
    for (i = 0; i < ps.length; i++) { var hit = ps[i].getAttribute('data-x') === id; ps[i].classList.toggle('on', hit); if (hit) t = ps[i].textContent; }
    if (L && L.textContent !== t) L.textContent = t;
  }
  IT.addEventListener('click', function (e) {
    var b = e.target.closest('button'), id, ex = ''; if (!b) return;
    id = b.getAttribute('data-k');
    if (S[id]) off(id); else ex = on(id);
    excl(ex); calc();
  });
  /* перерахунок після кадру (INP, як у плиток uxSet): тап одразу міняє лише aria-pressed натиснутої кнопки й сусідів, решту — наступною задачею */
  var LATER = 0;
  function later() { if (LATER) return; LATER = 1; requestAnimationFrame(function () { setTimeout(function () { LATER = 0; calc(); }, 0); }); }
  VV.addEventListener('click', function (e) {
    var b = e.target.closest('button'), sb, i; if (!b) return;
    sb = b.parentNode.children; for (i = 0; i < sb.length; i++) sb[i].setAttribute('aria-pressed', String(sb[i] === b));
    if (b.hasAttribute('data-t')) H = casCalcType(C, b.getAttribute('data-t')); /* тип будинку — один вибір */
    else if (b.hasAttribute('data-v')) L = casCalcLv(C, b.getAttribute('data-v')); /* рівень ремонту — один вибір */
    else { excl(on(b.closest('[data-k]').getAttribute('data-k'), b.getAttribute('data-p'))); later(); return; }
    excl(''); later();
  });
  ['cArea', 'cLand'].forEach(function (i) {
    $(i).addEventListener('input', calc); $(i).addEventListener('change', calc);
    $(i).addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); calc(); } });
  });
  calc();
  $('cSend').addEventListener('click', function () {
    var c = calc(), ar = $('oArea'), m = $('oMsg'), fo = $('of'), rg = R ? C.eu : C.ua, names = [];
    /* послуга заявки: основна позиція — перша вибрана, далі решта (casCalcSvc) */
    if (c.main) names.push(nm(c.main));
    C.it.forEach(function (t) { if (S[t[0]] && t[0] !== c.main) names.push(nm(t[0])); });
    var m2 = c.rows.some(function (x) { return x.u === 'm'; });
    if (ar && c.has) ar.value = m2 ? c.a : Math.round(c.sq * 100); /* лише ландшафт — сотки в м² */
    if (fo) { fo.setAttribute('data-service', casCalcSvc(C, names, rg)); fo.setAttribute('data-form', 'calc'); fo.setAttribute('data-source', (fo.getAttribute('data-source') || location.host + location.pathname).replace(/#.*$/, '') + '#calc'); }
    if (m && c.has && (!m.value || m.value.indexOf(C.msg) === 0))
      m.value = C.msg + ' (' + rg + '): ' + c.t + (c.ok ? ' = ' + C.frm + ' ' + c.s + (c.est ? ' ' + C.pl : '') : '');
    var dt = m && m.closest('details'); if (dt) dt.open = true;
  });
}
if (typeof document !== 'undefined') { if (document.readyState === 'complete') casCalcInit(); else document.addEventListener('DOMContentLoaded', casCalcInit); }
