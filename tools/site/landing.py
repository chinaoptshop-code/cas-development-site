#!/usr/bin/env python3
"""Збирає лендинги послуг з tools/site/pages/*.json на основі живих шаблонів UI-kit.

  python3 tools/site/landing.py            # зібрати всі сторінки
  python3 tools/site/landing.py slug ...   # лише вказані (slug без ru/)

Шаблон: uk — remont-kukhni-kyiv.html, ru — ru/remont-kvartir-kiev.html. Стилі, форма і скрипти беруться
з шаблону, шапку й футер ставить tools/site/chrome.py; замінюються мета, JSON-LD і контент <main>.
Формат JSON:
  {"slug": "mebliuvannia-kvartyry-kyiv", "lang": "uk", "pair": "<slug іншою мовою>",
   "title": "...", "description": "...", "h1": "...", "price": "...", "lead": "...", "service": "...",
   "cards": [["Заголовок", ["пункт", ...]], ...], "about": [["h2", ["абзац", ...]], ...],
   "gallery": [["img/p/<id>-900.webp", "Назва проєкту", "alt (необовʼязково)"], ...], "steps": [["Крок", "опис"], ...],
   "stages": {"h2": "Етапи робіт", "items": [["img/p/<id>-900.webp", "підпис", "alt"], ...]} (необовʼязково — ілюстрації етапів після «Що входить»,
       галерея .gal.gst без кнопки портфоліо й без «сироти» в ряду; підписи нейтральні — це не проєкти CAS; alt — «Візуалізація етапу: …» автоматично),
   "faq": [["питання", "відповідь"], ...], "rel": [["/url", "назва"], ...], "extra": "<html після hero>",
   "guarantees": true (необовʼязково — блок «Гарантії» після «Як працюємо»; для лендингів ремонту/під ключ),
   "parent": ["/url", "назва"] (необовʼязково — проміжна ланка хлібних крихт замість «Послуги», напр. хаб ЖК),
   "budget": {"area": 100, "h2": "...", "p": "..."} (необовʼязково — орієнтир «площа × ставка» з data-est після about),
   "prices": {"h2": "...", "p": "...", "rows": ["design", "repair", "furnish"]} (необовʼязково — таблиця 40/65/80/120 м² × ставка «від»),
   "packages": true (необовʼязково — три пакети дизайн-проєкту, PACKAGES; uk/ru/en),
   "scope": true (необовʼязково — «Що входить у дизайн-проєкт» під hero: 8 частин з аркушами + пакети, SCOPE; тоді без "packages"),
   у "sections" — також {"t": "prices", ...}, {"t": "packages"}, {"t": "guarantees", "more": false},
   {"t": "ba", "h2", "items": [{"before", "after", "alt_before", "alt_after", "caption"}]} (слайдер «до / після», ba_html),
   "form_html": "<form id=of data-lf=keep …>…<div class=ok id=oOk>…</p></div>" (необовʼязково — власна форма, напр. реферальна).
Ручні сторінки: блоки між <!--cas:guarantees-->, <!--cas:prices-->, <!--cas:packages--> оновлює sync_manual().
   "near": ["h2", [["/url", "назва"], ...]] (необовʼязково — блок посилань перед «Інші послуги»),
   "cluster": ["h2", "вступ", [["/url", "анкор"], ...]] (необовʼязково — сусідні інтенти кластера запитів, tools/site/keywords.json),
   "geo": "kyiv" | "ua" | "hubs" (необовʼязково — блок «Працюємо в Києві та області / по Україні» з посиланнями на міста, GEO),
   "places": ["h2", "вступ", [{"h", "href", "p"}, ...]] (необовʼязково — картки міст з посиланнями, хаби географії; без "href" — картка без посилання, напр. місто без сторінки цією мовою),
   "area": [{"@type": "City", "name": "..."}, ...] (необовʼязково — areaServed послуги замість типового Київ/область/Україна/Європа),
   "guarantees": "no5" — блок «Гарантії» без пункту ±5% (регіони поза Київщиною; будівництво — ±5% лише для ремонту CAS),
   "facts": [["12 міс.", "гарантія"], ...] (необовʼязково — свої факти в hero замість типових),
   "assets": ["assets/<файл>.css", "assets/<файл>.js"] (необовʼязково — стилі/скрипт інтерактивного блоку з "extra", напр. демо /onlain-kontrol)}
У абзацах "about" і відповідях "faq" можна ставити посилання: [анкор](/url).
Сторінка частих питань (/pytannya): замість cards/steps/faq — "groups": [{"id": "ceny", "h2": "...",
   "faq": [[q, a], ...], "links": [["/url", "назва"], ...]}, ...]; price необовʼязковий.
Після збірки запустіть tools/blog/build.py (блоки «Статті по темі» і sitemap).
"""
import glob, html, json, os, re, sys

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import chrome  # єдина шапка/футер (tools/site/chrome.py)
import cssbundle  # спільні інлайн-стилі <head> → /assets/ib-*.css (tools/site/cssbundle.py)
import i18n  # мови, словники, hreflang-кластери (tools/site/i18n.py)
import captions  # підписи галерей «обʼєкт · статус» (tools/site/captions.py)
import leadform  # легка заявка: лише телефон, швидка заявка в hero (tools/site/leadform.py)
import casmap  # карти: офіс у контактах, «Карта проєктів» (tools/site/casmap.py)
import rich as richsec  # розширені секції: головна/послуги/про/контакти/портфоліо (tools/site/rich.py)
import ux  # іконки заголовків і згортання (tools/site/ux.py) — знімаємо з шаблону
import ldfix  # Offer з рядка ціни (tools/site/ldfix.py)

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
B = 'https://cas-develop.com/'
TPL = {'uk': 'remont-kukhni-kyiv.html', 'ru': 'ru/remont-kvartir-kiev.html'}
L = {
    'uk': dict(home='Головна', home_url='/', svc='Послуги', svc_url='/services', inc='Що входить', proj='Наші проєкти',
               steps='Як працюємо', faq='Питання та відповіді', rel='Інші послуги', alt=' — проєкт CAS Development',
               city='Київ', region='Київська область', country='Україна', europe='Європа', other='На русском',
               cta='Отримати кошторис', all_portfolio='Усе портфоліо', sections='Розділи'),
    'ru': dict(home='Главная', home_url='/ru/', svc='Услуги', svc_url='/ru/uslugi', inc='Что входит', proj='Наши проекты',
               steps='Как мы работаем', faq='Вопросы и ответы', rel='Другие услуги', alt=' — проект CAS Development',
               city='Киев', region='Киевская область', country='Украина', europe='Европа', other='Українською',
               cta='Получить смету', all_portfolio='Всё портфолио', sections='Разделы'),
}
FACTS = {
    'uk': [('150+', 'проєктів'), ('10+ років', 'досвіду, з 2016 року'), ('12 міс.', 'гарантія на роботи'), ('Китай', 'меблі й матеріали напряму')],
    'ru': [('150+', 'проектов'), ('10+ лет', 'опыта, с 2016 года'), ('12 мес.', 'гарантия на работы'), ('Китай', 'мебель и материалы напрямую')],
}
# Блок «Гарантії» (UI-kit: картки .grid/.card). Гарантія 12 міс., своя команда, схеми оплати під клієнта
# і камера 24/7 за доп. оплату — Михайло 26.10.2026; фотозвіти раз на 1–2 тижні — Михайло 25.10.2026.
# Ручні сторінки тримають той самий блок між маркерами — його оновлює sync_manual() під час збірки.
GUAR = {
    'uk': ('Гарантії', [
        ('Гарантія 12 місяців на роботи', 'Здаємо обʼєкт з актом; на виконані роботи діє гарантія 12 місяців.'),
        ('Кошторис ±5%, якщо ремонт робить CAS', 'Кошторис складаємо до старту робіт. Якщо ремонт виконує наша команда, підсумок не відхиляється від нього більше ніж на ±5%.'),
        ('Своя команда', 'Працюють наші штатні працівники, а не субпідряд, — під різну складність і тип робіт.'),
        ('Договір і оплата під вас', 'Ціну, строки й графік платежів фіксуємо в договорі: 50/50, 50/30/20, 50/40/10 або розбивка на етапи; старт — від 10% авансу.'),
        ('Фотозвіти й камера 24/7', 'Раз на 1–2 тижні — фото з обʼєкта в Telegram; за доп. оплату — онлайн-камера на обʼєкті 24/7.')]),
    'ru': ('Гарантии', [
        ('Гарантия 12 месяцев на работы', 'Сдаём объект с актом; на выполненные работы действует гарантия 12 месяцев.'),
        ('Смета ±5%, если ремонт делает CAS', 'Смету составляем до старта работ. Если ремонт выполняет наша команда, итог не отклоняется от неё больше чем на ±5%.'),
        ('Своя команда', 'Работают наши штатные сотрудники, а не субподряд, — под разную сложность и тип работ.'),
        ('Договор и оплата под вас', 'Цену, сроки и график платежей фиксируем в договоре: 50/50, 50/30/20, 50/40/10 или разбивка на этапы; старт — от 10% аванса.'),
        ('Фотоотчёты и камера 24/7', 'Раз в 1–2 недели — фото с объекта в Telegram; за доп. оплату — онлайн-камера на объекте 24/7.')]),
}
# посилання з блоку «Гарантії» на сторінку «Договір, гарантія, оплата» (сторінка є лише uk/ru/en)
GUAR_MORE = {'uk': ('/dogovir-garantiya-oplata', 'Договір на ремонт, гарантія й оплата — докладно'),
             'ru': ('/ru/dogovor-garantiya-oplata', 'Договор на ремонт, гарантия и оплата — подробно'),
             'en': ('/en/contract-warranty-payment', 'Contract, warranty and payment — details')}


# нові мови: підписи блоків, факти й гарантії — з tools/site/lang/<мова>.json ("landing"), шаблон — uk з перекладом
# рядків форми й нижньої панелі ("form": ключ → текст, див. FORM_UK)
for _l in i18n.LANGS:
    _d = i18n.ui(_l)
    if _l not in L and _d:
        L[_l] = _d['landing']
        FACTS[_l] = [tuple(x) for x in _d['landing']['facts']]
        GUAR[_l] = (_d['landing']['guar'][0], [tuple(x) for x in _d['landing']['guar'][1]])
        TPL[_l] = TPL['uk']
# рядки uk-шаблону, які перекладаються для нових мов
FORM_UK = {
    'form_h2': '<h2>Розрахувати проєкт</h2>', 'name': '>Імʼя (необовʼязково)<', 'phone': '>Телефон *<', 'area': '>Площа, м²<', 'msg': '>Коментар<',
    'ph_phone': 'placeholder="+380 97 123 45 67"', 'ph_area': 'placeholder="напр. 200"', 'ph_msg': 'placeholder="Що за обʼєкт, де, бажані терміни"',
    'send': '>Отримати розрахунок<', 'ok_h': '>Заявку отримано<', 'ok_p': '>Звʼяжемося найближчим часом.<',
    'mbar': 'aria-label="Швидкий зв\'язок"', 'call': '</svg>Подзвонити</a>',
    'close': "'Закрити'", 'prev': "'Попереднє фото'", 'next': "'Наступне фото'", 'menu': "'Меню'",
}



def _lead_p(p):
    """Лід hero. "line" (головні: з 19.12.2026 — рядок про кошторис ±5 %, Михайло; було 05.11.2026 «Київ · Україна · Worldwide») — видимий рядок під H1,
    увесь "lead" — після нього; ux._lead_rest ховає його в span.ux-rest (у DOM для SEO, тап — розгортає)."""
    if p.get('line'):
        ln = e(p['line'])
        if p.get('lang', 'uk') != 'en':  # «Worldwide» англійською в усіх мовах — зчитувач вимовляє його англійською (WCAG 3.1.2)
            ln = ln.replace('Worldwide', '<span lang="en">Worldwide</span>')
        return f'  <p><span class="ux-ln">{ln}</span> {e(p["lead"])}</p>'
    return f'  <p>{e(p["lead"])}</p>'

def translate_tpl(s, lang):
    f = i18n.ui(lang)['form']
    for k, uk in FORM_UK.items():
        if uk not in s and k in ('close', 'prev', 'next', 'menu'):  # підписи лайтбокса — тепер у /assets/ui-polish.v1.js (за мовою)
            continue
        if uk not in s and k == 'call':  # меню пігулки — лише іконки (21.11.2026): «Подзвонити» мовою сторінки ставить chrome.mb_icons (aria-label)
            continue
        assert uk in s, f'шаблон: нема рядка {uk}'
        core = _core(uk)
        if uk.startswith("'"):
            new = f[k].replace("'", '’')
        elif uk.startswith(('placeholder', 'aria')):
            new = a(f[k])
        else:
            new = e(f[k])
        s = s.replace(uk, uk.replace(core, new))
    return s


def _core(uk):
    """Текстова частина рядка шаблону (без тегів/лапок)."""
    if '="' in uk:
        return uk.split('="', 1)[1].rstrip('"')
    m = re.search(r'(?:>|\')([^<>"\']+)(?:<|\')', uk)
    return m.group(1)


def _guar_full_pages(_c={}):
    """Файли, де блок «Гарантії» стоїть повністю: «Про студію» і «Договір, гарантія, оплата» 10 мов (кластери about/contract).
    Решта сторінок — один рядок-посилання на «Про студію» (аудит 29.11.2026: 4 абзаци дослівно на 7+ сторінках кожної мови)."""
    if 'f' not in _c:
        cl = i18n.clusters()
        _c['f'] = {i18n.path_to_file(u) for k in ('about', 'contract') for u in cl.get(k, {}).values()}
    return _c['f']


def guarantees_short(lang):
    """Поза «Про студію» / «Договір…» — порожні маркери (блоку немає)."""
    return '<!--cas:guarantees--><!--/cas:guarantees-->\n'  # 17.12.2026: рядок «Гарантії →» посеред сторінки нічого не пояснював — гарантії лише на «Про студію» (посилання є в меню й футері)


def guarantees_html(lang, more=True, no5=False, rel=None):
    """no5 — без пункту «Кошторис ±5%» (регіони поза Києвом і областю: ±5% обіцяємо лише в Києві й області).
    rel — файл сторінки: поза «Про студію» / «Договір…» — лише плашка-посилання (guarantees_short)."""
    if rel is not None and rel not in _guar_full_pages():
        return guarantees_short(lang)
    h, items = GUAR[lang]
    if no5:
        items = [x for x in items if '±5' not in x[0]]
    m = GUAR_MORE.get(lang) if more else None
    return ('<!--cas:guarantees--><section><div class="w">\n'
            f'  <h2>{h}</h2>\n'
            '  <div class="grid">' + ''.join(f'<div class="card"><h3>{e(t)}</h3><p>{e(x)}</p></div>' for t, x in items) + '</div>\n'
            + (f'  <p style="margin-top:18px"><a href="{m[0]}">{e(m[1])} →</a></p>\n' if m else '')
            + '</div></section><!--/cas:guarantees-->\n')


