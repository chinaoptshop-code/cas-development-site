#!/usr/bin/env python3
"""«Менше стіни тексту»: іконки до заголовків, згортання довгих блоків і позначка «Анімація реалізації» (UI-kit /styleguide/#ux).

  python3 tools/site/ux.py            # оновити згенеровані блоки в /assets/site-chrome.v1.{js,css} (тексти мов, версія спрайту)
  python3 tools/site/ux.py --check    # лише перевірка (код 1, якщо блоки застаріли)
  python3 tools/site/ux.py --stats    # покриття іконками: які H2 дістали лише запасну іконку «dm»

Розмітку сторінок ставить apply(s, rel) — його викликає chrome.apply() (тобто всі генератори й ручні сторінки), тому
руками в HTML нічого не пишемо. Усе — атрибутами в кілька байтів (бюджет HTML 64 КБ):
  data-i="<ключ>"  на <h2> секцій і <h3> карток — іконка з /assets/icons.v1.svg (Lucide, ISC). Мапа «тема → іконка» — RULES
                   нижче (усі мови сайту), запасна — «dm» (ромб). <svg><use href> вставляє site-chrome.v1.js; місце під іконку
                   резервує CSS (.js h2[data-i]) — без зсуву макета;
  data-c="t|s|q|g|l" на контейнері — згорнутий блок: t — довгий текст (видно перший абзац, 4 рядки), s — етапи (видно назви,
                   описи сховані), q — FAQ (перші 5 питань), g — сітка карток (перші 6), l — довгий список у статті (перші 5).
                   Текст лишається в DOM (SEO, JSON-LD), ховає лише CSS під .js; кнопку «Читати далі / Показати всі N»
                   (button, aria-expanded) додає site-chrome.v1.js у зарезервоване місце (padding-bottom) — CLS 0;
  data-a / data-a="s" / data-a="i" на посиланнях на сторінки з анімацією «Будинок/Ремонт з нуля» (tools/site/buildanim.py PAGES):
                   картки й заголовки — повний бейдж, ряди посилань «Інші послуги» — короткий, футер «Усі послуги» — лише
                   анімована іконка. Підписи — CSS (--ux-a/--ux-as) за мовою сторінки.
Не чіпаємо: H1, hero, ціни («від», data-est, таблиці), форми, «Коротко», блок build-anim (.bz).
Тексти кнопок і бейджів: uk/ru — UX нижче, решта мов — tools/site/lang/<мова>.json ("ux").
"""
import html, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import i18n  # noqa: E402

SPRITE = '/assets/icons.v1.svg'
SCUI = '/assets/scene-ui.v1.css'  # спільні стилі керування сцен (la-*), версію в site-chrome.v1.js дописує sync()
JS = 'assets/site-chrome.v1.js'
CSS = 'assets/site-chrome.v1.css'

# підписи: more/less — довгий текст; q — усі питання; s — описи етапів; g — ще картки; l — весь список ({n} — скільки сховано);
# a — бейдж «Анімація реалізації», as — короткий бейдж; go_house / go_flat — кнопка в hero сторінки з анімацією
UX = {
    'uk': dict(more='Читати далі', less='Згорнути', q='Усі питання ({n})', s='Детальніше про кожен етап', g='Показати ще ({n})',
               l='Весь список ({n})', a='Анімація реалізації', **{'as': 'Інтерактив'}, go_house='Дивитись, як ми будуємо',
               go_flat='Дивитись, як ми ремонтуємо', calc='Порахувати', open='відкрити проєкт', trust='150+ проєктів · 12 міс. гарантія · своя команда'),
    'ru': dict(more='Читать дальше', less='Свернуть', q='Все вопросы ({n})', s='Подробнее о каждом этапе', g='Показать ещё ({n})',
               l='Весь список ({n})', a='Анимация реализации', **{'as': 'Интерактив'}, go_house='Смотреть, как мы строим',
               go_flat='Смотреть, как мы ремонтируем', calc='Рассчитать', open='открыть проект', trust='150+ проектов · 12 мес. гарантия · своя команда'),
}
for _l in i18n.LANGS:
    if _l not in UX and (i18n.ui(_l) or {}).get('ux'):
        UX[_l] = i18n.ui(_l)['ux']

# ── іконки: ключ спрайту → перший збіг правила (текст заголовка в нижньому регістрі, будь-якою мовою сайту) ──
B = r'(?<![\w-])'  # початок слова (короткі основи: «дом», «сад», «plan»)
RULES = [
    ('nf', r'коротко|кратко|in short|summary|en resumen|w skrócie|kurz gesagt|en bref|简介|概要|باختصار'),
    ('fq', r'питан|вопрос|question|' + B + r'faq|pregunt|pytani|fragen|常见问题|问答|疑问|أسئلة|سؤال'),
    ('rf', r'рефера|referral|referid|polecen|empfehlung|parrainage|推荐|إحالة|партнер|партнёр|partner'),
    ('ca', r'калькулят|розрахува|рассчита|порахува|посчита|calculat|calcul|oblicz|kalkulat|berechn|rechner|计算|احسب|حاسب|'
           r'tell us about|cuéntenos|opowiedz|erzählen sie|parlez-nous|提交项目|حدّثنا|замовити схож|заказать похож|order a similar'),
    ('st', r'як (?:ми )?працю|чек-?ліст|чек-?лист|checklist|lista kontrol|как (?:мы )?работа|how (?:we|it) work|cómo trabaj|jak pracuj|so arbeiten|notre méthode|comment nous|合作流程|流程|'
           r'كيف نعمل|етап|этап|' + B + r'stage|' + B + r'step|etap|phase|étape|' + B + r'krok|кроки|шаги|порядок|ablauf|步骤|مراحل'),
    ('gu', r'гарант|warrant|guarant|garant|gwaranc|保修|保障|质保|ضمان'),
    ('do', r'договір|договор|contract|contrato|' + B + r'umow|vertrag|contrat|合同|عقد|документ|document|' + B + r'акт' + r'(?!\w)'),
    ('rc', r'pagament|fatura|оплат|\d0/\d0|payment|' + B + r'pago|płatno|zahlung|paiement|付款|支付|الدفع|рахун|' + B + r'счёт|' + B + r'счет|invoice|factura|faktur|facture'),
    ('pc', r'desconto|знижк|скидк|discount|descuent|rabat|' + B + r'remise|折扣|خصم'),
    ('pr', r'preço|custo|orçament|quanto custa|вартіст|стоимост|' + B + r'цін|' + B + r'цен[аыу]|скільки кошт|сколько сто|кошторис|смет|бюджет|' + B + r'price|pric|' + B + r'cost|budget|'
           r'кошту|коштув|' + B + r'стоит|precio|coste|presupuest|' + B + r'cen[ay]|koszt|preis|kosten|' + B + r'prix|coût|tarif|价格|费用|报价|预算|造价|سعر|أسعار|تكلفة|ميزانية'),
    ('ey', r'acompanhamento|fiscaliza|нагляд|надзор|supervis|nadzór|aufsicht|bauleitung|监理|إشراف'),
    ('in', r'o que inclui|inclui|що входить|что входит|what.?s included|included|incluye|incluid|obejmuj|zakres|leistungsumfang|umfang|inclus|服务内容|包含|تشمل|'
           r'склад |состав'),
    ('ti', r'prazo|quanto tempo|duraç|строк|термін|' + B + r'срок|скільки трива|сколько длит|timeline|how long|timing|duration|plazo|' + B + r'tiempo|' + B + r'termin(?!at)|' + B + r'czas|'
           r'dauer|zeitplan|délai|durée|工期|时间|周期|مدة|графік|график|schedule'),
    ('cm', r'câmara|relatório|камер|kamer|cámara|caméra|摄像|汇报|онлайн|контрол|фотозвіт|фотоотч|звіт|отчёт|отчет|' + B + r'report|camera|control|kontrol|überwach|contrôle|suivi|监控|报告|'
           r'كاميرا|مراقبة|تقارير|прозор|прозрач|transparen'),
    ('te', r'equipa|quem somos|sobre nós|команд|cuadrilla|施工队|فرق|brygad|бригад|прораб|майстр|мастер|' + B + r'team|' + B + r'crew|equipo|ekip|zespół|handwerker|équipe|团队|فريق|хто ми|кто мы|'
           r'хто викон|кто выполн|about us|про нас|о нас|про студ|о студ|who we are|quiénes|o nas|über uns|qui sommes|关于我们|من نحن'),
    ('hf', r'aquecimento|piso radiante|тепл[аи] підлог|тепл(?:ый|ые) пол|опален|отоплен|heating|calefacc|ogrzew|heizung|chauffage|供暖|تدفئة'),
    ('fa', r'ventilaç|climatiza|вентиляц|кондиц|ventilat|klimat|lüft|climatis|通风|空调|تهوية'),
    ('lp', r'iluminaç|освітл|освещ|' + B + r'світл|' + B + r'свет(?!у|ск)|lighting|ilumin|oświetl|beleucht|éclairage|照明|灯光|إضاءة'),
    ('el', r'eletric|elétric|instalaç|електр|інженер|инженер|engineer|ingenier|instalac|haustechnik|ingénierie|工程|هندس|электр|electric|eléctr|elektr|électri|电气|电路|كهرب'),
    ('ba', r'casa de banho|casas de banho|' + B + r'ванн|санвуз|санузл|bathroom|baño|łazien|badsan|' + B + r'bad(?!\w)|salle de bain|浴室|卫生间|حمام'),
    ('pl', r'canaliza|impermeabiliza|сантех|водопост|каналіз|канализ|гідроізол|гидроизол|plumb|fontaner|hydraul|sanitär|plomberie|水电|سباكة'),
    ('ki', r'cozinh|roupeir|кухн|kitchen|cocina|kuchn|küche|cuisine|厨房|مطبخ|шаф|wardrobe|armario|szaf|schrank|placard|衣柜|خزائن'),
    ('la', r'terraç|esplanad|jardim|paisag|ландшафт|терас|terrace|terraza|taras|terrasse|благоустр|' + B + r'сад|ділянк|участ(?:ок|ка|ке)|landscap|garden|paisaj|jardín|krajobraz|ogród|garten|paysag|jardin|景观|园林|حديقة|حدائق|تنسيق'),
    ('rs', r'restaurante|ресторан|' + B + r'кафе|restaurant|café|' + B + r'cafe|restauracj|kawiarn|gastronom|餐厅|مطعم'),
    ('ht', r'готел|гостиниц|hotel|hôtel|酒店|فندق'),
    ('tr', r'баз[аиу] відпоч|баз[аыу] отдых|resort|turístic|ośrod|ferienanlage|base de loisirs|度假|منتجع'),
    ('of', r'escritóri|офіс|офис|office|oficina|' + B + r'biur|büro|bureau|办公|مكتب|open space|коворк'),
    ('cs', r'negócio|comerciai|loja|магазин|шоурум|бізнес|бизнес|комерц|коммерч|business|commercial|negocio|comercial|biznes|komercyj|gewerb|commerce|商业|商铺|تجاري'),
    ('pm', r'преміум|премиум|люкс|luxury|premium|' + B + r'lujo|luksus|luxus|' + B + r'luxe|高端|豪华|فاخر'),
    ('x3', B + r'3d|360|' + B + r'тур(?!\w)|' + B + r'tour|візуаліз|визуализ|visuali|render|渲染|效果图'),
    ('ac', r'arquitet|desenho|архітект|кресл|чертеж|drawing|rysun|zeichnung|dessin|图纸|مخطط|архитект|проєктуван|проектирован|архпроєкт|architect|arquitect|architekt|建筑设计|معماري'),
    ('pn', r'planta|medição|levantamento|перепланув|' + B + r'площ|' + B + r'area|superficie|powierzch|fläche|面积|مساحة|planung|układ|distribuci|переплан|планув|планиров|' + B + r'layout|planning|' + B + r'plano|planowan|grundriss|aménagement|规划|平面|تخطيط|'
           r'замір|замер|обмір|обмер|survey|medici|pomiar|aufmaß|' + B + r'mesure|测量|قياس'),
    ('fu', r'mobili|móve|equipament|мебл|мебел|ausstatt|wyposaż|equipam|меблир|комплектац|декор|furnish|furnitur|muebl|amuebl|equipamiento|' + B + r'mebl|kompletac|möbel|einricht|meubl|ameublement|'
           r'家具|软装|أثاث|تأثيث|оздоба|ozdoba|китай|' + B + r'china|' + B + r'chin[ae]'),
    ('bw', r'parede|tijolo|madeira|fundaç|' + B + r'стін|' + B + r'стен|газоблок|цегл|кирпич|' + B + r'брус|каркас|модульн|фундамент|коробк|покрівл|кровл|' + B + r'wall|brick|timber|'
           r'' + B + r'frame|modular|foundation|' + B + r'roof|' + B + r'muro|ladrillo|madera|ścian|cegł|szkielet|' + B + r'wand|ziegel|' + B + r'holz|'
           r'brique|ossature|墙|砖|框架|模块|جدران|طوب'),
    ('wa', r'erros|помилк|ошибк|mistake|' + B + r'error|błęd|fehler|erreur|errores|错误|أخطاء|ризик|риск|' + B + r'risk'),
    ('hh', r'execuç|empreiteiro|реаліз|реализ|realiz|implement|umsetz|ejecuci|exécution|réalisation|实施|تنفيذ|генпідряд|генподряд|contractor|contratista|wykonawc|generalunternehm|entreprise générale|总包|مقاول'),
    ('wr', r'preparaç|підготов|подготов|preparat|przygotow|vorbereit|preparaci|préparat|准备|تحضير'),
    ('re', r'remodela|ремонт|renovier|trabajo|wykończ|демонтаж|оздобл|отделк|renovat|refurb|reform|remont|sanier|umbau|rénov|装修|翻新|تجديد|ترميم|' + B + r'робот|' + B + r'работ|'
           r'' + B + r'works|' + B + r'obras|' + B + r'prace|arbeiten|travaux'),
    ('ho', r'moradia|construç|будин|' + B + r'bau(?!\w)|neubau|будівниц|будуєм|строител|строим|' + B + r'дом|котедж|коттедж|' + B + r'house|' + B + r'home|villa|вілл|вилл|' + B + r'casa|'
           r'construc|' + B + r'dom(?!\w)|' + B + r'domu|' + B + r'domy|budow|' + B + r'haus|maison|房屋|别墅|منزل|بناء|فيلا'),
    ('fl', r'квартир|' + B + r'жк|новобуд|новостро|apartment|' + B + r'flat|' + B + r'piso|apartamento|mieszkan|wohnung|appartement|公寓|شقة|شقق|'
           r'пентхаус|penthouse|таунхаус|townhouse'),
    ('de', r'design de|дизайн|design|diseñ|' + B + r'projekt wn|gestalt|conception|décor|设计|تصميم|інтер.?єр|интерьер|interior|interieur|wnętrz|intérieur|室内|ديكور'),
    ('pj', r'projeto|portfólio|проєкт|проект|портфол|' + B + r'фото|кейс|приклад|пример|project|portfolio|photo|' + B + r'case|proyecto|realizac|projekt|projet|réalis|'
           r'项目|案例|مشاريع|مشروع|صور'),
    ('ar', r'artigo|' + B + r'стат(?:т|ь)|корисн|полезн|useful|блог|читайте|article|' + B + r'blog|read also|related|artícul|artykuł|czytaj|artikel|weiterlesen|lire aussi|'
           r'文章|阅读|مقالات|اقرأ'),
    ('gl', r'mundo|estrangeiro|європ|европ|europe|europa|' + B + r'світ(?!л)|' + B + r'мир(?!\w)|world|international|abroad|weltweit|świat|кордон|рубеж|全球|欧洲|أوروبا|world'),
    ('gp', r'onde |cidade|ucrânia|місто|регіон|регион|gdzie|dónde|' + B + r'wo(?!\w)|міст[аі]|' + B + r'город|район|област|україн|украин|київ|киев|поруч|рядом|де працю|где работ|географ|' + B + r'kyiv|' + B + r'kiev|kyjiw|kijów|ucrania|'
           r'ukrain|' + B + r'city|region|where|ciudad|miast|' + B + r'stadt|' + B + r'ville|' + B + r'où|地区|城市|基辅|乌克兰|مدينة|منطقة|أين|كييف|أوكرانيا'),
    ('os', r'послуг|услуг|service|servicio|usług|leistung|prestation|服务|خدمات|خدمة'),
    ('ph', r'контакт|telefon|телефон|зв.?яз|связ|консульт|contact|phone|' + B + r'call|contacto|kontakt|anruf|' + B + r'appel|联系|电话|اتصل|اتصال|هاتف'),
    ('cl', r'запис|зустріч|встреч|booking|appointment|' + B + r'cita|spotkan|vereinbar|rendez-vous|预约|موعد'),
    ('rv', r'відгук|отзыв|рейтинг|review|rating|reseña|opini|bewertung|' + B + r'avis|评价|تقييم|آراء'),
    ('wy', r'чому|почему|переваг|преимущ|' + B + r'why|advantage|benefit|por qué|ventaj|dlaczego|zalet|warum|vorteil|pourquoi|avantage|为什么|优势|لماذا|مزايا'),
    ('pv', r'запуск|' + B + r'launch|lanzamiento|uruchom|eröffnung|lancement|开业|إطلاق'),
    ('ky', r'під ключ|под ключ|turnkey|llave en mano|pod klucz|schlüsselfertig|clé en main|交钥匙|تسليم مفتاح'),
    ('tk', r'доставк|логіст|логист|постав|delivery|logistic|shipping|entrega|dostaw|lieferung|livraison|物流|配送|توصيل|شحن'),
    ('mt', r'матеріал|материал|material|materiał|matériau|材料|مواد'),
]
RULES = [(k, re.compile(p, re.I)) for k, p in RULES]
FALLBACK = 'dm'


