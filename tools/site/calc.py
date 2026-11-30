"""HTML-блок калькулятора вартості (вставляється як "calc": true у сторінки калькулятора, 10 мов).

Кілька позицій одразу (Михайло 20.11.2026): блок «Що порахувати» — плитки-перемикачі (можна позначити кілька), під ним — уточнення
лише вибраних позицій (пакет дизайну; квартира / офіс; коробка / під ключ), одне поле площі на всі позиції за м² і своє поле соток
для ландшафту; результат — сума + рядок на кожну позицію. Позиції (ITEMS) — той самий набір ставок, що й був у списку:
  дизайн інтерʼєру (пакети: планувальний $6 / —, дизайн-проєкт $30 / $45, повний з наглядом $45 / —; мінімум $2 500 / $4 000 — лише на рядок дизайну),
  ремонт (квартира / будинок $550 / $850, офіс $350 / —, комерція — ресторан / кафе, готель, магазин / салон — без ставки, «за кошторисом»
  (Михайло 23.11.2026), «Інша комерція» — теж без ставки (Михайло 29.11.2026); це варіанти ОДНІЄЇ позиції: одна площа не рахується двома ремонтами),
  меблювання й комплектація $250 / $400, будівництво будинку (коробка $600 / $900 або під ключ $1 100 / $1 700),
  архпроєкт $12 / $18 (за м²), ландшафтний дизайн $50 / — (за сотку = 100 м², своє поле).
  «Комплектація з Китаю» (Михайло 29.11.2026: «комплектація з Китаю від 300–500 м²» — площа обʼєкта) — без ставки, «за кошторисом»; сумісна з усіма
  позиціями; площа < 300 м² — примітка під рядком (меблювання від $250/м²); підпис плитки сталий (data-fix); ?k=china.
Ставки — з tools/site/rates.py (лише CLAUDE.md), [Україна, Європа]; None — для Європи ставки немає → «за кошторисом».
«Коробка + ремонт» разом (Михайло 23.11.2026): «Будівництво будинку: коробка» і «Ремонт» рахуються на ту саму площу, сума — обидва рядки.
«Під ключ» і «Ремонт» — несумісні (XK; оздоблення вже в «під ключ»): увімкнули ремонт — будівництво перемикається на «коробку»,
явно обрали «Під ключ» — ремонт знімається; пояснює рядок p.cx (excl у T: [перемкнули на коробку, ремонт зняли]).
±5% — лише в примітці до ремонту, бо діє, лише якщо ремонт робить CAS.
Кнопка «Отримати кошторис» переносить у форму #of: площу (#oArea, м²), регіон, усі вибрані позиції з варіантами й суму (#oMsg) і data-service
(основна позиція — перша вибрана). Посилання з параметром: ?k=remont|office|house|housekey|design|arch|land (старі значення списку) або кілька
через кому (?k=design,remont,furn,china; ще plan|dz|full|box|key|rest|hotel|shop|comm; ?k=remont,house — коробка + ремонт) — вибирає ці позиції замість типової. UI-kit — /styleguide/#calc-sg (пише цей файл).
Тип будинку (Михайло 21.11.2026): коли вибрано «Будівництво будинку», під «Коробка / Під ключ» — ряд «Тип будинку» (#cHt button[data-t], один вибір;
кнопки будує calc.v1.js з конфігу; типово «Ще не визначились» = базові ставки $600 / $1 100, суми як раніше). Типи й їхні ставки — rates.HOUSE (єдине місце; ставки — Михайло
21.11.2026, Європа ×1,5): тип зі ставкою рахує за нею й показує «від $…/м²» на кнопці, без ставки — рядок «за кошторисом», решта позицій
рахується. Назви типів 10 мовами — `hk` у T (ключ = ключ rates.HOUSE; бракує назви — збірка падає). Назва типу йде в рядок результату, #oMsg і
data-service; посилання — ?k=house&t=<ключ типу> (без t або з невідомим t — як раніше).
"""
import json, os, re, sys, html
import i18n  # формат чисел мови: i18n.usd (у JS — casUsd із site-chrome.v1.js)
import rates  # єдине джерело ставок (CLAUDE.md); у JS — блок /*rates*/ у calc.v1.js (CAS_RATES, casCost)

# позиція → ключі ставок rates.RATES (варіанти), індекс типового варіанта
# ремонт: квартира / будинок, офіс і комерція (Михайло 23.11.2026) — ресторан / кафе, готель, магазин / салон: ставок немає → «за кошторисом»;
# «Інша комерція» (comm) — Михайло 29.11.2026 («Додати „Інша комерція“»), теж без ставки
COMM = ['rest', 'hotel', 'shop', 'comm']
# «Комплектація з Китаю» (china) — Михайло 29.11.2026: «комплектація з Китаю від 300–500 м²» (площа обʼєкта, не ціна); ставки немає → «за кошторисом»,
# у rates.py не додавати; без бренду й мінімуму $10 000 — «напряму з фабрик Китаю»; сумісна з усіма позиціями; площа < CN_MIN — примітка під рядком (CAS_CI cn)
CN = 'china'
CN_MIN = 300
ITEMS = [('design', ['plan', 'dz', 'full'], 1), ('reno', ['reno', 'office'] + COMM, 0), ('furn', ['furn'], 0),
         ('build', ['box', 'key'], 0), ('arch', ['arch'], 0), ('land', ['land'], 0), (CN, [CN], 0)]
DEFAULT = ['reno']             # вибрано на старті (як і раніше — ремонт квартири)
# несумісні варіанти (Михайло 23.11.2026: «коробка + ремонт» разом): [позиція, інша позиція, її варіант, запасний варіант] —
# ремонт не поєднується лише з «Будинок під ключ» (оздоблення вже в ньому); коробка + ремонт — обидва рядки на ту саму площу.
# Увімкнули ремонт (чи будівництво з памʼяттю «під ключ») — будівництво стає «коробкою»; явно обрали «Під ключ» — ремонт знімається.
XK = [['reno', 'build', 'key', 'box']]
XMSG = ['build', 'reno']       # пояснення p.cx: [0] — будівництво перемкнули на «коробку», [1] — ремонт зняли (excl у T)
RATE = {k: rates.RATES.get(k) for _, ks, _ in ITEMS for k in ks}  # None — ставки немає (комерція, Китай) → «за кошторисом»
PKG = {p: rates.RATES[p] + rates.DMIN for p in rates.DESIGN}  # ставка UA/EU, мінімум UA/EU
FURN = rates.RATES['furn']
MAX = {'m': 100000, 's': 10000}  # межі поля: м² / сотки
RENO = ['reno', 'office'] + COMM  # ремонт: примітка про чорнові матеріали й ±5%
HT_ITEM = 'build'                # позиція, якій належить ряд «Тип будинку» (її варіанти — rates.HOUSE_KEYS)
HT = list(rates.HOUSE)           # ключі типів будинку в порядку кнопок (ставки типів — rates.HOUSE; None — «за кошторисом»)