# Типові площі × базові ставки «від» (CLAUDE.md): дизайн $30/м² (мін. $2 500), ремонт $550/м² (роботи + чорнові),
# меблювання $250/м². Комірки — <b data-est> (ui.py перевіряє розрахунок). UI-kit: /styleguide/ «Таблиця цін для типових площ».
AREAS = (40, 65, 80, 120)
PRICE_ROWS = {'design': 30, 'repair': 550, 'furnish': 250}
PRICES = {
    'uk': dict(pre='від', area='Площа', unit='м²', rows={'design': 'Дизайн-проєкт · від $30/м², мін. $2 500', 'repair': 'Ремонт під ключ · від $550/м²',
               'furnish': 'Меблювання · від $250/м²'},
               note='Орієнтовно, «від»; точно — за кошторисом після заміру. Ремонт від $550/м² — роботи й чорнові матеріали; чистові матеріали, меблі й техніка — окремо.', design=' Дизайн-проєкт — мінімум $2 500, тому для 40–80 м² це $2 500.'),
    'ru': dict(pre='от', area='Площадь', unit='м²', rows={'design': 'Дизайн-проект · от $30/м², мин. $2 500', 'repair': 'Ремонт под ключ · от $550/м²',
               'furnish': 'Меблировка · от $250/м²'},
               note='Ориентировочно, «от»; точно — по смете после замера. Ремонт от $550/м² — работы и черновые материалы; чистовые материалы, мебель и техника — отдельно.', design=' Дизайн-проект — минимум $2 500, поэтому для 40–80 м² это $2 500.'),
    'en': dict(pre='from', area='Area', unit='m²', rows={'design': 'Design project · from $30/m², min. $2,500', 'repair': 'Turnkey renovation · from $550/m²',
               'furnish': 'Furnishing · from $250/m²'},
               note='Indicative “from” prices; the exact figure comes from the estimate after the site survey. Renovation from $550/m² covers labour and rough materials; '
                    'finishing materials, furniture and appliances are extra.', design=' The design project minimum is $2,500, so for 40–80 m² it is $2,500.'),
}
PRICE_CSS = ('<style>.ptab{overflow-x:auto;margin:0 0 10px}.ptab table{width:100%;border-collapse:collapse;font-size:var(--fs-small);min-width:520px}'
             '.ptab th,.ptab td{padding:10px 8px;border-bottom:1px solid var(--ln);text-align:right;white-space:nowrap}'
             '.ptab :is(th,td):first-child{text-align:left;white-space:normal}.ptab th{color:var(--mu);font-weight:500}</style>')


def money(n, lang='uk'):
    return i18n.usd(n, lang)  # єдиний формат мови ($2 500; en — $2,500), ui.py читає data-est uk/ru


def prices_html(lang, x):
    """Таблиця «типові площі × ставка від»: x = {"h2", "p" (необовʼязково), "rows": ["design", "repair", "furnish"]}."""
    d = PRICES[lang]
    head = f'<tr><th>{e(d["area"])}</th>' + ''.join(f'<th>{a_} {d["unit"]}</th>' for a_ in AREAS) + '</tr>'
    body = ''
    for k in x.get('rows', list(PRICE_ROWS)):
        r = PRICE_ROWS[k]
        body += f'<tr><td>{e(d["rows"][k])}</td>' + ''.join(
            f'<td><b data-est="{ar}x{r}">{d["pre"]} {money(max(ar * r, 2500) if r == 30 else ar * r, lang)}</b></td>' for ar in AREAS) + '</tr>'
    return ('<!--cas:prices--><section><div class="w txt">' + PRICE_CSS + f'<h2>{e(x["h2"])}</h2>' + (f'<p>{rich(x["p"])}</p>' if x.get('p') else '')
            + f'<div class="ptab"><table><thead>{head}</thead><tbody>{body}</tbody></table></div>'
            + f'<p><small>{e(d["note"] + (d["design"] if "design" in x.get("rows", PRICE_ROWS) else ""))}</small></p></div></section><!--/cas:prices-->\n')


# Пакети дизайн-проєкту — порівняння (UI-kit: /styleguide/ «Порівняння пакетів дизайну»; стилі .pk — /assets/site-chrome.v1.css).
# Базовий — від $30/м², мін. $2 500 (Михайло); планувальний від $6/м² і повний від $45/м² — ринкова практика Києва 2026
# (Михайло делегував 27.10.2026); мінімум $2 500 для всіх пакетів — Михайло 31.10.2026. Склад — з попередніх карток пакетів.
# Кожен пункт — (текст, рівень): 0 — у всіх пакетах, 1 — з базового, 2 — лише в повному; картка показує лише пункти свого рівня. Телефон: свайп-картки (scroll-snap).
PACKAGES = {
    'uk': dict(h='Пакети дизайн-проєкту: порівняння',
               pk=[('Планувальний', 'від $6/м²'), ('Базовий дизайн-проєкт', 'від $30/м²'), ('Повний з авторським наглядом', 'від $40/м²')],
               items=[('обмірний план приміщення', 0), ('2–3 варіанти планування', 0), ('план розстановки меблів', 0), ('експлікація приміщень', 0),
                      ('3D-візуалізації всіх приміщень', 1), ('робочі креслення для ремонту', 1),
                      ('специфікації матеріалів і меблів', 1), ('підбір меблів', 1), ('розгортки стін, креслення меблів', 2), ('підбір світла й декору', 2),
                      ('авторський нагляд під час ремонту', 2)],
               plus='Усе з пакета «{}», а також:', cta='Обговорити пакет', hint='Гортайте, щоб порівняти →',
               note='Мінімум — $2 500 для будь-якого пакета; точну суму й склад фіксуємо в договорі. Закупівля меблів — окремо (комплектація).'),
    'ru': dict(h='Пакеты дизайн-проекта: сравнение',
               pk=[('Планировочный', 'от $6/м²'), ('Базовый дизайн-проект', 'от $30/м²'), ('Полный с авторским надзором', 'от $40/м²')],
               items=[('обмерный план помещения', 0), ('2–3 варианта планировки', 0), ('план расстановки мебели', 0), ('экспликация помещений', 0),
                      ('3D-визуализации всех помещений', 1), ('рабочие чертежи для ремонта', 1),
                      ('спецификации материалов и мебели', 1), ('подбор мебели', 1), ('развёртки стен, чертежи мебели', 2), ('подбор света и декора', 2),
                      ('авторский надзор во время ремонта', 2)],
               plus='Всё из пакета «{}», а также:', cta='Обсудить пакет', hint='Листайте, чтобы сравнить →',
               note='Минимум — $2 500 для любого пакета; точную сумму и состав фиксируем в договоре. Закупка мебели — отдельно (комплектация).'),
    'en': dict(h='Design project packages compared',
               pk=[('Layout', 'from $6/m²'), ('Standard design project', 'from $30/m²'), ('Full, with designer supervision', 'from $40/m²')],
               items=[('measured survey plan', 0), ('2–3 layout options', 0), ('furniture arrangement plan', 0), ('room schedule', 0),
                      ('3D visualisations of every room', 1), ('working drawings for the renovation', 1),
                      ('material and furniture specifications', 1), ('furniture selection', 1), ('wall elevations, furniture drawings', 2), ('lighting and decor selection', 2),
                      ('designer supervision during renovation', 2)],
               plus='Everything in {}, plus:', cta='Discuss this package', hint='Swipe to compare →',
               note='Minimum $2,500 for any package; the exact fee and scope are fixed in the contract. Furniture purchasing is separate (procurement).'),
    # es, pl, de, fr, zh, ar — для «Повного проєкту» Monpark (tools/site/fullcase.py, 16.11.2026); ціни — ті самі, формат — i18n.usd
    'es': dict(h='Paquetes de proyecto de diseño: comparación',
               pk=[('Distribución', 'desde $6/m²'), ('Proyecto de diseño estándar', 'desde $30/m²'), ('Completo, con supervisión del diseñador', 'desde $40/m²')],
               items=[('plano de medición del espacio', 0), ('2–3 opciones de distribución', 0), ('plano de mobiliario', 0), ('cuadro de superficies', 0),
                      ('visualizaciones 3D de todas las estancias', 1), ('planos de ejecución para la reforma', 1),
                      ('especificaciones de materiales y muebles', 1), ('selección de muebles', 1), ('alzados de paredes, planos de muebles', 2), ('selección de iluminación y decoración', 2),
                      ('supervisión del diseñador durante la reforma', 2)],
               plus='Todo lo del paquete «{}», además de:', cta='Hablar de este paquete', hint='Deslice para comparar →',
               note='Mínimo $2\u202f500 para cualquier paquete; el importe exacto y el alcance se fijan en el contrato. La compra de muebles va aparte (equipamiento).'),
    'pl': dict(h='Pakiety projektu wnętrza: porównanie',
               pk=[('Układ funkcjonalny', 'od $6/m²'), ('Standardowy projekt wnętrza', 'od $30/m²'), ('Pełny z nadzorem autorskim', 'od $40/m²')],
               items=[('inwentaryzacja pomieszczenia', 0), ('2–3 warianty układu', 0), ('plan rozmieszczenia mebli', 0), ('zestawienie pomieszczeń', 0),
                      ('wizualizacje 3D wszystkich pomieszczeń', 1), ('rysunki wykonawcze do remontu', 1),
                      ('specyfikacje materiałów i mebli', 1), ('dobór mebli', 1), ('rozwinięcia ścian, rysunki mebli', 2), ('dobór oświetlenia i dekoracji', 2),
                      ('nadzór autorski w trakcie remontu', 2)],
               plus='Wszystko z pakietu „{}”, a także:', cta='Omówić pakiet', hint='Przewiń, aby porównać →',
               note='Minimum $2\u202f500 dla każdego pakietu; dokładną kwotę i zakres ustalamy w umowie. Zakup mebli — osobno (kompletacja).'),
    'de': dict(h='Pakete für das Designprojekt im Vergleich',
               pk=[('Grundrissplanung', 'ab $6/m²'), ('Standard-Designprojekt', 'ab $30/m²'), ('Vollständig, mit künstlerischer Oberleitung', 'ab $40/m²')],
               items=[('Aufmaßplan der Räume', 0), ('2–3 Grundrissvarianten', 0), ('Möblierungsplan', 0), ('Raumliste', 0),
                      ('3D-Visualisierungen aller Räume', 1), ('Ausführungszeichnungen für die Renovierung', 1),
                      ('Material- und Möbelspezifikationen', 1), ('Möbelauswahl', 1), ('Wandabwicklungen, Möbelzeichnungen', 2), ('Auswahl von Licht und Dekor', 2),
                      ('Künstlerische Oberleitung während der Renovierung', 2)],
               plus='Alles aus dem Paket „{}“, dazu:', cta='Paket besprechen', hint='Wischen zum Vergleichen →',
               note='Mindestens $2\u202f500 für jedes Paket; genauer Betrag und Umfang werden im Vertrag festgelegt. Der Möbeleinkauf ist separat (Ausstattung).'),
    'fr': dict(h='Formules de projet de design : comparaison',
               pk=[('Plan d’aménagement', 'à partir de $6/m²'), ('Projet de design standard', 'à partir de $30/m²'), ('Complet, avec suivi de l’auteur', 'à partir de $40/m²')],
               items=[('relevé des lieux', 0), ('2–3 variantes d’aménagement', 0), ('plan d’implantation du mobilier', 0), ('tableau des surfaces', 0),
                      ('visualisations 3D de toutes les pièces', 1), ('plans d’exécution des travaux', 1),
                      ('spécifications des matériaux et du mobilier', 1), ('choix du mobilier', 1), ('élévations des murs, plans de meubles', 2), ('choix de l’éclairage et de la déco', 2),
                      ('suivi de l’auteur pendant la rénovation', 2)],
               plus='Tout ce que comprend la formule « {} », plus :', cta='Parler de cette formule', hint='Faites défiler pour comparer →',
               note='Minimum $2\u202f500 pour toute formule ; le montant exact et le contenu sont fixés dans le contrat. L’achat du mobilier est à part (équipement).'),
    'pt': dict(h='Pacotes de projeto de design: comparação',
               pk=[('Planta', 'a partir de $6/m²'), ('Projeto de design standard', 'a partir de $30/m²'), ('Completo, com acompanhamento do designer', 'a partir de $40/m²')],
               items=[('levantamento do espaço', 0), ('2–3 opções de planta', 0), ('planta de disposição do mobiliário', 0), ('quadro de áreas', 0),
                      ('visualizações 3D de todas as divisões', 1), ('desenhos de execução para a remodelação', 1),
                      ('especificações de materiais e mobiliário', 1), ('seleção de móveis', 1), ('alçados das paredes, desenhos de móveis', 2), ('seleção de iluminação e decoração', 2),
                      ('acompanhamento do designer durante a remodelação', 2)],
               plus='Tudo o que inclui o pacote «{}», e ainda:', cta='Falar sobre este pacote', hint='Deslize para comparar →',
               note='Mínimo de $2\u202f500 para qualquer pacote; o valor exato e o âmbito ficam fixados no contrato. A compra de mobiliário é à parte (equipamento).'),
    'zh': dict(h='设计方案套餐对比',
               pk=[('平面布局', '$6/m² 起'), ('标准设计方案', '$30/m² 起'), ('完整方案（含设计师监督）', '$40/m² 起')],
               items=[('现场测量图', 0), ('2–3 种布局方案', 0), ('家具布置图', 0), ('房间面积表', 0),
                      ('所有房间的 3D 效果图', 1), ('装修施工图', 1),
                      ('材料与家具清单', 1), ('家具选配', 1), ('墙面立面图、家具图纸', 2), ('灯具与软装选配', 2),
                      ('装修期间的设计师现场监督', 2)],
               plus='包含「{}」套餐的全部内容，另加：', cta='咨询此套餐', hint='滑动对比 →',
               note='任何套餐最低 $2,500；具体金额和内容在合同中确定。家具采购另计（采购配套服务）。'),
    'ar': dict(h='مقارنة باقات مشروع التصميم',
               pk=[('التخطيط', 'من $6/م²'), ('مشروع تصميم أساسي', 'من $30/م²'), ('كامل مع إشراف المصمم', 'من $40/م²')],
               items=[('مخطط الرفع المساحي للمكان', 0), ('2–3 خيارات للتخطيط', 0), ('مخطط توزيع الأثاث', 0), ('جدول المساحات', 0),
                      ('تصورات ثلاثية الأبعاد لجميع الغرف', 1), ('رسومات تنفيذية للتشطيب', 1),
                      ('مواصفات المواد والأثاث', 1), ('اختيار الأثاث', 1), ('مساقط الجدران ورسومات الأثاث', 2), ('اختيار الإضاءة والديكور', 2),
                      ('إشراف المصمم أثناء التشطيب', 2)],
               plus='كل ما في باقة «{}»، بالإضافة إلى:', cta='ناقش هذه الباقة', hint='اسحب للمقارنة ←',
               note='الحد الأدنى $2\u202f500 لأي باقة؛ يُحدَّد المبلغ الدقيق والمحتوى في العقد. شراء الأثاث منفصل (التجهيز).'),
}


def packages_html(lang):
    """Картка пакета — лише те, що додається до попереднього (Михайло 10.11.2026: однакові списки в трьох картках не показуємо):
    планувальний — обміри й планування; базовий — «усе з планувального» + візуалізації, креслення, специфікації; повний — + нагляд.
    Мінімум $2 500 — один раз у примітці під картками, не в кожній картці."""
    d = PACKAGES[lang]
    cards = ''
    for i, (name, price) in enumerate(d['pk']):
        plus = f'<li><b>{e(d["plus"].format(d["pk"][i - 1][0]))}</b></li>' if i else ''
        yes = plus + ''.join(f'<li>{e(t)}</li>' for t, lvl in d['items'] if lvl == i)
        cards += (f'<div class="card pk-c"><h3>{e(name)}</h3><p class="pk-p">{e(price)}</p><ul class="pk-l">{yes}</ul>'
                  + f'<a class="btn{" main" if i == 1 else ""}" href="#zayavka">{e(d["cta"])}</a></div>')
    return ('<!--cas:packages--><section><div class="w">\n' f'  <h2>{e(d["h"])}</h2>\n' + (f'  <p class="pk-in">{e(d["intro"])}</p>\n' if d.get('intro') else '')
            + f'  <p class="pk-h" aria-hidden="true">{e(d["hint"])}</p><div class="pk">{cards}</div>\n'
            f'  <p class="pk-m"><small>{e(d["note"])}</small></p>\n'
            '</div></section><!--/cas:packages-->\n')