def plain(t):
    t = re.sub(r'<[^>]+>', ' ', t).replace('\u2066', '').replace('\u2069', '')  # ізоляти цін ar (chrome.price_iso)
    return re.sub(r'\s+', ' ', html.unescape(t).replace(' ', ' ')).strip().lower()


def icon(text):
    t = plain(text)
    for k, rx in RULES:
        if rx.search(t):
            return k
    return FALLBACK


# ── сторінки з анімацією реалізації (buildanim.PAGES без головних) ──
def _anim_urls():
    import buildanim
    out = {}
    for rel, (scene, compact) in buildanim.PAGES.items():
        if compact or rel.endswith('index.html'):
            continue
        p = '/' + rel[:-5]
        out[p] = scene
    return out


ANIM = _anim_urls()

# ── «Легкі» головні сторінки (Михайло 02.11.2026: «на головних — лише назви, усі деталі — всередині, при натисканні») ──
# Кластери (усі мови, tools/site/lang/clusters*.json) + окремі сторінки з їхніми перекладами. На цих сторінках:
#   hero — H1, рядок ціни, лід згорнутий в один рядок (data-c="h", тап — розгорнути), кнопки «Подзвонити» + «Порахувати»
#          (a.ux-calc → квіз / калькулятор сторінки / калькулятор мови / форма), без рядка довіри (з 08.11.2026), .facts і WhatsApp;
#   секції — плитки (data-c="x" на <div class="w">): іконка + назва (H2) + рядок «від $…» (data-xs); тап — розгортає на місці.
#          Текст лишається в DOM (SEO, FAQPage). Не плитки: форма, калькулятор, квіз, гід, «Будинок з нуля», карта, контакти.
LIGHT_CLUSTERS = ('home', 'services', 'about', 'contact', 'design', 'worldwide', 'renovation', 'construction', 'calculator', 'landscape', 'resort', 'restaurant', 'office', 'furnishing')
LIGHT_EXTRA = ('/portfolio', '/remont-kvartyr-kyiv', '/ru/remont-kvartir-kiev', '/vartist-remontu-kvartyry-kyiv', '/ru/stoimost-remonta-kvartiry-kiev',
               '/remont-komertsiinykh-prymishchen-kyiv', '/biznes-pid-kliuch-kyiv', '/remont-restoranu-kafe-kyiv', '/ru/remont-restorana-kafe-kiev')  # комерція й «бізнес під ключ» — той самий короткий вигляд (Михайло 17.12.2026)
LIGHT_BIZ = ('/remont-komertsiinykh-prymishchen-kyiv', '/biznes-pid-kliuch-kyiv')
# ручні uk-сторінки: класи секцій, що стають плитками (h2 — нащадок секції; атрибут — на самій <section>)
LIGHT_CUSTOM = {
}
LIGHT_SKIP = ('ab-cta',)  # заклик з кнопками лишається на виду


def _light_pages():
    c = i18n.clusters()
    paths = set()
    for k in LIGHT_CLUSTERS:
        paths |= set(c.get(k, {}).values())
    for p in LIGHT_EXTRA:
        paths |= set((i18n.cluster_of(p) or {}).values()) | {p}
    return {i18n.path_to_file(p) for p in paths}


LIGHT = _light_pages()
# «Про студію» всіх мов: вступ (rich split, div.xs-tx) — видно лід у 3 рядки, решта абзаців і цінності — за «Читати далі» (data-c="t")
ABOUT = {i18n.path_to_file(p) for p in i18n.clusters().get('about', {}).values()}
CALC = {l: p for l, p in i18n.clusters().get('calculator', {}).items() if os.path.exists(os.path.join(ROOT, i18n.path_to_file(p)))}
QUIZ_ALT = i18n.clusters().get('renovation', {})  # «Порахувати» без калькулятора мови — квіз ремонту під ключ
PRICE_RX = re.compile(r'(?:(?<![\w$])(?:від|от|from|desde|od|ab|à partir de|dès|من)\s+)\$\s?\d+(?:[\s,]\d{3})*(?:\s?/\s?(?:м²|m²|м2|م²|сотку))?'
                      r'|\$\s?\d+(?:[\s,]\d{3})*(?:\s?/\s?(?:m²|㎡))?\s?起', re.I)
CALC_RX = re.compile(r'\n?\s*<a class="btn ux-calc" href="[^"]*">[^<]*</a>')


def _tile_ok(sid, body):
    if re.search(r'zayavka|"calc"|kalkulyator', sid) or not re.match(r'\s*(?:<style>.*?</style>\s*)?<h2\b', body, re.S):
        return False
    return not re.search(r'<form\b|gd-slot|class="bz|data-quiz|class="lq"|href="tel:|class="pk pk-v"|class="ds"', body)  # рівні ремонту — ціни видно одразу (28.11.2026), не плиткою


def _quiet(body):
    """Секція лише з посиланнями («Інші послуги», «Статті по темі», міста, формати): не фотоплитка, а тихий рядок без фото й ціни
    (Михайло 17.12.2026: «видалити все лишнє що збиває клієнта») — посилання лишаються в DOM (перелінковка, глибина ≤ 3)."""
    return 'class="rel' in body and not re.search(r'<(?:img|table|details|ol|ul|form|h3)\b|class="(?:card|btn|gal)', re.sub(r'<h3 class="xh.*?</h3>', '', body, flags=re.S))


def _summary(body):
    """Рядок плитки: перша ціна «від $…» секції (не з FAQ і не та, що вже в назві)."""
    h2 = re.search(r'<h2[^>]*>(.*?)</h2>', body, re.S)
    if body.count('<details') >= 2 or '<table' in body or (h2 and (PRICE_RX.search(plain(h2.group(1))) or KOROTKO.search(plain(h2.group(1))))):
        return ''
    m = PRICE_RX.search(plain(body))
    return html.escape(m.group(0).strip(), quote=True) if m else ''


def _tile_h2(body):
    """data-i на H2 плитки (на головних іконок заголовків немає — плиткам вони потрібні)."""
    return re.sub(r'<h2((?:\s+id="[^"]*")?)>(.*?)</h2>', lambda x: f'<h2{x.group(1)} data-i="{icon(x.group(2))}">{x.group(2)}</h2>', body, count=1, flags=re.S)


def _lead_dup(hp):
    """Лід, що починається з тексту H1 («Вартість ремонту… в Києві: від $550…»): у згорнутому рядку
    видно лише повтор заголовка. Повтор — у span.ux-dup (прихований, поки лід згорнутий; текст лишається в DOM)."""
    if 'ux-dup' in hp:
        return hp
    h = re.search(r'<h1[^>]*>(.*?)</h1>', hp, re.S)
    p = re.search(r'<p data-c="h">', hp)
    if not h or not p:
        return hp
    t = re.sub(r'<[^>]+>', '', h.group(1)).strip()
    k = p.end()
    x = re.match(re.escape(t) + r'(?:\s+(?:в|у|in|at|bei|en|à|w)\s+(?:студії\s+|студии\s+)?CAS Development)?(?:\s*[:—–-]\s*|\s+—\s+|,\s+)', hp[k:], re.I)
    if not t or not x:
        return hp
    return hp[:k] + f'<span class="ux-dup">{hp[k:k + x.end()]}</span>' + hp[k + x.end():]


TEL = 'tel:+380978667755'
# після . ! ? — обовʼязково пробіл («UNIT.City», «49.93 m²» — не кінець речення); після 。！？ пробілу може не бути
SENT_RX = re.compile(r'(?:(?<=[.!?])\s+|(?<=[。！？])\s*)(?=[0-9A-ZА-ЯІЇЄҐÀ-ÝĄĆĘŁŃÓŚŹŻ¿¡«"\u4e00-\u9fff\u0600-\u06ff])')
# скорочення з крапкою — не кінець речення (19.11.2026: лід ЖК рвався після «…на вул.» | «Ґарета Джонса…»). Усі мови сайту:
# адреси (вул., просп., ул., ul., al., St., Str., Av., bd), звертання (Dr., Prof., Sr.), «приблизно/мінімум» перед числом (ок., ca., env., мін.),
# z. B., p. ex., e.g.; однолітерні «м. Київ», «р. Дніпро», «г. Киев», «с. Козин», «д. 5», «м. ...» ар. — лише не після числа
# («150 м. Робимо…», «з 2016 р. Працюємо…» — кінець речення); ініціал «Т. Шевченка» — теж не кінець. «і т. д.», «etc.», «usw.» — навмисно ні:
# ними речення зазвичай і закінчується.
_ABBR = (r'вул|просп|пр-т|пр|пл|бул|б-р|пров|наб|узв|туп|мкр|смт|обл|буд|корп|кв|оф|пов|ім|акад|проф|ст|напр|див|мін|макс|прибл|бл|т\.\s?ч'  # uk
         r'|ул|пер|пгт|стр|эт|им|мин|ок|прим'  # ru
         r'|St|Ave|Blvd|Rd|Dr|Mr|Mrs|Ms|Prof|No|vs|approx|e\.\s?g|i\.\s?e|min|max|est|sq|ft'  # en
         r'|Av|Avda|Pza|Pl|núm|p\.\s?ej|aprox|Sr|Sra|Dra|Ud|Uds|pág|tel|mín|máx'  # es
         r'|ul|al|pl|os|im|św|ks|np|tzw|ok|tel|godz|nr|m\.\s?in|tj|maks|pow|woj|gm'  # pl
         r'|Str|Nr|Tel|z\.\s?B|d\.\s?h|u\.\s?a|ca|inkl|exkl|zzgl|ggf|evtl|bzw|mind|Abs|Art'  # de
         r'|av|bd|boul|env|p\.\s?ex|ex|cf|tél|Ste'  # fr
         r'|Trav|Lg|Pç|Eng|Arq'  # pt
         r'|ص\.\s?ب|هـ')  # ar
ABBR_RX = re.compile(r'(?<![\w.])(?:' + _ABBR + r')\.\s*$'
                     r'|(?<![\w.])(?<!\d[ \u00a0\u202f])(?<!\d)(?:[мрсгдкшп]|см|[a-z]|[دمشص])\.\s*$'  # однолітерні («м. Київ», «z. B.», «p. ex.») і «см.» — не після числа
                     r'|(?:^|(?<=[\s(«„“"]))(?<!\bà\s)(?<!\bto\s)(?<!\bдо\s)(?<!\bbis\s)(?<!\bdo\s)(?<!\ba\s)[A-ZА-ЯІЇЄҐ]\.\s*$')  # ініціал «Т. Шевченка» (не «FF&E.», не «de A à Z.», «від А до Я.»)


def _lead_rest(hp):
    """Мінімалістичний hero (Михайло 04.11.2026): видно лише перше речення ліду (після повтору H1 — span.ux-dup);
    решта — у span.ux-rest (прихована, поки лід згорнутий; тап — увесь текст; у DOM лишається)."""
    p = re.search(r'<p data-c="h">(?:<span class="ux-dup">.*?</span>)?', hp, re.S)
    if not p:
        return hp
    end = hp.find('</p>', p.end())
    body = hp[p.end():end]
    ln = re.match(r'<span class="ux-ln">(?:<span\b[^>]*>[^<]*</span>|[^<])*</span>', body)  # усередині — <span lang="en">Worldwide</span>  # головні: видимий рядок «Київ · Україна · Worldwide», лід — увесь у ux-rest
    if ln:
        return hp[:p.end()] + body[:ln.end()] + f'<span class="ux-rest">{body[ln.end():]}</span>' + hp[end:]
    for x in SENT_RX.finditer(body):
        k = x.start()
        pre = body[:k]
        if k < 12 or len(re.findall(r'<[a-z]', pre)) != len(re.findall(r'</', pre)) or ABBR_RX.search(pre):
            continue
        if not body[k:].strip():
            break
        return hp[:p.end()] + body[:k] + f'<span class="ux-rest">{body[k:]}</span>' + hp[end:]
    return hp


def _call_first(m, i, lang):
    """Перша кнопка hero — «Подзвонити» (tel:); якщо її нема — додаємо, інші кнопки лишаються в DOM (CSS ховає з третьої)."""
    k = m.find('<div class="btns">', i)
    e = m.find('</div>', k)
    if k < 0 or e < 0:
        return m
    b = m[k:e]
    anchors = list(re.finditer(r'\n?[ \t]*<a\b[^>]*>.*?</a>', b, re.S))
    if not anchors:
        return m
    tel = next((a for a in anchors if f'href="{TEL}"' in a.group(0) or 'href="tel:' in a.group(0)), None)
    if tel is anchors[0]:
        return m
    if tel is None:
        import leadform
        c = leadform._call(lang)
        if not c:
            return m
        x = f'\n    <a class="btn" href="{TEL}">{html.escape(c[0])}</a>'
    else:
        x = '\n    ' + tel.group(0).strip()
        b = b[:tel.start()] + b[tel.end():]
    j = anchors[0].start()
    b = b[:j] + x + b[j:]
    return m[:k] + b + m[e:]


