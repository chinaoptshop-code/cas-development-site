"""Теги реклами й аналітики (01.12.2026, підготовка до реклами; інструкція — tools/track/README.md).

ID — лише в tools/track/config.json (GA4_ID, GADS_ID, GADS_LEAD_LABEL, GADS_CALL_LABEL — необовʼязковий, META_PIXEL_ID).
Скрипт переносить їх у блок /*track:cfg*/…/*/track:cfg*/ у assets/site-chrome.v1.js (там завантажувачі gtag/fbq, Consent Mode v2,
події й плашка згоди). Порожні ID — сайт не робить жодного запиту до Google/Meta.

  python3 tools/track/track.py          перевірити формат ID і записати блок (у build-all — до ?v= у сторінках)
  python3 tools/track/track.py --check  код 1, якщо блок застарів або ID у неправильному форматі
  python3 tools/track/track.py --csp    дописати в головну CSP (_headers, правило /*) домени Google/Meta для заповнених ID
                                        (і прибрати їх, якщо ID очистили); без --csp лише попереджає
CSP-домени — CSP нижче (за офіційними переліками Google Tag Platform і Meta Pixel).
"""
import json, os, re, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
CFG = os.path.join(ROOT, 'tools', 'track', 'config.json')
SC = os.path.join(ROOT, 'assets', 'site-chrome.v1.js')
HD = os.path.join(ROOT, '_headers')

FMT = {
    'GA4_ID': (r'G-[A-Z0-9]{4,15}', 'G-XXXXXXXXXX'),
    'GADS_ID': (r'AW-\d{6,14}', 'AW-1234567890'),
    'GADS_LEAD_LABEL': (r'[A-Za-z0-9_-]{6,40}', 'AbCdEfGhIj1234 (мітка конверсії з «Тег події»: send_to AW-…/<мітка>)'),
    'GADS_CALL_LABEL': (r'[A-Za-z0-9_-]{6,40}', 'мітка конверсії «Клік по телефону» (необовʼязково)'),
    'META_PIXEL_ID': (r'\d{10,20}', '1234567890123456'),
}

G_SCRIPT = ['https://*.googletagmanager.com']
G_CONNECT = ['https://*.google-analytics.com', 'https://*.analytics.google.com', 'https://*.googletagmanager.com']
CSP = {  # директива → джерела, для кожного типу тегів
    'ga4': {'script-src': G_SCRIPT, 'connect-src': G_CONNECT},
    'ads': {'script-src': G_SCRIPT + ['https://www.googleadservices.com', 'https://googleads.g.doubleclick.net', 'https://www.google.com'],
            'connect-src': G_CONNECT + ['https://www.google.com', 'https://google.com', 'https://*.doubleclick.net',
                                        'https://www.googleadservices.com', 'https://pagead2.googlesyndication.com'],
            'frame-src': ['https://td.doubleclick.net', 'https://www.googletagmanager.com']},
    'px': {'script-src': ['https://connect.facebook.net'], 'connect-src': ['https://www.facebook.com', 'https://connect.facebook.net']},
}


def load():
    c = json.load(open(CFG, encoding='utf-8'))
    bad = []
    for k, (rx, ex) in FMT.items():
        v = str(c.get(k, '') or '').strip()
        c[k] = v
        if v and not re.fullmatch(rx, v):
            bad.append(f'{k} = «{v}» — очікується формат {ex}')
    if (c['GADS_LEAD_LABEL'] or c['GADS_CALL_LABEL']) and not c['GADS_ID']:
        bad.append('мітка конверсії без GADS_ID')
    unknown = set(c) - set(FMT)
    if unknown:
        bad.append('невідомі поля: ' + ', '.join(sorted(unknown)))
    return c, bad