# «Що входить у дизайн-проєкт» (Михайло 17.12.2026: «по тому що входить в дизайн проект я нічого не знайшов де це детально розписано»):
# відкритий блок одразу під hero сторінок дизайну — 9 частин (світло й декор — окремою частиною в «Повному», Михайло 22.12.2026) з аркушами реального проєкту CAS (Monpark, tools/site/cases/monpark.json)
# і три пакети рядком «частини 1–2 / 1–5 / 1–8». Замінює плитки «Що входить», «Пакети», «Як працюємо». Склад — ті самі пункти, що в
# PACKAGES (рівень частини = рівень пункту); ціни пакетів — з PACKAGES. Частина: (аркуш, рівень 0/1/2, назва, текст або список).
SCOPE = {
    'uk': dict(h='Що входить у дизайн-проєкт',
               p='Девʼять частин — від обмірів до нагляду на обʼєкті. Зображення — з реального проєкту CAS: ресторан Monpark, 247 аркушів креслень.',
               more=('/proekty/monpark-povnyi-proekt', 'Дивитись повний проєкт Monpark →'),
               lvl=('у всіх пакетах', 'з пакета «Базовий»', 'у пакеті «Повний»'),
               items=[('mpk-d02', 0, 'Обміри', 'Стіни, прорізи, висоти, стояки, вентиляція, електрощиток. На обмірному плані тримаються всі наступні креслення.'),
                      ('mpk-d01', 0, 'Планування', ['2–3 варіанти на вибір', 'план розстановки меблів', 'експлікація: перелік приміщень із площами']),
                      ('mpk-v08', 1, '3D-візуалізації', 'Кожне приміщення: кольори, матеріали, світло й меблі. Правки вносимо тут, до початку ремонту.'),
                      ('mpk-d05', 1, 'Робочі креслення', ['демонтаж і монтаж перегородок', 'розетки, вимикачі, групи світла', 'сантехніка й водопостачання', 'стелі й підлоги з відмітками']),
                      ('mpk-d06', 1, 'Специфікації й кошторис', 'Матеріали, сантехніка, світло й меблі: артикул, кількість, місце. Кошторис ремонту — ±5%, якщо ремонт робить CAS.'),
                      ('mpk-d13', 1, 'Підбір меблів', 'Конкретні моделі й тканини під стиль і бюджет.'),
                      ('mpk-d14', 2, 'Розгортки стін, креслення меблів', 'Кожна стіна з плиткою й панелями. Меблі на замовлення — з розмірами для виробника.'),
                      ('mpk-v11', 2, 'Підбір світла й декору', 'Світильники, текстиль і декор під стиль приміщення: моделі, кількість, місце.'),
                      ('mpk-f03', 2, 'Авторський нагляд', 'Під час ремонту дизайнер приїжджає на обʼєкт, звіряє роботи з проєктом і погоджує заміни матеріалів.')],
               alt='{} — приклад із проєкту Monpark, CAS Development', pk_h='Три пакети', part='Частини {}',
               note='Мінімум — $2 500 для будь-якого пакета. Ремонтні роботи, матеріали й меблі — окремо. Точний склад, суму й строк фіксуємо в договорі.',
               cta='Обговорити проєкт'),
    'ru': dict(h='Что входит в дизайн-проект',
               p='Девять частей — от обмеров до надзора на объекте. Изображения — из реального проекта CAS: ресторан Monpark, 247 листов чертежей.',
               more=('/ru/proekty/monpark-polnyy-proekt', 'Смотреть полный проект Monpark →'),
               lvl=('во всех пакетах', 'с пакета «Базовый»', 'в пакете «Полный»'),
               items=[('mpk-d02', 0, 'Обмеры', 'Стены, проёмы, высоты, стояки, вентиляция, электрощиток. На обмерном плане держатся все следующие чертежи.'),
                      ('mpk-d01', 0, 'Планировка', ['2–3 варианта на выбор', 'план расстановки мебели', 'экспликация: перечень помещений с площадями']),
                      ('mpk-v08', 1, '3D-визуализации', 'Каждое помещение: цвета, материалы, свет и мебель. Правки вносим здесь, до начала ремонта.'),
                      ('mpk-d05', 1, 'Рабочие чертежи', ['демонтаж и монтаж перегородок', 'розетки, выключатели, группы света', 'сантехника и водоснабжение', 'потолки и полы с отметками']),
                      ('mpk-d06', 1, 'Спецификации и смета', 'Материалы, сантехника, свет и мебель: артикул, количество, место. Смета ремонта — ±5%, если ремонт делает CAS.'),
                      ('mpk-d13', 1, 'Подбор мебели', 'Конкретные модели и ткани под стиль и бюджет.'),
                      ('mpk-d14', 2, 'Развёртки стен, чертежи мебели', 'Каждая стена с плиткой и панелями. Мебель на заказ — с размерами для производителя.'),
                      ('mpk-v11', 2, 'Подбор света и декора', 'Светильники, текстиль и декор под стиль помещения: модели, количество, место.'),
                      ('mpk-f03', 2, 'Авторский надзор', 'Во время ремонта дизайнер приезжает на объект, сверяет работы с проектом и согласовывает замены материалов.')],
               alt='{} — пример из проекта Monpark, CAS Development', pk_h='Три пакета', part='Части {}',
               note='Минимум — $2 500 для любого пакета. Ремонтные работы, материалы и мебель — отдельно. Точный состав, сумму и срок фиксируем в договоре.',
               cta='Обсудить проект'),
}

# «Що входить у дизайн-проєкт» — ще 8 мов (19.12.2026): той самий склад, що й uk/ru; посилання — на сторінку Monpark своєю мовою.
SCOPE.update({
    'en': dict(h='What a design project includes',
               p='Nine parts, from measurements to supervision on site. The images come from a real CAS project: the Monpark restaurant, 247 drawing sheets.',
               more=('/en/proekty/monpark-full-project', 'See the full Monpark project →'),
               lvl=('in every package', 'from the Standard package', 'in the Full package'),
               items=[('mpk-d02', 0, 'Measurements', 'Walls, openings, heights, risers, ventilation and the electrical panel. Every later drawing is based on the measured plan.'),
                      ('mpk-d01', 0, 'Layout', ['2–3 options to choose from', 'furniture plan', 'room schedule with areas']),
                      ('mpk-v08', 1, '3D visualisations', 'Every room: colours, materials, lighting and furniture. Changes are made here, before renovation starts.'),
                      ('mpk-d05', 1, 'Working drawings', ['partitions to remove and build', 'sockets, switches and lighting circuits', 'plumbing and water supply', 'ceilings and floors with levels']),
                      ('mpk-d06', 1, 'Specifications and cost estimate', 'Materials, plumbing, lighting and furniture: item code, quantity and location. The renovation estimate is within ±5% if CAS does the renovation.'),
                      ('mpk-d13', 1, 'Furniture selection', 'Specific models and fabrics to suit the style and budget.'),
                      ('mpk-d14', 2, 'Wall elevations, furniture drawings', 'Every wall with its tiles and panels. Custom furniture comes with dimensions for the maker.'),
                      ('mpk-v11', 2, 'Lighting and decor selection', 'Light fittings, textiles and decor to suit each room: models, quantities and placement.'),
                      ('mpk-f03', 2, 'Designer supervision', 'During the renovation the designer visits the site, checks the work against the project and approves any material substitutions.')],
               alt='{} — an example from the Monpark project, CAS Development', pk_h='Three packages', part='Parts {}',
               note='Minimum $2,500 for any package. Renovation work, materials and furniture are separate. The exact scope, fee and timeline are fixed in the contract.',
               cta='Discuss your project'),
    'es': dict(h='Qué incluye un proyecto de diseño',
               p='Nueve partes, desde la medición hasta la supervisión en obra. Las imágenes son de un proyecto real de CAS: el restaurante Monpark, 247 láminas de planos.',
               more=('/es/proekty/monpark-proyecto-completo', 'Ver el proyecto completo de Monpark →'),
               lvl=('en todos los paquetes', 'desde el paquete Estándar', 'en el paquete Completo'),
               items=[('mpk-d02', 0, 'Medición', 'Paredes, huecos, alturas, bajantes, ventilación y cuadro eléctrico. Todos los planos posteriores parten del plano de medición.'),
                      ('mpk-d01', 0, 'Distribución', ['2–3 variantes para elegir', 'plano de mobiliario', 'cuadro de superficies por estancia']),
                      ('mpk-v08', 1, 'Visualizaciones 3D', 'Cada estancia: colores, materiales, luz y muebles. Los cambios se hacen aquí, antes de empezar la obra.'),
                      ('mpk-d05', 1, 'Planos de ejecución', ['tabiques a derribar y a levantar', 'enchufes, interruptores y circuitos de luz', 'fontanería y suministro de agua', 'techos y suelos con cotas']),
                      ('mpk-d06', 1, 'Especificaciones y presupuesto', 'Materiales, sanitarios, iluminación y muebles: referencia, cantidad y ubicación. El presupuesto de obra tiene un margen de ±5% si la obra la hace CAS.'),
                      ('mpk-d13', 1, 'Selección de muebles', 'Modelos y tejidos concretos según el estilo y el presupuesto.'),
                      ('mpk-d14', 2, 'Alzados de paredes, planos de muebles', 'Cada pared con su alicatado y paneles. Los muebles a medida, con dimensiones para el fabricante.'),
                      ('mpk-v11', 2, 'Selección de iluminación y decoración', 'Lámparas, textiles y decoración según el estilo de cada espacio: modelos, cantidades y ubicación.'),
                      ('mpk-f03', 2, 'Supervisión del diseñador', 'Durante la obra, el diseñador visita el lugar, comprueba los trabajos frente al proyecto y aprueba los cambios de materiales.')],
               alt='{} — ejemplo del proyecto Monpark, CAS Development', pk_h='Tres paquetes', part='Partes {}',
               note='Mínimo $2\u202f500 para cualquier paquete. La obra, los materiales y los muebles van aparte. El alcance, el importe y el plazo exactos se fijan en el contrato.',
               cta='Hablar del proyecto'),
    'pl': dict(h='Co obejmuje projekt wnętrza',
               p='Dziewięć części — od inwentaryzacji po nadzór na budowie. Ilustracje pochodzą z prawdziwego projektu CAS: restauracji Monpark, 247 arkuszy rysunków.',
               more=('/pl/proekty/monpark-pelny-projekt', 'Zobacz pełny projekt Monpark →'),
               lvl=('we wszystkich pakietach', 'od pakietu Standardowego', 'w pakiecie Pełnym'),
               items=[('mpk-d02', 0, 'Inwentaryzacja', 'Ściany, otwory, wysokości, piony, wentylacja, rozdzielnica. Na planie inwentaryzacji opierają się wszystkie dalsze rysunki.'),
                      ('mpk-d01', 0, 'Układ funkcjonalny', ['2–3 warianty do wyboru', 'plan ustawienia mebli', 'zestawienie pomieszczeń z powierzchniami']),
                      ('mpk-v08', 1, 'Wizualizacje 3D', 'Każde pomieszczenie: kolory, materiały, światło i meble. Poprawki wprowadzamy tutaj, przed rozpoczęciem remontu.'),
                      ('mpk-d05', 1, 'Rysunki wykonawcze', ['ścianki do wyburzenia i postawienia', 'gniazdka, włączniki i obwody światła', 'instalacja wodno-kanalizacyjna', 'sufity i podłogi z rzędnymi']),
                      ('mpk-d06', 1, 'Specyfikacje i kosztorys', 'Materiały, armatura, oświetlenie i meble: symbol, ilość, miejsce. Kosztorys remontu ±5%, jeśli remont wykonuje CAS.'),
                      ('mpk-d13', 1, 'Dobór mebli', 'Konkretne modele i tkaniny dopasowane do stylu i budżetu.'),
                      ('mpk-d14', 2, 'Rozkłady ścian, rysunki mebli', 'Każda ściana z płytkami i panelami. Meble na wymiar — z wymiarami dla producenta.'),
                      ('mpk-v11', 2, 'Dobór oświetlenia i dekoracji', 'Oprawy, tekstylia i dekoracje dopasowane do stylu wnętrza: modele, ilość, miejsce.'),
                      ('mpk-f03', 2, 'Nadzór autorski', 'W trakcie remontu projektant przyjeżdża na budowę, porównuje prace z projektem i zatwierdza zamiany materiałów.')],
               alt='{} — przykład z projektu Monpark, CAS Development', pk_h='Trzy pakiety', part='Części {}',
               note='Minimum $2\u202f500 dla każdego pakietu. Prace remontowe, materiały i meble — osobno. Dokładny zakres, kwotę i termin ustalamy w umowie.',
               cta='Omówić projekt'),
    'de': dict(h='Was ein Designprojekt umfasst',
               p='Neun Teile — vom Aufmaß bis zur Oberleitung auf der Baustelle. Die Bilder stammen aus einem echten CAS-Projekt: dem Restaurant Monpark, 247 Zeichnungsblätter.',
               more=('/de/proekty/monpark-gesamtprojekt', 'Das gesamte Monpark-Projekt ansehen →'),
               lvl=('in allen Paketen', 'ab dem Standard-Paket', 'im vollständigen Paket'),
               items=[('mpk-d02', 0, 'Aufmaß', 'Wände, Öffnungen, Höhen, Steigleitungen, Lüftung, Sicherungskasten. Alle weiteren Zeichnungen bauen auf dem Aufmaßplan auf.'),
                      ('mpk-d01', 0, 'Grundrissplanung', ['2–3 Varianten zur Auswahl', 'Möblierungsplan', 'Raumliste mit Flächen']),
                      ('mpk-v08', 1, '3D-Visualisierungen', 'Jeder Raum: Farben, Materialien, Licht und Möbel. Änderungen machen wir hier, bevor die Renovierung beginnt.'),
                      ('mpk-d05', 1, 'Ausführungszeichnungen', ['Wände für Abbruch und Neubau', 'Steckdosen, Schalter und Lichtkreise', 'Sanitär und Wasserversorgung', 'Decken und Böden mit Höhenangaben']),
                      ('mpk-d06', 1, 'Spezifikationen und Kostenschätzung', 'Materialien, Sanitär, Leuchten und Möbel: Artikel, Menge, Einbauort. Die Renovierungskosten liegen bei ±5 %, wenn CAS die Renovierung ausführt.'),
                      ('mpk-d13', 1, 'Möbelauswahl', 'Konkrete Modelle und Stoffe passend zu Stil und Budget.'),
                      ('mpk-d14', 2, 'Wandabwicklungen, Möbelzeichnungen', 'Jede Wand mit Fliesen und Paneelen. Maßmöbel mit Maßen für den Hersteller.'),
                      ('mpk-v11', 2, 'Auswahl von Licht und Deko', 'Leuchten, Textilien und Deko passend zum Raum: Modelle, Mengen, Platzierung.'),
                      ('mpk-f03', 2, 'Künstlerische Oberleitung', 'Während der Renovierung kommt der Designer auf die Baustelle, prüft die Arbeiten anhand des Projekts und stimmt Materialänderungen ab.')],
               alt='{} — Beispiel aus dem Projekt Monpark, CAS Development', pk_h='Drei Pakete', part='Teile {}',
               note='Mindestens $2\u202f500 für jedes Paket. Bauarbeiten, Materialien und Möbel separat. Genauer Umfang, Betrag und Termin werden im Vertrag festgelegt.',
               cta='Projekt besprechen'),
    'fr': dict(h='Ce que comprend un projet de design',
               p='Neuf parties, du relevé au suivi de chantier. Les images viennent d’un vrai projet CAS : le restaurant Monpark, 247 planches de plans.',
               more=('/fr/proekty/monpark-projet-complet', 'Voir le projet complet Monpark →'),
               lvl=('dans toutes les formules', 'à partir de la formule Standard', 'dans la formule Complète'),
               items=[('mpk-d02', 0, 'Relevé', 'Murs, ouvertures, hauteurs, colonnes, ventilation, tableau électrique. Tous les plans suivants reposent sur le plan de relevé.'),
                      ('mpk-d01', 0, 'Plan d’aménagement', ['2 à 3 variantes au choix', 'plan d’implantation du mobilier', 'tableau des pièces avec surfaces']),
                      ('mpk-v08', 1, 'Visualisations 3D', 'Chaque pièce : couleurs, matériaux, lumière et mobilier. Les modifications se font ici, avant le début des travaux.'),
                      ('mpk-d05', 1, 'Plans d’exécution', ['cloisons à démolir et à monter', 'prises, interrupteurs et circuits d’éclairage', 'plomberie et alimentation en eau', 'plafonds et sols avec niveaux']),
                      ('mpk-d06', 1, 'Descriptifs et devis', 'Matériaux, sanitaires, luminaires et mobilier : référence, quantité, emplacement. Devis des travaux à ±5 % si les travaux sont réalisés par CAS.'),
                      ('mpk-d13', 1, 'Choix du mobilier', 'Modèles et tissus précis selon le style et le budget.'),
                      ('mpk-d14', 2, 'Élévations des murs, plans de mobilier', 'Chaque mur avec carrelage et panneaux. Mobilier sur mesure avec cotes pour le fabricant.'),
                      ('mpk-v11', 2, 'Choix de l’éclairage et de la déco', 'Luminaires, textiles et déco adaptés au style de chaque pièce : modèles, quantités, emplacement.'),
                      ('mpk-f03', 2, 'Suivi de chantier par le designer', 'Pendant les travaux, le designer se rend sur place, vérifie les travaux par rapport au projet et valide les changements de matériaux.')],
               alt='{} — exemple tiré du projet Monpark, CAS Development', pk_h='Trois formules', part='Parties {}',
               note='Minimum $2\u202f500 pour toute formule. Travaux, matériaux et mobilier à part. Le contenu, le montant et le délai exacts sont fixés dans le contrat.',
               cta='Parler du projet'),
    'pt': dict(h='O que inclui um projeto de design',
               p='Nove partes, do levantamento ao acompanhamento em obra. As imagens são de um projeto real da CAS: o restaurante Monpark, 247 folhas de desenhos.',
               more=('/pt/proekty/monpark-projeto-completo', 'Ver o projeto completo Monpark →'),
               lvl=('em todos os pacotes', 'a partir do pacote Standard', 'no pacote Completo'),
               items=[('mpk-d02', 0, 'Levantamento', 'Paredes, vãos, alturas, prumadas, ventilação e quadro elétrico. Todos os desenhos seguintes assentam na planta de levantamento.'),
                      ('mpk-d01', 0, 'Planta', ['2–3 variantes à escolha', 'planta de mobiliário', 'quadro de áreas por divisão']),
                      ('mpk-v08', 1, 'Visualizações 3D', 'Cada divisão: cores, materiais, luz e mobiliário. As alterações fazem-se aqui, antes de começar a obra.'),
                      ('mpk-d05', 1, 'Desenhos de execução', ['paredes a demolir e a construir', 'tomadas, interruptores e circuitos de luz', 'canalização e abastecimento de água', 'tetos e pavimentos com cotas']),
                      ('mpk-d06', 1, 'Especificações e orçamento', 'Materiais, louças sanitárias, iluminação e mobiliário: referência, quantidade e local. O orçamento da obra tem margem de ±5% se a obra for da CAS.'),
                      ('mpk-d13', 1, 'Seleção de mobiliário', 'Modelos e tecidos concretos de acordo com o estilo e o orçamento.'),
                      ('mpk-d14', 2, 'Alçados de paredes, desenhos de mobiliário', 'Cada parede com revestimentos e painéis. Mobiliário por medida com dimensões para o fabricante.'),
                      ('mpk-v11', 2, 'Seleção de iluminação e decoração', 'Candeeiros, têxteis e decoração de acordo com o estilo de cada espaço: modelos, quantidades e localização.'),
                      ('mpk-f03', 2, 'Acompanhamento do designer', 'Durante a obra, o designer vai ao local, confere os trabalhos com o projeto e aprova substituições de materiais.')],
               alt='{} — exemplo do projeto Monpark, CAS Development', pk_h='Três pacotes', part='Partes {}',
               note='Mínimo de $2\u202f500 para qualquer pacote. Obra, materiais e mobiliário à parte. O âmbito, o valor e o prazo exatos ficam fixados no contrato.',
               cta='Falar sobre o projeto'),
    'zh': dict(h='设计方案包含哪些内容',
               p='共九个部分，从现场测量到施工阶段的设计监督。图片来自 CAS 的真实项目：Monpark 餐厅，共 247 张图纸。',
               more=('/zh/proekty/monpark-full-project', '查看 Monpark 完整项目 →'),
               lvl=('所有套餐均含', '标准套餐起', '完整套餐包含'),
               items=[('mpk-d02', 0, '现场测量', '墙体、门窗洞口、层高、立管、通风和配电箱。后续所有图纸都以测量图为基础。'),
                      ('mpk-d01', 0, '平面布局', ['2–3 个方案可选', '家具布置图', '各房间面积表']),
                      ('mpk-v08', 1, '3D 效果图', '每个房间的颜色、材料、灯光和家具。修改都在这一步完成，在装修开始之前。'),
                      ('mpk-d05', 1, '施工图', ['拆除与新砌墙体', '插座、开关与灯光回路', '给排水', '带标高的吊顶和地面']),
                      ('mpk-d06', 1, '物料清单与预算', '材料、洁具、灯具和家具：型号、数量、位置。由 CAS 施工时，装修预算误差在 ±5% 以内。'),
                      ('mpk-d13', 1, '家具选配', '根据风格和预算选定具体型号和面料。'),
                      ('mpk-d14', 2, '墙面立面图、家具图', '每面墙的瓷砖与饰面板。定制家具附带给厂家的尺寸。'),
                      ('mpk-v11', 2, '灯具与软装选配', '按空间风格选定灯具、布艺和饰品：型号、数量和位置。'),
                      ('mpk-f03', 2, '设计师现场监督', '装修期间设计师到现场，按方案核对施工，并确认材料替换。')],
               alt='{} — Monpark 项目示例，CAS Development', pk_h='三个套餐', part='第 {} 部分',
               note='任何套餐最低 $2,500。施工、材料和家具另计。具体内容、金额和工期在合同中确定。',
               cta='咨询项目'),
    'ar': dict(h='ماذا يشمل مشروع التصميم',
               p='تسعة أجزاء، من رفع القياسات إلى الإشراف في الموقع. الصور من مشروع حقيقي لـ CAS: مطعم Monpark، 247 لوحة رسومات.',
               more=('/ar/proekty/monpark-full-project', 'شاهد مشروع Monpark كاملًا ←'),
               lvl=('في كل الباقات', 'من الباقة الأساسية', 'في الباقة الكاملة'),
               items=[('mpk-d02', 0, 'رفع القياسات', 'الجدران والفتحات والارتفاعات والمواسير والتهوية ولوحة الكهرباء. كل الرسومات التالية تُبنى على مخطط القياسات.'),
                      ('mpk-d01', 0, 'التخطيط', ['2–3 خيارات للاختيار', 'مخطط توزيع الأثاث', 'جدول الغرف ومساحاتها']),
                      ('mpk-v08', 1, 'تصاميم ثلاثية الأبعاد', 'كل غرفة: الألوان والمواد والإضاءة والأثاث. نجري التعديلات هنا، قبل بدء التشطيب.'),
                      ('mpk-d05', 1, 'الرسومات التنفيذية', ['الجدران المطلوب هدمها وبناؤها', 'المقابس والمفاتيح ودوائر الإضاءة', 'السباكة وتمديدات المياه', 'الأسقف والأرضيات مع المناسيب']),
                      ('mpk-d06', 1, 'المواصفات وتقدير التكلفة', 'المواد والأدوات الصحية والإضاءة والأثاث: الطراز والكمية والموقع. تقدير تكلفة التشطيب ضمن ±5% إذا نفّذت CAS الأعمال.'),
                      ('mpk-d13', 1, 'اختيار الأثاث', 'طرازات وأقمشة محددة تناسب الأسلوب والميزانية.'),
                      ('mpk-d14', 2, 'واجهات الجدران ورسومات الأثاث', 'كل جدار مع البلاط والألواح. الأثاث حسب الطلب مع المقاسات للمصنّع.'),
                      ('mpk-v11', 2, 'اختيار الإضاءة والديكور', 'وحدات الإضاءة والمنسوجات والديكور بما يناسب أسلوب كل مساحة: الطرازات والكميات والمواقع.'),
                      ('mpk-f03', 2, 'إشراف المصمم', 'خلال التشطيب يزور المصمم الموقع ويطابق الأعمال مع المشروع ويوافق على استبدال المواد.')],
               alt='{} — مثال من مشروع Monpark، CAS Development', pk_h='ثلاث باقات', part='الأجزاء {}',
               note='الحد الأدنى $2\u202f500 لأي باقة. أعمال التشطيب والمواد والأثاث منفصلة. يُحدَّد المحتوى والمبلغ والمدة بدقة في العقد.',
               cta='ناقش مشروعك'),
})