# k — повні назви для рядків результату: ремонт квартири, офісу, коробка, під ключ, дизайн-проєкт, архпроєкт, ландшафт; p — пакети дизайну:
# планувальний, дизайн-проєкт, повний з наглядом; it — назви плиток: дизайн, ремонт, будівництво (меблювання — furn, архпроєкт — k[5],
# ландшафт — k[6]); vr / vb — варіанти ремонту (квартира, офіс) і будівництва (коробка, під ключ);
# ht — підпис ряду «Тип будинку», hn — «ще не визначились» (типово: базові ставки), hk — назви типів (ключі rates.HOUSE; терміни — lang/glossary.json)
T = {
    'uk': dict(cn=['Комплектація з Китаю', 'для обʼєктів від 300 {m2} · {est}'], excl=['«Під ключ» уже з оздобленням — щоб порахувати ремонт окремо, перемкнули будівництво на «Коробка».', '«Під ключ» уже з оздобленням — ремонт окремо не рахуємо.'], h='Калькулятор вартості', reg='Де обʼєкт', ua='Україна', eu='Європа', what='Що порахувати', pick='Оберіть, що порахувати',
               it=['Дизайн інтерʼєру', 'Ремонт', 'Будівництво будинку'], vr=['Квартира / будинок', 'Офіс', 'Ресторан / кафе', 'Готель', 'Магазин / салон', 'Інша комерція'], kc=['Ремонт ресторану / кафе', 'Ремонт готелю', 'Ремонт магазину / салону'], vb=['Коробка', 'Під ключ'],
               ht='Тип будинку', hn='Ще не визначились',
               hk=dict(brick='Цегла / газоблок', frame='Каркасний деревʼяний', lstk='Каркасний металевий (ЛСТК)', sip='СІП-панелі', sandwich='Сендвіч-панелі', modular='Модульний', timber='З бруса'),
               k=['Ремонт квартири / будинку', 'Ремонт офісу', 'Будівництво будинку (коробка)', 'Будинок під ключ з оздобленням',
                  'Дизайн-проєкт інтерʼєру', 'Архітектурний проєкт будинку', 'Ландшафтний дизайн'],
               dz='Дизайн', p=['Планувальний', 'Дизайн-проєкт', 'Повний з наглядом'],
               furn='Меблювання й комплектація', area='Площа, м²', area_s='Ділянка, соток (1 сотка = 100 м²)', sot='сотку', sots='сот.',
               est='за кошторисом', res='Орієнтовно від', plus='+ позиції за кошторисом',
               n_base='Це нижня межа за нашими базовими ставками; точну суму називаємо після заміру й кошторису.',
               n_5='Якщо ремонт робимо ми, підсумок не виходить за ±5% від кошторису.',
               n_min='Мінімум за дизайн — {m}.',
               n_eu='Європа: ставки приблизно на 50% вищі за київські.',
               send='Отримати точний кошторис', msg='Розрахунок з калькулятора', svc='Калькулятор', frm='від', m2='м²',
               bad='Вкажіть площу числом, наприклад 75 або 12,5.', mx='Порахували для максимуму: {m}.', mn='мінімум'),
    'ru': dict(cn=['Комплектация из Китая', 'для объектов от 300 {m2} · {est}'], excl=['«Под ключ» уже с отделкой — чтобы посчитать ремонт отдельно, переключили строительство на «Коробка».', '«Под ключ» уже с отделкой — ремонт отдельно не считаем.'], h='Калькулятор стоимости', reg='Где объект', ua='Украина', eu='Европа', what='Что посчитать', pick='Выберите, что посчитать',
               it=['Дизайн интерьера', 'Ремонт', 'Строительство дома'], vr=['Квартира / дом', 'Офис', 'Ресторан / кафе', 'Гостиница', 'Магазин / салон', 'Другая коммерция'], kc=['Ремонт ресторана / кафе', 'Ремонт гостиницы', 'Ремонт магазина / салона'], vb=['Коробка', 'Под ключ'],
               ht='Тип дома', hn='Ещё не определились',
               hk=dict(brick='Кирпич / газоблок', frame='Каркасный деревянный', lstk='Каркасный металлический (ЛСТК)', sip='СИП-панели', sandwich='Сэндвич-панели', modular='Модульный', timber='Из бруса'),
               k=['Ремонт квартиры / дома', 'Ремонт офиса', 'Строительство дома (коробка)', 'Дом под ключ с отделкой',
                  'Дизайн-проект интерьера', 'Архитектурный проект дома', 'Ландшафтный дизайн'],
               dz='Дизайн', p=['Планировочный', 'Дизайн-проект', 'Полный с надзором'],
               furn='Меблировка и комплектация', area='Площадь, м²', area_s='Участок, соток (1 сотка = 100 м²)', sot='сотку', sots='сот.',
               est='по смете', res='Ориентировочно от', plus='+ позиции по смете',
               n_base='Это нижняя граница по нашим базовым ставкам; точную сумму называем после замера и сметы.',
               n_5='Если ремонт делаем мы, итог не выходит за ±5% от сметы.',
               n_min='Минимум за дизайн — {m}.',
               n_eu='Европа: ставки примерно на 50% выше киевских.',
               send='Получить точную смету', msg='Расчёт из калькулятора', svc='Калькулятор', frm='от', m2='м²',
               bad='Укажите площадь числом, например 75 или 12,5.', mx='Посчитали для максимума: {m}.', mn='минимум'),
    'en': dict(cn=['Procurement from China', 'for projects from 300 {m2} · {est}'], excl=['Turnkey already includes finishing — construction switched to “Shell” to price the renovation separately.', 'Turnkey already includes finishing — renovation is not added separately.'], h='Cost calculator', reg='Project location', ua='Ukraine', eu='Europe', what='What to include', pick='Choose what to include',
               it=['Interior design', 'Renovation', 'House construction'], vr=['Apartment / house', 'Office', 'Restaurant / café', 'Hotel', 'Shop / salon', 'Other commercial'], kc=['Restaurant / café renovation', 'Hotel renovation', 'Shop / salon renovation'], vb=['Shell', 'Turnkey'],
               ht='House type', hn='Not decided yet',
               hk=dict(brick='Brick / aerated concrete', frame='Timber frame', lstk='Light steel frame', sip='SIP panels', sandwich='Sandwich panels', modular='Modular', timber='Solid timber'),
               k=['Apartment / house renovation', 'Office renovation', 'House construction (shell)', 'Turnkey house with finishing',
                  'Interior design project', 'House architectural design', 'Landscape design'],
               dz='Design', p=['Space planning', 'Design project', 'Full, with supervision'],
               furn='Furnishing and procurement', area='Area, m²', area_s='Plot, ares (1 are = 100 m²)', sot='are', sots='ares',
               est='per estimate', res='Approximately from', plus='+ items per estimate',
               n_base='This is the lower limit at our base rates; we give the exact amount after measuring and preparing the estimate.',
               n_5='If we do the renovation, the total stays within ±5% of the estimate.',
               n_min='Design minimum: {m}.',
               n_eu='Europe: rates are about 50% higher than in Kyiv.',
               send='Get an exact estimate', msg='Calculator result', svc='Calculator', frm='from', m2='m²',
               bad='Enter the area as a number, e.g. 75 or 12.5.', mx='Calculated for the maximum: {m}.', mn='minimum'),
    'es': dict(cn=['Equipamiento desde China', 'para proyectos desde 300 {m2} · {est}'], excl=['«Llave en mano» ya incluye acabados: pasamos la construcción a «Obra gris» para calcular la reforma aparte.', '«Llave en mano» ya incluye acabados: la reforma no se suma aparte.'], h='Calculadora de costes', reg='Ubicación', ua='Ucrania', eu='Europa', what='Qué calcular', pick='Elija qué calcular',
               it=['Diseño de interiores', 'Reforma', 'Construcción de casa'], vr=['Piso / casa', 'Oficina', 'Restaurante / cafetería', 'Hotel', 'Tienda / salón', 'Otro local comercial'], kc=['Reforma de restaurante / cafetería', 'Reforma de hotel', 'Reforma de tienda / salón'], vb=['Obra gris', 'Llave en mano'],
               ht='Tipo de casa', hn='Aún sin decidir',
               hk=dict(brick='Ladrillo / hormigón celular', frame='Entramado de madera', lstk='Entramado de acero ligero', sip='Paneles SIP', sandwich='Paneles sándwich', modular='Modular', timber='Madera maciza'),
               k=['Reforma de piso / casa', 'Reforma de oficina', 'Construcción de casa (estructura)', 'Casa llave en mano con acabados',
                  'Proyecto de diseño de interiores', 'Proyecto arquitectónico de casa', 'Paisajismo'],
               dz='Diseño', p=['Distribución', 'Proyecto de diseño', 'Completo con supervisión'],
               furn='Amueblamiento y equipamiento', area='Superficie, m²', area_s='Parcela, áreas (1 área = 100 m²)', sot='área', sots='áreas',
               est='según presupuesto', res='Aproximadamente desde', plus='+ partidas según presupuesto',
               n_base='Es el límite inferior según nuestras tarifas base; el importe exacto lo damos tras la medición y el presupuesto.',
               n_5='Si la obra la hacemos nosotros, el total no sale del ±5% del presupuesto.',
               n_min='Mínimo por el diseño: {m}.',
               n_eu='Europa: tarifas aproximadamente un 50% más altas que en Kiev.',
               send='Pedir presupuesto exacto', msg='Cálculo de la calculadora', svc='Calculadora', frm='desde', m2='m²',
               bad='Indique la superficie con un número, p. ej. 75 o 12,5.', mx='Calculado para el máximo: {m}.', mn='mínimo'),
    'zh': dict(cn=['中国直采配套', '适用于 300 {m2} 以上项目 · {est}'], excl=['“交钥匙”已含精装，为单独计算装修，已将建造切换为“主体结构”。', '“交钥匙”已含精装，装修不再单独计算。'], h='费用计算器', reg='项目所在地', ua='乌克兰', eu='欧洲', what='计算内容', pick='请选择要计算的项目',
               it=['室内设计', '装修', '住宅建造'], vr=['公寓 / 住宅', '办公室', '餐厅 / 咖啡馆', '酒店', '商店 / 沙龙', '其他商业空间'], kc=['餐厅 / 咖啡馆装修', '酒店装修', '商店 / 沙龙装修'], vb=['主体结构', '交钥匙'],
               ht='房屋类型', hn='尚未确定',
               hk=dict(brick='砖 / 加气块', frame='木框架', lstk='轻钢框架', sip='SIP 板', sandwich='夹芯板', modular='模块化', timber='原木'),
               k=['公寓 / 住宅装修', '办公室装修', '住宅建造（主体结构）', '含精装的交钥匙住宅', '室内设计方案', '住宅建筑设计', '景观设计'],
               dz='设计', p=['平面布局', '设计方案', '全案含设计监督'],
               furn='家具与配套', area='面积（m²）', area_s='地块（公亩，1 公亩 = 100 m²）', sot='公亩', sots='公亩',
               est='按预算', res='预估起价', plus='+ 按预算计价的项目',
               n_base='这是按我们基础单价计算的下限；准确金额在测量并出具预算后确定。',
               n_5='若由我们施工，最终费用与预算偏差不超过 ±5%。',
               n_min='设计最低收费：{m}。',
               n_eu='欧洲：单价约比基辅高 50%。',
               send='获取准确预算', msg='计算器估算结果', svc='计算器', frm='起价', m2='m²',
               bad='请输入数字面积，例如 75 或 12.5。', mx='已按上限计算：{m}。', mn='最低'),
    'pl': dict(cn=['Kompletacja z Chin', 'dla obiektów od 300 {m2} · {est}'], excl=['„Pod klucz” obejmuje już wykończenie — aby policzyć remont osobno, przełączyliśmy budowę na „Stan surowy”.', '„Pod klucz” obejmuje już wykończenie — remontu nie liczymy osobno.'], h='Kalkulator kosztów', reg='Lokalizacja', ua='Ukraina', eu='Europa', what='Co policzyć', pick='Wybierz, co policzyć',
               it=['Projektowanie wnętrz', 'Remont', 'Budowa domu'], vr=['Mieszkanie / dom', 'Biuro', 'Restauracja / kawiarnia', 'Hotel', 'Sklep / salon', 'Inny lokal komercyjny'], kc=['Remont restauracji / kawiarni', 'Remont hotelu', 'Remont sklepu / salonu'], vb=['Stan surowy', 'Pod klucz'],
               ht='Typ domu', hn='Jeszcze nie wybrano',
               hk=dict(brick='Cegła / beton komórkowy', frame='Szkielet drewniany', lstk='Szkielet stalowy', sip='Płyty SIP', sandwich='Płyty warstwowe', modular='Modułowy', timber='Z bali'),
               k=['Remont mieszkania / domu', 'Remont biura', 'Budowa domu (stan surowy)', 'Dom pod klucz z wykończeniem',
                  'Projekt wnętrza', 'Projekt architektoniczny domu', 'Projekt ogrodu'],
               dz='Projekt', p=['Układ funkcjonalny', 'Projekt wnętrza', 'Pełny z nadzorem'],
               furn='Umeblowanie i kompletacja', area='Powierzchnia, m²', area_s='Działka, ary (1 ar = 100 m²)', sot='ar', sots='arów',
               est='według kosztorysu', res='Orientacyjnie od', plus='+ pozycje według kosztorysu',
               n_base='To dolna granica według naszych stawek bazowych; dokładną kwotę podajemy po pomiarze i kosztorysie.',
               n_5='Jeśli remont robimy my, wynik nie wychodzi poza ±5% kosztorysu.',
               n_min='Minimum za projekt: {m}.',
               n_eu='Europa: stawki ok. 50% wyższe niż w Kijowie.',
               send='Poproś o dokładny kosztorys', msg='Wynik z kalkulatora', svc='Kalkulator', frm='od', m2='m²',
               bad='Podaj powierzchnię liczbą, np. 75 lub 12,5.', mx='Policzono dla maksimum: {m}.', mn='minimum'),
    'de': dict(cn=['Ausstattung aus China', 'für Objekte ab 300 {m2} · {est}'], excl=['„Schlüsselfertig“ enthält bereits den Ausbau – für eine separate Renovierung auf „Rohbau“ umgestellt.', '„Schlüsselfertig“ enthält bereits den Ausbau – die Renovierung wird nicht separat berechnet.'], h='Kostenrechner', reg='Standort', ua='Ukraine', eu='Europa', what='Leistungen wählen', pick='Wählen Sie, was berechnet werden soll',
               it=['Innenarchitektur', 'Renovierung', 'Hausbau'], vr=['Wohnung / Haus', 'Büro', 'Restaurant / Café', 'Hotel', 'Laden / Salon', 'Sonstige Gewerbefläche'], kc=['Renovierung Restaurant / Café', 'Hotelrenovierung', 'Renovierung Laden / Salon'], vb=['Rohbau', 'Schlüsselfertig'],
               ht='Haustyp', hn='Noch offen',
               hk=dict(brick='Ziegel / Porenbeton', frame='Holzrahmenhaus', lstk='Stahlleichtbau', sip='SIP-Paneele', sandwich='Sandwichpaneele', modular='Modulhaus', timber='Holzbalkenhaus'),
               k=['Renovierung Wohnung / Haus', 'Büroumbau', 'Hausbau (Rohbau)', 'Haus schlüsselfertig mit Ausbau',
                  'Innenarchitektur-Projekt', 'Architekturplanung Haus', 'Gartengestaltung'],
               dz='Design', p=['Grundrissplanung', 'Designprojekt', 'Komplett mit Bauüberwachung'],
               furn='Einrichtung und Ausstattung', area='Fläche, m²', area_s='Grundstück, Ar (1 Ar = 100 m²)', sot='Ar', sots='Ar',
               est='nach Kostenvoranschlag', res='Ungefähr ab', plus='+ Posten nach Kostenvoranschlag',
               n_base='Das ist die Untergrenze nach unseren Basissätzen; die genaue Summe nennen wir nach Aufmaß und Kostenvoranschlag.',
               n_5='Renovieren wir selbst, bleibt die Endsumme innerhalb von ±5 % des Kostenvoranschlags.',
               n_min='Mindestbetrag für das Design: {m}.',
               n_eu='Europa: Sätze rund 50 % über Kyjiw.',
               send='Genauen Kostenvoranschlag anfordern', msg='Ergebnis aus dem Rechner', svc='Rechner', frm='ab', m2='m²',
               bad='Geben Sie die Fläche als Zahl an, z. B. 75 oder 12,5.', mx='Berechnet für das Maximum: {m}.', mn='Minimum'),
    'fr': dict(cn=['Équipement depuis la Chine', 'pour les projets dès 300 {m2} · {est}'], excl=['« Clé en main » inclut déjà les finitions : la construction passe en « Gros œuvre » pour chiffrer la rénovation à part.', '« Clé en main » inclut déjà les finitions : la rénovation n’est pas comptée à part.'], h='Calculateur de coût', reg='Localisation', ua='Ukraine', eu='Europe', what='Prestations à chiffrer', pick='Choisissez les prestations à chiffrer',
               it=['Design intérieur', 'Rénovation', 'Construction de maison'], vr=['Appartement / maison', 'Bureau', 'Restaurant / café', 'Hôtel', 'Boutique / salon', 'Autre local commercial'], kc=['Rénovation de restaurant / café', 'Rénovation d’hôtel', 'Rénovation de boutique / salon'], vb=['Gros œuvre', 'Clé en main'],
               ht='Type de maison', hn='Pas encore décidé',
               hk=dict(brick='Brique / béton cellulaire', frame='Ossature bois', lstk='Ossature métallique légère', sip='Panneaux SIP', sandwich='Panneaux sandwich', modular='Modulaire', timber='Bois massif'),
               k=['Rénovation d’appartement / de maison', 'Rénovation de bureau', 'Construction de maison (gros œuvre)', 'Maison clé en main avec finitions',
                  'Projet de design intérieur', 'Projet architectural de maison', 'Aménagement paysager'],
               dz='Design', p=['Plan d’aménagement', 'Projet de design', 'Complet avec suivi'],
               furn='Ameublement et équipement', area='Surface, m²', area_s='Terrain, ares (1 are = 100 m²)', sot='are', sots='ares',
               est='sur devis', res='À partir d’environ', plus='+ postes sur devis',
               n_base='C’est la borne basse selon nos tarifs de base ; le montant exact est donné après relevé et devis.',
               n_5='Si nous réalisons les travaux, le total ne sort pas de ±5 % du devis.',
               n_min='Minimum pour le design : {m}.',
               n_eu='Europe : tarifs environ 50 % plus élevés qu’à Kyiv.',
               send='Obtenir un devis précis', msg='Calcul du calculateur', svc='Calculateur', frm='dès', m2='m²',
               bad='Indiquez la surface en chiffres, par ex. 75 ou 12,5.', mx='Calculé pour le maximum : {m}.', mn='minimum'),
    'pt': dict(cn=['Equipamento da China', 'para projetos a partir de 300 {m2} · {est}'], excl=['«Chave na mão» já inclui acabamentos — passámos a construção para «Estrutura» para calcular a remodelação à parte.', '«Chave na mão» já inclui acabamentos — a remodelação não se soma à parte.'], h='Calculadora de custos', reg='Localização', ua='Ucrânia', eu='Europa', what='O que calcular', pick='Escolha o que calcular',
               it=['Design de interiores', 'Remodelação', 'Construção de moradia'], vr=['Apartamento / moradia', 'Escritório', 'Restaurante / café', 'Hotel', 'Loja / salão', 'Outro espaço comercial'], kc=['Remodelação de restaurante / café', 'Remodelação de hotel', 'Remodelação de loja / salão'], vb=['Estrutura', 'Chave na mão'],
               ht='Tipo de moradia', hn='Ainda por decidir',
               hk=dict(brick='Tijolo / betão celular', frame='Estrutura de madeira', lstk='Estrutura metálica leve', sip='Painéis SIP', sandwich='Painéis sandwich', modular='Modular', timber='Troncos de madeira'),
               k=['Remodelação de apartamento / moradia', 'Remodelação de escritório', 'Construção de moradia (estrutura)', 'Moradia chave na mão com acabamentos',
                  'Projeto de design de interiores', 'Projeto de arquitetura de moradia', 'Arquitetura paisagista'],
               dz='Design', p=['Planta', 'Projeto de design', 'Completo com acompanhamento'],
               furn='Mobiliário e equipamento', area='Área, m²', area_s='Terreno, ares (1 are = 100 m²)', sot='are', sots='ares',
               est='segundo orçamento', res='Aproximadamente a partir de', plus='+ rubricas segundo orçamento',
               n_base='É o limite inferior segundo as nossas tarifas base; o valor exato é dado após a medição e o orçamento.',
               n_5='Se a obra for feita por nós, o total fica dentro dos ±5% do orçamento.',
               n_min='Mínimo do design: {m}.',
               n_eu='Europa: tarifas cerca de 50% mais altas do que em Kyiv.',
               send='Pedir um orçamento exato', msg='Resultado da calculadora', svc='Calculadora', frm='a partir de', m2='m²',
               bad='Indique a área em números, p. ex. 75 ou 12,5.', mx='Calculado para o máximo: {m}.', mn='mínimo'),
    'ar': dict(cn=['التجهيز من الصين', 'للمشاريع من 300 {m2} · {est}'], excl=['«تسليم المفتاح» يشمل التشطيب — حوّلنا البناء إلى «الهيكل» لاحتساب التجديد على حدة.', '«تسليم المفتاح» يشمل التشطيب — لا نحتسب التجديد على حدة.'], h='حاسبة التكلفة', reg='موقع المشروع', ua='أوكرانيا', eu='أوروبا', what='ما المطلوب حسابه', pick='اختر ما تريد حسابه',
               it=['التصميم الداخلي', 'التجديد', 'بناء منزل'], vr=['شقة / منزل', 'مكتب', 'مطعم / مقهى', 'فندق', 'متجر / صالون', 'منشأة تجارية أخرى'], kc=['تجديد مطعم / مقهى', 'تجديد فندق', 'تجديد متجر / صالون'], vb=['الهيكل', 'تسليم المفتاح'],
               ht='نوع المنزل', hn='لم يُحدَّد بعد',
               hk=dict(brick='طوب / خرسانة خلوية', frame='هيكل خشبي', lstk='هيكل فولاذي خفيف', sip='ألواح SIP', sandwich='ألواح ساندويتش', modular='معياري', timber='خشب مصمت'),
               k=['تجديد شقة / منزل', 'تجديد مكتب', 'بناء منزل (هيكل)', 'منزل متكامل مع التشطيب',
                  'مشروع التصميم الداخلي', 'التصميم المعماري للمنزل', 'تنسيق الحدائق'],
               dz='التصميم', p=['تخطيط المساحات', 'مشروع التصميم', 'كامل مع الإشراف'],
               furn='التأثيث والتجهيز', area='المساحة، م²', area_s='الأرض، آر (1 آر = 100 م²)', sot='آر', sots='آر',
               est='وفق المقايسة', res='تقريبًا من', plus='+ بنود وفق المقايسة',
               n_base='هذا هو الحد الأدنى وفق أسعارنا الأساسية؛ نحدد المبلغ الدقيق بعد القياس وتقدير التكلفة.',
               n_5='إذا نفّذنا الأعمال لا يخرج الإجمالي عن ±5% من التقدير.',
               n_min='الحد الأدنى للتصميم: {m}.',
               n_eu='أوروبا: الأسعار أعلى بنحو 50% من كييف.',
               send='احصل على تقدير دقيق', msg='حساب من الحاسبة', svc='الحاسبة', frm='من', m2='م²',
               bad='أدخل المساحة رقمًا، مثل 75 أو 12.5.', mx='حُسبت للحد الأقصى: {m}.', mn='الحد الأدنى'),
}

