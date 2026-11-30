#!/usr/bin/env bash
# Перезбирає сторінки сайту з JSON-джерел у правильному порядку (детерміновано: без змін у JSON — без змін у HTML).
# Запускають .github/workflows/deploy.yml (перед викладкою) і rebuild.yml (комітить результат назад у main).
# Локально: bash tools/build-all.sh
set -euo pipefail
cd "$(dirname "$0")/.."

python3 tools/site/fx.py         # курси НБУ з tools/site/fx.json → блок /*fx*/ у site-chrome.v1.js (оновлення — fx.py --update раз на місяць)
python3 tools/site/rates.py       # ставки (CLAUDE.md) → rates-блок у calc/quiz/сценах (до ?v= у сторінках)
python3 tools/chat/ver.py        # версії панелі чату (assets/chat.v1.{js,css}) у завантажувачі site-chrome.v1.js — до ?v= у сторінках (chrome/ux)
python3 tools/track/track.py     # ID тегів GA4/Google Ads/Meta (tools/track/config.json) → блок track:cfg у site-chrome.v1.js — до ?v= у сторінках; порожні — тегів немає
python3 tools/site/ux.py          # тексти кнопок згортання/бейджів і версія спрайту іконок у /assets/site-chrome.v1.{js,css} (до ?v= у сторінках)
python3 tools/site/caselang.py portfolio  # портфоліо мовами (en, ru, es, pl, de, fr, zh, ar): tools/site/pages/<мова>-portfolio.json з uk-portfolio.json (переклад — tools/site/caselang/)
LOG="${TMPDIR:-/tmp}/cas-landing.log"
python3 tools/site/landing.py > "$LOG" || { cat "$LOG"; exit 1; }
tail -n 2 "$LOG"
python3 tools/site/fullcase.py  # «Повний проєкт» /proekty/<slug>-povnyi-proekt (uk, ru, en) з tools/site/cases/*.json
python3 tools/products/build.py
python3 tools/tours/build.py pages
python3 tools/shop/pages.py
python3 tools/blog/build.py --check
python3 tools/blog/build.py
python3 tools/site/leadform.py  # форми заявки: обовʼязковий лише телефон, швидка заявка (ручні сторінки теж)
python3 tools/guide/build.py    # лід-магніт «Гід з цінами» (PDF): місця .gd-slot на сторінках вартості, калькуляторі й у статтях про ціни
python3 tools/site/captions.py  # підписи галерей: обʼєкт, що робили, статус
python3 tools/site/casmap.py    # карти: «Карта проєктів» у /portfolio, офіс у /contact (лендинги контактів — через landing.py)
python3 tools/site/quiz.py      # квіз-калькулятор перед формою заявки (ремонт, будівництво; на головних — ні)
python3 tools/site/media.py     # тур 360° (/tury/<slug>) на сторінках проєктів, відео YouTube, канал у sameAs — з tools/site/media.json
python3 tools/site/casetext.py  # «Про проєкт» на /proekty/<slug>: Задача → Рішення → Результат з tools/site/casetext.json
python3 tools/site/casegal.py   # довгі галереї /proekty (> 24 фото): 24 у HTML, решта — /proekty/gal/<slug>.json (case-gal.v1.js)
python3 tools/site/caselang.py  # /<мова>/proekty/<slug> з готових uk-сторінок (переклад — tools/site/caselang/<мова>.json)
python3 tools/site/buildanim.py # «Будинок з нуля» / «Ремонт з нуля» — scroll-анімація збірки (будівництво, ремонт квартир, головні)
python3 tools/site/landanim.py  # «Ландшафт з нуля» — сцена на сторінках ландшафтного дизайну + перемикач «Будинок / Ландшафт» на будівництві
python3 tools/site/resort.py    # «Комплекс відпочинку» — генплан (база відпочинку, ресторан), тизер (послуги, будівництво), перемикач сцен на головних
python3 tools/site/restaurant.py # «Ресторан з нуля» — сцена на сторінках дизайну/ремонту ресторанів, тизер на послугах
python3 tools/site/waterhouse.py # «Будинок на воді» — сцена на сторінках бази відпочинку (посилання в перемикачах сцен дають landanim/resort)
python3 tools/site/notfound.py  # 404 для кожної мови (<мова>/404.html з 404.html; Cloudflare Pages бере найближчий)
python3 tools/site/llms.py      # /llms.txt і /llms-full.txt — опис студії для ШІ (факти з CLAUDE.md, сторінки з sitemap)
python3 tools/site/privacy.py   # розділ «Cookies та аналітика» (#cookies) у політиці конфіденційності 10 мов
python3 tools/site/terms.py     # «Умови використання» 9 мов (шаблон — політика конфіденційності мови, кластер terms)
python3 tools/site/calc.py       # калькулятор: живий приклад у /styleguide/#calc-sg (блок на сторінках — через landing.py)
python3 tools/site/chrome.py
python3 tools/site/chrome.py --check
python3 tools/site/ux.py --check
python3 tools/site/i18n.py --check
python3 tools/site/i18nlint.py --quiet || echo "::warning::Якість перекладів (tools/site/i18nlint.py): кирилиця/латиниця не в тій мові або порушення глосарію tools/site/lang/glossary.json"
python3 tools/site/oztext.py --check | tail -n 3 || echo "::warning::Оздоба в текстах публічних сторінок (tools/site/oztext.py --check) — додати правило"
python3 tools/site/seo.py --quiet || echo "::warning::SEO-перевірка (tools/site/seo.py) знайшла помилки — деплой не зупиняємо"
python3 tools/site/ldcheck.py --strict | sed -n 3p || echo "::warning::JSON-LD (tools/site/ldcheck.py) — є помилки schema.org/Google, деплой не зупиняємо"
python3 tools/site/filecount.py --quiet  # бюджет файлів деплою: попередження з 14 000, помилка з 15 000 (Михайло 19.11.2026)
