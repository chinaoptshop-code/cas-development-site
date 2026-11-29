#!/usr/bin/env python3
"""Сторінки кабінету: /kabinet, /kabinet/{zamovlennia,obrane,proekty,profil} (клієнт, tools/shop/kabinet_v2.py)
/kabinet/admin (майстер-панель власника / робоча панель менеджера), /kabinet/team (кабінет працівника)
і /kabinet/zaboroneno (403). Шапка й стилі — з ozdoba.html.

  python3 tools/shop/pages.py
"""
import hashlib, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, 'tools/site'))
import chrome  # єдина шапка/футер (tools/site/chrome.py)
import leadform  # noqa: E402  легка заявка (tools/site/leadform.py)


def _chrome_apply(s, rel):
    """Форма заявки (обовʼязковий лише телефон) + єдина шапка/футер."""
    return chrome.apply(leadform.apply(s, rel), rel)


CSS = """
.acc{max-width:1100px;margin:0 auto;padding:0 16px 40px}
.acc h1{font-size:clamp(2rem,1.5rem + 2vw,3rem);margin:8px 0 10px}
.acc .lead{color:var(--muted);max-width:60ch;margin:0 0 22px}
.acc-box{border:1px solid var(--line);background:var(--surface);border-radius:16px;padding:22px;max-width:520px}
.acc-box>*+*{margin-top:12px}.acc-wait,.acc-err{color:var(--muted);font-size:var(--fs-small)}.acc-err{color:#e07a6a}
.acc-box>h2{font-size:var(--fs-h3);line-height:1.15;margin:0}
.acc-grid{display:grid;gap:18px}@media(min-width:900px){.acc-grid{grid-template-columns:340px 1fr;align-items:start}}
.acc-prof img{width:56px;height:56px;border-radius:50%;object-fit:cover;float:left;margin-right:12px}
.acc-prof b{display:block;font-size:var(--fs-lead)}.acc-prof small{color:var(--muted)}
.acc .field input,.acc .field select,.acc .field textarea{width:100%;background:var(--ink);border:1px solid var(--line);border-radius:10px;padding:12px;color:var(--cream);font:inherit}
.ord{border:1px solid var(--line);border-radius:14px;padding:16px;background:var(--surface)}
.ord+.ord{margin-top:12px}
.ord-h{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:baseline;justify-content:space-between}
.ord-h b{font-family:var(--fh);font-size:var(--fs-h3)}
.st{border:1px solid var(--brass);color:var(--glow);border-radius:999px;padding:3px 10px;font-size:var(--fs-small)}
.ord ul{margin:10px 0 0;padding-left:18px;color:var(--muted);font-size:var(--fs-small)}
.ord .tot{margin-top:8px;font-weight:700;color:var(--glow)}
.acc .btn{display:inline-block;width:auto;padding:12px 20px;margin:0;text-decoration:none}
.acc-ph{border-top:1px solid var(--line);padding-top:14px}.acc .acc-ph .btn{display:block;width:100%;text-align:center;margin:10px 0 0}
.acc-ph .field{margin-bottom:0}.acc-ph input:disabled{opacity:.6}.acc-ph .acc-wait{margin:10px 0 0}.acc-ph [hidden]{display:none!important}
.acc .row{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.tabs2{display:flex;gap:18px;border-bottom:1px solid var(--line);margin:6px 0 16px}
.tabs2 button{padding:8px 0 10px;color:var(--muted);font-weight:600;border-bottom:2px solid transparent;margin-bottom:-1px}
.tabs2 button[aria-pressed=true]{color:var(--cream);border-bottom-color:var(--brass)}
table.adm{width:100%;border-collapse:collapse;font-size:var(--fs-small)}table.adm td,table.adm th{border-bottom:1px solid var(--line);padding:8px 6px;text-align:left;vertical-align:top}
"""

# Клієнтські сторінки кабінету (v2, вкладки з окремими URL) — tools/shop/kabinet_v2.py.