def scope_html(lang):
    """Блок «Що входить у дизайн-проєкт» (#sklad): 9 частин з аркушами + 3 пакети. Мова без SCOPE — пакети, як були."""
    d = SCOPE.get(lang)
    if not d:
        return packages_html(lang)
    o = []
    for i, (img, lvl, h, t) in enumerate(d['items'], 1):
        big = next(w for w in (1600, 1280) if os.path.exists(os.path.join(ROOT, f'img/p/{img}-{w}.webp')))
        w, hh = Image.open(os.path.join(ROOT, f'img/p/{img}-600.webp')).size
        body = '<ul>' + ''.join(f'<li>{e(x)}</li>' for x in t) + '</ul>' if isinstance(t, list) else f'<p>{e(t)}</p>'
        o.append(f'<li><a href="/img/p/{img}-{big}.webp"><img src="/img/p/{img}-600.webp" loading="lazy" decoding="async" width="{w}" height="{hh}" '
                 f'alt="{a(d["alt"].format(h))}"></a><div><h3><span>{i}</span> {e(h)}</h3>{body}<small>{e(d["lvl"][lvl])}</small></div></li>')
    pk = ''
    for lvl, (name, price) in enumerate(PACKAGES[lang]['pk']):
        n = sum(1 for x in d['items'] if x[1] <= lvl)
        names = ', '.join(x[2] if lang == 'de' else x[2][0].lower() + x[2][1:] for x in d['items'] if x[1] == lvl)  # у німецькій іменники з великої
        pk += (f'<li><b>{e(name)}</b><span class="pk-p">{e(price)}</span><span>{e(d["part"].format(f"1–{n}"))}'
               + (f': {e(names)}' if not lvl else f': + {e(names)}') + '</span></li>')
    return ('<!--cas:scope--><section id="sklad"><div class="w">\n' f'  <h2>{e(d["h"])}</h2>\n'
            f'  <p class="ds-in">{e(d["p"])} <a href="{d["more"][0]}">{e(d["more"][1])}</a></p>\n'
            f'  <ol class="ds">{"".join(o)}</ol>\n  <h3 class="ds-h">{e(d["pk_h"])}</h3>\n  <ul class="ds-pk">{pk}</ul>\n'
            f'  <p class="pk-m"><small>{e(d["note"])}</small></p>\n  <p class="ds-b"><a class="btn main" href="#zayavka">{e(d["cta"])}</a></p>\n'
            '</div></section><!--/cas:scope-->\n')


# Три рівні ремонту квартири (ПРОТОТИП 30.11.2026 для знімків власнику — на сайт лише після «так» власника; гілка feat/reno-tiers).
# Ціни рівнів — Михайло 29.11.2026, склад — Михайло 30.11.2026 («да» на чернетку): в усіх трьох — роботи + чорнові матеріали;
# чистові матеріали, меблі й техніка — окремо; різниця — у складності робіт. Для Європи цін рівнів немає — лише «від $850/м²».
# Ставки — rates.RENO_LV (одне джерело з калькулятором); картка показує лише те, що додає до попереднього рівня (як PACKAGES). Лише uk.
# Розмітка — ті самі .pk-картки, що в пакетах дизайну (+ .pk-v: на телефоні колонкою, не свайпом), без кнопок посеред сторінки.
TIERS = {
    'uk': dict(h='Три рівні ремонту квартири',
               pk=[('Базовий', 'base'), ('Комфорт', 'comfort'), ('Преміум', 'premium')],
               items=[('стіни під фарбування', 0), ('типові стелі', 0), ('стандартна розкладка плитки й підлоги', 0),
                      ('приховані двері й плінтус', 1), ('тіньові шви', 1), ('стелі з підсвіткою', 1), ('тепла підлога', 1), ('більше сценаріїв світла', 1),
                      ('великоформатний керамограніт і камінь', 2), ('декоративні покриття й панелі', 2), ('приховане кондиціонування й вентиляція', 2), ('розумний дім', 2)],
               plus='Усе з рівня «{}», а також:', frm='від', m2='м²',
               note='У всіх трьох рівнях — роботи + чорнові матеріали; чистові матеріали, меблі й техніка — окремо, за кошторисом. '
                    'Різниця — у складності робіт. Для обʼєктів у Європі — від {eu}/м², без поділу на рівні.'),
}


def tiers_html(lang):
    """Три рівні ремонту квартири: Базовий / Комфорт / Преміум — назва, «від $…/м²» (rates.RENO_LV), що додає до попереднього рівня.
    Мова без TIERS — порожньо (збірка інших мов не змінюється)."""
    d = TIERS.get(lang)
    if not d:
        return ''
    import rates
    cards = ''
    for i, (name, key) in enumerate(d['pk']):
        plus = f'<li><b>{e(d["plus"].format(d["pk"][i - 1][0]))}</b></li>' if i else ''
        yes = plus + ''.join(f'<li>{e(t)}</li>' for t, lvl in d['items'] if lvl == i)
        cards += (f'<div class="card pk-c"><h3>{e(name)}</h3><p class="pk-p">{d["frm"]} {i18n.usd(rates.RENO_LV[key], lang)}/{d["m2"]}</p>'
                  f'<ul class="pk-l">{yes}</ul></div>')
    note = d['note'].format(eu=i18n.usd(rates.RATES['reno'][1], lang))
    return ('<!--cas:tiers--><section id="rivni"><div class="w">\n' f'  <h2>{e(d["h"])}</h2>\n'
            f'  <div class="pk pk-v">{cards}</div>\n'
            f'  <p class="pk-m"><small>{e(note)}</small></p>\n'
            '</div></section><!--/cas:tiers-->\n')


def _prices_cfg(block):
    """Конфіг таблиці цін з уже вставленого блоку ручної сторінки: h2, вступ (з посиланнями) і рядки."""
    import ux
    block = ux._tile_unh3(block)  # плитка: назва — h3.xh (ux._tile_h3, 30.11.2026) → знову <h2>
    h2 = html.unescape(re.search(r'<h2[^>]*>(.*?)</h2>', block).group(1))
    p = re.search(r'</h2><p>(.*?)</p><div class="ptab">', block)
    p = MDLINK_BACK(html.unescape(p.group(1))) if p else ''
    rates = {int(r) for r in re.findall(r'data-est="\d+x(\d+)"', block)}
    return {'h2': h2, 'p': p, 'rows': [k for k, r in PRICE_ROWS.items() if r in rates]}