# «Що входить у ціну» (Михайло, опитування 28.11.2026) — короткий підпис під назвою рядка результату, ЛИШЕ факти CLAUDE.md:
# ремонт / офіс — роботи + чорнові матеріали; меблювання — меблі й комплектація, побутова техніка входить (23.11.2026);
# коробка / під ключ — склад зі сторінки «Вартість будівництва будинку» (tools/site/pages/uk-vartist-budivnytstva-budynku-kyiv.json);
# архпроєкт — ескізний + робочий АР і КР (26.10.2026); дизайн — що дає пакет (PACKAGES у landing.py); ландшафт і комерція без ставки — без підпису.
# pay — схеми оплати (26.10.2026), рядок під сумою лише з ремонтом або будівництвом.
# Тексти — не в конфігу сторінки (бюджет HTML 64 КБ сторінок вартості), а в блоці /*calc-i18n*/ у calc.v1.js (пише цей файл).
INC = {
    'uk': dict(cr='Комплектація напряму з фабрик Китаю', co='Ремонт іншого комерційного обʼєкта', cn='Комплектацію напряму з фабрик Китаю робимо для обʼєктів від 300–500 м². Для меншої площі — меблювання й комплектація від {m}.',
               r='роботи + чорнові матеріали; чистові матеріали, меблі й техніка — окремо, за кошторисом', f='меблі й комплектація; побутова техніка входить',
               b='фундамент, несучі стіни й перегородки, перекриття, покрівля, закладні під мережі',
               k='коробка й тепловий контур, внутрішні інженерні мережі, чорнове й чистове оздоблення; меблі й техніка — окремо',
               a='ескізний + робочий АР і КР; ОВ, ВК, ЕО, генплан — за завданням',
               pay='Оплата частинами: 50/50, 50/30/20, 50/40/10 або свій графік; старт — від 10% авансу.'),
    'ru': dict(cr='Комплектация напрямую с фабрик Китая', co='Ремонт другого коммерческого объекта', cn='Комплектацию напрямую с фабрик Китая делаем для объектов от 300–500 м². Для меньшей площади — меблировка и комплектация от {m}.',
               r='работы + черновые материалы; чистовые материалы, мебель и техника — отдельно, по смете', f='мебель и комплектация; бытовая техника входит',
               b='фундамент, несущие стены и перегородки, перекрытия, кровля, закладные под сети',
               k='коробка и тепловой контур, внутренние инженерные сети, черновая и чистовая отделка; мебель и техника — отдельно',
               a='эскизный + рабочий АР и КР; ОВ, ВК, ЭО, генплан — по заданию',
               pay='Оплата частями: 50/50, 50/30/20, 50/40/10 или свой график; старт — от 10% аванса.'),
    'en': dict(cr='Procurement direct from factories in China', co='Other commercial renovation', cn='We procure direct from factories in China for projects from 300–500 m². For a smaller area — furnishing and procurement from {m}.',
               r='works + rough materials; finishing materials, furniture and appliances priced separately', f='furniture and procurement; household appliances included',
               b='foundation, load-bearing walls and partitions, floor slabs, roof, sleeves for utilities',
               k='shell and thermal envelope, internal utilities, rough and fine finishing; furniture and appliances separately',
               a='concept + working drawings (architecture, structure); engineering sections and site plan as specified',
               pay='Pay in stages: 50/50, 50/30/20, 50/40/10 or your own schedule; start from a 10% advance.'),
    'es': dict(cr='Equipamiento directo de fábricas de China', co='Reforma de otro local comercial', cn='El equipamiento directo de fábricas de China lo hacemos para proyectos desde 300–500 m². Para una superficie menor: amueblamiento y equipamiento desde {m}.',
               r='mano de obra + materiales básicos; acabados, muebles y electrodomésticos aparte, según presupuesto', f='muebles y equipamiento; electrodomésticos incluidos',
               b='cimentación, muros de carga y tabiques, forjados, cubierta, pasos para instalaciones',
               k='estructura y envolvente térmica, instalaciones interiores, acabados básicos y finales; muebles y electrodomésticos aparte',
               a='básico + de ejecución (arquitectura, estructura); instalaciones y plano de parcela según encargo',
               pay='Pago por fases: 50/50, 50/30/20, 50/40/10 o su propio calendario; inicio desde un 10% de anticipo.'),
    'zh': dict(cr='中国工厂直采配套', co='其他商业空间装修', cn='中国工厂直采配套适用于 300–500 m² 以上的项目。面积较小时，可选家具与配套，{m} 起。',
               r='施工 + 基础辅材；饰面主材、家具和家电另计，以预算为准', f='家具与配套；含家用电器',
               b='基础、承重墙和隔墙、楼板、屋面、管线预埋',
               k='主体结构与保温外壳、室内机电管线、基础装修和精装修；家具和家电另计',
               a='方案 + 施工图（建筑、结构）；机电专业和总平面按任务书',
               pay='分期付款：50/50、50/30/20、50/40/10 或自定计划；预付 10% 即可开工。'),
    'pl': dict(cr='Kompletacja bezpośrednio z fabryk w Chinach', co='Remont innego lokalu komercyjnego', cn='Kompletację bezpośrednio z fabryk w Chinach realizujemy dla obiektów od 300–500 m². Dla mniejszej powierzchni — umeblowanie i kompletacja od {m}.',
               r='prace + materiały podstawowe; materiały wykończeniowe, meble i AGD — osobno, według kosztorysu', f='meble i kompletacja; AGD w cenie',
               b='fundament, ściany nośne i działowe, stropy, dach, przepusty pod instalacje',
               k='stan surowy i izolacja termiczna, instalacje wewnętrzne, wykończenie podstawowe i końcowe; meble i AGD — osobno',
               a='koncepcja + projekt wykonawczy (architektura, konstrukcja); branże instalacyjne i plan działki — według zadania',
               pay='Płatność w ratach: 50/50, 50/30/20, 50/40/10 lub własny harmonogram; start od 10% zaliczki.'),
    'de': dict(cr='Ausstattung direkt ab Fabriken in China', co='Renovierung sonstiger Gewerbefläche', cn='Ausstattung direkt ab Fabriken in China übernehmen wir für Objekte ab 300–500 m². Für kleinere Flächen: Einrichtung und Ausstattung ab {m}.',
               r='Arbeiten + Grundmaterialien; Endoberflächen, Möbel und Geräte separat, nach Kostenvoranschlag', f='Möbel und Ausstattung; Haushaltsgeräte inklusive',
               b='Fundament, tragende Wände und Trennwände, Decken, Dach, Leerrohre für die Haustechnik',
               k='Rohbau und Wärmedämmhülle, Haustechnik innen, Grund- und Endausbau; Möbel und Geräte separat',
               a='Entwurfs- + Ausführungsplanung (Architektur, Tragwerk); Haustechnik und Lageplan nach Aufgabenstellung',
               pay='Zahlung in Raten: 50/50, 50/30/20, 50/40/10 oder eigener Plan; Start ab 10 % Anzahlung.'),
    'fr': dict(cr='Équipement en direct des usines en Chine', co='Rénovation d’un autre local commercial', cn='L’équipement en direct des usines en Chine est proposé pour les projets dès 300–500 m². Pour une surface plus petite : ameublement et équipement dès {m}.',
               r='travaux + matériaux de base ; finitions, mobilier et électroménager à part, sur devis', f='mobilier et équipement ; électroménager inclus',
               b='fondations, murs porteurs et cloisons, planchers, toiture, réservations pour les réseaux',
               k='gros œuvre et enveloppe thermique, réseaux intérieurs, finitions de base et finales ; mobilier et électroménager à part',
               a='esquisse + plans d’exécution (architecture, structure) ; lots techniques et plan de masse selon la mission',
               pay='Paiement échelonné : 50/50, 50/30/20, 50/40/10 ou votre calendrier ; démarrage dès 10 % d’acompte.'),
    'pt': dict(cr='Equipamento direto de fábricas na China', co='Remodelação de outro espaço comercial', cn='O equipamento direto de fábricas na China é feito para projetos a partir de 300–500 m². Para uma área menor — mobiliário e equipamento a partir de {m}.',
               r='trabalhos + materiais de obra bruta; acabamentos, móveis e eletrodomésticos à parte, segundo orçamento', f='mobiliário e equipamento; eletrodomésticos incluídos',
               b='fundações, paredes resistentes e divisórias, lajes, cobertura, negativos para as redes',
               k='estrutura e envolvente térmica, redes interiores, acabamentos base e finais; móveis e eletrodomésticos à parte',
               a='estudo prévio + projeto de execução (arquitetura, estruturas); especialidades e planta de implantação segundo o caderno de encargos',
               pay='Pagamento faseado: 50/50, 50/30/20, 50/40/10 ou o seu calendário; início a partir de 10% de adiantamento.'),
    'ar': dict(cr='التجهيز مباشرة من مصانع الصين', co='تجديد منشأة تجارية أخرى', cn='نوفّر التجهيز مباشرة من مصانع الصين للمشاريع من 300–500 م². للمساحات الأصغر — التأثيث والتجهيز من {m}.',
               r='الأعمال + المواد الأساسية؛ مواد التشطيب والأثاث والأجهزة بشكل منفصل وفق التقدير', f='الأثاث والتجهيز؛ الأجهزة المنزلية مشمولة',
               b='الأساسات والجدران الحاملة والفواصل والأسقف والسطح وتمديدات الشبكات',
               k='الهيكل والعزل الحراري والشبكات الداخلية والتشطيب الأساسي والنهائي؛ الأثاث والأجهزة بشكل منفصل',
               a='مخطط أولي + مخططات تنفيذية (معماري وإنشائي)؛ الأقسام الهندسية والمخطط العام حسب المهمة',
               pay='الدفع على مراحل: 50/50 أو 50/30/20 أو 50/40/10 أو جدولك الخاص؛ البدء من دفعة مقدمة 10%.'),
}
NO_INC = ['land', CN] + COMM  # без підпису: ландшафт, комерція й Китай без ставки