# Адмінка: CRM, замовлення, клієнти, коди партнерів і редактор контенту — assets/admin/cms.v1.{js,css}
# (інструкція — tools/admin/README.md). Версії файлів (?v=хеш) — бо /assets/* кешується назавжди.
ADMIN = """<main class="acc">
  <div class="crumbs"><a href="/kabinet">Кабінет</a> / Адмінка</div>
  <h1>Адмінка: CRM і сайт</h1>
  <div id="adm"><p class="acc-wait">Перевіряємо доступ…</p></div>
</main>
<link rel="stylesheet" href="/assets/admin/cms.v1.css?v=__CMSCSS__">
<link rel="stylesheet" href="/assets/admin/studio.v1.css?v=__STCSS__">
<link rel="stylesheet" href="/assets/admin/crm4.v1.css?v=__C4CSS__">
<link rel="stylesheet" href="/assets/admin/chat.v1.css?v=__CHCSS__">
<script src="/assets/account.v1.js?v=__ACCV__" defer></script>
<script src="/assets/nostaff.v1.js?v=__NSV__" defer></script>
<script src="/assets/admin/studio.v1.js?v=__STJS__" defer></script>
<script src="/assets/admin/crm4.v1.js?v=__C4JS__" defer></script>
<script src="/assets/admin/chat.v1.js?v=__CHJS__" defer></script>
<script src="/assets/admin/cms.v1.js?v=__CMSJS__" defer></script>
"""

# Денний / нічний режим адмінки (23.11.2026): тему ставимо в <head> до першого кадру — збережений вибір (localStorage cas_adm_theme,
# перемикач .adm-thm у cms.v1.js) → системна prefers-color-scheme → ніч. Палітра — лише змінні в assets/admin/theme.v1.css
# (render-blocking, у <head>, бо решта CSS адмінки підключена в <body>). CSP /kabinet* дозволяє інлайн-скрипти ('unsafe-inline').
ADMIN_HEAD = """<script>(function(h){var t;try{t=localStorage.getItem('cas_adm_theme')}catch(e){}
if(t!=='light'&&t!=='dark')try{t=matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'}catch(e){t='dark'}
h.setAttribute('data-adm-theme',t)})(document.documentElement)</script>
<link rel="stylesheet" href="/assets/admin/theme.v1.css?v=__THCSS__">
</head>"""

# Кабінет працівника /kabinet/team (прораб, мебляр, геодезист, 3D, дрон, дизайнер, менеджер, бухгалтер) — assets/team.v1.{js,css}.
# Mobile-first, власна «польова» світла тема (читається на сонці на обʼєкті). Доступ — functions/kabinet/_middleware.js + /api/team/*.
TEAM = """<main class="acc tm-page">
  <div class="crumbs"><a href="/kabinet">Кабінет</a> / Команда</div>
  <h1>Кабінет працівника</h1>
  <div id="tm" aria-live="polite"><p class="acc-wait">Перевіряємо доступ…</p></div>
  <dialog id="tmSheet" class="tm-sheet" aria-label="Дія на обʼєкті"></dialog>
  <div id="tm-toast" class="tm-toast" role="status" aria-live="polite"></div>
</main>
<link rel="stylesheet" href="/assets/team.v1.css?v=__TMCSS__">
<script src="/assets/account.v1.js?v=__ACCV__" defer></script>
<script src="/assets/nostaff.v1.js?v=__NSV__" defer></script>
<script src="/assets/team.v1.js?v=__TMJS__" defer></script>
"""

# 403 «не ваш інтерфейс»: віддає functions/kabinet/_middleware.js зі статусом 403 для /kabinet/admin і /kabinet/team.
# З JS — «Ви увійшли як <спосіб і імʼя акаунта>. Для цього акаунта доступу працівника немає…» + «Увійти іншим способом» / «До кабінету
# клієнта» (assets/nostaff.v1.js; README адмінки, розділ 12б). Без JS — лише посилання. Чи є такий працівник — не кажемо.
DENIED = """<main class="acc">
  <div class="crumbs"><a href="/kabinet">Кабінет</a> / Немає доступу</div>
  <h1>Немає доступу до цього розділу</h1>
  <div id="nost"><section class="acc-box">
    <p>Ви увійшли, але для цього акаунта доступу працівника немає. Кабінет клієнта бачить лише свої замовлення й обʼєкти, кабінет працівника — призначені задачі, панель CRM — власник і менеджери.</p>
    <p class="row"><a class="btn" href="/kabinet">До кабінету клієнта</a></p>
    <p class="acc-wait">Якщо доступ потрібен для роботи — попросіть власника студії додати ваш спосіб входу (Telegram id, пошту Google або номер) у «Персонал».</p>
  </section></div>
</main>
<script src="/assets/account.v1.js?v=__ACCV__" defer></script>
<script src="/assets/nostaff.v1.js?v=__NSV__" defer></script>
"""


