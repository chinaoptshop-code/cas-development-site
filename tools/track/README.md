# Трекінг реклами на cas-develop.com — що вже зроблено і що потрібно від Михайла

Оновлено 01.12.2026 (гілка `mac/tracking-0112`). Основа — рекламний план, розділ «Трекінг» (Google Doc `1C33x3TvmD4_iUMplCBwcP84YdedT0GRd02q4Cpt2B_I`).

## Що вже працює на сайті (без акаунтів і ключів)

| Що | Як |
|---|---|
| **Атрибуція заявок** | Перший і останній дотик: `utm_source/medium/campaign/term/content`, `gclid`, `gbraid`, `wbraid`, `fbclid`, `msclkid`, сайт-джерело (referrer без параметрів), сторінка входу, дата. Зберігається в localStorage і cookie першої сторони `cas_at` на 90 днів (після «Лише необхідні» — тільки до кінця відвідування). Код — `assets/site-chrome.v1.js`, блок «Атрибуція заявок». |
| **Дані в заявці** | Форма (`assets/lead-form.v1.js`) додає в заявку: `utm_*` останнього дотику (раніше — лише з адреси поточної сторінки), `gclid`, `gbraid`, `wbraid`, `fbclid`, `msclkid`, `landing_page`, `referrer` і `attribution: {first, last}`. CRM (`/api/leads`) уже зберігає utm_source/medium/campaign; решту полів отримує n8n (вебхук `contact-form`). Щоб click id і сторінка входу були й у CRM — потрібні колонки (див. «Для хмари»). |
| **Банер згоди** | 10 мов, «Прийняти» / «Лише необхідні» / «Налаштувати» (необхідні — завжди, аналітика, реклама). Google Consent Mode v2: усе `denied` за замовчуванням. Вибір — localStorage `cas_ck` (аналітика) і `cas_ad` (реклама); змінити — посилання «Cookies» у футері. Поки ID порожні: як і раніше, банер сам зʼявляється лише поза Україною, Clarity працює без згоди до відмови (рішення 22.11.2026). Коли буде заповнено хоч один ID — банер побачать і в Україні. |
| **Завантажувачі тегів** | gtag.js (GA4 + Google Ads) і Meta Pixel — асинхронно, після load, **лише після згоди** (GA4 — «аналітика», Ads і Meta — «реклама»). Поки ID порожні — жодного запиту до Google/Meta. |
| **Події** | Заявка надіслана (лише після відповіді 2xx) → GA4 `generate_lead`, Google Ads conversion (мітка `GADS_LEAD_LABEL`), Meta `Lead`. Клік по телефону → `call_click` (+ conversion `GADS_CALL_LABEL`, якщо є) / Meta `Contact`. WhatsApp → `whatsapp_click` / Meta `Contact`. Відкрито вікно заявки → `begin_lead`. `call_click` і `whatsapp_click` також ідуть у Microsoft Clarity (`lead_submit` і `lead_open` там уже були). |
| **Політика** | Розділ «Cookies та аналітика» 10 мов (`tools/site/privacy.py`): абзац про `cas_at`; абзац про GA4/Google Ads/Meta зʼявиться сам, щойно заповнять ID. |

## Що потрібно від Михайла (лише доступи й 4 ID)

1. **Google Analytics 4** — analytics.google.com → «Адміністратор» → «Створити ресурс» (CAS Development, часовий пояс Київ, валюта USD) → потік «Веб» `https://cas-develop.com`.
   Потрібен **ідентифікатор потоку `G-XXXXXXXXXX`** → `GA4_ID`.
   У потоці вимкнути «Покращені вимірювання → Надсилання форм» (заявки рахуємо самі подією `generate_lead`, інакше буде дубль).
   «Адміністратор → Події» → позначити `generate_lead` як **ключову подію** (і за бажанням `call_click`, `whatsapp_click`).
2. **Google Ads** — ads.google.com (акаунт china.opt.shop@gmail.com або окремий), «Цілі → Конверсії → Нова → Вебсайт → вручну через код»:
   - конверсія «Заявка з сайту» (категорія «Надіслати форму для потенційного клієнта», рахувати «Одну»);
   - необовʼязково — «Клік по телефону».
   У «Налаштуванні тегу → Установити самостійно» буде `send_to: 'AW-1234567890/AbCdEf...'`: частина до `/` → `GADS_ID`, після `/` → `GADS_LEAD_LABEL` (дзвінок → `GADS_CALL_LABEL`).
   **Звʼязати Google Ads з GA4**: GA4 → «Адміністратор → Звʼязки з Google Ads» → вибрати акаунт → увімкнути автотегування (в Ads: «Налаштування акаунта → Автотегування» — так).