MDLINK_BACK = lambda s: re.sub(r'<a href="(/[^"]*)">(.*?)</a>', r'[\2](\1)', s)


def sync_manual(generated):
    """Ручні сторінки (не з pages/*.json): оновлює блоки між маркерами з тих самих джерел, що й лендинги —
    «Гарантії» (стандартна розмітка .grid), «Таблиця цін» і «Пакети дизайну». Мова — з <html lang>."""
    langs = {i18n.meta(l)['hreflang'].split('-')[0]: l for l in GUAR}
    out = []
    for f in sorted(glob.glob(os.path.join(ROOT, '*.html')) + glob.glob(os.path.join(ROOT, '*/*.html'))):
        rel = os.path.relpath(f, ROOT)
        if rel.startswith(('tools/', '.claude', 'blog/', 'styleguide/')) or '/blog/' in rel or rel in generated:
            continue
        s = open(f, encoding='utf-8').read()
        if '<!--cas:' not in s:
            continue
        m = re.search(r'<html[^>]*\blang="([a-z]+)', s)
        lang = langs.get(m.group(1) if m else 'uk', 'uk')
        n = re.sub(r'<!--cas:guarantees-->.*?<!--/cas:guarantees-->\n?', lambda x: guarantees_html(lang, no5='±5' not in x.group(0), rel=rel), s, flags=re.S)  # без ±5% на сторінці — так і лишається (будівництво)
        if lang in PACKAGES:
            n = re.sub(r'<!--cas:packages-->.*?<!--/cas:packages-->\n?', lambda x: packages_html(lang), n, flags=re.S)
        n = re.sub(r'<!--cas:scope-->.*?<!--/cas:scope-->\n?', lambda x: scope_html(lang), n, flags=re.S)  # «Що входить у дизайн-проєкт»
        if lang in GEO:  # блок «Географія» (посилання на сторінки міст)
            n = re.sub(r'<!--cas:geo:(kyiv|ua|hubs)-->.*?<!--/cas:geo-->\n?', lambda x: geo_html(lang, x.group(1)), n, flags=re.S)
        if lang in TIERS:  # три рівні ремонту (прототип): маркер <!--cas:tiers-->…<!--/cas:tiers--> на ручній сторінці
            n = re.sub(r'<!--cas:tiers-->.*?<!--/cas:tiers-->\n?', lambda x: tiers_html(lang), n, flags=re.S)
        if lang in PRICES:  # заголовок і вступ — з наявного блоку, рядки — за ставками в data-est
            n = re.sub(r'<!--cas:prices-->.*?<!--/cas:prices-->\n?', lambda x: prices_html(lang, _prices_cfg(x.group(0))), n, flags=re.S)
        if n != s:
            n = chrome.apply(n, rel)  # шапка/футер і типографіка (нерозривні пробіли) — як після chrome.py
            if n != s:
                open(f, 'w', encoding='utf-8').write(n)
                out.append(rel)
    return out


def area_served(lang):
    """Географія (підтверджено Михайлом): Київ і область, Україна, Європа, світ."""
    t = L[lang]
    return [{'@type': 'City', 'name': t['city']}, {'@type': 'AdministrativeArea', 'name': t['region']},
            {'@type': 'Country', 'name': t['country']}, {'@type': 'Continent', 'name': t['europe']}]


# мінімальний вузол організації замість голого посилання на #business (повні дані LocalBusiness — на головній, той самий @id)
ORG = {'@type': 'Organization', '@id': B + '#business', 'name': 'CAS Development', 'url': B, 'logo': B + 'apple-touch-icon.png'}
# профілі бренду для головних сторінок мов (Knowledge Graph): Instagram, Google Maps (cid), YouTube — Kuula не додаємо;
# YouTube media.py підставляє з tools/site/media.json (youtube_channel)
SAME_AS = ['https://www.instagram.com/cas_development/', 'https://maps.google.com/?cid=15015666645432112566',
           'https://www.youtube.com/@cas_development']
# офіс і години роботи — з Google Business Profile (09.11.2026): вул. Антоновича, 44, 03186; Пн–Пт 10:00–20:00, Сб–Нд вихідні (онлайн 24/7)
HOURS = [{'@type': 'OpeningHoursSpecification', 'dayOfWeek': ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
          'opens': '10:00', 'closes': '20:00'}]
STREET = {'uk': 'вул. Антоновича, 44', 'ru': 'ул. Антоновича, 44'}  # інші мови — латиницею
LB_GEO = {'@type': 'GeoCoordinates', 'latitude': 50.4335971, 'longitude': 30.5131241}
MAP = 'https://maps.google.com/?cid=15015666645432112566'


# засновник (Михайло 09.11.2026): особисті LinkedIn і TikTok — sameAs засновника, не студії (профілі студії — SAME_AS)
FOUNDER_SAME_AS = ['https://www.linkedin.com/in/mykhailo-litovchuk-818846244', 'https://www.tiktok.com/@li_mi_tless',
                   'https://www.behance.net/mykhailol2']  # Behance Михайла — 21.11.2026
FOUNDER = {'uk': ('Михайло', 'Засновник і CEO'), 'ru': ('Михаил', 'Основатель и CEO')}  # інші мови — латиницею
def founder(lang):
    n, r = FOUNDER.get(lang, ('Mykhailo', 'Founder and CEO'))
    return {'@type': 'Person', 'name': n, 'jobTitle': r, 'sameAs': FOUNDER_SAME_AS}


offers = ldfix.offers  # рядок ціни → Offer (tools/site/ldfix.py; той самий розбір доповнює ручні сторінки)


def business(lang, **extra):
    """Повний вузол LocalBusiness (той самий @id, що на головній) для «Контактів» і «Про студію» всіх мов."""
    t = L[lang]
    return dict({'@type': ['HomeAndConstructionBusiness', 'GeneralContractor'], '@id': B + '#business', 'name': 'CAS Development', 'url': B,
                 'logo': B + 'apple-touch-icon.png', 'image': B + 'img/og-cas.jpg', 'telephone': '+380978667755', 'priceRange': '$$$',
                 'address': {'@type': 'PostalAddress', 'streetAddress': STREET.get(lang, '44 Antonovycha St'), 'addressLocality': t['city'],
                             'postalCode': '03186', 'addressCountry': 'UA'},
                 'geo': LB_GEO, 'hasMap': MAP, 'openingHoursSpecification': HOURS, 'sameAs': SAME_AS, 'founder': founder(lang)}, **extra)
e = lambda s: html.escape(s, quote=False)
a = lambda s: html.escape(s, quote=True)
# посилання в тексті абзаців «about» і відповідей FAQ: [анкор](/url) → <a href="/url">анкор</a> (у JSON-LD — лише анкор)
MDLINK = re.compile(r'\[([^\]]+)\]\((/[^)\s]*)\)')
rich = lambda s: MDLINK.sub(lambda m: f'<a href="{m.group(2)}">{m.group(1)}</a>', e(s))
plain = lambda s: MDLINK.sub(r'\1', s)


def url(lang, slug):
    return B + i18n.meta(lang)['prefix'] + ('' if slug == 'index' else slug)


def path(lang, slug):
    return i18n.meta(lang)['prefix'] + slug + '.html'


def title_tag(t):
    """<title> до 60 символів: якщо з брендом довше — без суфікса « | CAS Development» / « | CAS» (og:title лишається повним)."""
    return t if len(t) <= 60 else re.sub(r'\s*[|—–]\s*CAS(?: Development)?\s*$', '', t)


# Дочірні лендинги без власного місця в меню: хаб кластера-«батька» кожною мовою посилається на них у «Інші послуги» (rel),
# інакше сторінки мов — сирітські (seo.py). Ключі — id кластерів tools/site/lang/clusters*.json; підпис — коротка назва мовою.
HUB_CHILDREN = {
    'design': {'cost-design': dict(en='Interior design cost', es='Precio del diseño de interiores', pl='Cena projektu wnętrza',
                                   de='Kosten der Innenarchitektur', fr='Prix de l’architecture d’intérieur', zh='室内设计价格',
                                   ar='تكلفة التصميم الداخلي', pt='Preço do design de interiores')},
    'business': {'retail': dict(en='Shops and showrooms', es='Tiendas y showrooms', pl='Sklepy i showroomy', de='Läden und Showrooms',
                                fr='Boutiques et showrooms', zh='商店与展厅', ar='المتاجر وصالات العرض', pt='Lojas e showrooms')},
    'renovation': {'geo-europe': dict(en='Renovation and construction in Europe', es='Reforma y construcción en Europa',
                                      pl='Remont i budowa w Europie', de='Renovierung und Bau in Europa',
                                      fr='Rénovation et construction en Europe', zh='欧洲装修与建造',
                                      ar='التجديد والبناء في أوروبا', pt='Remodelação e construção na Europa')},
}


def hub_rel(p):
    """Додає в p['rel'] хаба посилання на його дочірні лендинги (HUB_CHILDREN), якщо їх там ще немає."""
    lang, c = p['lang'], i18n.clusters()
    here = '/' + i18n.meta(lang)['prefix'] + ('' if p['slug'] == 'index' else p['slug'])
    for hub, kids in HUB_CHILDREN.items():
        if c.get(hub, {}).get(lang) != here: continue
        rel = p.setdefault('rel', [])
        for kid, names in kids.items():
            u = c.get(kid, {}).get(lang)
            if u and lang in names and all(x[0] != u for x in rel):
                rel.append([u, names[lang]])
    return p


def faqs(p):
    """Усі пари питання-відповідь: з "faq", з груп "groups" (сторінка частих питань) або з секцій типу faq."""
    return (p.get('faq') or [qa for g in p.get('groups', []) for qa in g['faq']]
            or [qa for x in p.get('sections', []) if x['t'] == 'faq' for qa in x['items']])


def groups_html(p):
    t = L[p['lang']]
    o = ['<section><div class="w">', f'  <h2>{t["sections"]}</h2>',
         '  <div class="rel">' + ''.join(f'<a href="#{g["id"]}">{e(g["h2"])}</a>' for g in p['groups']) + '</div>',
         '</div></section>\n']
    for g in p['groups']:
        o += [f'<section id="{g["id"]}"><div class="w">', f'  <h2>{e(g["h2"])}</h2>',
              '  ' + ''.join(f'<details><summary>{e(q)}</summary><p>{rich(x)}</p></details>' for q, x in g['faq'])]
        if g.get('links'):
            o.append('  <div class="rel" style="margin-top:18px">' + ''.join(f'<a href="{u}">{e(n)}</a>' for u, n in g['links']) + '</div>')
        o.append('</div></section>\n')
    if p.get('rel'):
        o += ['<section><div class="w">', f'  <h2>{t["svc"]}</h2>',
              '  <div class="rel">' + ''.join(f'<a href="{u}">{e(n)}</a>' for u, n in p['rel']) + '</div>',
              '</div></section>\n']
    return o


# «Етапи робіт» (stages): кадри — AI-візуалізації з банку зображень, не фото обʼєктів CAS (29.11.2026, зауваги координатора сайту) —
# alt починається з «Візуалізація етапу: …» мовою сторінки; підписи лишаються нейтральні (рішення Михайла — без позначок AI)
STAGE_ALT = dict(uk='Візуалізація етапу: ', ru='Визуализация этапа: ', en='Stage visualization: ', es='Visualización de la etapa: ',
                 zh='阶段效果图：', pl='Wizualizacja etapu: ', de='Visualisierung der Bauphase: ', fr='Visualisation de l’étape : ',
                 pt='Visualização da etapa: ', ar='تصور المرحلة: ')
# сітка етапів без «сироти» в останньому ряду: телефон і планшет — 2 колонки (непарна кількість — останній кадр на весь ряд),
# з 1024 px — --gc колонок (gal_cols: 4 → 4, 5 → 5, 6 → 3 × 2, 8 → 4 × 2…)
STAGES_CSS = ('<style>.gal.gst{grid-template-columns:repeat(2,minmax(0,1fr))}.gal.gst[data-odd]>:last-child{grid-column:1/-1}'
              '@media(min-width:1024px){.gal.gst{grid-template-columns:repeat(var(--gc),minmax(0,1fr))}.gal.gst[data-odd]>:last-child{grid-column:auto}}</style>')


def gal_cols(n):
    """Колонок на ПК: увесь ряд заповнений (n ≤ 5 — один ряд; далі — дільник 3/4/5), інакше — останній ряд ≥ 2 кадрів."""
    if n <= 5:
        return n
    return next((c for c in (3, 4, 5) if n % c == 0), next((c for c in (4, 3, 5) if n % c >= 2), 4))


def gallery_html(lang, items, h2=None, more=True, stages=False):
    t = L[lang]
    figs = []
    for g in items:
        src, cap = g[0], g[1]
        alt = g[2] if len(g) > 2 else cap + t['alt']  # 3-й елемент — змістовний alt
        if stages:
            alt = STAGE_ALT.get(lang, STAGE_ALT['en']) + (alt[:1].lower() + alt[1:] if lang not in ('zh', 'ar') else alt)
        w, h = Image.open(os.path.join(ROOT, src)).size
        figs.append(f'<figure><img src="/{src}" loading="lazy" decoding="async" width="{w}" height="{h}" alt="{a(alt)}"><figcaption>{e(cap)}</figcaption></figure>')
    n = len(figs)
    grid = (f'  {STAGES_CSS}<div class="gal gst" style="--gc:{gal_cols(n)}"' + (' data-odd' if n % 2 else '') + '>') if stages else '  <div class="gal">'
    return ['<section><div class="w">', f'  <h2>{e(h2 or t["proj"])}</h2>', grid + ''.join(figs) + '</div>'] + (
        [f'  <p style="margin-top:18px"><a class="btn" href="{pf}"{hl}>{t["all_portfolio"]}</a></p>'
         for pf in ['/' + i18n.meta(lang)['prefix'] + 'portfolio' if i18n.exists('/' + i18n.meta(lang)['prefix'] + 'portfolio') else '/portfolio']
         for hl in ['' if pf != '/portfolio' else ' hreflang="uk"']] if more else []) + ['</div></section>\n']


def section_html(lang, x):
    """Секції сторінок без шаблону послуги (головна, послуги, про студію, контакти) — лише блоки UI-kit.
    Розширені типи (svc, covers, strip, split, facts, cta, contacts, team, project, pmap) — tools/site/rich.py;
    "kicker" (рядок над H2), "link" (посилання під секцією) і "cls" (клас секції) — для будь-якого типу."""
    if x['t'] in richsec.TYPES:
        return richsec.render(lang, x)
    o = _section_html(lang, x)
    if x.get('kicker') or x.get('link') or x.get('cls'):
        s = ''.join(o)
        if x.get('kicker'):
            # "kicker" над H2 не показуємо (Михайло 24.11.2026: повторював заголовок — rich.head); секція лишається звичайною секцією,
            # як і з ним (ux._tile_ok не робить з неї плитку, бо H2 не перший у блоці), — тому мітка <!--nt--> на його місці
            s = s.replace('<h2', '<!--nt--><h2', 1)
        if x.get('link'):
            k = s.rfind('</div></section>')
            s = s[:k] + richsec.link(x) + s[k:]
        if x.get('cls'):
            s = s.replace('<section', f'<section class="{x["cls"]}"', 1)
        o = [s]
    return o