def block(c):
    o = {'ga4': c['GA4_ID'], 'ads': c['GADS_ID'], 'lead': c['GADS_LEAD_LABEL'], 'call': c['GADS_CALL_LABEL'], 'px': c['META_PIXEL_ID']}
    return '/*track:cfg*/var TRK = {' + ', '.join(f'{k}: {json.dumps(v)}' for k, v in o.items()) + '};/*/track:cfg*/'


def need(c):
    """директива → потрібні джерела для заповнених ID; і повний перелік «наших» джерел (щоб прибрати зайві)."""
    on = {'ga4': bool(c['GA4_ID']), 'ads': bool(c['GADS_ID']), 'px': bool(c['META_PIXEL_ID'])}
    want, ours = {}, {}
    for kind, dirs in CSP.items():
        for d, srcs in dirs.items():
            ours.setdefault(d, set()).update(srcs)
            if on[kind]:
                for x in srcs:
                    want.setdefault(d, [])
                    if x not in want[d]:
                        want[d].append(x)
    return want, ours


MAIN_RX = re.compile(r'(^/\*\n(?:[ \t]+.*\n)*?[ \t]+Content-Security-Policy:[ \t]*)(.*)$', re.M)


def csp_fix(policy, want, ours, base_keep):
    out = []
    for part in policy.split(';'):
        p = part.strip()
        if not p:
            continue
        name, *srcs = p.split()
        keep = [s for s in srcs if not (s in ours.get(name, ()) and s not in base_keep.get(name, ()))]
        keep += [s for s in want.get(name, []) if s not in keep]
        out.append(' '.join([name] + keep))
    names = [o.split()[0] for o in out]
    for d, srcs in want.items():  # директиви, якої в політиці ще немає (frame-src є — про всяк випадок)
        if d not in names:
            out.append(' '.join([d, "'self'"] + srcs))
    return '; '.join(out)


# джерела, які головна CSP мала ДО тегів (їх --csp не прибирає): www.google.com у frame-src — Google Maps на /contact
BASE_KEEP = {'frame-src': {'https://www.google.com'}}


def main():
    check, csp = '--check' in sys.argv, '--csp' in sys.argv
    c, bad = load()
    if bad:
        print('tools/track/config.json: ' + '; '.join(bad))
        sys.exit(1)
    s = open(SC, encoding='utf-8').read()
    if not re.search(r'/\*track:cfg\*/.*?/\*/track:cfg\*/', s):
        print('site-chrome.v1.js: немає блоку /*track:cfg*/')
        sys.exit(1)
    new = re.sub(r'/\*track:cfg\*/.*?/\*/track:cfg\*/', lambda m: block(c), s, count=1)
    stale = new != s
    want, ours = need(c)
    h = open(HD, encoding='utf-8').read()
    m = MAIN_RX.search(h)
    if not m:
        print('_headers: не знайшов CSP правила /*')
        sys.exit(1)
    fixed = csp_fix(m.group(2), want, ours, BASE_KEEP)
    csp_stale = fixed != m.group(2).strip()
    ids = [k for k in FMT if c[k]]
    if check:
        msg = []
        if stale:
            msg.append('блок track:cfg застарів — python3 tools/track/track.py')
        if csp_stale:
            msg.append('CSP (_headers /*) не відповідає ID — python3 tools/track/track.py --csp')
        print('Теги: ' + ('; '.join(msg) if msg else 'OK (' + (', '.join(ids) or 'ID порожні — тегів немає') + ')'))
        sys.exit(1 if msg else 0)
    if stale:
        open(SC, 'w', encoding='utf-8').write(new)
    if csp and csp_stale:
        open(HD, 'w', encoding='utf-8').write(h[:m.start(2)] + fixed + h[m.end(2):])
        csp_stale = False
    print('Теги: ' + (', '.join(f'{k}={c[k]}' for k in ids) if ids else 'ID порожні — нічого не вантажиться')
          + (' · блок оновлено' if stale else ''))
    if csp_stale:
        print('::warning::CSP у _headers не містить доменів для заповнених ID — python3 tools/track/track.py --csp')


if __name__ == '__main__':
    main()