3. **Meta Business + Pixel** — business.facebook.com → «Events Manager» → «Підключити джерела даних → Веб» → назва «CAS Development» → спосіб «Встановити код вручну».
   Потрібен **ID пікселя** (15–16 цифр) → `META_PIXEL_ID`. Домен `cas-develop.com` — підтвердити в «Налаштування компанії → Безпека бренду → Домени» (метатег або DNS-запис — його додасть сесія на Mac/хмара).
4. Дати доступ (за бажанням) china.opt.shop@gmail.com як адміністратора GA4/Ads і партнера в Meta Business, щоб перевірки й звіти робила JARVIS-сесія.

Можна просто надіслати 4 ID у чат — решту зробить сесія.

## Куди вписати ID

`tools/track/config.json`:

```json
{
  "GA4_ID": "G-XXXXXXXXXX",
  "GADS_ID": "AW-1234567890",
  "GADS_LEAD_LABEL": "AbCdEfGhIj",
  "GADS_CALL_LABEL": "",
  "META_PIXEL_ID": "1234567890123456"
}
```

Далі:

```bash
python3 tools/track/track.py --csp   # перевіряє формат ID, пише блок track:cfg у site-chrome.v1.js і домени Google/Meta в CSP (_headers, правило /*)
bash tools/build-all.sh              # нові ?v= у сторінках і абзац про теги в політиці
node tools/tests/track.mjs           # тести трекінгу
```

Без `--csp` браузер заблокує теги політикою безпеки (`track.py` попереджає `::warning::`). Очистити ID і знову запустити `--csp` — домени з CSP прибираються.
`python3 tools/track/track.py --check` — код 1, якщо блок або CSP не відповідають config.json.

## Як перевірити після викладки

- **Google Tag Assistant** — tagassistant.google.com → «Add domain» `https://cas-develop.com` → у вікні сайту натиснути «Прийняти» в банері → у Tag Assistant видно `G-…` і `AW-…`, Consent: спершу всі `denied`, після «Прийняти» — `granted`. Відкрити вікно заявки → `begin_lead`; надіслати тестову заявку (у коментарі «ТЕСТ») → `generate_lead` і `conversion`.
- **GA4 → Звіти → У реальному часі / DebugView** — ті самі події за 1–2 хв.
- **Meta Pixel Helper** (розширення Chrome) — після «Прийняти»: `PageView`; заявка → `Lead`; клік по телефону/WhatsApp → `Contact`. Також Events Manager → «Тестування подій».
- **«Лише необхідні»** — у DevTools → Network не має бути запитів до `googletagmanager`, `google-analytics`, `facebook`.
- Заявка в CRM: рядок «UTM: google / cpc / …»; у n8n — `gclid`, `landing_page`, `attribution`.

## Для хмари (зона `functions/*`, міграції) — не зроблено тут

1. **CRM: колонки атрибуції** — сервер `/api/leads` уже приймає довільні поля (16 КБ), але зберігає лише `utm_source/medium/campaign` (одним рядком `utm`). Запропонована міграція:
   `orders.click_id` (TEXT, ≤ 200 — перший непорожній з `gclid`, `gbraid`, `wbraid`, `fbclid`, `msclkid`), `orders.click_type` (`gclid|gbraid|wbraid|fbclid|msclkid`), `orders.landing_page` (TEXT ≤ 160, як `ref_path`),
   `orders.utm_term`, `orders.utm_content` (≤ 100) і `orders.attribution` (JSON first/last, ≤ 2 КБ, перевірити ключі й довжини). Валідація — як `refPath`: без керівних символів і `<>"'\``.
   Це потрібно для **імпорту офлайн-конверсій** у Google Ads (заявка → договір: gclid + дата) і для звіту «вартість заявки за кампанією».
   У рядок «UTM: …» коментаря й Telegram-сповіщення варто додати `term` і тип кліку.
2. **CSP** — `track.py --csp` дописує в головну політику (`_headers`, `/*`) лише після заповнення ID: script-src `https://*.googletagmanager.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://www.google.com https://connect.facebook.net`;
   connect-src `https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://www.google.com https://google.com https://*.doubleclick.net https://www.googleadservices.com https://pagead2.googlesyndication.com https://www.facebook.com https://connect.facebook.net`;
   frame-src `https://td.doubleclick.net https://www.googletagmanager.com`. img-src уже `https:`. Кабінет і тури мають власні CSP — тегів там немає й не треба.
3. **Meta Conversions API (необовʼязково, пізніше)** — серверна подія `Lead` з `/api/leads` (хеш телефону, `fbc` з `fbclid`) підвищує точність при блокувальниках; потребує токена Meta.