def _section_html(lang, x):
    t, k = L[lang], x['t']
    h2 = f'  <h2>{e(x["h2"])}</h2>' if x.get('h2') else ''
    sid = f' id="{x["id"]}"' if x.get('id') else ''
    if k == 'cards':  # картки: заголовок (посилання), ціна, роль (картки команди), опис, пункти
        cards = []
        for c in x['items']:
            ttl = f'<a href="{c["href"]}">{e(c["h"])}</a>' if c.get('href') else e(c['h'])
            # c["ico"] (емодзі) не виводимо: лінійну іконку картці ставить ux.py (data-i) — без емодзі в інтерфейсі (unslop)
            cards.append('<div class="card">' + f'<h3>{ttl}</h3>'
                         + (f'<p style="color:var(--ac)">{e(c["price"])}</p>' if c.get('price') else '')
                         + (f'<p style="color:var(--ac);font-size:var(--fs-small)">{e(c["role"])}</p>' if c.get('role') else '')
                         + (f'<p>{e(c["p"])}</p>' if c.get('p') else '')
                         + ('<ul>' + ''.join(f'<li>{e(i)}</li>' for i in c['li']) + '</ul>' if c.get('li') else '')
                         + (f'<p style="margin-top:10px"><a href="{c["href"]}">{e(c["more"])} →</a></p>' if c.get('more') and c.get('href') else '')
                         + '</div>')
        return [f'<section{sid}><div class="w">', h2, '  <div class="grid">' + ''.join(cards) + '</div>', '</div></section>\n']
    if k == 'text':
        return [f'<section{sid}><div class="w txt">{h2.strip()}' + ''.join(f'<p>{rich(p)}</p>' for p in x['p']) + '</div></section>\n']
    if k == 'steps':
        return [f'<section{sid}><div class="w">', h2,
                '  <ol class="steps">' + ''.join(f'<li><div><b>{e(b)}</b><span>{e(s)}</span></div></li>' for b, s in x['items']) + '</ol>',
                '</div></section>\n']
    if k == 'guarantees':
        return [guarantees_html(lang, x.get('more', True), rel=_CUR.get('rel'))]
    if k == 'prices':
        return [prices_html(lang, x)]
    if k == 'packages':
        return [packages_html(lang)]
    if k == 'gallery':
        return gallery_html(lang, x['items'], x.get('h2'), x.get('more', True))
    if k == 'faq':
        return [f'<section{sid}><div class="w">', h2,
                '  ' + ''.join(f'<details><summary>{e(q)}</summary><p>{rich(v)}</p></details>' for q, v in x['items']), '</div></section>\n']
    if k == 'map':  # карта офісу (tools/site/casmap.py): постер + MapLibre по кліку, «Маршрут» і Google Maps
        return [casmap.office_html(lang, x.get('h2'))]
    if k == 'ba':  # «до / після» (/assets/ba.v1.js + .css; підключає build()): лише реальні фото одного обʼєкта
        return [ba_html(lang, x)]
    if k == 'rel':
        return [f'<section{sid}><div class="w">', h2,
                '  <div class="rel">' + ''.join(f'<a href="{u}"' + (' hreflang="uk"' if u in ('/portfolio',) else '') + f'>{e(n)}</a>' for u, n in x['items']) + '</div>',
                '</div></section>\n']
    raise ValueError(f'невідома секція {k}')


# Компонент «до / після» (UI-kit: /styleguide/#ba). Секція {"t": "ba", "h2": "...", "items": [{"before": "img/...webp",
# "after": "img/...webp", "alt_before": "...", "alt_after": "...", "caption": "..."}]} — обидва фото одного ракурсу й розміру.
# Фото «до» не вигадуємо: лише справжні знімки обʼєкта. Без JS видно розріз 50/50; JS — /assets/ba.v1.js (pointer, ←/→, aria).
BA = {'uk': ('До', 'Після', 'Порівняти до і після'), 'ru': ('До', 'После', 'Сравнить до и после')}


def ba_html(lang, x):
    t0, t1, lab = BA.get(lang, ('Before', 'After', 'Compare before and after'))
    o = '<section><div class="w">' + (f'<h2>{e(x["h2"])}</h2>' if x.get('h2') else '')
    for it in x['items']:
        w, h = Image.open(os.path.join(ROOT, it['after'])).size
        o += (f'<figure class="ba-w"><div class="ba" style="aspect-ratio:{w}/{h}">'
              f'<img src="/{it["after"]}" loading="lazy" decoding="async" width="{w}" height="{h}" alt="{a(it.get("alt_after", t1))}">'
              f'<div class="ba-b"><img src="/{it["before"]}" loading="lazy" decoding="async" width="{w}" height="{h}" alt="{a(it.get("alt_before", t0))}"></div>'
              f'<span class="ba-t ba-t0" aria-hidden="true">{e(t0)}</span><span class="ba-t ba-t1" aria-hidden="true">{e(t1)}</span>'
              f'<div class="ba-h" role="slider" tabindex="0" aria-label="{a(lab)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50"></div></div>'
              + (f'<figcaption>{e(it["caption"])}</figcaption>' if it.get('caption') else '') + '</figure>')
    return o + '</div></section>\n'


# орієнтир бюджету «площа × базова ставка» (як картка кейсу в /styleguide/): ui.py перевіряє data-est
BUDGET = {
    'uk': dict(pre='від', rows=[('Ремонт під ключ', 550), ('Дизайн-проєкт інтерʼєру', 30), ('Меблювання й комплектація', 250)],
               note='Ремонт від $550/м² — роботи й чорнові матеріали; чистові матеріали й техніка — окремо, за кошторисом. Орієнтир за базовими ставками студії (дизайн — мінімум $2 500); точна сума — після заміру й кошторису. '
                    'Якщо ремонт робить CAS, підсумок не відхиляється від кошторису більше ніж на ±5%.'),
    'ru': dict(pre='от', rows=[('Ремонт под ключ', 550), ('Дизайн-проект интерьера', 30), ('Меблировка и комплектация', 250)],
               note='Ремонт от $550/м² — работы и черновые материалы; чистовые материалы и техника — отдельно, по смете. Ориентир по базовым ставкам студии (дизайн — минимум $2 500); точная сумма — после замера и сметы. '
                    'Если ремонт делает CAS, итог не отклоняется от сметы больше чем на ±5%.'),
}


# нові мови (сторінки ЖК мовами, tools/site/zhk1811/gen.py, 18.11.2026): «від» — поза <b> (zh — «起» після суми), ui.py читає data-est
_BR = {
    'en': ('from', '', 'm²', ['Turnkey renovation', 'Interior design project', 'Furnishing and fit-out'],
           'Renovation from $550/m² covers works and rough materials; finishing materials and appliances are extra, per the estimate. A guide based on the studio’s base rates (design — minimum $2,500); the exact figure comes after the site survey and estimate. If CAS does the renovation, the final cost stays within ±5% of the estimate.'),
    'es': ('desde', '', 'm²', ['Reforma llave en mano', 'Proyecto de diseño', 'Amueblamiento y equipamiento'],
           'La reforma desde $550/m² incluye mano de obra y materiales de obra; los materiales de acabado y los electrodomésticos van aparte, según presupuesto. Orientación según las tarifas base del estudio (diseño — mínimo $2 500); el importe exacto, tras la medición y el presupuesto. Si la reforma la hace CAS, el total no se desvía del presupuesto más de un ±5%.'),
    'pl': ('od', '', 'm²', ['Remont pod klucz', 'Projekt wnętrza', 'Umeblowanie i wyposażenie'],
           'Remont od $550/m² obejmuje robociznę i materiały budowlane; materiały wykończeniowe i AGD — osobno, według kosztorysu. Orientacyjnie według stawek bazowych studia (projekt — minimum $2 500); dokładna kwota — po pomiarze i kosztorysie. Jeśli remont wykonuje CAS, wynik nie odbiega od kosztorysu o więcej niż ±5%.'),
    'de': ('ab', '', 'm²', ['Schlüsselfertige Renovierung', 'Designprojekt', 'Einrichtung und Ausstattung'],
           'Renovierung ab $550/m² umfasst Arbeit und Rohbaumaterial; Ausbaumaterial und Haushaltsgeräte separat, laut Kostenvoranschlag. Richtwert nach den Basissätzen des Studios (Design — mindestens $2 500); die genaue Summe nach Aufmaß und Kostenvoranschlag. Renoviert CAS, weicht das Ergebnis höchstens ±5 % vom Kostenvoranschlag ab.'),
    'fr': ('à partir de', '', 'm²', ['Rénovation clé en main', 'Projet de design intérieur', 'Ameublement et équipement'],
           'La rénovation à partir de $550/m² comprend la main-d’œuvre et les matériaux de gros œuvre ; matériaux de finition et électroménager en sus, sur devis. Repère selon les tarifs de base du studio (design — minimum $2 500) ; le montant exact après relevé et devis. Si CAS réalise la rénovation, le total ne s’écarte pas du devis de plus de ±5 %.'),
    'pt': ('a partir de', '', 'm²', ['Remodelação chave na mão', 'Projeto de design de interiores', 'Mobiliário e equipamento'],
           'A remodelação a partir de $550/m² inclui mão de obra e materiais de base; materiais de acabamento e eletrodomésticos à parte, conforme orçamento. Referência pelas tarifas base do estúdio (design — mínimo $2 500); o valor exato, após medição e orçamento. Se a CAS fizer a remodelação, o total não se desvia do orçamento mais de ±5%.'),
    'zh': ('', '起', 'm²', ['交钥匙装修', '室内设计方案', '家具软装配套'],
           '装修 $550/m² 起，含人工与基础材料；饰面材料与家电另计，以预算为准。按工作室基础费率估算（设计最低 $2,500）；准确金额以实地测量和预算为准。由 CAS 施工时，最终费用与预算偏差不超过 ±5%。'),
    'ar': ('من', '', 'م²', ['تشطيب متكامل', 'مشروع التصميم الداخلي', 'التأثيث والتجهيز'],
           'التشطيب من $550/م² يشمل الأعمال والمواد الأساسية؛ مواد التشطيب النهائي والأجهزة منفصلة حسب تقدير التكلفة. حساب استرشادي وفق الأسعار الأساسية للاستوديو (التصميم — حدّ أدنى $2 500)؛ المبلغ الدقيق بعد القياس وتقدير التكلفة. إذا نفّذت CAS الأعمال، لا تنحرف التكلفة النهائية عن التقدير بأكثر من ±5%.'),
}
for _l, (_pre, _post, _u, _n, _note) in _BR.items():
    BUDGET[_l] = dict(pre=_pre, post=_post, unit=_u, rows=list(zip(_n, (550, 30, 250))), note=_note)


def budget_html(lang, b):
    d, ar = BUDGET[lang], int(b['area'])
    li = []
    for name, r in d['rows']:
        v = max(ar * r, 2500) if r == 30 else ar * r
        if 'unit' in d:  # нові мови: «від» поза <b>
            u = d['unit']
            li.append(f'<li>{e(name)} · <span style="white-space:nowrap">{ar} {u} × {money(r, lang)}/{u}</span> — ' + (f'{e(d["pre"])} ' if d['pre'] else '')
                      + f'<b data-est="{ar}x{r}" style="color:var(--ac);white-space:nowrap">{money(v, lang)}</b>' + (f' {e(d["post"])}' if d['post'] else '') + '</li>')
            continue
        li.append(f'<li>{e(name)} · <span style="white-space:nowrap">{ar} м² × {money(r)}/м²</span> — '
                  f'<b data-est="{ar}x{r}" style="color:var(--ac);white-space:nowrap">{d["pre"]} {money(v)}</b></li>')
    return ('<section><div class="w txt">' + f'<h2>{e(b["h2"])}</h2>' + (f'<p>{e(b["p"])}</p>' if b.get('p') else '')
            + '<div class="card" style="margin:0"><ul style="list-style:none;padding:0;margin:0 0 6px">' + ''.join(li) + '</ul>'
            + f'<p style="margin:0"><small>{e(d["note"])}</small></p></div></div></section>\n')


def places_html(x):
    """Картки міст/регіонів з посиланнями (хаби географії): ["h2", "вступ", [{"h", "href", "p"}, ...]] — UI-kit .grid/.card."""
    h, intro, items = x
    return ('<section><div class="w">' + f'<h2>{e(h)}</h2>' + (f'<p style="color:var(--mu);max-width:62ch;margin:0 0 22px">{rich(intro)}</p>' if intro else '')
            + '<div class="grid">' + ''.join(f'<div class="card"><h3>' + (f'<a href="{c["href"]}">{e(c["h"])}</a>' if c.get('href') else e(c['h'])) + f'</h3><p>{e(c["p"])}</p></div>' for c in items)
            + '</div></div></section>\n')


# Блок «Географія» на головних сторінках послуг: "geo": "kyiv" (ремонт/будівництво — Київ і область) або "ua" (дизайн,
# комплектація — по Україні). Ручні сторінки тримають блок між <!--cas:geo:kyiv--> / <!--cas:geo:ua--> і <!--/cas:geo--> (sync_manual).
# Ремонт і будівництво власною командою — у всіх областях і в Європі (Михайло 01.11.2026); ±5% — лише Київ і область.
GEO_KYIV = [('irpin', 'Ірпінь', 'irpen', 'Ирпень'), ('bucha', 'Буча', 'bucha', 'Буча'), ('hostomel', 'Гостомель', 'gostomel', 'Гостомель'),
            ('vyshneve', 'Вишневе', 'vishnevoe', 'Вишнёвое'), ('boiarka', 'Боярка', 'boyarka', 'Боярка'), ('brovary', 'Бровари', 'brovary', 'Бровары'),
            ('boryspil', 'Бориспіль', 'borispol', 'Борисполь'), ('vyshhorod', 'Вишгород', 'vyshgorod', 'Вышгород'), ('obukhiv', 'Обухів', 'obuhov', 'Обухов'),
            ('vasylkiv', 'Васильків', 'vasilkov', 'Васильков'), ('fastiv', 'Фастів', 'fastov', 'Фастов'), ('bila-tserkva', 'Біла Церква', 'belaya-tserkov', 'Белая Церковь')]
GEO_UA = [('lviv', 'Львів', 'lvov', 'Львов'), ('odesa', 'Одеса', 'odessa', 'Одесса'), ('dnipro', 'Дніпро', 'dnepr', 'Днепр'),
          ('vinnytsia', 'Вінниця', 'vinnitsa', 'Винница'), ('zhytomyr', 'Житомир', 'zhitomir', 'Житомир'), ('chernihiv', 'Чернігів', 'chernigov', 'Чернигов'),
          ('cherkasy', 'Черкаси', 'cherkassy', 'Черкассы'), ('poltava', 'Полтава', 'poltava', 'Полтава'), ('ivano-frankivsk', 'Івано-Франківськ', 'ivano-frankovsk', 'Ивано-Франковск'),
          ('ternopil', 'Тернопіль', 'ternopol', 'Тернополь'), ('uzhhorod', 'Ужгород', 'uzhgorod', 'Ужгород'), ('rivne', 'Рівне', 'rovno', 'Ровно'),
          ('lutsk', 'Луцьк', 'lutsk', 'Луцк'), ('khmelnytskyi', 'Хмельницький', 'hmelnitskiy', 'Хмельницкий'), ('chernivtsi', 'Чернівці', 'chernovtsy', 'Черновцы'),
          ('kropyvnytskyi', 'Кропивницький', 'kropivnitskiy', 'Кропивницкий')]
GEO_HUB = {'uk': {'kyiv': ('/dyzain-i-remont-kyivska-oblast', 'Київська область — усі міста'), 'ua': ('/dyzain-i-remont-ukraina', 'Дизайн і ремонт по Україні'),
                  'eu': ('/remont-i-budivnytstvo-yevropa', 'Ремонт і будівництво в Європі')},
           'ru': {'kyiv': ('/ru/dizayn-i-remont-kievskaya-oblast', 'Киевская область — все города'), 'ua': ('/ru/dizayn-i-remont-ukraina', 'Дизайн и ремонт по Украине'),
                  'eu': ('/ru/remont-i-stroitelstvo-evropa', 'Ремонт и строительство в Европе')}}