HERO_SKIP = re.compile(r'(?:[a-z]{2}/)?(?:blog|proekty)/')


def _light_hero(m, rel, lang, full):
    i = m.find('<div class="w hero">')
    if i < 0:
        return m
    end = _close(m, 'div', i)
    k = m.find('<div class="btns">', i)
    home = bool(re.search(r'<div class="hx hx-home">\s*(?:<picture\b(?:(?!</picture>).)*</picture>)?\s*$', m[max(0, i - 4000):i], re.S))
    if k < 0 or k > end:  # кнопки — лише всередині hero
        if not home or end < 0:
            return m
        k = m.rfind('\n', i, end - len('</div>'))  # головна без кнопок: лід — до кінця hero
        if k < 0:
            return m
    hp = m[i:k]
    hp = hp.replace('<p>', '<p data-c="h">', 1) if '<p>' in hp else hp
    hp = _lead_rest(_lead_dup(hp))
    m = m[:i] + hp + m[k:]
    # головні (10 мов, Михайло 19.12.2026: «зробити його продаваємим і простим…»): кнопки ставить landing.hero_html —
    # «Залишити заявку» (вікно заявки, перша) і «Подзвонити»; без «Порахувати» й без перестановки «Подзвонити» наперед
    # (було 30.11.2026 — «Подзвонити» + «Порахувати», до того 08.11.2026 — hero без кнопок)
    if home:
        return m
    m = _call_first(m, i, lang)
    k = m.find('<div class="btns">', i)
    if k < 0 or k > _close(m, 'div', i):
        return m
    a = m.find('</a>', k)
    if a < 0:
        return m
    if 'id="calc"' in full:
        href = '#calc'
    elif rel in _quiz_pages():
        href = '#kalkulyator'
    elif CALC.get(lang) and i18n.path_to_file(CALC[lang]) != rel:
        href = CALC[lang] + (('?' + html.escape(_calc_q()[rel])) if rel in _calc_q() else '') + '#calc'  # одразу до калькулятора: без якоря людина бачила hero сторінки з ще однією кнопкою «Порахувати» (зайвий крок, 20.11.2026)
    elif QUIZ_ALT.get(lang) and i18n.path_to_file(QUIZ_ALT[lang]) in _quiz_pages() and i18n.path_to_file(QUIZ_ALT[lang]) != rel:
        href = QUIZ_ALT[lang] + '#kalkulyator'  # мови без сторінки калькулятора: квіз на «Ремонт під ключ»
    else:
        href = '#zayavka'
    t = UX.get(lang, UX.get('en', UX['uk']))
    btn = f'\n    <a class="btn ux-calc" href="{href}">{html.escape(t.get("calc", UX["uk"]["calc"]))}</a>'
    return m[:a + 4] + btn + m[a + 4:]


def _calc_q(_c={}):
    """«Порахувати» з вибором у калькуляторі (22.11.2026): поле "calc_q" сторінки tools/site/pages/<мова>-<slug>.json,
    напр. "k=key&t=modular" → /ru/kalkulyator-remonta?k=key&t=modular#calc. Ключ — шлях файлу сторінки."""
    if 'm' not in _c:
        import glob, json
        _c['m'] = {}
        for f in glob.glob(os.path.join(ROOT, 'tools/site/pages/*.json')):
            try:
                p = json.load(open(f, encoding='utf-8'))
            except Exception:
                continue
            q = p.get('calc_q')
            if q and re.fullmatch(r'[a-z0-9=&,_-]+', q):
                _c['m'][i18n.meta(p['lang'])['prefix'] + p['slug'] + '.html'] = q
    return _c['m']


def _quiz_pages(_c={}):
    if 'p' not in _c:
        import quiz
        _c['p'] = set(quiz.PAGES)
    return _c['p']


def _close(m, tag, k):
    """Індекс кінця елемента <tag>, що відкривається на k (з урахуванням вкладених однойменних тегів)."""
    depth = 0
    for x in re.compile(r'<(/?)' + tag + r'\b[^>]*>').finditer(m, k):
        depth += -1 if x.group(1) else 1
        if depth == 0:
            return x.end()
    return -1


def _light_custom(m, rel):
    """Ручні uk-сторінки: елементи з LIGHT_CUSTOM ('section.клас', 'div.клас', 'section#id') — плитки (data-c на самому елементі)."""
    for spec in LIGHT_CUSTOM.get(rel, ()):
        tag, kind, name = re.match(r'(\w+)([.#])([\w-]+)', spec).groups()
        attr = r'class="' + re.escape(name) + r'(?:\s[^"]*)?"' if kind == '.' else r'id="' + re.escape(name) + '"'
        out, pos = [], 0
        for x in re.finditer(r'<' + tag + r'\s(?=[^>]*\b' + attr + r')[^>]*>', m):
            if x.start() < pos:
                continue
            e = _close(m, tag, x.start())
            if e < 0:
                continue
            otag, body = x.group(0), m[x.end():e]
            if 'data-c=' in otag or any(c in otag for c in LIGHT_SKIP) or '<form' in body or 'href="tel:' in body or '<h2' not in body:
                continue
            body = re.sub(r'<h2\b((?:(?!data-i=)[^>])*)>(.*?)</h2>', lambda y: f'<h2{y.group(1)} data-i="{icon(y.group(2))}">{y.group(2)}</h2>', body, count=1, flags=re.S)
            sm = _summary(body)
            out.append(m[pos:x.start()] + otag[:-1] + ' data-c="x"' + (f' data-xs="{sm}"' if sm else '') + '>' + body)
            pos = e
        m = ''.join(out) + m[pos:]
    return m


# Самотня плитка-банер (серія з 1 плитки — на всю ширину ряду; Михайло 05.11.2026: «сюди краще наш рендер, гарний»):
# замість FLUX-ілюстрації 480×320 — світлий рендер проєкту CAS (img/p/wide-<назва>-800/1200/1400|1600.webp + AVIF, tools/img/build.py),
# object-position — головне (диван/зал) у кадрі; alt — мовою сторінки. Ключ — тема H2 плитки (data-i), решта тем — WIDE_FB.
WIDE = {
    'dm': ('studio', (800, 1200, 1600, 2400, 3000), '50% 55%'),  # 3000/3200 — 1920@2 (банер ~1430 px × 2; warn-fix 16.11.2026)
    'os': ('living', (800, 1200, 1600, 2400, 3200), '35% 60%'),
    'st': ('house', (800, 1200, 1600, 2400, 3200), '40% 60%'),
    'nf': ('lounge', (800, 1200, 1600, 2400, 3000), '40% 60%'),
    'fq': ('lounge', (800, 1200, 1600, 2400, 3000), '40% 60%'),
    'gu': ('living', (800, 1200, 1600, 2400, 3200), '35% 60%'),
    'pj': ('monpark', (800, 1200, 1600), '50% 55%'),
}
WIDE_FB = 'dm'
WIDE_ALT = {
    'studio': dict(uk='Кухня-їдальня з мармуровим столом і кришталевою люстрою — дизайн-проєкт Hodos Villa, CAS Development',
                   ru='Кухня-столовая с мраморным столом и хрустальной люстрой — дизайн-проект Hodos Villa, CAS Development',
                   en='Kitchen-dining room with a marble table and crystal chandelier — Hodos Villa design project by CAS Development',
                   es='Cocina-comedor con mesa de mármol y lámpara de cristal — proyecto Hodos Villa de CAS Development',
                   zh='大理石餐桌与水晶吊灯的厨房餐厅 —— CAS Development 的 Hodos Villa 设计项目',
                   pl='Kuchnia z jadalnią, marmurowy stół i kryształowy żyrandol — projekt Hodos Villa, CAS Development',
                   de='Wohnküche mit Marmortisch und Kristallleuchter — Projekt Hodos Villa von CAS Development',
                   fr='Cuisine-salle à manger, table en marbre et lustre en cristal — projet Hodos Villa de CAS Development',
                   pt='Cozinha e sala de jantar com mesa de mármore e lustre de cristal — projeto Hodos Villa da CAS Development',
                   ar='مطبخ وغرفة طعام بطاولة رخامية وثريا كريستالية — مشروع Hodos Villa من CAS Development'),
    'living': dict(uk='Вітальня з каміном і великим диваном — заміський будинок у Петрівцях, CAS Development',
                   ru='Гостиная с камином и большим диваном — загородный дом в Петровцах, CAS Development',
                   en='Living room with a fireplace and a large sofa — country house in Petrivtsi by CAS Development',
                   es='Salón con chimenea y gran sofá — casa en Petrivtsi de CAS Development',
                   zh='带壁炉和大沙发的客厅 —— CAS Development 设计的 Petrivtsi 别墅',
                   pl='Salon z kominkiem i dużą sofą — dom pod Kijowem (Petrivtsi), CAS Development',
                   de='Wohnzimmer mit Kamin und großem Sofa — Landhaus in Petrivtsi von CAS Development',
                   fr='Salon avec cheminée et grand canapé — maison à Petrivtsi par CAS Development',
                   pt='Sala com lareira e sofá grande — moradia em Petrivtsi da CAS Development',
                   ar='غرفة معيشة بمدفأة وأريكة كبيرة — منزل في بيتريفتسي من CAS Development'),
    'house': dict(uk='Вітальня зі сходами й каміном у приватному будинку — проєкт CAS Development',
                  ru='Гостиная с лестницей и камином в частном доме — проект CAS Development',
                  en='Living room with a staircase and fireplace in a private house — CAS Development project',
                  es='Salón con escalera y chimenea en una casa privada — proyecto de CAS Development',
                  zh='私人住宅中带楼梯和壁炉的客厅 —— CAS Development 项目',
                  pl='Salon ze schodami i kominkiem w domu jednorodzinnym — projekt CAS Development',
                  de='Wohnzimmer mit Treppe und Kamin in einem Privathaus — Projekt von CAS Development',
                  fr='Salon avec escalier et cheminée dans une maison individuelle — projet CAS Development',
                  pt='Sala com escada e lareira numa moradia particular — projeto da CAS Development',
                  ar='غرفة معيشة بدرج ومدفأة في منزل خاص — مشروع CAS Development'),
    'lounge': dict(uk='Світла вітальня з диваном і торшером — інтерʼєр від CAS Development',
                   ru='Светлая гостиная с диваном и торшером — интерьер от CAS Development',
                   en='Bright living room with a sofa and floor lamp — interior by CAS Development',
                   es='Salón luminoso con sofá y lámpara de pie — interiorismo de CAS Development',
                   zh='带沙发和落地灯的明亮客厅 —— CAS Development 室内设计',
                   pl='Jasny salon z sofą i lampą podłogową — wnętrze CAS Development',
                   de='Helles Wohnzimmer mit Sofa und Stehleuchte — Interior von CAS Development',
                   fr='Salon lumineux avec canapé et lampadaire — intérieur CAS Development',
                   pt='Sala luminosa com sofá e candeeiro de pé — interior da CAS Development',
                   ar='غرفة معيشة مشرقة بأريكة ومصباح أرضي — تصميم CAS Development'),
    'monpark': dict(uk='Тераса ресторану Monpark увечері, центр Києва — дизайн і реалізація CAS Development',
                    ru='Терраса ресторана Monpark вечером, центр Киева — дизайн и реализация CAS Development',
                    en='Monpark restaurant terrace in the evening, central Kyiv — designed and built by CAS Development',
                    es='Terraza del restaurante Monpark al atardecer, centro de Kiev — diseño y obra de CAS Development',
                    zh='基辅市中心 Monpark 餐厅的夜间露台 —— CAS Development 设计与施工',
                    pl='Taras restauracji Monpark wieczorem, centrum Kijowa — projekt i realizacja CAS Development',
                    de='Terrasse des Restaurants Monpark am Abend, Kyjiw-Zentrum — Design und Umsetzung CAS Development',
                    fr='Terrasse du restaurant Monpark le soir, centre de Kyiv — conception et réalisation CAS Development',
                    pt='Esplanada do restaurante Monpark ao fim da tarde, centro de Kyiv — design e execução da CAS Development',
                    ar='شرفة مطعم Monpark مساءً، وسط كييف — تصميم وتنفيذ CAS Development'),
}
WB_RX = re.compile(r'<img class="ux-wb"[^>]*>')
# реальна ширина плитки-банера (замір Playwright 360…2560: 100vw−34 px до 1079, 1046 px до 1366, далі «Широкі екрани» ~59vw+315):
# 402@3 бере 1200w замість 1600w (−74 КБ), 1440@1 — теж 1200w
WB_SIZES = '(max-width:1079px) calc(100vw - 34px), (max-width:1366px) 1046px, calc(59vw + 315px)'


def _wide_img(body, lang):
    h = re.search(r'<h2[^>]*\bdata-i="(\w+)"', body)
    name, ws, pos = WIDE.get(h.group(1) if h else WIDE_FB, WIDE[WIDE_FB])
    alt = WIDE_ALT[name].get(lang) or WIDE_ALT[name]['en']
    srcset = ', '.join(f'/img/p/wide-{name}-{w}.webp {w}w' for w in ws)
    return (f'<img class="ux-wb" data-srcset="{srcset}" sizes="{WB_SIZES}" '  # банер — нижче першого екрана: вантажить site-chrome.v1.js при прокрутці
            f'decoding="async" width="{ws[-1]}" height="{ws[-1] // 2}" alt="{html.escape(alt)}" style="object-position:{pos}">')