def shell():
    s = open(os.path.join(ROOT, 'ozdoba.html'), encoding='utf-8').read()
    s = s.replace('</style>\n<!--ozd:ld-->', CSS + '</style>\n<!--ozd:ld-->', 1)
    s = re.sub(r'<!--ozd:ld-->.*?<!--/ozd:ld-->', '', s, count=1, flags=re.S)
    s = re.sub(r'<link rel="preload" id="ozd-data"[^>]*>\n', '', s)
    s = re.sub(r'<link rel="alternate" hreflang="[^"]*" href="[^"]*">\n?', '', s)  # hreflang /ozdoba ↔ /en/ozdoba — не для кабінету
    s = re.sub(r'<meta name="ozd-kp"[^>]*>\n?', '', s)  # адреса скрипта КП — лише для /ozdoba
    s = s.replace(' aria-current="page"', '')  # у кабінеті немає активного пункту меню
    s = s.replace('<meta name="twitter:card"', '<meta name="robots" content="noindex, nofollow">\n<meta name="twitter:card"', 1)
    hdr = re.search(r'<button class="ico" id="btnSearch".*?<span class="badge" id="cartBadge" hidden>0</span></button>', s, flags=re.S)
    if hdr:
        cart_svg = re.search(r'aria-label="Кошик">(<svg.*?</svg>)', hdr.group(0), flags=re.S).group(1)
        acc = re.search(r'<a class="ico" id="accLink".*?</a>', hdr.group(0), flags=re.S)
        cart = f'<a class="ico" href="/ozdoba" aria-label="Кошик">{cart_svg}</a>' if chrome.OZDOBA_PUBLIC else ''  # Оздоба прихована — без кошика
        s = s.replace(hdr.group(0), (acc.group(0) + ('\n  ' if cart else '') if acc else '') + cart)
    return s


def page(s, title, body, path):
    s = re.sub(r'<title>.*?</title>', f'<title>{title} | CAS Development</title>', s, count=1)
    s = re.sub(r'(<link rel="canonical" href=")[^"]*', lambda m: m.group(1) + 'https://cas-develop.com/' + path, s, count=1)
    a, b = s.index('<div class="searchwrap"'), s.index('<!--chrome:f-->')
    h = lambda *f: hashlib.sha256(open(os.path.join(ROOT, *f), 'rb').read()).hexdigest()[:8]
    body = body.replace('__ACCV__', h('assets', 'account.v1.js')).replace('__NSV__', h('assets', 'nostaff.v1.js'))
    if '__CMSJS__' in body:
        body = body.replace('__CMSJS__', h('assets', 'admin', 'cms.v1.js')).replace('__CMSCSS__', h('assets', 'admin', 'cms.v1.css'))
        body = body.replace('__STJS__', h('assets', 'admin', 'studio.v1.js')).replace('__STCSS__', h('assets', 'admin', 'studio.v1.css'))
        body = body.replace('__C4JS__', h('assets', 'admin', 'crm4.v1.js')).replace('__C4CSS__', h('assets', 'admin', 'crm4.v1.css'))  # CRM v4: задачі, таблиця контактів
        body = body.replace('__CHJS__', h('assets', 'admin', 'chat.v1.js')).replace('__CHCSS__', h('assets', 'admin', 'chat.v1.css'))  # чат на сайті
    if '__TMJS__' in body:
        body = body.replace('__TMJS__', h('assets', 'team.v1.js')).replace('__TMCSS__', h('assets', 'team.v1.css'))
    s = s[:a] + body + '\n' + s[b:]
    a, b = s.index('<div class="bar" id="bar">'), s.index('<!--ui-polish--><script')
    s = s[:a] + s[b:]
    f = os.path.join(ROOT, path + '.html')
    os.makedirs(os.path.dirname(f), exist_ok=True)
    open(f, 'w', encoding='utf-8').write(_chrome_apply(s, path + '.html'))
    print('✓', path)


if __name__ == '__main__':
    sh = shell()
    import kabinet_v2
    kabinet_v2.build(sh, page)
    th = hashlib.sha256(open(os.path.join(ROOT, 'assets/admin/theme.v1.css'), 'rb').read()).hexdigest()[:8]
    page(sh.replace('</head>', ADMIN_HEAD.replace('__THCSS__', th), 1), 'Облік замовлень', ADMIN, 'kabinet/admin')
    page(sh, 'Кабінет працівника', TEAM, 'kabinet/team')
    page(sh, 'Немає доступу', DENIED, 'kabinet/zaboroneno')