GEO = {
    'uk': {'kyiv': ('Працюємо в Києві та області', 'Ремонт, будівництво й дизайн ведемо в Києві та містах Київщини власною штатною командою, '
                    'а в інших областях і в Європі — за домовленістю. Окремі сторінки — про житло й логістику кожного міста:'),
           'ua': ('Працюємо в Києві, області й по Україні', 'Дизайн-проєкт робимо в Києві та області, а для інших міст — дистанційно або з виїздом; '
                  'ремонт і будівництво беремо в усіх областях України і в Європі — умови й вартість виїзду індивідуально. Сторінки міст:'),
           'hubs': ('Де будуємо', '')},
    'ru': {'kyiv': ('Работаем в Киеве и области', 'Ремонт, строительство и дизайн ведём в Киеве и городах Киевщины собственной штатной командой, '
                    'а в других областях и в Европе — по договорённости. Отдельные страницы — о жилье и логистике каждого города:'),
           'ua': ('Работаем в Киеве, области и по Украине', 'Дизайн-проект делаем в Киеве и области, а для других городов — дистанционно или с выездом; '
                  'ремонт и строительство берём во всех областях Украины и в Европе — условия и стоимость выезда индивидуально. Страницы городов:'),
           'hubs': ('Где строим', '')},
}


def geo_links(lang, kind):
    """Посилання блоку «Географія»: хаб, міста (Київщина або обласні центри), інші хаби."""
    i = 2 if lang == 'ru' else 0
    pre = '/ru/dizayn-i-remont-' if lang == 'ru' else '/dyzain-i-remont-'
    hubs = GEO_HUB[lang]
    if kind == 'hubs':  # компактний варіант (сторінки на межі бюджету HTML): лише три хаби
        return [hubs['kyiv'], hubs['ua'], hubs['eu']]
    cities = GEO_KYIV if kind == 'kyiv' else GEO_UA
    other = 'ua' if kind == 'kyiv' else 'kyiv'
    return [hubs[kind]] + [(pre + c[i], c[i + 1]) for c in cities] + [hubs[other], hubs['eu']]


def geo_html(lang, kind):
    h, intro = GEO[lang][kind]
    return (f'<!--cas:geo:{kind}--><section><div class="w txt"><h2>{e(h)}</h2>' + (f'<p>{e(intro)}</p>' if intro else '') + '<div class="rel">'
            + ''.join(f'<a href="{u}">{e(n)}</a>' for u, n in geo_links(lang, kind)) + '</div></div></section><!--/cas:geo-->\n')


def cluster_html(c):
    """Блок «схожі запити» (кластер інтентів): [h2, вступ, [[url, анкор], ...]] — різні анкори на сусідні сторінки кластера."""
    h, intro, links = c
    return ('<section><div class="w txt">' + f'<h2>{e(h)}</h2>' + (f'<p>{rich(intro)}</p>' if intro else '')
            + '<div class="rel">' + ''.join(f'<a href="{u}">{e(n)}</a>' for u, n in links) + '</div></div></section>\n')


def hero_html(p):
    t = L[p['lang']]
    if p.get('slug') == 'index':
        crumbs = ''
    elif p.get('groups') or p.get('sections'):
        crumbs = f'<div class="w crumbs"><a href="{t["home_url"]}">{t["home"]}</a> / {e(p["h1"])}</div>\n'
    else:
        mid = p.get('parent') or [t['svc_url'], t['svc']]
        crumbs = f'<div class="w crumbs"><a href="{t["home_url"]}">{t["home"]}</a> / <a href="{mid[0]}">{e(mid[1])}</a> / {e(p["h1"])}</div>\n'
    # друга кнопка за замовчуванням — «Подзвонити» мовою сторінки, не номер телефону (Михайло 16.11.2026); tel: той самий
    btn2 = p.get('btn2') or ['tel:+380978667755', (leadform._call(p['lang']) or ['+380 97 866 77 55'])[0]]
    if p.get('hero_img'):  # перший екран з фото (rich.hero_bg): .hx — фон, текст поверх
        hx = 'hx hx-home' if p['slug'] == 'index' else 'hx'  # головні: свій hero — H1, рядок, факти, входи, кнопки (Михайло 19.12.2026; було 05.11.2026 — без рядка довіри)
        o = [crumbs, f'<div class="{hx}">' + richsec.hero_bg(p['hero_img'], full=p['slug'] == 'index'), '<div class="w hero">']
        if p['slug'] == 'index':
            # головна (10 мов, Михайло 19.12.2026: «зробити його продаваємим і простим, щоб він зрозуміло виглядав і привертав увагу
            # і клієнт легко міг знайти те що шукає»; замінює hero 05.11/30.11.2026): H1 про результат, рядок про кошторис ±5 %,
            # три факти ("trust" — лише з CLAUDE.md), «Що вам потрібно?» — три великі входи ("go": квартира / будинок / комерція →
            # лендинги мови), кнопки «Залишити заявку» (вікно заявки #zayavka, заливка) і «Подзвонити» (tel:). ux._light_hero їх не переставляє.
            o += [f'  <h1>{e(p["h1"])}</h1>'] + ([f'  <div class="price">{e(p["price"])}</div>'] if p.get('price') else []) + [_lead_p(p)]
            if p.get('trust'):
                o.append('  <ul class="hx-tr">' + ''.join(f'<li>{e(x)}</li>' for x in p['trust']) + '</ul>')
            if p.get('go'):
                o.append(f'  <nav class="hx-go" aria-labelledby="hx-q"><p id="hx-q">{e(p["ask"])}</p><div>'
                         + ''.join(f'<a href="{a(u)}">{e(n)}</a>' for u, n in p['go']) + '</div></nav>')
            o += ['  <div class="btns">', f'    <a class="btn main" href="#zayavka">{e(p.get("cta") or t["cta"])}</a>',
                  f'    <a class="btn" href="tel:+380978667755">{e(leadform._call(p["lang"])[0])}</a>', '  </div>']
            return o + ['</div></div>\n']
        o += ([f'  <p class="kick">{e(p["kicker"])}</p>'] if p.get('kicker') else []) + [f'  <h1>{e(p["h1"])}</h1>']
        o += ([f'  <div class="price">{e(p["price"])}</div>'] if p.get('price') else []) + [_lead_p(p), '  <div class="btns">',
              f'    <a class="btn main" href="{p.get("cta_href", "#zayavka")}">{e(p.get("cta") or t["cta"])}</a>',
              f'    <a class="btn" href="{btn2[0]}">{e(btn2[1])}</a>', '  </div>']
        o += (['  <div class="facts">' + ''.join(f'<div><b>{e(b)}</b><span>{e(s)}</span></div>' for b, s in p.get('facts', FACTS[p['lang']])) + '</div>']
              if p.get('facts', True) else [])
        return o + ['</div></div>\n']
    return [crumbs, '<div class="w hero">', f'  <h1>{e(p["h1"])}</h1>'] + ([f'  <div class="price">{e(p["price"])}</div>'] if p.get('price') else []) + [f'  <p>{e(p["lead"])}</p>',
            '  <div class="btns">',
            f'    <a class="btn main" href="#zayavka">{e(p.get("cta") or t["cta"])}</a>',
            f'    <a class="btn" href="{btn2[0]}">{e(btn2[1])}</a>', '  </div>'] + (
            ['  <div class="facts">' + ''.join(f'<div><b>{e(b)}</b><span>{e(s)}</span></div>' for b, s in p.get('facts', FACTS[p['lang']])) + '</div>']
            if p.get('facts', True) else []) + ['</div>\n']


_CUR = {}  # сторінка, яку зараз збирає main_html (для section_html → guarantees_html)


def _rel(p):
    return i18n.meta(p['lang'])['prefix'] + p['slug'] + '.html'


def main_html(p):
    t = L[p['lang']]
    o = hero_html(p)
    if p.get('calc'):
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import calc
        o.append(calc.block(p['lang']) + '\n')
    if p.get('extra'):
        o.append(p['extra'] + '\n')
    if p.get('groups'):
        return '\n'.join(o + groups_html(p))
    if p.get('sections'):
        _CUR['rel'] = _rel(p)
        grp = False  # фільтр портфоліо + картки project після нього — в одному контейнері .pf-g (CSS :has() на ньому, не на main)
        try:
            for x in p['sections']:
                if grp and x['t'] != 'project':
                    o.append('</div>\n'); grp = False
                if x['t'] == 'pfilter':  # фільтр портфоліо: лічильники за типами з карток project цієї сторінки
                    x = dict(x, n=richsec.pf_counts(p['sections'], p['lang']))
                    o.append('<div id="p-filter" class="pf-g">\n'); grp = True  # main>div[id^="p-"] — секції всередині мають ті самі відступи/сітку, що й у main
                o += section_html(p['lang'], x)
            if grp:
                o.append('</div>\n')
        finally:
            _CUR.pop('rel', None)
        return '\n'.join(o)
    if p.get('scope'):  # «Що входить у дизайн-проєкт» одразу під hero (замість cards / packages)
        o.append(scope_html(p['lang']))
    if p.get('cards'):  # регіональні сторінки — без типових карток (унікальний зміст, tools/site/pages/*-dyzain-i-remont-*)
        o += ['<section><div class="w">', f'  <h2>{t["inc"]}</h2>',
              '  <div class="grid">' + ''.join(f'<div class="card"><h3>{e(h)}</h3><ul>' + ''.join(f'<li>{e(i)}</li>' for i in li) + '</ul></div>' for h, li in p['cards']) + '</div>',
              '</div></section>\n']
    if p.get('stages'):  # ілюстрації етапів (не проєкти CAS — без «Усе портфоліо»)
        o += gallery_html(p['lang'], p['stages']['items'], p['stages'].get('h2'), more=False, stages=True)
    if p.get('places'):
        o.append(places_html(p['places']))
    for h, ps in p.get('about', []):
        o.append(f'<section><div class="w txt"><h2>{e(h)}</h2>' + ''.join(f'<p>{rich(x)}</p>' for x in ps) + '</div></section>\n')
    if p.get('packages'):
        o.append(packages_html(p['lang']))
    if p.get('budget'):
        o.append(budget_html(p['lang'], p['budget']))
    if p.get('prices'):
        o.append(prices_html(p['lang'], p['prices']))
    if p.get('tiers'):  # три рівні ремонту (прототип, лише uk — TIERS)
        o.append(tiers_html(p['lang']))
    if p.get('gallery'):
        o += gallery_html(p['lang'], p['gallery'])
    o += (['<section><div class="w">', f'  <h2>{t["steps"]}</h2>',
          '  <ol class="steps">' + ''.join(f'<li><div><b>{e(b)}</b><span>{e(s)}</span></div></li>' for b, s in p['steps']) + '</ol>',
          '</div></section>\n'] if p.get('steps') else []) + ([guarantees_html(p['lang'], no5=p['guarantees'] == 'no5', rel=_rel(p))] if p.get('guarantees') else []) + [
          '<section><div class="w">', f'  <h2>{t["faq"]}</h2>',
          '  ' + ''.join(f'<details><summary>{e(q)}</summary><p>{rich(x)}</p></details>' for q, x in p['faq']),
          '</div></section>\n'] + ([geo_html(p['lang'], p['geo'])] if p.get('geo') else []) + ([
          '<section><div class="w">', f'  <h2>{e(p["near"][0])}</h2>',
          '  <div class="rel">' + ''.join(f'<a href="{u}">{e(n)}</a>' for u, n in p['near'][1]) + '</div>',
          '</div></section>\n'] if p.get('near') else []) + ([cluster_html(p['cluster'])] if p.get('cluster') else []) + [
          '<section><div class="w">', f'  <h2>{t["rel"]}</h2>',
          '  <div class="rel">' + ''.join(f'<a href="{u}">{e(n)}</a>' for u, n in p['rel']) + '</div>',
          '</div></section>\n']
    if p.get('brands'):  # «Бренди, з якими працюємо» (rich.brands; комплектація й меблювання) — останнім перед формою: не розриває серію плиток LIGHT
        o += richsec.render(p['lang'], {'t': 'brands'})
    return '\n'.join(o)


def ld(p):
    if p.get('ld_raw'):  # збережена розмітка ручної сторінки (головна, про, контакти, портфоліо): обʼєкти без "@context" — у @graph
        g = []
        for o in p['ld_raw']:  # вкладений {"@graph": […]} — розгортаємо: Google не читає граф у графі
            g += [{k: v for k, v in x.items() if k != '@context'} for x in (o['@graph'] if set(o) <= {'@context', '@graph'} else [o])]
        return json.dumps({'@context': 'https://schema.org', '@graph': g}, ensure_ascii=False, separators=(',', ':'))
    lang = p['lang']
    t, u, hl = L[lang], url(lang, p['slug']), i18n.meta(lang)['hreflang']
    home = B.rstrip('/') + t['home_url']
    page = {'@type': {'about': 'AboutPage', 'contact': 'ContactPage'}.get(p.get('kind'), 'WebPage'), '@id': u + '#page', 'url': u,
            'name': p['title'], 'inLanguage': hl, 'isPartOf': {'@type': 'WebSite', '@id': B + '#site', 'url': B, 'name': 'CAS Development'}}
    if p.get('kind') == 'about':  # сутність студії — та сама, що на головній (@id), для Knowledge Graph і відповідей ШІ
        page['mainEntity'] = business(lang, foundingDate='2016', foundingLocation={'@type': 'Place', 'name': t['city']}, areaServed=area_served(lang))
    if p.get('kind') == 'contact':  # адреса з індексом і години роботи (Google Business Profile) — для локального пошуку
        page['mainEntity'] = business(lang, areaServed=area_served(lang))
    if p.get('slug') == 'index':
        page['about'] = business(lang, areaServed=area_served(lang), foundingDate='2016')  # повна сутність студії на головній кожної мови
        g = [page]
    elif p.get('groups') or p.get('sections'):
        g = [{'@type': 'BreadcrumbList', 'itemListElement': [
                 {'@type': 'ListItem', 'position': 1, 'name': t['home'], 'item': home},
                 {'@type': 'ListItem', 'position': 2, 'name': p['h1'], 'item': u}]}, page]
    else:
        # serviceType = name — дубль (−40…60 байт бюджету), description = meta description сторінки — її й так читають пошук і ШІ
        sv = {'@type': 'Service', 'name': p['service'], 'areaServed': p.get('area') or area_served(lang), 'provider': ORG, 'url': u}
        of = offers(p.get('price'))
        if of:
            sv['offers'] = of
        g = [sv,
             {'@type': 'BreadcrumbList', 'itemListElement': [
                 {'@type': 'ListItem', 'position': 1, 'name': t['home'], 'item': home},
                 {'@type': 'ListItem', 'position': 2, 'name': (p.get('parent') or [0, t['svc']])[1], 'item': B.rstrip('/') + (p.get('parent') or [t['svc_url']])[0]},
                 {'@type': 'ListItem', 'position': 3, 'name': p['h1'], 'item': u}]}, page]
    qa = faqs(p)
    if qa:
        f = {'@type': 'FAQPage', 'inLanguage': hl, 'mainEntity': [{'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': plain(x)}} for q, x in qa]}
        if p.get('groups'):
            f.update({'@id': u + '#faq', 'url': u, 'name': p['h1']})
        g.append(f)
    return json.dumps({'@context': 'https://schema.org', '@graph': g}, ensure_ascii=False, separators=(',', ':'))  # компактно: байти бюджету 64 КБ