# ── Фото-плитки (Михайло 08.11.2026: «мінімізація тексту, максимізація картинок»): кожна плитка серії (data-c="x") —
# фото проєкту CAS на весь кадр (4:5 на телефоні, фіксована висота з 760 px), назва поверх фото; FLUX-ілюстрація лишається
# запасною (без фото). Фото — за темою сторінки (кластер) або темою H2 плитки (data-i), без повторів на сторінці.
# Файли — портретні 4:5 копії img/p/<id>-400/900(/1200).webp з галерей /proekty; srcset — лише ширини тієї ж пропорції.
TP = {  # пул: (id, проєкт)
    'int': [('1IPpJjg5VkUVC8', 'pidgirland'), ('1m9fVTTPjd6nQs', 'hoda-estate'), ('1S8L6r4oQFAg5G', 'hodos-villa'), ('16lBNXfCt8e2mO', 'pidgirland'),
            ('1FRa0FI6iMHK5L', 'hoda-estate'), ('13S65_x8RxCJgj', 'hodos-villa'), ('1PJG1j6uRAjFBk', 'pidgirland'), ('1-Lit8Tm15S9vl', 'hodos-villa'),
            ('1gwX4B45BcQ2Z-', 'petrivtsi-house'), ('1_AD69plhPISQt', 'petrivtsi-house'), ('16CJ3tcwMBWNLI', 'petrivtsi-house'), ('1eBjhdID0d53V5', 'petrivtsi-house')],
    'reno': [('1GnosovqCCjnAI', 'tetris-hall'), ('11wEIjh0kDHFtz', 'tetris-hall'), ('12KrNt488GVEue', 'tetris-hall'), ('1LAwiVE6-unSDY', 'tetris-hall'),
             ('1n0e2qfyf_vo9a', 'tetris-hall'), ('1pi5iAejdBaIhP', 'tetris-hall'), ('1C2WunUHvuF4y0', 'tetris-hall'), ('15mn_Or4V7WrFB', 'office-chicago')],
    'house': [('1xAsDsaceELcL9', 'smart-villa'), ('1g-E1m6cFJ9kvH', 'a-frame-house'), ('1kHF6cjS291puf', 'smart-villa'), ('1NHpLHf_OUr8fM', 'house-150'),
              ('1C16Cd6bvENPGL', 'smart-villa'), ('1DhAA8_vK0zo3E', 'a-frame-house'), ('1BQqqJb_OqPOz7', 'smart-villa'), ('1qeWnMdoeYieST', 'house-150')],
    'rest': [('1HL1J3k6Vl1nD-', 'monpark'), ('1pZgJUxqRJ7gaG', 'monpark'), ('15e6gUmfeplrU1', 'monpark'), ('1jKOiN3xyCjZCL', 'monpark'),
             ('1wwL33KrIFXK0p', 'monpark'), ('1OGn3TXnLkQenE', 'yacht-restaurant'), ('1f57D9TAv8lJgR', 'monpark'), ('1dCBMYs58M2hfy', 'yacht-restaurant')],
    'office': [('15mn_Or4V7WrFB', 'office-chicago'), ('16fKqdFifd2emf', 'office-chicago'), ('15PAZFo6btwfkp', 'office-chicago'), ('11Hotk9uWWN_pE', 'office-chicago'),
               ('172MXziiSXy2Bp', 'office-chicago'), ('175ItegntHAFeI', 'office-chicago'), ('1AuTOsj6bQ1y2f', 'office-chicago')],
    'resort': [('1GqqKXz4Ax1_cM', 'yablu-rest'), ('19seq_4AT9Kb4a', 'monpark'), ('13WiocWsjrHB4B', 'yablu-rest'), ('1jjk3ERcqKTGqZ', 'yablu-rest')],
    'kitchen': [('1mc8RMmncPstAS', 'pidgirland'), ('1uw4VaQ07oycO9', 'pidgirland'), ('11wEIjh0kDHFtz', 'tetris-hall'), ('1T8jacyJtIwFJS', 'petrivtsi-house'),
                ('1sY3ElRa0yzCXw', 'petrivtsi-house')],
    'bath': [('1LAwiVE6-unSDY', 'tetris-hall'), ('1zCpl2Feuh3xlW', 'hoda-estate'), ('1FiLI9kKE-C87h', 'pidgirland'), ('1t4GTVS3iV3us6', 'hoda-estate'),
             ('1OR5i7-rm1k0MU', 'petrivtsi-house'), ('1Xdje8N1V14_0X', 'petrivtsi-house')],
    'salon': [('1Y-Fiyq963hsV9', 'dolls-salon'), ('1gI8TsO03lYAxp', 'dolls-salon')],
    # ландшафт (аудит фото 16.11.2026): спершу сади й тераси приватних будинків, тераси Monpark — запасні
    'land': [('1xAsDsaceELcL9', 'smart-villa'), ('1kHF6cjS291puf', 'smart-villa'), ('1BQqqJb_OqPOz7', 'smart-villa'), ('1Us4FZpRlnEsqf', 'house-150'),
             ('10Vn1KOXla-jyZ', 'smart-villa'), ('11aAO2oD99DpQ5', 'house-150'), ('19seq_4AT9Kb4a', 'monpark'), ('1I84S9MOrJrmtk', 'monpark')],
}
TP_PROJ = {  # slug: (назва, тип обʼєкта, реалізовано?) — статуси як у captions.py / CLAUDE.md
    'pidgirland': ('Pidgirland', 'house', 0), 'hoda-estate': ('Hoda Estate', 'house', 0), 'hodos-villa': ('Hodos Villa', 'villa', 0),
    'tetris-hall': ('Tetris Hall', 'flat', 1), 'office-chicago': ('Office Chicago', 'office', 1), 'smart-villa': ('Smart Villa', 'villa', 0),
    'a-frame-house': ('A-Frame House', 'house', 0), 'house-150': ('House 150', 'house', 0), 'monpark': ('Monpark', 'rest', 1),
    'yacht-restaurant': ('Yacht Restaurant', 'rest', 0), 'yablu-rest': ('Yablu Rest', 'lounge', 0), 'dolls-salon': ('Dolls Salon', 'salon', 1),
    'kitana-beach': ('Kitana Beach', 'beach', 0), 'petrivtsi-house': ('Petrivtsi House', 'house', 0),
    'usa-house': ('USA House', 'house', 0), 'edelweiss': ('Edelweiss', 'flat', 0),  # кадри hero hx-int3 / hx-reno3 (20.12.2026)
}
TP_WORD = {  # тип обʼєкта мовою сторінки
    'house': dict(uk='будинок', ru='дом', en='house', es='casa', zh='住宅', pl='dom', de='Haus', fr='maison', pt='moradia', ar='منزل'),
    'villa': dict(uk='вілла', ru='вилла', en='villa', es='villa', zh='别墅', pl='willa', de='Villa', fr='villa', pt='villa', ar='فيلا'),
    'flat': dict(uk='квартира', ru='квартира', en='apartment', es='apartamento', zh='公寓', pl='mieszkanie', de='Wohnung', fr='appartement', pt='apartamento', ar='شقة'),
    'office': dict(uk='офіс', ru='офис', en='office', es='oficina', zh='办公室', pl='biuro', de='Büro', fr='bureau', pt='escritório', ar='مكتب'),
    'rest': dict(uk='ресторан', ru='ресторан', en='restaurant', es='restaurante', zh='餐厅', pl='restauracja', de='Restaurant', fr='restaurant', pt='restaurante', ar='مطعم'),
    'lounge': dict(uk='зона відпочинку', ru='зона отдыха', en='lounge', es='zona de descanso', zh='休闲区', pl='strefa wypoczynku', de='Lounge', fr='espace détente', pt='zona de descanso', ar='منطقة استراحة'),
    'beach': dict(uk='пляжний комплекс у Бодрумі', ru='пляжный комплекс в Бодруме', en='beach resort in Bodrum', es='complejo de playa en Bodrum',
                  zh='博德鲁姆海滩度假村', pl='kompleks plażowy w Bodrum', de='Strandresort in Bodrum', fr='complexe balnéaire à Bodrum', pt='resort de praia em Bodrum', ar='منتجع شاطئي في بودروم'),
    'bathroom': dict(uk='ванна кімната', ru='ванная комната', en='bathroom', es='baño', zh='浴室', pl='łazienka', de='Badezimmer', fr='salle de bain', pt='casa de banho', ar='حمام'),
    'kitchen': dict(uk='кухня', ru='кухня', en='kitchen', es='cocina', zh='厨房', pl='kuchnia', de='Küche', fr='cuisine', pt='cozinha', ar='مطبخ'),
    'lobby': dict(uk='лобі комплексу в Бодрумі', ru='лобби комплекса в Бодруме', en='resort lobby in Bodrum', es='vestíbulo del complejo en Bodrum',
                  zh='博德鲁姆度假村大堂', pl='lobby kompleksu w Bodrum', de='Lobby des Resorts in Bodrum', fr='hall du complexe à Bodrum', pt='átrio do resort em Bodrum', ar='ردهة المنتجع في بودروم'),
    'salon': dict(uk='салон краси', ru='салон красоты', en='beauty salon', es='salón de belleza', zh='美容院', pl='salon urody', de='Schönheitssalon', fr='salon de beauté', pt='salão de beleza', ar='صالون تجميل'),
}
TP_PAGE = {'design': 'int', 'furnishing': 'int', 'renovation': 'reno', 'construction': 'house', 'landscape': 'land', 'resort': 'resort',
           'restaurant': 'rest', 'office': 'office', 'calculator': 'reno'}
TP_KEY = {'rs': 'rest', 'of': 'office', 'tr': 'resort', 'la': 'land', 'ki': 'kitchen', 'ba': 'bath', 'pl': 'bath', 'cs': 'salon',
          'ho': 'house', 'bw': 'house', 'ac': 'house', 'fl': 'reno', 're': 'reno', 'de': 'int', 'fu': 'int', 'pm': 'int'}
TP_MIX = ['int', 'reno', 'house', 'rest', 'office', 'land']  # головні, послуги, про студію, контакти, портфоліо — по черзі з різних тем
TP_RX = re.compile(r'<img class="ux-tp"[^>]*>')


def _tp_page():
    out = {}
    c = i18n.clusters()
    for k, cat in TP_PAGE.items():
        for p in c.get(k, {}).values():
            out[i18n.path_to_file(p)] = cat
    for p in LIGHT_BIZ:
        for q in set((i18n.cluster_of(p) or {}).values()) | {p}:
            out[i18n.path_to_file(q)] = 'office'
    for p in LIGHT_EXTRA:
        if p not in LIGHT_BIZ and ('remont' in p or 'stoimost' in p):
            for q in set((i18n.cluster_of(p) or {}).values()) | {p}:
                out[i18n.path_to_file(q)] = 'rest' if 'restor' in p else 'reno'
    return out


TP_PAGES = _tp_page()


def _tp_files(pid, _c={}):
    """Копії тієї ж пропорції, що й 900-копія: [(ширина в назві, w, h), …] за зростанням."""
    if pid not in _c:
        from PIL import Image
        d = os.path.join(ROOT, 'img/p')
        base = Image.open(os.path.join(d, f'{pid}-900.webp')).size
        ws = []
        for f in os.listdir(d):
            x = re.fullmatch(re.escape(pid) + r'-(\d+)\.webp', f)
            if x:
                sz = Image.open(os.path.join(d, f)).size
                if abs(sz[0] / sz[1] - base[0] / base[1]) < .02:
                    ws.append((int(x.group(1)),) + sz)
        _c[pid] = sorted(ws)
    return _c[pid]


def _tp_lin(span, cols, gap, a, b):
    """Ширина плитки зі span з 12 колонок, коли ширина сітки = a·vw + b: (a', b') для calc()."""
    k = span / 12
    return a * k, b * k - gap * 11 * k + gap * (span - 1)


def _tp_sizes(sp, f=1.0):
    """sizes плитки: модель «LIGHT-сітки» (site-chrome.v1.css): сітка = 100vw − 32 до 1080, 1048 px до 1366, далі --cw − 2rem;
    gap 10 / 12 (з 760) / 14 px (з 1367); span — --s2/--s3/--s4/--s6 або 12/N. Коротко (бюджет HTML 64 КБ): vw з 1 знаком."""
    fs = f if isinstance(f, tuple) else (f,) * 4  # поправка на обрізку: телефон, 760–1366, 1367–2199, ≥ 2200

    def cl(a, b, f=1.0):
        a, b = a * f, b * f
        if not a:
            return f'{b:.0f}px'
        v = f'{a * 100:.1f}'.rstrip('0').rstrip('.')
        return f'calc({v}vw {"+" if b >= 0 else "-"} {abs(b):.0f}px)'
    # 760–1366: формула 3 у ряд (з 1100 — 4 у ряд, файл трохи більший; коротше — бюджет HTML 64 КБ)
    out = [f'(max-width:759px) {cl(*_tp_lin(sp[2], 2, 10, 1, -32), fs[0])}', f'(max-width:1366px) {cl(*_tp_lin(sp[3], 3, 12, 1, -32), fs[1])}',
           # з 1367: --cw − 2rem ≈ .6vw + 336 − 2(.5025vw + 9.14) = .59vw + 317.7
           cl(*_tp_lin(sp[4], 4, 14, .59, 317.7), fs[2])]  # з 2200 (6 у ряд) — та сама формула: файл трохи більший, зате коротше (бюджет HTML)
    if sp.get(6, 2) / 6 > sp[4] / 4 + .01 or fs[3] > fs[2] + .04:  # з 2200 плитка ширша, ніж у 4 в ряд (неповний ряд 6-колонки: 2 плитки по пів ряду
        out[-1] = f'(max-width:2199px) {out[-1]},{cl(*_tp_lin(sp[6], 6, 14, .59, 317.7), fs[3])}'  # ≈ 905 px на 2560, а sizes давав 448 px — аудит фото 16.11.2026)
    return ','.join(out)


# Широкі плитки (warn-fix 16.11.2026): плитка з фіксованою висотою з 760 px на пів ряду — кадр ~1.7–2.4:1, портрет 4:5 там видно на 40–45 %.
# Модель кадру плитки (site-chrome.v1.css «LIGHT-сітка»): ширина — як у _tp_sizes, висота — 4:5 (16:10 на весь ряд) до 760,
# далі clamp(15rem, 22vw | 15vw з 2200, 26rem). Плитка, де 4:5 втрачає > 45 % кадру хоч на одній ширині, бере кадр 4:3 того ж фото
# (img/p/tl-<id>-600…1600, tools/img/crops.json → originals.py) або альбомне фото з пулу.
TP_W = (360, 402, 430, 760, 820, 1024, 1099, 1100, 1280, 1440, 1920, 2199, 2200, 2560)


def _tp_aspect(W, sp):
    rem = 16 if W < 1367 else min(24, max(16, .005025 * W + 9.14))
    g = W - 32 if W < 1080 else 1048 if W < 1367 else min(2400, max(1080, .6 * W + 336)) - 2 * rem
    gap = 10 if W < 760 else 12 if W < 1367 else 14
    c = 2 if W < 760 else 3 if W < 1100 else 4 if W < 2200 else 6
    if W < 760:
        return 1.6 if sp[2] == 12 else .8
    s = sp[c]
    return ((g - 11 * gap) * s / 12 + gap * (s - 1)) / min(26 * rem, max(15 * rem, (.22 if W < 2200 else .15) * W))


def _tp_loss(a, sp):
    return max(1 - min(a / x, x / a) for x in (_tp_aspect(W, sp) for W in TP_W))


def _tp_factors(a, sp):
    """Поправка sizes на обрізку cover по діапазонах _tp_sizes: файл ширший за кадр, коли фото ширше за плитку."""
    rng = ((0, 759), (760, 1366), (1367, 2199), (2200, 9999))
    fs = (max([1.0] + [a / _tp_aspect(W, sp) for W in TP_W if lo <= W <= hi]) for lo, hi in rng)
    return tuple(round(f, 2) if f >= 1.05 else 1.0 for f in fs)  # < 5 % — без поправки (коротше; браузер і так бере файл із запасом)


def _tp_wide(sp):
    return bool(sp) and _tp_loss(.8, sp) > .45


def _tp_ar(pid):
    _, w, h = _tp_files(pid)[-1]
    return w / h