def inc(lang):
    """Підписи «що входить» мови: ключ ставки → текст; дизайн — пункти пакета з PACKAGES (landing.py): планувальний — його пункти, далі «+ …» що додає пакет."""
    import landing  # тут, а не вгорі: landing.py сам імпортує calc
    t, pk = INC[lang], landing.PACKAGES[lang]['items']
    sep = {'ar': '، ', 'zh': '、'}.get(lang, ', ')
    lv = lambda n: sep.join(x for x, l in pk if l == n)
    # rl — назви рядків результату «Комплектація з Китаю» та «Інша комерція» (calc.v1.js дописує їх у C.rl: не в конфігу — бюджет HTML);
    # cn — примітка під рядком Китаю при площі < CN_MIN ({m} — ставка меблювання регіону, ставить calc.v1.js)
    d = dict(reno=t['r'], office=t['r'], furn=t['f'], box=t['b'], key=t['k'], arch=t['a'], plan=lv(0), dz='+ ' + lv(1), full='+ ' + lv(2), pay=t['pay'],
             rl={CN: t['cr'], 'comm': t['co']}, cn=t['cn'].replace('500 ', '500\u00a0'))
    tr = landing.TIERS.get(lang)
    if tr:  # рівні ремонту квартири (ПРОТОТИП, лише мови з landing.TIERS): n — підпис ряду, k — [ключ, назва], i — склад рівня (що додає до попереднього)
        li = lambda n: sep.join(x for x, l in tr['items'] if l == n)
        d['lv'] = dict(n=tr.get('row', 'Рівень'), k=[[k, nm] for nm, k in tr['pk']], i={k: ('+ ' if n else '') + li(n) for n, (_, k) in enumerate(tr['pk'])})
    return d