def build(p):
    lang, slug = p['lang'], p['slug']
    s = leadform.QUICK_RX.sub('', cssbundle.expand(open(os.path.join(ROOT, TPL[lang]), encoding='utf-8').read()))  # швидку заявку ставить leadform; інлайн-CSS шаблону — з /assets/ib-*.css (cssbundle.py)
    s = ux.strip(s)  # іконки/згортання шаблону ставить chrome.apply() заново
    u = url(lang, slug)
    if lang not in ('uk', 'ru'):
        s = translate_tpl(i18n.html_attrs(s, lang), lang)
    if '.hero h1+p{' not in s:  # лід без ціни під H1 не має «злипатися» з заголовком
        s = s.replace('.hero p{color:var(--mu);max-width:34.2em;margin:0 0 28px}', '.hero p{color:var(--mu);max-width:34.2em;margin:0 0 28px}\n.hero h1+p{margin-top:14px}', 1)
    s = re.sub(r'<title>.*?</title>', f'<title>{e(title_tag(p["title"]))}</title>', s, count=1)
    for k, v in (('name="description"', p['description']), ('property="og:title"', p['title']),
                 ('property="og:description"', p['description']), ('property="og:url"', u)):
        s = re.sub(r'(<meta ' + k + r' content=")[^"]*', lambda m: m.group(1) + a(v), s, count=1)
    # og:image — завжди явно (шаблон remont-kukhni-kyiv.html має власну картку): "og" з JSON, картка лендингу або загальна
    og = p.get('og') or og_card(lang, slug, p['h1'], first_photo(p)) or 'img/og-cas.jpg'
    s = re.sub(r'(<meta property="og:image" content=")[^"]*', lambda m: m.group(1) + B + og.lstrip('/'), s, count=1)
    s = re.sub(r'(<link rel="canonical" href=")[^"]*', lambda m: m.group(1) + u, s, count=1)
    s = re.sub(r'<link rel="alternate" hreflang[^>]*>\n', '', s)
    members = i18n.cluster_of(u.replace(B.rstrip('/'), '') or '/')
    if members is not None:  # сторінка з кластера (усі мови) — hreflang з tools/site/lang/clusters.json
        members[lang] = u.replace(B.rstrip('/'), '') or '/'
        s = i18n.set_alternates(s, members)
    elif p.get('pair'):
        uk_u, ru_u = (u, url('ru', p['pair'])) if lang == 'uk' else (url('uk', p['pair']), u)
        alt = (f'<link rel="alternate" hreflang="uk" href="{uk_u}">\n<link rel="alternate" hreflang="ru" href="{ru_u}">\n'
               f'<link rel="alternate" hreflang="x-default" href="{uk_u}">\n')
        s = s.replace('<meta name="twitter:card"', alt + '<meta name="twitter:card"', 1)
    s = re.sub(r'(<script type="application/ld\+json">\n?).*?(\n?</script>)', lambda m: m.group(1) + ld(p).replace('</', '<\\/') + m.group(2), s, count=1, flags=re.S)
    s, n = re.subn(r'(<main\b[^>]*>)\n.*?(<section id="zayavka">)', lambda m: m.group(1) + '\n' + main_html(p) + m.group(2), s, count=1, flags=re.S)
    assert n == 1, f'{slug}: не знайдено <main>…<section id="zayavka"> у шаблоні'
    if p.get('form_h2'):
        s = re.sub(r'(<section id="zayavka"><div class="w">\s*<h2(?: data-i="\w+")?>)[^<]*', lambda m: m.group(1) + e(p['form_h2']), s, count=1)
    s = re.sub(r'data-service="[^"]*"', f'data-service="{a(p["service"])}"', s, count=1)
    src = 'cas-develop.com/' + i18n.meta(lang)['prefix'] + ('' if slug == 'index' else slug)
    s = re.sub(r'data-source="[^"]*"', f'data-source="{src}"', s, count=1)
    if p.get('form_html'):  # власна форма замість типової (/referalna-prohrama): з data-lf="keep" — leadform.py її не переписує
        s, n = re.subn(r'<form\b[^>]*\bid="of".*?<div class="ok" id="oOk".*?</p></div>', lambda m: p['form_html'], s, count=1, flags=re.S)
        assert n == 1, f'{slug}: не знайдено form#of і #oOk у шаблоні'
    if richsec.used(p) and richsec.CSS not in p.get('assets', []):
        p.setdefault('assets', []).insert(0, richsec.CSS)
    if any(x['t'] == 'ba' for x in p.get('sections', [])):
        p.setdefault('assets', []).extend(f for f in ('assets/ba.v1.css', 'assets/ba.v1.js') if f not in p.get('assets', []))
    s = leadform.apply(s, path(lang, slug))  # форма: обовʼязковий лише телефон; швидка заявка біля першого CTA
    s = captions.apply(s, path(lang, slug))
    # шапка й футер: мова, перемикач на пару (hreflang) і посилання — з chrome.py
    # карти (офіс у контактах — під блоком контактів, проєкти — унизу сторінки): стилі не блокують рендер — розмір кадру й постер
    # задає site-chrome.v1.css, cas-map.v1.css потрібен лише живій карті (MapLibre) після кліку/наближення (аудит швидкості 18.11.2026)
    if any(x['t'] in ('map', 'pmap') for x in p.get('sections', [])):
        s = casmap.assets(s, lazy=True)
    s = page_assets(s, p.get('assets', []))
    s = chrome.apply(s, path(lang, slug))
    os.makedirs(os.path.dirname(os.path.join(ROOT, path(lang, slug))), exist_ok=True)
    open(os.path.join(ROOT, path(lang, slug)), 'w', encoding='utf-8').write(s)
    return path(lang, slug)


# Open Graph-картки лендингів uk/ru: img/og/svc-[ru-]<slug>.jpg (1200×630, фото з галереї сторінки + H1, генератор tools/og/make-og.py).
# Картку робимо один раз (якщо файлу немає) — збірка детермінована; без фото лишається загальна img/og-cas.jpg.
OG_LABEL = {'uk': 'ПОСЛУГИ', 'ru': 'УСЛУГИ'}
OG_MAX = 80 * 1024
_MKOG = {}


def first_photo(p):
    items = p.get('gallery') or [i for x in p.get('sections', []) if x['t'] == 'gallery' for i in x['items']]
    return items[0][0].lstrip('/') if items else None


def og_card(lang, slug, title, photo):
    """Шлях img/og/svc-…jpg (створює файл, якщо його ще немає) або None."""
    if lang not in OG_LABEL or not photo or not os.path.exists(os.path.join(ROOT, photo)):
        return None
    rel = f'img/og/svc-{"ru-" if lang == "ru" else ""}{slug}.jpg'
    out = os.path.join(ROOT, rel)
    if not os.path.exists(out):
        if 'm' not in _MKOG:
            import importlib.util
            spec = importlib.util.spec_from_file_location('mkog', os.path.join(ROOT, 'tools/og/make-og.py'))
            m = importlib.util.module_from_spec(spec)
            try:
                spec.loader.exec_module(m)
            except Exception as ex:  # немає шрифту/Pillow — лишаємо загальну картинку
                print('OG пропущено:', ex)
                return None
            m.MAX_BYTES = OG_MAX
            _MKOG['m'], _MKOG['ov'] = m, m.overlay()
        m = _MKOG['m']
        img = m.render({'kind': 'landing', 'slug': slug, 'title': title, 'photo': photo, 'label': OG_LABEL[lang]}, *_MKOG['ov'])
        os.makedirs(os.path.dirname(out), exist_ok=True)
        m.save(img, m.Path(out))
        print('OG', rel)
    return rel


def og_manual(generated):
    """Ручні лендинги uk/ru (зі Service у JSON-LD) із загальною og-cas.jpg → власна OG-картка з першого фото /img/p/ і H1."""
    out = []
    for f in sorted(glob.glob(os.path.join(ROOT, '*.html')) + glob.glob(os.path.join(ROOT, 'ru/*.html'))):
        rel = os.path.relpath(f, ROOT)
        if rel in generated:
            continue
        s = open(f, encoding='utf-8').read()
        head = s.split('</head>')[0]
        if 'img/og-cas.jpg' not in head or 'noindex' in head or '"Service"' not in head:
            continue
        mm = re.search(r'<main\b.*?</main>', s, re.S)
        ph = re.search(r'src="/(img/p/[\w-]+?)(?:-\d+)?\.webp"', mm.group(0) if mm else '')
        h1 = re.search(r'<h1\b[^>]*>(.*?)</h1>', s, re.S)
        if not ph or not h1:
            continue
        photo = ph.group(1) + '-900.webp'
        if not os.path.exists(os.path.join(ROOT, photo)):
            continue
        title = html.unescape(re.sub(r'<[^>]+>', '', h1.group(1))).strip()
        og = og_card('ru' if rel.startswith('ru/') else 'uk', os.path.basename(rel)[:-5], title, photo)
        if og:
            n = s.replace('content="https://cas-develop.com/img/og-cas.jpg"', f'content="{B}{og}"', 1)
            if n != s:
                open(f, 'w', encoding='utf-8').write(n)
                out.append(rel)
    return out


def page_assets(s, files):
    """Власні стилі/скрипти сторінки ("assets": ["assets/x.v1.css", "assets/x.v1.js"]) — з ?v=хеш, бо /assets/* кешується назавжди.
    Ставимо перед <link rel="canonical"> (JS — defer): там їх не переставляють leadform.py і chrome.py, що дописують своє перед </head>.
    Лише файли з assets/ (перевіряє check())."""
    import hashlib
    tags = ''
    for f in files:
        v = hashlib.sha256(open(os.path.join(ROOT, f), 'rb').read()).hexdigest()[:8]
        tags += (f'<link rel="stylesheet" href="/{f}?v={v}">\n' if f.endswith('.css') else f'<script src="/{f}?v={v}" defer></script>\n')
    return s.replace('<link rel="canonical"', tags + '<link rel="canonical"', 1) if tags else s


def link_pair(p):
    """Додає hreflang і посилання на мову на парну сторінку, якщо її збирали не цим скриптом."""
    if not p.get('pair') or i18n.cluster_of(url(p['lang'], p['slug']).replace(B.rstrip('/'), '') or '/') is not None:
        return  # сторінки кластерів синхронізує i18n.sync()
    other = 'ru' if p['lang'] == 'uk' else 'uk'
    f = os.path.join(ROOT, path(other, p['pair']))
    if not os.path.exists(f): return
    s = open(f, encoding='utf-8').read()
    me = url(p['lang'], p['slug'])
    if f'href="{me}"' in s: return
    uk_u, ru_u = (me, url('ru', p['pair'])) if p['lang'] == 'uk' else (url('uk', p['pair']), me)
    s = re.sub(r'<link rel="alternate" hreflang[^>]*>\n', '', s)
    s = s.replace('<meta name="twitter:card"', f'<link rel="alternate" hreflang="uk" href="{uk_u}">\n<link rel="alternate" hreflang="ru" href="{ru_u}">\n'
                  f'<link rel="alternate" hreflang="x-default" href="{uk_u}">\n<meta name="twitter:card"', 1)
    s = chrome.apply(s, path(other, p['pair']))  # перемикач мови в шапці/футері — на нову пару
    open(f, 'w', encoding='utf-8').write(s)


def sitemap(urls, day):
    f = os.path.join(ROOT, 'sitemap.xml'); s = open(f, encoding='utf-8').read()
    add = ''.join(f'  <url><loc>{u}</loc><lastmod>{day}</lastmod></url>\n' for u in urls if f'<loc>{u}</loc>' not in s)
    if add: open(f, 'w', encoding='utf-8').write(s.replace('</urlset>', add + '</urlset>'))


def check(p):
    errs = []
    txt = json.dumps(p, ensure_ascii=False)
    if re.search(r'osocor|осокор|osokork|aqulla', txt, re.I): errs.append('Osocor/Aqulla')
    ok = {'$30', '$350', '$550', '$250', '$600', '$1 100', '$1,100', '$50', '$2 500', '$2,500', '$500', '$10 000', '$10 000', '$10,000', '$40 000', '$40,000', '$20 000', '$20,000',
          '$5 000', '$5,000', '$12', '$6', '$45',
          '$850', '$900', '$1 700', '$1,700', '$18', '$400', '$4 000', '$4,000', '$40'}  # Європа: +50% до київських (Михайло 01.11.2026)  # $6/$40 — пакети дизайну ($45 — Європа; повний $40 з 19.12.2026, Михайло) (ринкова практика, Михайло делегував 27.10.2026)  # $10 000 — мін. замовлення Оздоби; $5 000 — поріг знижки за обсягом 3% (Михайло 25.10.2026);
    # $12 — архітектурний проєкт будинку від $12/м² за ринковою практикою (Михайло 26.10.2026, дослідження ринку)
    for m in re.findall(r'\$\s?\d[\d ,.]*\d|\$\d', txt.replace('\u00a0', ' ').replace('\u202f', ' ')):  # тисячі: NBSP/U+202F
        m = m.strip().rstrip(',.')
        if m not in ok and not re.fullmatch(r'\$\d{2,3}[ ,.]\d{3}', m):  # розрахунок площа × ставка
            errs.append('ціна ' + m)
    if len(p['description']) > 160: errs.append('description > 160')
    for f in p.get('assets', []):
        if not re.fullmatch(r'assets/[a-z0-9.-]+\.(css|js)', f) or not os.path.exists(os.path.join(ROOT, f)): errs.append('assets: ' + f)
    if p['lang'] not in L: errs.append('мова без словника: ' + p['lang'])
    for g in p.get('gallery', []) + (p.get('stages') or {}).get('items', []) + [i for x in p.get('sections', []) if x['t'] == 'gallery' for i in x['items']]:
        src = g[0]
        if not os.path.exists(os.path.join(ROOT, src)): errs.append('нема ' + src)
    for h in re.findall(r'"(/[a-z0-9/-]*)"', txt):  # внутрішні посилання — на наявні сторінки
        if not h.startswith(('/img/', '/assets/', '/fonts/')) and not i18n.exists(h) and h not in PENDING:
            errs.append('посилання на неіснуючу сторінку ' + h)
    return errs


PENDING = set()  # сторінки, що збираються в цьому ж запуску (посилання між новими сторінками)


if __name__ == '__main__':
    only = set(sys.argv[1:])
    bad, built = 0, []
    allp = [hub_rel(json.load(open(f, encoding='utf-8'))) for f in sorted(glob.glob(os.path.join(ROOT, 'tools/site/pages/*.json')))]
    PENDING.update('/' + i18n.meta(p['lang'])['prefix'] + ('' if p['slug'] == 'index' else p['slug']) for p in allp)
    # головні сторінки мов — першими (перемикач мов показує лише мови з наявною головною)
    allp.sort(key=lambda p: p['slug'] != 'index')
    for p in allp:
        if only and p['slug'] not in only: continue
        errs = check(p)
        if errs:
            bad = 1; print('❌', p['lang'], p['slug'], errs); continue
        print('✓', build(p)); link_pair(p); built.append(url(p['lang'], p['slug']))
    if not only:  # ручні сторінки: блоки «Гарантії», «Таблиця цін», «Пакети дизайну» між маркерами
        for r in sync_manual({path(p['lang'], p['slug']) for p in allp}):
            print('↻', r)
        for r in og_manual({path(p['lang'], p['slug']) for p in allp}):
            print('OG ↻', r)
    i18n.sync()  # повні hreflang-кластери і перемикач мов на всіх сторінках кластерів (у т.ч. ручних)
    import datetime
    sitemap(built, datetime.date.today().isoformat())
    sys.exit(bad)