def _tp_narrow(pid, sp):
    """Плитка широка лише з 760/1100 px (--s3/--s4/--s6), а на телефоні — звичайна пів ряду 4:5: кадр 4:3 tl-<id> там обрізаний на ~40 %
    і за DPR 3 тягнув 1200w (140–185 КБ замість 35–60 КБ; аудит швидкості 18.11.2026). data-pn="<id>:<ширини>@<до px>|<sizes>" —
    site-chrome.v1.js на вужчому вікні бере портретну копію того ж фото (AVIF — data-avn, ставить деплой tools/img/picture.py);
    типове — data-p="tl-<id>:<ширини>*" = data-pn="<id>:600,900,1200@759|calc(50vw - 21px)"."""
    if not pid.startswith('tl-') or not sp:
        return ''
    base = pid[3:]
    if not os.path.exists(os.path.join(ROOT, f'img/p/{base}-900.webp')):
        return ''
    fs = _tp_files(base)
    if not all(n == w for n, w, h in fs):
        return ''
    a = fs[-1][1] / fs[-1][2]
    fit = lambda W: 1 - min(a / _tp_aspect(W, sp), _tp_aspect(W, sp) / a) <= .3  # портрет у цьому кадрі видно щонайменше на 70 %
    top = 0
    for hi in (759, 1099):
        if all(fit(W) for W in TP_W if W <= hi):
            top = hi
    if not top:
        return ''
    sz = _tp_sizes(sp, _tp_factors(a, sp)).split(',')
    sz = sz[0].split(') ', 1)[1] if top == 759 else sz[0] + ',' + sz[1].split(') ', 1)[1]
    ws = [n for n, w, h in fs if n >= 400]
    if top == 759 and sz == 'calc(50vw - 21px)' and {600, 900, 1200} <= set(ws):
        return '*'  # типовий випадок — зірочка в кінці data-p (бюджет HTML 64 КБ): та сама <id> без tl-, 600/900/1200, пів ряду телефона
    return f' data-pn="{base}:{",".join(map(str, ws))}@{top}|{sz}"'


def _tp_img(pid, slug, lang, sp, eager=False, wmin=400):
    name, kind, _ = TP_PROJ[slug]
    alt = f'{name} — {TP_WORD[kind].get(lang, TP_WORD[kind]["en"])}'  # коротко (бюджет HTML 64 КБ); статус і студія — на сторінці проєкту
    fs = [x for x in _tp_files(pid) if x[0] >= wmin]
    srcset = ','.join(f'/img/p/{pid}-{n}.webp {w}w' for n, w, h in fs)
    sp = sp or {2: 12, 3: 12, 4: 12, 6: 12}
    _, w, h = fs[-1]
    mid = next((x for x in fs if x[0] >= 900), fs[-1])[0]
    f = _tp_factors(w / h, sp)  # альбомне фото у вужчій плитці обрізається з боків — файл ширший за плитку
    # перший ряд під hero — eager (src); решта — data-srcset без src: вантажить site-chrome.v1.js лише при наближенні прокрутки (~350 px),
    # а не за ~1250 px, як нативний lazy Chrome на телефоні (Михайло 08.11.2026); без JS плитки й так без фото (.ux-tp — лише в .js)
    # Відкладене — коротко (бюджет HTML 64 КБ): data-p="<id>:<ширини>" → srcset /img/p/<id>-<w>.webp <w>w (JS; ширина в назві = ширина файла)
    if eager:
        lead = f'src="/img/p/{pid}-{mid}.webp" srcset="{srcset}"'
    elif all(n == w for n, w, h in fs):
        nw = _tp_narrow(pid, sp)
        lead = f'data-p="{pid}:{",".join(str(n) for n, w, h in fs)}{nw if nw == "*" else ""}"' + (nw if nw != '*' else '')
    else:
        lead = f'data-srcset="{srcset}"'
    # eager-ряд — fetchpriority="low": на телефоні він під першим екраном і не має відбирати канал у LCP-фото hero (preload high;
    # HTTP/2 Cloudflare віддає спершу його), на ПК різниці не видно (аудит швидкості 16.11.2026)
    return (f'<img class="ux-tp" {lead} sizes="{_tp_sizes(sp, f)}"{' loading="eager" fetchpriority="low"' if eager else ''} '
            f'width="{w}" height="{h}" alt="{html.escape(alt)}">')


# Тизери сцен «Ресторан з нуля» / «Комплекс відпочинку» (restaurant.py / resort.py: section.rp-teaser) — велике фото проєкту
# (телефон — 4:3 над текстом; з 760 px — ліва колонка 1.15fr поруч із текстом, gap 2rem), lazy.
TZ = {'rs': ('1jKOiN3xyCjZCL', 'monpark'), 'rp': ('1DeOWG4OI6VU89', 'kitana-beach')}
TZ_RX = re.compile(r'<img class="ux-tz"[^>]*>(?:<noscript><img class="ux-tz"[^>]*></noscript>)?')
TZ_SIZES = '(max-width:759px) calc(100vw - 32px), (max-width:1079px) calc(53.5vw - 35px), (max-width:1366px) 542px, calc(30.8vw + 155px)'


def _teasers(m, lang):
    def add(x):
        pid, slug = TZ['rs' if 'rs-teaser' in x.group(1) else 'rp']
        img = _tp_img(pid, slug, lang, None, wmin=900).replace('class="ux-tp"', 'class="ux-tz" decoding="async"')
        w, h = map(int, re.search(r'width="(\d+)" height="(\d+)"', img).groups())
        f = max(1.0, round(w / h * .75, 2))  # кадр 4:3: ширше фото обрізається з боків
        sz = TZ_SIZES if f == 1 else ','.join(f'{q} {v}' for q, v in (
            ('(max-width:759px)', f'calc({100 * f:.0f}vw - {32 * f:.0f}px)'), ('(max-width:1079px)', f'calc({53.5 * f:.0f}vw - {35 * f:.0f}px)'),
            ('(max-width:1366px)', f'{542 * f:.0f}px'), ('', f'calc({30.8 * f:.0f}vw + {155 * f:.0f}px)'))).strip()
        img = re.sub(r'sizes="[^"]*"', f'sizes="{sz}"', img)
        img = re.sub(r'data-p="([^:"]+):([\d,]+)"', lambda y: 'data-srcset="' + ','.join(f'/img/p/{y.group(1)}-{v}.webp {v}w' for v in y.group(2).split(',')) + '"', img)
        src = re.search(r'/img/p/[^ ]+-900\.webp', img).group(0)  # без JS (тизер видно й без нього) — одне фото 900w
        alt = re.search(r'alt="([^"]*)"', img).group(1)  # той самий опис, що й у основного фото (seo.py: змістовне фото без alt)
        return x.group(0) + img + f'<noscript><img class="ux-tz" src="{src}" width="{w}" height="{h}" alt="{alt}" loading="lazy"></noscript>'
    return re.sub(r'<section class="(rp-teaser(?: rs-teaser)?)"><div class="w">', add, m)


# ── Фото hero на лендингах і основних сторінках без нього (Михайло 08.11.2026): головні (9 мов), services/about/contact/portfolio
# вже мають .hx (rich.py); тут — сторінки LIGHT з <div class="w hero"> (лендинги послуг усіх мов). Велике фото проєкту CAS за темою
# сторінки (TP_PAGES), hero лишається тим самим (H1 + рядок + 2 кнопки) поверх градієнта. Телефон (≤767) — кадр 4:5 hxm-<тема>,
# висота ≤ 125vw (≤ 4:5, тож sizes = 100vw без поправки на обрізку) і ≤ 62svh; ПК — 2:1 hx-<тема>, висота ≤ min(60vh, 50vw, 36rem).
# Фото — LCP: eager + fetchpriority="high" (одне на сторінку), preload з media ставить chrome.head_extras. Кадри — tools/img/crops.json
# (tools/img/originals.py, q62 + легке згладжування: −30 % ваги). sizes не пишемо — за замовчуванням 100vw (бюджет HTML 64 КБ).
CROPS = json.load(open(os.path.join(ROOT, 'tools/img/crops.json'), encoding='utf-8'))
HERO = {'int': 'pidgirland', 'house': 'petrivtsi-house', 'reno': 'tetris-hall', 'rest': 'monpark', 'office': 'office-chicago',
        'resort': 'yablu-rest', 'land': 'monpark', 'bath': 'hoda-estate', 'kitchen': 'pidgirland',
        'office2': 'office-chicago', 'rest2': 'monpark', 'hotel': 'kitana-beach', 'reno2': 'tetris-hall', 'banya': None, 'glamp': None, 'lstk': None, 'modul': None, 'house2': None, 'land2': None,
        # 20.12.2026 (Михайло: «Використай всі фото що ми вже на генерували для сайту, вибери найкращі»): ще рендери проєктів CAS для довгого хвоста
        # (міста, ЖК — по черзі, HERO_ROT) і 8 кадрів Higgsfield 18.12 (тека «CAS сайт — нові кадри для Dot»; AI-візуалізації — alt з HERO_VIS)
        'int2': 'hodos-villa', 'int3': 'usa-house', 'int4': 'hodos-villa', 'reno3': 'edelweiss',
        'arch': None, 'build': None, 'reno4': None, 'land3': None, 'design': None, 'kompl': None, 'resort2': None, 'hotel2': None}