CI_RX = re.compile(r'/\*calc-i18n\*/.*?/\*/calc-i18n\*/', re.S)


def ci_js():
    d = {l: inc(l) for l in T}
    return ('/*calc-i18n*/ /* ЗГЕНЕРОВАНО tools/site/calc.py (INC, PACKAGES у landing.py) — «що входить у ціну» під назвою рядка й схеми оплати, 10 мов; руками не правити */\n'
            'var CAS_CI = ' + json.dumps(d, ensure_ascii=False, separators=(',', ':')) + ';\n/*/calc-i18n*/')


def ci_write(check=False):
    p = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), 'assets', 'calc.v1.js')
    s = open(p, encoding='utf-8').read()
    if len(CI_RX.findall(s)) != 1:
        sys.exit('calc.py: у calc.v1.js потрібне рівно одне місце /*calc-i18n*/…/*/calc-i18n*/')
    n = CI_RX.sub(lambda m: ci_js(), s)
    if n == s:
        return True
    if not check:
        open(p, 'w', encoding='utf-8').write(n)
        print('calc.py: блок /*calc-i18n*/ у calc.v1.js оновлено')
    return False


# стилі — блок «Калькулятор вартості #calc» у /assets/site-chrome.v1.css (інлайн коштував ~2 КБ бюджету HTML кожної сторінки)