# лазня й глемпінг (29.11.2026, зауваги координатора сайту: на першому екрані була вітальня, не за темою) — кадри банку зображень
# (AI-візуалізації, не проєкти CAS: src "bank/…" у crops.json), тож alt — «Візуалізація: …» мовою сторінки, без назви проєкту
HERO_VIS = {
    # будівництво й ландшафт (17.12.2026, Михайло: «де треба змінити картинки»): був інтерʼєр Petrivtsi House і фасад ресторану Monpark
    'house2': dict(uk='Візуалізація: двоповерховий будинок з дубовим фасадом і терасою', ru='Визуализация: двухэтажный дом с дубовым фасадом и террасой',
                   en='Visualization: two-storey house with an oak façade and terrace', es='Visualización: casa de dos plantas con fachada de roble y terraza',
                   zh='效果图：带橡木外立面和露台的两层住宅', pl='Wizualizacja: piętrowy dom z dębową elewacją i tarasem',
                   de='Visualisierung: zweigeschossiges Haus mit Eichenfassade und Terrasse', fr='Visualisation : maison à étage avec façade en chêne et terrasse',
                   pt='Visualização: casa de dois pisos com fachada de carvalho e terraço', ar='تصور: منزل من طابقين بواجهة من خشب البلوط وشرفة'),
    # 8 кадрів Higgsfield 18.12 (20.12.2026, Михайло: «вибери найкращі» з уже згенерованих): src bank/site1812-<NN> у crops.json
    'arch': dict(uk='Візуалізація: фасад одноповерхового будинку з навісом для авто на заході сонця', ru='Визуализация: фасад одноэтажного дома с навесом для авто на закате', en='Visualization: single-storey house façade with a carport at sunset', es='Visualización: fachada de casa de una planta con cochera al atardecer', zh='效果图：日落时带车棚的单层住宅立面', pl='Wizualizacja: elewacja parterowego domu z wiatą garażową o zachodzie słońca', de='Visualisierung: Fassade eines eingeschossigen Hauses mit Carport bei Sonnenuntergang', fr='Visualisation : façade de maison de plain-pied avec carport au coucher du soleil', pt='Visualização: fachada de moradia térrea com telheiro para carro ao pôr do sol', ar='تصور: واجهة منزل من طابق واحد مع مظلة سيارات عند الغروب'),
    'build': dict(uk='Візуалізація: коробка будинку з газоблоку на етапі перекриття', ru='Визуализация: коробка дома из газоблока на этапе перекрытия', en='Visualization: aerated-concrete house shell at the slab stage', es='Visualización: estructura de casa de bloque de hormigón celular en la fase del forjado', zh='效果图：加气混凝土砌块住宅主体结构，楼板施工阶段', pl='Wizualizacja: stan surowy domu z betonu komórkowego na etapie stropu', de='Visualisierung: Rohbau aus Porenbeton in der Deckenphase', fr='Visualisation : gros œuvre en béton cellulaire au stade de la dalle', pt='Visualização: estrutura de moradia em betão celular na fase da laje', ar='تصور: هيكل منزل من الخرسانة الخلوية في مرحلة السقف'),
    'reno4': dict(uk='Візуалізація: вітальня після ремонту з дубовою підлогою й рейковою стіною', ru='Визуализация: гостиная после ремонта с дубовым полом и реечной стеной', en='Visualization: living room after renovation with oak floors and a slatted wall', es='Visualización: salón reformado con suelo de roble y pared de listones', zh='效果图：装修后的客厅，橡木地板与木格栅墙', pl='Wizualizacja: salon po remoncie z dębową podłogą i ścianą z lameli', de='Visualisierung: Wohnzimmer nach der Renovierung mit Eichenboden und Lamellenwand', fr='Visualisation : séjour rénové avec parquet en chêne et mur à tasseaux', pt='Visualização: sala renovada com soalho de carvalho e parede ripada', ar='تصور: غرفة معيشة بعد التجديد بأرضية من خشب البلوط وجدار بشرائح خشبية'),
    'land3': dict(uk='Візуалізація: двір з газоном, туями й літньою кухнею', ru='Визуализация: двор с газоном, туями и летней кухней', en='Visualization: backyard with a lawn, thujas and an outdoor kitchen', es='Visualización: patio con césped, tuyas y cocina exterior', zh='效果图：带草坪、侧柏和户外厨房的庭院', pl='Wizualizacja: podwórze z trawnikiem, tujami i kuchnią letnią', de='Visualisierung: Garten mit Rasen, Thujen und Außenküche', fr='Visualisation : cour avec pelouse, thuyas et cuisine d’été', pt='Visualização: quintal com relvado, tuias e cozinha exterior', ar='تصور: فناء بعشب وأشجار الثويا ومطبخ خارجي'),
    'design': dict(uk='Візуалізація: планування, 3D-візуалізації й зразки матеріалів дизайн-проєкту', ru='Визуализация: планировка, 3D-визуализации и образцы материалов дизайн-проекта', en='Visualization: layout, 3D renders and material samples of a design project', es='Visualización: plano, renders 3D y muestras de materiales de un proyecto de diseño', zh='效果图：设计方案的平面图、3D 效果图与材料样板', pl='Wizualizacja: układ, wizualizacje 3D i próbki materiałów projektu', de='Visualisierung: Grundriss, 3D-Renderings und Materialmuster eines Designprojekts', fr='Visualisation : plan, rendus 3D et échantillons de matériaux d’un projet de design', pt='Visualização: planta, renders 3D e amostras de materiais de um projeto de design', ar='تصور: مخطط وصور ثلاثية الأبعاد وعينات مواد لمشروع تصميم'),
    'kompl': dict(uk='Візуалізація: укомплектований простір з меблями, світлом і декором', ru='Визуализация: укомплектованное пространство с мебелью, светом и декором', en='Visualization: a furnished space with furniture, lighting and decor', es='Visualización: espacio equipado con muebles, iluminación y decoración', zh='效果图：配齐家具、灯具与软装的空间', pl='Wizualizacja: wyposażona przestrzeń z meblami, oświetleniem i dekoracjami', de='Visualisierung: eingerichteter Raum mit Möbeln, Leuchten und Dekor', fr='Visualisation : espace aménagé avec mobilier, éclairage et déco', pt='Visualização: espaço equipado com móveis, iluminação e decoração', ar='تصور: مساحة مجهزة بالأثاث والإضاءة والديكور'),
    'resort2': dict(uk='Візуалізація: база відпочинку з будиночками й головним корпусом у Карпатах', ru='Визуализация: база отдыха с домиками и главным корпусом в Карпатах', en='Visualization: a Carpathian resort with cabins and a main lodge', es='Visualización: complejo con cabañas y edificio principal en los Cárpatos', zh='效果图：喀尔巴阡山中带小木屋和主楼的度假村', pl='Wizualizacja: ośrodek wypoczynkowy z domkami i budynkiem głównym w Karpatach', de='Visualisierung: Ferienanlage mit Hütten und Haupthaus in den Karpaten', fr='Visualisation : base de loisirs avec chalets et bâtiment principal dans les Carpates', pt='Visualização: estância com cabanas e edifício principal nos Cárpatos', ar='تصور: منتجع بأكواخ ومبنى رئيسي في جبال الكاربات'),
    'hotel2': dict(uk='Візуалізація: номер готелю з дерев’яною стіною й видом на гори', ru='Визуализация: номер отеля с деревянной стеной и видом на горы', en='Visualization: hotel room with a timber wall and a mountain view', es='Visualización: habitación de hotel con pared de madera y vistas a la montaña', zh='效果图：带木饰面墙和山景的酒店客房', pl='Wizualizacja: pokój hotelowy z drewnianą ścianą i widokiem na góry', de='Visualisierung: Hotelzimmer mit Holzwand und Bergblick', fr='Visualisation : chambre d’hôtel avec mur en bois et vue sur la montagne', pt='Visualização: quarto de hotel com parede de madeira e vista para a montanha', ar='تصور: غرفة فندقية بجدار خشبي وإطلالة على الجبال'),
    'land2': dict(uk='Візуалізація: сад із газоном, травами й басейном біля будинку', ru='Визуализация: сад с газоном, травами и бассейном у дома',
                  en='Visualization: garden with a lawn, grasses and a pool by the house', es='Visualización: jardín con césped, gramíneas y piscina junto a la casa',
                  zh='效果图：带草坪、观赏草和泳池的住宅花园', pl='Wizualizacja: ogród z trawnikiem, trawami i basenem przy domu',
                  de='Visualisierung: Garten mit Rasen, Gräsern und Pool am Haus', fr='Visualisation : jardin avec pelouse, graminées et piscine près de la maison',
                  pt='Visualização: jardim com relvado, gramíneas e piscina junto à casa', ar='تصور: حديقة بعشب ونباتات زينة ومسبح بجوار المنزل'),
    # металокаркас і модульний будинок (30.11.2026, Михайло «так»: на першому екрані була вітальня) — кадри банку: steel-frame-house/10, minimal-house-build/05
    'lstk': dict(uk='Візуалізація: двоповерховий будинок на металокаркасі ввечері', ru='Визуализация: двухэтажный дом на металлокаркасе вечером',
                 en='Visualization: two-storey steel-frame house at dusk', es='Visualización: casa de dos plantas con estructura de acero al atardecer',
                 zh='效果图：黄昏时的两层轻钢结构住宅', pl='Wizualizacja: dwukondygnacyjny dom o konstrukcji stalowej o zmierzchu',
                 de='Visualisierung: zweigeschossiges Stahlrahmenhaus in der Abenddämmerung', fr='Visualisation : maison à ossature métallique sur deux niveaux au crépuscule',
                 pt='Visualização: casa de dois pisos em estrutura metálica ao entardecer', ar='تصور: منزل من طابقين بهيكل فولاذي عند الغسق'),
    'modul': dict(uk='Візуалізація: одноповерховий мінімалістичний будинок увечері', ru='Визуализация: одноэтажный минималистичный дом вечером',
                  en='Visualization: single-storey minimalist house at dusk', es='Visualización: casa minimalista de una planta al atardecer',
                  zh='效果图：黄昏时的单层极简住宅', pl='Wizualizacja: parterowy minimalistyczny dom o zmierzchu',
                  de='Visualisierung: eingeschossiges minimalistisches Haus in der Abenddämmerung', fr='Visualisation : maison minimaliste de plain-pied au crépuscule',
                  pt='Visualização: casa minimalista térrea ao entardecer', ar='تصور: منزل بسيط من طابق واحد عند الغسق'),
    'banya': dict(uk='Візуалізація: сауна й купіль у домашньому спа', ru='Визуализация: сауна и купель в домашнем спа',
                  en='Visualization: sauna and plunge pool in a home spa', es='Visualización: sauna y piscina en un spa doméstico',
                  zh='效果图：家庭水疗中的桑拿房与泳池', pl='Wizualizacja: sauna i basen w domowym spa', de='Visualisierung: Sauna und Tauchbecken im privaten Spa',
                  fr='Visualisation : sauna et bassin dans un spa privé', pt='Visualização: sauna e piscina num spa doméstico', ar='تصور: ساونا ومسبح في سبا منزلي'),
    'glamp': dict(uk='Візуалізація: купол глемпінгу з терасою й чаном увечері', ru='Визуализация: купол глэмпинга с террасой и чаном вечером',
                  en='Visualization: glamping dome with a terrace and hot tub at dusk', es='Visualización: domo de glamping con terraza y jacuzzi al atardecer',
                  zh='效果图：黄昏时带露台和热水浴缸的豪华露营球形帐篷', pl='Wizualizacja: kopuła glampingowa z tarasem i balią o zmierzchu',
                  de='Visualisierung: Glamping-Kuppel mit Terrasse und Badezuber in der Abenddämmerung',
                  fr='Visualisation : dôme de glamping avec terrasse et bain nordique au crépuscule',
                  pt='Visualização: cúpula de glamping com terraço e banheira ao entardecer', ar='تصور: قبة تخييم فاخر مع شرفة وحوض ساخن عند الغسق'),
}
# ванні й кухні (18.11.2026: на лендингах ремонту ванної був кадр спальні Tetris Hall) — власні кадри hx-/hxm-bath, hx-/hxm-kitchen
# (tools/img/crops.json); alt — назва проєкту + кімната, а не тип обʼєкта
HERO_ROOM = {'bath': 'bathroom', 'kitchen': 'kitchen', 'hotel': 'lobby', 'int4': 'kitchen'}
# другий кадр тієї ж теми (18.11.2026: офіси, ресторани й готелі показували вітальню Pidgirland — основний кадр теми вже в галереї
# сторінки, а запасна тема була чужою): офіс — робочі місця Office Chicago (hx-office2), ресторан — зала Monpark (hx-rest2),
# готель — лобі Kitana Beach (hx-hotel). Запасний кадр — лише з цього ланцюжка (жодної вітальні на офісі чи ресторані).
# Ремонт (reno) — вітальня-їдальня Tetris Hall замість спальні; якщо вона вже на сторінці — стіна з ТВ-нішею Tetris Hall (hx-reno2).
HERO_ALT = {'office': ['office2'], 'rest': ['rest2'], 'hotel': ['rest2', 'rest'], 'reno': ['reno2'], 'banya': ['house2'], 'glamp': ['resort'], 'lstk': ['house2'], 'modul': ['house2'], 'house2': ['house'], 'land2': ['land'],
            'int2': ['int'], 'int3': ['int'], 'int4': ['int'], 'reno3': ['reno2'], 'reno4': ['reno2'], 'arch': ['house2'], 'build': ['house2'],
            'land3': ['land2'], 'design': ['int'], 'kompl': ['int'], 'resort2': ['resort'], 'hotel2': ['hotel', 'rest2']}
HERO_NEW = {'house': 'house2', 'land': 'land2'}  # тема → новий кадр (нова назва файлу: /img кешується на рік)
# Тема першого кадру за сторінкою (uk-шлях; решта мов — через кластер i18n), 20.12.2026: кадри Higgsfield 18.12 «куди ставити»
# (презентація для Dot) — архітектура, будівництво, дизайн-проєкт, комплектація, база відпочинку, готель, ландшафт
HERO_PAGE = {'/proektuvannia-budynku-kyiv': 'arch', '/budivnytstvo-budynkiv-kyiv': 'build',
             '/dyzain-interieru-kyiv': 'design', '/vartist-dyzainu-interieru-kyiv': 'design', '/dyzainer-interieru-kyiv': 'design',
             '/komplektatsiia-pid-kliuch-kyiv': 'kompl', '/mebliuvannia-kvartyry-kyiv': 'kompl',
             '/baza-vidpochynku-pid-klyuch': 'resort2', '/dyzain-hotelu-kyiv': 'hotel2', '/landshaftnyi-dyzain-kyiv': 'land3'}
# Довгий хвіст (міста, ЖК, FAQ…): замість одного кадру на 40–47 сторінках — кілька, по черзі за сторінкою (той самий кадр у всіх мовах)
HERO_ROT = {'int': ('int', 'int2', 'int3', 'int4'), 'reno': ('reno', 'reno3', 'reno4')}


def _uk_path(rel):
    p = '/' + rel[:-5]
    m = i18n.cluster_of(p) or {}
    return m.get('uk', p)


HXL_RX = re.compile(r'<div class="hxl"><picture class="hx-bg">.*?</picture>\n?', re.S)


# Довгий хвіст (Михайло 09.11.2026): міста, ЖК, FAQ, решта лендингів і службових сторінок з <div class="w hero"> без фото
# (крім статей блогу й /proekty) — те саме фото hero; тема — за адресою сторінки (_cat_guess), фото на сторінці не повторюється.
CAT_RX = (('banya', r'lazn|(?:^|-)ban(?:i|ya)(?:-|$)|sauna'),  # лазня/баня/сауна — до 'house' (budivn/stroit)
          ('glamp', r'hlempin|glemping|glamping'),
          ('lstk', r'metalokarkas|metallokarkas|steel-frame'),  # металокаркас — до 'house' (budynok/dom)
          ('modul', r'modul'),  # модульний будинок 10 мов (modulnyi, modular, modulhaus, modulaire, modulowy)
          ('hotel', r'hotel|gostinits'),
          ('rest', r'restor|restaur|kafe|yacht'),
          ('bath', r'(?:^|-)(?:vann|bano|sanvuz|sanuz)|bathroom|banho|lazienk|badsan|badezimmer|salle-de-bain'),  # не «-uvannia»
          ('kitchen', r'kukhn|kuhn|kitchen|cocina|cozinha|cuisine|kuech|kuchni'),
          ('office', r'ofis|offic|biznes|business|commerc|komerts|kommerch|lokal|gewerbe|shourum|magazin|negocio|commerce|oficina|objekteinr|fit-out|escritorio|comercia|lojas|shop-showroom|ladenbau'),
          ('int', r'(?:dyzain|dizayn)-i-remont-|^(?:faq|pytannya|voprosy|preguntas|blog)|interi|wnetrz|innenarch|dyzain|dizayn'),
          ('reno', r'remont|renov|reform|remodela|sanier|ausbau|kapital|kosmet|chorn|chernov|pereplan|bryhad|brigad|crew|ekipa|handwerk|vanno|vannoy|bath|bano|lazienk|'
                   r'kukhn|kuhn|kitchen|cocina|cuisine|kuech|kuchni|nahliad|nadzor|zhk|pidriadn|podryad|contractor'),
          ('house', r'budyn|budivn|dom-|-dom|house|haus|casa|maison|karkas|modul|brus|gazob|proektuv|proektir|projekt-domu|rekonstr|stroit|conception'),
          ('int', r'.'))


def _cat_guess(rel):
    slug = re.sub(r'^(?:[a-z]{2}/)?', '', rel)[:-5]
    return next(c for c, rx in CAT_RX if re.search(rx, slug))


def _hero_photo(m, rel, lang):
    cat = TP_PAGES.get(rel) or (None if rel in LIGHT or HERO_SKIP.match(rel) or re.match(r'(?:[a-z]{2}/)?index\.html$', rel) else _cat_guess(rel))
    cat = HERO_NEW.get(cat, cat)
    if cat:
        up = _uk_path(rel)
        if up in HERO_PAGE:
            cat = HERO_PAGE[up]
        elif cat in HERO_ROT and rel not in LIGHT:
            import zlib
            cat = HERO_ROT[cat][zlib.crc32(up.encode()) % len(HERO_ROT[cat])]
    i = m.find('<div class="w hero">')
    if cat not in HERO or i < 0 or 'class="hx' in m[:i] or 'fetchpriority="high"' in m:
        return m
    e = _close(m, 'div', i)
    if e < 0:
        return m
    # тема без копій потрібної ширини (оригінал замалий: hxm-hotel — лише 600w, а телефону 402@3 треба ~1200w) — наступна з ланцюжка,
    # а не розмите фото першого екрана (аудит h-upscaled 18.11.2026)
    sharp_ok = lambda c: all(os.path.exists(os.path.join(ROOT, f'img/p/{f}.webp')) for f in (f'hxm-{c}-1200', f'hx-{c}-1600'))
    alt = HERO_ALT.get(cat)
    chain = [cat] + (alt or [x for x in ('int', 'reno', 'house', 'rest', 'office') if x != cat])
    for c in chain:
        if sharp_ok(c) and (rel in LIGHT or CROPS[f'img/p/hx-{c}']['src'].rsplit('/', 1)[1] not in m):
            cat = c  # без повторів (крім LIGHT): якщо джерело кадру вже є на сторінці — другий кадр теми (HERO_ALT), інакше — інша тема
            break
    if cat in HERO_VIS:
        alt = html.escape(HERO_VIS[cat].get(lang, HERO_VIS[cat]['en']))
    else:
        name, kind, _ = TP_PROJ[HERO[cat]]
        kind = HERO_ROOM.get(cat, kind)
        alt = html.escape(f'{name} — {TP_WORD[kind].get(lang, TP_WORD[kind]["en"])}')
    ss = lambda b, ws: ','.join(f'/img/p/{b}-{w}.webp {w}w' for w in ws if os.path.exists(os.path.join(ROOT, f'img/p/{b}-{w}.webp')))
    d = ss(f'hx-{cat}', (1200, 1600, 1920, 2400, 2560, 3000, 3200, 3840))  # ≥ 2000w — лише великі екрани (бюджет 450 КБ, tools/img/build.py)
    top = d.rsplit(' ', 1)[0].rsplit('-', 1)[1][:-5]
    pic = (f'<div class="hxl"><picture class="hx-bg"><source media="(max-width:767px)" srcset="{ss(f"hxm-{cat}", (600, 900, 1200))}">'
           f'<img src="/img/p/hx-{cat}-1600.webp" srcset="{d}" fetchpriority="high" width="{top}" height="{int(top) // 2}" alt="{alt}"></picture>\n')
    return m[:i] + pic + m[i:e] + '</div>' + m[e:]


def _unhero(s):
    x = HXL_RX.search(s)
    if not x:
        return s
    s = s[:x.start()] + s[x.end():]
    e = _close(s, 'div', x.start())  # hero
    return s[:e] + s[e + 6:] if e > 0 and s.startswith('</div>', e) else s


TP_GENERIC = {'re', 'de', 'fu', 'pm', 'fl', 'cs'}  # ключі-дії («ремонт», «дизайн», «меблі», «магазин/бізнес») — тема сторінки важливіша
# (аудит фото 16.11.2026: «Інтерʼєр, що працює на виручку» на ресторанах показував спальню Tetris Hall, «Меблі під ключ… магазинів» — салон краси)


def _tp_land(pid, sp):
    """Файл-база для широкої плитки: саме фото, якщо воно альбомне й велике, або його кадр 4:3 tl-<id>; None — не годиться."""
    for b in (pid, f'tl-{pid}'):
        if os.path.exists(os.path.join(ROOT, f'img/p/{b}-900.webp')) and _tp_files(b)[-1][1] >= 1200 and _tp_loss(_tp_ar(b), sp) <= .46:
            return b
    return None


def _tp_pick(cat, key, used, k, sp=None, own=frozenset()):
    gen = key in TP_GENERIC and cat != 'mix'
    order = [TP_KEY[key]] if key in TP_KEY and not gen else []
    order += [cat] if cat != 'mix' else [TP_MIX[(k + j) % len(TP_MIX)] for j in range(len(TP_MIX))]
    order += [TP_KEY[key]] if gen else []
    order += TP_MIX
    wide = _tp_wide(sp)
    # широка плитка — спершу фото з альбомним кадром тієї ж теми; пул вичерпано фото сторінки (портфоліо: стрічки показують усі
    # проєкти) — друге коло: без повтору між плитками, повтор зі стрічкою допустимий
    for taken in (lambda p: p in used, lambda p: p in used and p not in own):
        for need in ((True, False) if wide else (False,)):
            for c in order:
                for pid, slug in TP[c]:
                    if taken(pid):
                        continue
                    b = _tp_land(pid, sp) if need else pid
                    if b:
                        used.add(pid)
                        return b, slug
    return TP['int'][0]


SPAN_RX = re.compile(r'\sstyle="(?:--s[2346]:\d+;?)+"')
STRIP = [WB_RX, TP_RX, TZ_RX, SPAN_RX, re.compile(r'\sdata-i="[a-z0-9]{2}"'), re.compile(r'\sdata-c="[tsqglxhk]"'), re.compile(r'\sdata-a(?:="[si]")?(?=[\s>])'),
         re.compile(r'\sdata-xs="[^"]*"'), re.compile(r'\sdata-cn="\d+"'), re.compile(r'\sdata-ql(?=[\s>])'), CALC_RX,
         re.compile(r' data-x[ghpd](?=[\s/>])')]  # маркери :has() з chrome.has_marks (ставить chrome.apply() заново)
UNWRAP = re.compile(r'<div data-c="l">(<(ul|ol)>.*?</\2>)</div>', re.S)
REST_RX = re.compile(r'<span class="ux-rest">(.*?)</span>(?=</p>)', re.S)  # друга частина ліду hero (_lead_rest)

H2_RX = re.compile(r'<h2((?:\s+id="[^"]*")?)>(.*?)</h2>', re.S)
H3_RX = re.compile(r'(<div class="card"><h3)>(.*?</h3>)', re.S)
GUAR_RX = re.compile(r'(<div class="ab-guar">)(.*?)(</div></div>\s*(?:<p|</section>))', re.S)
SEC_RX = re.compile(r'(<section((?:\s+id="[^"]*")?)>\s*<div class="(w(?: txt)?)")(>)(.*?)(</div>\s*</section>)', re.S)
KOROTKO = re.compile(r'коротко|кратко|in short|summary|w skrócie|en bref|kurz', re.I)


def _icons(m):
    """data-i на <h2> секцій (лише без класів/стилів: свої заголовки головних сторінок не чіпаємо) і <h3> карток."""
    def h2(x):
        if 'id="bz-h"' in x.group(1):  # блок «Будинок з нуля» має власну шапку
            return x.group(0)
        return f'<h2{x.group(1)} data-i="{icon(x.group(2))}">{x.group(2)}</h2>'
    m = H2_RX.sub(h2, m)
    m = H3_RX.sub(lambda x: f'{x.group(1)} data-i="{icon(x.group(2))}">{x.group(2)}', m)
    m = GUAR_RX.sub(lambda x: x.group(1) + re.sub(r'<div><h3>(.*?</h3>)', lambda y: f'<div><h3 data-i="{icon(y.group(1))}">{y.group(1)}', x.group(2))
                    + x.group(3), m)
    return m


H2I_RX = re.compile(r'<h2\b[^>]*?( data-i="[a-z0-9]+")[^>]*>')
OPEN_RX = re.compile(r'<(?:section|div class="w(?:\s[^"]*)?")[^>]*>')


def _h2_tiles_only(m):
    """Іконка біля H2 — лише в плитках (контейнер з data-c="x": там вона ж ключ ілюстрації плитки); у звичайних заголовках секцій
    іконок немає, і запасного ромба теж (Михайло 06.11.2026, unslop: «іконки над H2 — лише на плитках»). Іконки карток (h3) лишаються."""
    out, pos = [], 0
    for x in H2I_RX.finditer(m):
        prev = list(OPEN_RX.finditer(m, 0, x.start()))
        if prev and 'data-c="x"' in prev[-1].group(0):
            continue
        out.append(m[pos:x.start()] + x.group(0).replace(x.group(1), '', 1))
        pos = x.end()
    return ''.join(out) + m[pos:]


H2T_RX = re.compile(r'<h2\b([^>]*)>(.*?)</h2>', re.S)
XH_RX = re.compile(r'<h3 class="xh(?: ([^"]*))?"([^>]*)>(.*?)</h3>', re.S)


def _tile_h3(m):
    """Назва плитки (контейнер data-c="x") — H3 з класом xh, а не H2 (аудит 29.11.2026: на сторінках послуг 10–17 H2, з них більшість —
    підписи плиток; H2 лишаються заголовками секцій). Стилі й JS плиток ловлять :is(h2,.xh); strip() повертає H2 (ідемпотентно)."""
    out, pos = [], 0
    for x in H2T_RX.finditer(m):
        prev = list(OPEN_RX.finditer(m, 0, x.start()))
        if not (prev and 'data-c="x"' in prev[-1].group(0)):
            continue
        a = x.group(1)
        c = re.search(r'\sclass="([^"]*)"', a)
        if c:
            a = a[:c.start()] + a[c.end():]
            cls = 'xh ' + c.group(1)
        else:
            cls = 'xh'
        out.append(m[pos:x.start()] + f'<h3 class="{cls}"{a}>{x.group(2)}</h3>')
        pos = x.end()
    return ''.join(out) + m[pos:]


def _tile_unh3(m):
    """Зворотне до _tile_h3 (для strip())."""
    return XH_RX.sub(lambda x: f'<h2{(" class=" + chr(34) + x.group(1) + chr(34)) if x.group(1) else ""}{x.group(2)}>{x.group(3)}</h2>', m)

def _collapse_type(sid, cls, body):
    if 'zayavka' in sid or re.search(r'data-est|<table|<form|gd-slot|class="price"|class="bz', body):
        return None
    h2 = re.search(r'<h2[^>]*>(.*?)</h2>', body, re.S)
    if h2 and KOROTKO.search(plain(h2.group(1))):
        return None
    if len(re.findall(r'<details[ >]', body)) >= 7:
        return 'q'
    st = re.search(r'<ol class="steps">(.*?)</ol>', body, re.S)
    if st and st.group(1).count('</span></div></li>') >= 4 and len(plain(''.join(re.findall(r'<span>(.*?)</span></div></li>', st.group(1))))) > 260:
        return 's'
    if '<div class="grid">' in body and body.count('<div class="card">') >= 8:
        return 'g'
    if cls == 'w txt' and 'class="rel' not in body:
        txt = ''.join(re.findall(r'<(?:p|li)\b[^>]*>(.*?)</(?:p|li)>', body, re.S))
        if len(plain(txt)) > 420 and len(re.findall(r'<p\b', body)) >= 1:
            return 't'
    return None


# ── сітка плиток (03.11.2026, «блочність»): main — 12 колонок, плитка займає 12/N (N = 2 / 3 з 760 px / 4 з 1100 / 6 з 2200,
# CSS — «LIGHT-сітка» в site-chrome.v1.css). Тут — неповний останній ряд кожної серії плиток: його плитки ділять ряд порівну
# (style="--s2:12;--s4:6…" на секції-плитці), щоб не лишалось порожніх смуг і дрібних одиноких плиток.
VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'}
TAG_RX = re.compile(r'<!--.*?-->|<(script|style)\b[^>]*>.*?</\1>|<(/?)([a-zA-Z][\w-]*)\b[^>]*?(/?)>', re.S)