JS_SRC = '/assets/calc.v1.js'  # логіка — окремий файл (бюджет HTML лендингів); ?v= ставить chrome.versions (SHARED)


def names(t):
    """Назви плиток, варіантів і рядків результату мови."""
    tile = dict(design=t['it'][0], reno=t['it'][1], furn=t['furn'], build=t['it'][2], arch=t['k'][5], land=t['k'][6], **{CN: t['cn'][0]})
    var = dict(plan=t['p'][0], dz=t['p'][1], full=t['p'][2], reno=t['vr'][0], office=t['vr'][1], box=t['vb'][0], key=t['vb'][1],
               **{k: t['vr'][2 + n] for n, k in enumerate(COMM)})
    row = dict(plan=f'{t["dz"]}: {t["p"][0]}', dz=t['k'][4], full=f'{t["dz"]}: {t["p"][2]}', reno=t['k'][0], office=t['k'][1],
               box=t['k'][2], key=t['k'][3], furn=t['furn'], arch=t['k'][5], land=t['k'][6], **{k: t['kc'][n] for n, k in enumerate(COMM) if n < len(t['kc'])})
    # назви рядків «Комплектація з Китаю» й «Інша комерція» — у CAS_CI (rl), не в конфігу сторінки (бюджет HTML 64 КБ сторінок вартості)
    return tile, var, row


def house(t):
    """Ряд «Тип будинку» в уточненнях #cV (видно, коли вибрано будівництво): один вибір, типово — «ще не визначились» (базові ставки).
    У розмітці — лише підпис і порожній #cHt: кнопки (data-t, назва, підпис «від $…/м²» або «за кошторисом» — data-nofx) будує calc.v1.js
    з конфігу (ht, hn) — блок на старті прихований, а назви двічі (розмітка + конфіг) не вміщались у бюджет HTML 64 КБ сторінок вартості.
    data-h (не data-k) — щоб `#cV [data-k="build"]` лишався одним блоком «Коробка / Під ключ»."""
    if not HT:
        return ''
    return (f'<div role="group" aria-labelledby="cHtL" data-h="{HT_ITEM}"{"" if HT_ITEM in DEFAULT else " hidden"}><span class="cl" id="cHtL">{t["ht"]}</span>'
            f'<div class="seg g2 g3" id="cHt"></div></div>')


LV_ITEM = 'reno'  # позиція, якій належить ряд «Рівень» (варіант 'reno' — квартира / будинок; рівні — rates.RENO_LV, лише Україна)


def level(lang):
    """Ряд «Рівень» (ПРОТОТИП 30.11.2026, на сайт — після «так» власника): Базовий / Комфорт / Преміум, один вибір, типово — Базовий.
    У розмітці — підпис і порожній #cLv (кнопки й «від $…/м²» будує calc.v1.js з CAS_CI lv: бюджет HTML). Видно з ремонтом квартири / будинку
    в Україні; офіс, комерція чи Європа — ряд невидимий (місце те саме: висота не стрибає). Мова без рівнів — нічого."""
    import landing
    tr = landing.TIERS.get(lang)
    if not tr:
        return ''
    return (f'<div role="group" aria-labelledby="cLvL" data-l="{LV_ITEM}"{"" if LV_ITEM in DEFAULT else " hidden"}><span class="cl" id="cLvL">{tr.get("row", "Рівень")}</span>'
            '<div class="seg g3" id="cLv"></div></div>')