def _row_spans(n, cols):
    """Ширина (з 12 колонок) кожної з n плиток серії, коли в ряд їх cols. Неповний останній ряд ділить ряд порівну;
    одна зайва плитка (r = 1) при 3+ у ряд не тягнеться смугою на всю ширину (портретне фото 990×240) — два останні ряди
    рівні: 4 = 2 + 2, 5 = 2 + 3, 7 = 3 + 4 (11.11.2026). На телефоні (2 у ряд) непарна — на весь ряд, як і було."""
    spans = [12 // cols] * n
    full = n // cols * cols
    r = n - full
    if n <= 1 or not r:
        return spans
    if r == 1 and cols > 2 and n > cols:
        a = (cols + 1) // 2
        b = cols + 1 - a
        st = n - cols - 1
        for j in range(a):
            spans[st + j] = 12 // a
        for j in range(b):
            spans[st + a + j] = 12 // b
    elif 12 % r == 0:
        for j in range(full, n):
            spans[j] = 12 // r
    return spans


def _spans(m, lang='', rel=''):
    k = m.find('>', m.find('<main')) + 1
    kids, depth = [], 0  # (позиція кінця відкривного тегу, тег, чи плитка)
    for x in TAG_RX.finditer(m, k):
        if x.group(1) or not x.group(3):
            if x.group(1) and depth == 0:
                kids.append((x.end(), x.group(1), None))  # script/style — прозорі для сітки
            continue
        tag = x.group(3).lower()
        if x.group(2):
            depth -= 1
            if depth < 0:
                break
            continue
        if depth == 0:
            otag = x.group(0)
            tile = tag in ('section', 'div') and ('data-c="x"' in otag or re.match(r'\s*<div class="w(?:\s[^"]*)?"[^>]*data-c="x"', m[x.end():]))
            quiet = tile and re.match(r'\s*<div class="w(?:\s[^"]*)?"[^>]*\sdata-ql', m[x.end():])  # тихі рядки — окрема серія, без фото
            kids.append((x.start(), otag, 2 if quiet else bool(tile)))
        if tag not in VOID and not x.group(4):
            depth += 1
    runs, cur, kind = [], [], False
    for pos, otag, tile in kids:
        if tile is None:
            continue
        if cur and tile != kind:
            runs.append((kind, cur)); cur = []
        if tile:
            cur.append((pos, otag)); kind = tile
    if cur:
        runs.append((kind, cur))
    runs = [r for k_, r in runs if k_ != 2]  # тихі рядки — на всю ширину (CSS), без часток ряду
    edits, used, k = [], set(), 0
    cat = TP_PAGES.get(rel, 'mix')
    for hc in set(re.findall(r'/img/p/hxm?-([a-z]+\d?)-\d+\.webp', m)):  # фото hero (будь-якої теми, і з _cat_guess) не повторюємо в плитках
        if f'img/p/hxm-{hc}' in CROPS:
            used.add(CROPS[f'img/p/hxm-{hc}']['src'].split('/')[-1])
    # фото, що вже є на сторінці (галерея проєктів, тизер, кейс), у плитках не повторюємо (аудит фото 16.11.2026: «Галерея» і плитка
    # з тим самим кадром на будівництві/ресторанах/базі відпочинку)
    own = set(re.findall(r'/img/p/([\w-]+?)-\d+\.webp', TP_RX.sub('', m)))
    used |= own  # і на портфоліо (warn-fix 16.11.2026); якщо пул вичерпано фото сторінки — _tp_pick бере друге коло (без повтору між плитками)
    # перший ряд фото-плиток одразу під hero (до 2 блоків перед ним: крихти, hero) — у першому екрані: без lazy (LCP), решта — lazy
    real = [x for x in kids if x[2] is not None]
    top = bool(runs) and len(runs[0]) > 1 and next(i for i, x in enumerate(real) if x[0] == runs[0][0][0]) <= 2

    def inner(pos, otag):
        at = pos + len(otag)
        if 'data-c="x"' not in otag:
            w = re.compile(r'\s*<div class="w(?:\s[^"]*)?"[^>]*data-c="x"[^>]*>').match(m, at)
            at = w.end() if w else -1
        return at
    for run in runs:
        n = len(run)
        if n == 1 and lang:  # самотня плитка — банер на всю ширину: рендер проєкту замість FLUX (WIDE)
            at = inner(*run[0])
            if at > 0:
                edits.append((at, _wide_img(m[at:at + 4000], lang)))
        for i, (pos, otag) in enumerate(run):
            props, sp = [], {}
            for cols in (2, 3, 4, 6):
                sp[cols] = _row_spans(n, cols)[i]
                if sp[cols] != 12 // cols:
                    props.append(f'--s{cols}:{sp[cols]}')
            if props and 'style=' not in otag:
                edits.append((pos + len(otag) - 1, ' style="' + ';'.join(props) + '"'))
            if n > 1 and lang:  # фото-плитка: фото проєкту CAS на весь кадр (TP)
                at = inner(pos, otag)
                if at > 0:
                    h = re.search(r'<h2[^>]*\bdata-i="(\w+)"', m[at:at + 600])
                    pid, slug = _tp_pick(cat, h.group(1) if h else '', used, k, sp, own)
                    k += 1
                    edits.append((at, _tp_img(pid, slug, lang, sp, top and run is runs[0] and i < 2)))
    for at, ins in sorted(edits, key=lambda x: x[0], reverse=True):
        m = m[:at] + ins + m[at:]
    return m


def _open_kind(body, seen):
    """Що на легкій сторінці (крім головних) видно одразу: перший блок карток «Що входить», галерея проєктів і FAQ (перші 3 питання).
    Решта — тихі рядки (data-ql) без фото: назва, «від $…», тап — розгорнути. Було 8–15 однакових темних фотоплиток, за якими ховалось
    навіть «Що входить» (Михайло 17.12.2026: «щоб усе як на нормальному сайті й не забагато інформації, яка збиває з толку»)."""
    if 'class="gal' in body and 'gal' not in seen:
        return 'gal'
    if '<div class="grid">' in body and '<ul' in body and 'card' not in seen:
        return 'card'
    if len(re.findall(r'<details[ >]', body)) >= 3 and 'q' not in seen:
        return 'q'
    return ''


def _collapse(m, light=False, quiet=False):
    seen = set()

    def sec(x):
        body = x.group(5)
        q = (light or quiet) and _quiet(body)
        if light and quiet and not q and _tile_ok(x.group(2), body):
            k = _open_kind(body, seen)
            if k:
                seen.add(k)
                n = len(re.findall(r'<details[ >]', body))
                return x.group(1) + (' data-c="q" data-cn="3"' if k == 'q' and n > 3 else '') + x.group(4) + body + x.group(6)
            q = True
        if (light or q) and _tile_ok(x.group(2), body):
            sm = '' if _quiet(body) else _summary(body)
            return x.group(1) + ' data-c="x"' + (' data-ql' if q else '') + (f' data-xs="{sm}"' if sm else '') + x.group(4) + _tile_h2(body) + x.group(6)
        if light and body.count('<div class="card">') >= 2 and '<div class="grid">' in body:
            # не плитка (контакти, перелік послуг без H2): картки — компактні (назва + перший рядок), тап — деталі
            return x.group(1) + x.group(4) + body.replace('<div class="grid">', '<div class="grid" data-c="k">', 1) + x.group(6)
        k = _collapse_type(x.group(2), x.group(3), body)
        return x.group(1) + (f' data-c="{k}"' if k else '') + x.group(4) + body + x.group(6)
    m = SEC_RX.sub(sec, m)
    if light:  # команда (rich.py team): імʼя й роль на виду, опис — за шевроном / тапом
        m = m.replace('<div class="grid"><div class="card xs-tm">', '<div class="grid" data-c="k"><div class="card xs-tm">', 1)
    # ручні сторінки «Про студію» (uk/ru): довгий вступ і «Як ми працюємо»
    m = re.sub(r'<div class="about-txt">(?=(?:(?!</div>).)*?<p class="about-body"[^>]*>(?:(?!</div>).)*?<p class="about-body")',
               '<div class="about-txt" data-c="t">', m, count=1, flags=re.S)
    m = re.sub(r'(<section class="ab-sec" aria-labelledby="ab-steps-h")>', r'\1 data-c="s">', m, count=1)
    return m


def _article_lists(m):
    """Стаття блогу: розділи «легкого блогу» (tools/blog/light.py, <div class="bsc">) згорнуті до першого абзацу (data-c="t");
    довгі чеклісти поза ними (від 8 пунктів) — перші 5 + «Весь список»."""
    def bsc(x):
        inner = x.group(1)
        blocks = len(re.findall(r'<(?:p|ul|ol|figure|div class="ag)\b', inner))
        return f'<div class="bsc" data-c="t">{inner}</div></section>' if blocks >= 2 and '<p>' in inner else x.group(0)
    m = re.sub(r'<div class="bsc">(.*?)</div></section>', bsc, m, flags=re.S)
    return re.sub(r'(?<!<div data-c="l">)<(ul|ol)>((?:(?!</?(?:ul|ol)[ >]).)*?)</\1>',
                  lambda x: (f'<div data-c="l">{x.group(0)}</div>' if x.group(2).count('<li') >= 8 and '<a href' not in x.group(2)[:400] else x.group(0)),
                  m, flags=re.S)


def _badges(s):
    if not ANIM:
        return s
    hrefs = '|'.join(re.escape(u) for u in sorted(ANIM, key=len, reverse=True))
    a_rx = re.compile(r'<a href="(?:' + hrefs + r')"(?=[\s>])')

    def mark(seg, val=''):
        return a_rx.sub(lambda x: x.group(0) + (f' data-a="{val}"' if val else ' data-a'), seg)
    # картки послуг (.xs-cb) — без бейджа: там h3 a::after — клікабельна площа всієї картки, і рамка бейджа розтягувалась на неї овалом (17.12.2026)
    s = re.sub(r'(?<!<div class="xs-cb">)<h3\b[^>]*>.*?</h3>', lambda x: mark(x.group(0)), s, flags=re.S)
    s = re.sub(r'<div class="rel(?: [^"]*)?"[^>]*>.*?</div>', lambda x: mark(x.group(0), 's'), s, flags=re.S)
    s = re.sub(r'<a href="(?:' + hrefs + r')" class="sv-toggle"', lambda x: x.group(0) + ' data-a="s"', s)
    s = re.sub(r'<nav class="scf-svc-g".*?</nav>', lambda x: mark(x.group(0), 'i'), s, flags=re.S)
    # головна й /services: картки «Ремонт під ключ» і «Будівництво» (ведуть на /services, тож за id картки)
    s = re.sub(r'<div class="sp-name"(?=><button[^>]*\bid="sp-[rc]-nm")', r'\g<0> data-a', s)
    s = re.sub(r'<h2 class="sv-name" id="sv-[rc]-nm"', r'\g<0> data-a', s)
    return s


def strip(s):
    """Сторінка без атрибутів ux (для генераторів, що беруть живу сторінку за шаблон і шукають у ній точні рядки)."""
    s = _unhero(s)
    s = _tile_unh3(s)
    s = REST_RX.sub(r'\1', s)
    s = UNWRAP.sub(r'\1', s)  # спершу обгортки списків (STRIP зняв би з них data-c і лишив порожній <div>)
    for rx in STRIP:
        s = rx.sub('', s)
    return s


OZD_RX = re.compile(r'[a-z]{2}/ozdoba\.html$')  # Оздоба інших мов (tools/products/intl.py); uk /ozdoba — розмітка в ozdoba.html (ux її не чіпає)


def _ozd(m):
    """Нижні інфоблоки Оздоби згорнуті: «Для бізнесу» (.b2b4) і «Як працює замовлення» (ol.steps4) — назви на виду, описи за кнопкою (s);
    один довгий абзац (p.klead) — 3 рядки (t); FAQ — перші 3 питання (q, data-cn)."""
    def sec(x):
        o, body = x.group(1), x.group(2)
        if 'data-c=' in o or 'id=' in o:
            return x.group(0)
        if 'class="b2b4"' in body or 'class="steps4"' in body:
            k = ' data-c="s"'
        elif len(re.findall(r'<details>', body)) >= 4:
            k = ' data-c="q" data-cn="3"'
        elif re.search(r'^\s*<h2[^>]*>.*?</h2>\s*<p class="klead">', body, re.S) and body.count('<p') == 1:
            k = ' data-c="t"'
        else:
            return x.group(0)
        return o[:-1] + k + '>' + body
    return re.sub(r'(<section class="ozd-sec"[^>]*>)(.*?)(?=</section>)', sec, m, flags=re.S)


def apply(s, rel):
    """Ідемпотентно: спершу знімає свої атрибути, потім ставить заново (джерело правди — цей файл)."""
    rel = rel.replace(os.sep, '/')
    if rel.startswith(('kabinet', 'ozdoba', 'tury', 'styleguide', 'konfigurator')) or '/ozdoba/' in rel or re.match(r'[a-z]{2}/tury\b', rel):
        return s
    i, j = s.find('<main'), s.find('<!--/chrome:f-->')
    if i < 0:
        return s
    if j < 0:
        j = len(s)
    part = s[i:j]
    part = strip(part)
    e = part.find('</main>')
    m, rest = (part[:e], part[e:]) if e >= 0 else (part, '')
    if not re.match(r'(?:[a-z]{2}/)?index\.html$', rel):  # головні — без іконок заголовків (вага й LCP головної)
        m = _icons(m)
    light = rel in LIGHT
    lm = re.search(r'<html[^>]*\blang="([a-z]{2})', s)
    if light or not HERO_SKIP.match(rel):  # мінімалістичний hero — на всіх сторінках з .w.hero, крім статей і проєктів
        m = _light_hero(m, rel, lm.group(1) if lm else 'uk', s)
    if light:
        m = _light_custom(m, rel)
        m = re.sub(r'(<!--cas:tldr-->(?:(?!<!--/cas:tldr-->).)*?)<p style="margin:0">', r'\1<p style="margin:0" data-c="h">', m, count=1, flags=re.S)
    quiet = not HERO_SKIP.match(rel) and not re.match(r'(?:[a-z]{2}/)?index\.html$', rel)  # ряди посилань — тихими рядками на всіх лендингах
    m = _collapse(m, light, quiet)
    if OZD_RX.match(rel):
        m = _ozd(m)
    if rel in ABOUT:
        m = re.sub(r'<div class="xs-tx">(?=(?:<h2[^>]*>.*?</h2>)?<p\b)', '<div class="xs-tx" data-c="t">', m, count=1, flags=re.S)
    m = _hero_photo(m, rel, lm.group(1) if lm else 'uk')  # LIGHT — за кластером; решта (довгий хвіст) — _cat_guess
    if light or ' data-ql' in m:
        m = _spans(m, lm.group(1) if lm else 'uk', rel)
    if 'rp-teaser' in m:
        m = _teasers(m, lm.group(1) if lm else 'uk')
    if re.match(r'(?:[a-z]{2}/)?blog/', rel):
        m = _article_lists(m)
    m = _h2_tiles_only(m)
    m = _tile_h3(m)
    if re.match(r'(?:[a-z]{2}/)?index\.html$', rel):  # головні: без бейджів «Анімація реалізації» — сцена вже на сторінці (Михайло 04.11.2026, «ясність»)
        return s[:i] + m + rest + s[j:]
    return s[:i] + _badges(m + rest) + s[j:]


# ── згенеровані блоки спільних файлів ──
def _ver():
    import hashlib
    return hashlib.sha1(open(os.path.join(ROOT, SPRITE.lstrip('/')), 'rb').read()).hexdigest()[:8]


def js_block():
    keys = ('more', 'less', 'q', 's', 'g', 'l')
    t = {l: [UX[l][k] for k in keys] for l in UX}
    return ('/*ux:i18n*/var UXS = ' + json.dumps(SPRITE + '?v=' + _ver()) + ', UXT = '
            + json.dumps(t, ensure_ascii=False, separators=(',', ':')) + '; /*/ux:i18n*/')


def sc_block():
    """Версія спільних стилів керування сцен (/assets/scene-ui.v1.css) для завантажувача сцен у site-chrome.v1.js."""
    import hashlib
    v = hashlib.sha1(open(os.path.join(ROOT, SCUI.lstrip('/')), 'rb').read()).hexdigest()[:8]
    return '/*sc:ui*/var SCUI = ' + json.dumps(SCUI + '?v=' + v) + '; /*/sc:ui*/'


def css_block():
    out = []
    for l in UX:
        code = i18n.meta(l)['html']
        # --ux-tr (рядок довіри під кнопками hero) більше не виводимо — прибрано 08.11.2026 («менше тексту»)
        out.append(f':root:lang({code}){{--ux-a:{json.dumps(UX[l]["a"], ensure_ascii=False)};--ux-as:{json.dumps(UX[l]["as"], ensure_ascii=False)}}}')
    return '/*ux:labels*/' + ''.join(out) + '/*/ux:labels*/'


# ── Слот ілюстрацій плиток (етап D): tools/site/tiles/<ключ>.webp, 480×320, ≤ 40 КБ (генерує Mac mini, FLUX локально).
# Ключ — тема іконки H2 плитки (data-i: pr, gu, st, de, …; див. RULES). Збірка копіює файл у /img/tiles/ (tools/ не деплоїться)
# і дописує в site-chrome.v1.css правило: згорнута плитка з <h2 data-i="ключ"> показує ілюстрацію над назвою.
# Немає файлу — плитка як була. Невірний розмір/вага — пропускаємо з попередженням (`python3 tools/site/ux.py`).
TILES_SRC, TILES_OUT, TILE_W, TILE_H, TILE_KB = 'tools/site/tiles', 'img/tiles', 480, 320, 40


def tiles(check=False):
    import glob, shutil
    from PIL import Image
    keys, warn = [], []
    for f in sorted(glob.glob(os.path.join(ROOT, TILES_SRC, '*.webp'))):
        key = os.path.basename(f)[:-5]
        if not re.fullmatch(r'[a-z0-9]{2}', key):
            warn.append(f'{key}: ключ — 2 символи теми іконки (data-i)'); continue
        w, h = Image.open(f).size
        kb = os.path.getsize(f) / 1024
        if (w, h) != (TILE_W, TILE_H) or kb > TILE_KB:
            warn.append(f'{key}: {w}×{h}, {kb:.0f} КБ — треба {TILE_W}×{TILE_H}, ≤ {TILE_KB} КБ'); continue
        out = os.path.join(ROOT, TILES_OUT, key + '.webp')
        if not check and (not os.path.exists(out) or open(out, 'rb').read() != open(f, 'rb').read()):
            os.makedirs(os.path.dirname(out), exist_ok=True); shutil.copyfile(f, out)
        keys.append(key)
    for x in warn:
        print('⚠ плитка', x)
    rules = ''.join(f'.js .w[data-c=x]:not(.c-o):has(>:is(h2,.xh)[data-i={k}])::before,.js [data-c=x]:not(.w,.c-o):has(>:is(h2,.xh)[data-i={k}])::before{{background-image:url(/{TILES_OUT}/{k}.webp)}}' for k in keys)
    # усі плитки — з ілюстрацією (блочність 04.11.2026: плитка без картинки поруч із плитками з картинками ламала ряд);
    # тема без власної ілюстрації — запасна «dm»
    fb = 'dm' if 'dm' in keys else (keys[0] if keys else '')
    base = (('.js .w[data-c=x]:not(.c-o):has(>:is(h2,.xh)[data-i])::before,.js [data-c=x]:not(.w,.c-o):has(>:is(h2,.xh)[data-i])::before'
             f'{{content:"";display:block;aspect-ratio:3/2;margin:-16px -16px 12px;background:var(--bg2,#100e0c) url(/{TILES_OUT}/{fb}.webp) center/cover no-repeat}}') if keys else '')
    return '/*ux:tiles*/' + (base + rules if keys else '') + '/*/ux:tiles*/'


def sync(check=False):
    bad = []
    p = os.path.join(ROOT, CSS)
    if '/*ux:tiles*/' not in open(p, encoding='utf-8').read() and not check:
        open(p, 'a', encoding='utf-8').write('\n/*ux:tiles*//*/ux:tiles*/\n')
    for path, rx, new in ((JS, r'/\*ux:i18n\*/.*?/\*/ux:i18n\*/', js_block()), (CSS, r'/\*ux:labels\*/.*?/\*/ux:labels\*/', css_block()),
                          (CSS, r'/\*ux:tiles\*/.*?/\*/ux:tiles\*/', tiles(check)), (JS, r'/\*sc:ui\*/.*?/\*/sc:ui\*/', sc_block())):
        p = os.path.join(ROOT, path)
        src = open(p, encoding='utf-8').read()
        n = re.sub(rx, lambda m: new, src, count=1, flags=re.S)
        if n != src:
            bad.append(path)
            if not check:
                open(p, 'w', encoding='utf-8').write(n)
    return bad


def stats():
    import glob, collections
    c = collections.Counter()
    miss = collections.Counter()
    for f in glob.glob(os.path.join(ROOT, '**/*.html'), recursive=True):
        rel = os.path.relpath(f, ROOT)
        if rel.startswith(('tools', '.claude', 'kabinet', 'ozdoba', 'styleguide', 'tury')) or re.match(r'[a-z]{2}/tury\b', rel):
            continue
        for k, t in re.findall(r'<h(?:2|3)[^>]*data-i="(\w+)"[^>]*>(.*?)</h[23]>', open(f, encoding='utf-8').read(), re.S):
            c[k] += 1
            if k == FALLBACK:
                miss[plain(t)] += 1
    print(c.most_common())
    for t, n in miss.most_common(60):
        print(n, t)


if __name__ == '__main__':
    if '--stats' in sys.argv:
        stats()
        sys.exit(0)
    chk = '--check' in sys.argv
    b = sync(chk)
    if chk:
        print('\n'.join(b) if b else 'UX: OK')
        sys.exit(1 if b else 0)
    print('UX: оновлено ' + (', '.join(b) if b else 'нічого'))