def block(lang):
    t = T[lang]
    usd = lambda n: i18n.usd(n, lang)
    tile, var, row = names(t)
    miss = [k for k in HT if not t.get('hk', {}).get(k)]
    if miss:
        sys.exit(f'calc.py: мова {lang} — немає назви типу будинку {miss} (hk у T; ключі — rates.HOUSE)')
    cfg = dict(it=[[i, ks, d] for i, ks, d in ITEMS], df=DEFAULT, xk=XK, rl=row, rn=RENO, mx=MAX, cm=CN_MIN,  # cm — площа, від якої комплектація з Китаю (менша — примітка)
               hi=HT_ITEM, hn=t['hn'], ht=[[k, t['hk'][k]] for k in HT],  # типи будинку: [ключ, назва], hn — «ще не визначились»; ставки — CAS_HT у rates-блоці
               est=t['est'], frm=t['frm'], m2=t['m2'], sot=t['sot'], ss=t['sots'],
               nb=t['n_base'], n5=t['n_5'], nm=t['n_min'], lg=lang, ne=t['n_eu'], ua=t['ua'], eu=t['eu'],
               msg=t['msg'], sv=t['svc'], pl=t['plus'], bad=t['bad'], mxn=t['mx'], mn=t['mn'])
    js = json.dumps(cfg, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')
    on = lambda x: str(bool(x)).lower()
    vlab = lambda k: f'{usd(RATE[k][0])}/{t["m2"]}' if RATE[k] else t['est']  # підпис варіанта: ставка або «за кошторисом» (комерція)
    # без JS — підписи з українськими ставками й типовий вибір (JS одразу перемальовує під регіон і параметр ?k=);
    # data-nofx — fx.py не дописує сюди «(≈ ₴/€)»: JS показує на плитках лише $, друга валюта — біля суми (casFx)
    # плитка без ставки (Китай) — свій сталий підпис «для обʼєктів від 300 м² · за кошторисом» (data-fix: calc.v1.js його не перемальовує)
    tsub = lambda i, ks, d: (t['cn'][1].replace(' {m2}', '\u00a0' + t['m2']).replace('{est}', t['est']) if i == CN
                             else f'{t["frm"]} {usd(RATE[ks[d]][0])}/{t["sot"] if i == "land" else t["m2"]}')
    tiles = ''.join(f'<button type="button" data-k="{i}" aria-pressed="{on(i in DEFAULT)}"><span>{tile[i]}</span>'
                    f'<small data-nofx{" data-fix" if i == CN else ""}>{tsub(i, ks, d)}</small></button>' for i, ks, d in ITEMS)
    opts = ''.join(f'<div role="group" aria-labelledby="cVL-{i}" data-k="{i}"{"" if i in DEFAULT else " hidden"}><span class="cl" id="cVL-{i}">{tile[i]}</span>'
                   f'<div class="seg g2{" g3" if len(ks) >= 3 else ""}">' + ''.join(f'<button type="button" data-p="{k}" aria-pressed="{on(n == d)}">{var[k]}<small>{vlab(k)}</small></button>'
                                                    for n, k in enumerate(ks)) + '</div></div>' + (house(t) if i == HT_ITEM else '') + (level(lang) if i == LV_ITEM else '')
                   for i, ks, d in ITEMS if len(ks) > 1)
    # пояснення, коли несумісний вибір (XK: «під ключ» ↔ ремонт) змінив іншу позицію: обидва варіанти вже в розмітці (приховані, в одній клітинці сітки) —
    # місце зарезервоване, блок не змінює висоту; data-x — позиція, яку змінили; текст для читача екрана — у #cEx (aria-live), його ставить calc.v1.js
    excl = '<p class="cx">' + ''.join(f'<span data-x="{i}" aria-hidden="true">{html.escape(t["excl"][n])}</span>' for n, i in enumerate(XMSG)) \
        + '<span class="cxl" id="cEx" aria-live="polite"></span></p>'
    return f'''<section id="calc"><div class="w">
  <h2>{t["h"]}</h2>
  <div class="cg">
    <div role="group" aria-labelledby="cRegL"><span class="cl" id="cRegL">{t["reg"]}</span><div class="seg" id="cReg"><button type="button" data-r="0" aria-pressed="true">{t["ua"]}</button><button type="button" data-r="1" aria-pressed="false">{t["eu"]}</button></div></div>
    <div role="group" aria-labelledby="cItL"><span class="cl" id="cItL">{t["what"]}</span><div class="ct" id="cIt">{tiles}</div>{excl}</div>
    <div class="cv" id="cV">{opts}</div>
    <div class="ar" id="cAreaW"><label for="cArea">{t["area"]}</label><input id="cArea" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" aria-describedby="cAreaE" value="60"><i aria-hidden="true">{t["m2"]}</i></div>
    <p class="ce" id="cAreaE" aria-live="polite" hidden></p>
    <div class="ar" id="cLandW" hidden><label for="cLand">{t["area_s"]}</label><input id="cLand" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" aria-describedby="cLandE" value="10"><i aria-hidden="true">{t["sots"]}</i></div>
    <p class="ce" id="cLandE" aria-live="polite" hidden></p>
    <div class="sum"><div id="cSumP" aria-live="polite" aria-atomic="true"><span id="cSumL">{t["res"]}</span> <b id="cSum">—</b><span id="cPick" hidden>{t["pick"]}</span></div><p id="cPlus" hidden>{t["plus"]}</p><ul id="cRows"></ul><p id="cNote">{t["n_base"]}</p></div>
    <p><a class="btn main" id="cSend" href="#zayavka">{t["send"]}</a></p>
  </div>
<script type="application/json" id="cCfg">{js}</script><script src="{JS_SRC}" defer></script>
</div></section>'''


SG = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), 'styleguide', 'index.html')
SG_RX = re.compile(r'<!--calc-sg-->.*?<!--/calc-sg-->', re.S)


def styleguide(check=False):
    """Живий приклад у /styleguide/#calc-sg — той самий блок, що на сторінці калькулятора (uk), між <!--calc-sg--> … <!--/calc-sg-->."""
    s = open(SG, encoding='utf-8').read()
    m = SG_RX.search(s)
    if not m:
        return True
    cur, new = m.group(0), '<!--calc-sg-->' + block('uk') + '<!--/calc-sg-->'
    v = re.search(re.escape(JS_SRC) + r'\?v=[\w.-]+', cur)  # ?v= у src ставить chrome.versions — зберігаємо
    if v:
        new = new.replace(JS_SRC, v.group(0))
    norm = lambda x: x.replace('\u00a0', ' ')  # chrome.price_fmt ставить нерозривний пробіл у «від $…» — це не розбіжність
    if norm(new) == norm(cur):
        return True
    if not check:
        open(SG, 'w', encoding='utf-8').write(s.replace(cur, new))
        print('calc.py: /styleguide/#calc-sg оновлено')
    return False


if __name__ == '__main__':
    ck = '--check' in sys.argv
    if not ci_write(ck) and ck:
        sys.exit('calc.py: блок /*calc-i18n*/ у calc.v1.js застарів — python3 tools/site/calc.py')
    if not styleguide(ck) and ck:
        sys.exit('calc.py: /styleguide/#calc-sg застарів — python3 tools/site/calc.py')
