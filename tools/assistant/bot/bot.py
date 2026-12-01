#!/usr/bin/env python3
"""Telegram-бот ↔ Claude Code на Mac mini.

Отримує повідомлення від Михайла через Bot API (long polling, без вебхуків і серверів),
для кожного запускає `claude -p` із сценарієм помічника і відправляє відповідь назад.
Без зовнішніх залежностей: тільки стандартна бібліотека Python 3.9+.

Змінні (див. bot/README.md): ASSISTANT_BOT_TOKEN, ASSISTANT_CHAT_ID, ASSISTANT_MEMORY_DIR,
ASSISTANT_REPO, CLAUDE_BIN, CLAUDE_MODEL, CLAUDE_ALLOWED_TOOLS, CLAUDE_MAX_TURNS.
Локальний режим без Claude (ліміт/підписка/вхід): bot/local_mode.py, змінні ASSISTANT_LOCAL_MODEL, ASSISTANT_OLLAMA_URL,
ASSISTANT_CLAUDE_RETRY_MIN, ASSISTANT_STATE_DIR; команда /local on|off|auto.
"""
import json, os, re, subprocess, sys, tempfile, time, urllib.request, urllib.error, urllib.parse, datetime, pathlib, shutil, uuid

TOKEN = os.environ.get("ASSISTANT_BOT_TOKEN") or sys.exit("Задайте ASSISTANT_BOT_TOKEN")
OWNER = int(os.environ.get("ASSISTANT_CHAT_ID") or sys.exit("Задайте ASSISTANT_CHAT_ID (ваш числовий id)"))
REPO = pathlib.Path(os.environ.get("ASSISTANT_REPO") or pathlib.Path(__file__).resolve().parents[3])
MEMORY = pathlib.Path(os.environ.get("ASSISTANT_MEMORY_DIR") or pathlib.Path.home() / "assistant-memory")
CLAUDE = os.environ.get("CLAUDE_BIN", "claude")
MODEL = os.environ.get("CLAUDE_MODEL", "sonnet")
MAX_TURNS = os.environ.get("CLAUDE_MAX_TURNS", "25")
ALLOWED = os.environ.get("CLAUDE_ALLOWED_TOOLS",
    "Read,Write,Edit,Glob,Grep,Bash(tools/assistant/*),Bash(tools/telegram/*),Bash(pandoc*),Bash(ffmpeg*),Bash(ls*),Bash(cat*),Bash(date*),"
    "Bash(python3 ~/jarvis/scripts/cal.py*),"                    # календар Михайла (19.11) — лише в особистому чаті, не в групах
    "Bash(python3 tools/assistant/bot/capabilities.py*)")        # реєстр можливостей: --check, --run … --bg (23.11)
# Робочі групи команди: бот відповідає там, лише коли його тегнули або відповіли на його повідомлення.
# Задачу виконує тільки після кнопки «В роботу» від Михайла. Типово — CAS Design.
GROUPS = {int(x) for x in os.environ.get("ASSISTANT_GROUPS", "").split(",") if x.strip()}
# У групі відповідь бачить уся команда — тому без пошти й особистого Telegram Михайла.
GROUP_ALLOWED = ",".join(t for t in re.split(r",\s*", ALLOWED)
                         if t and not t.startswith("mcp__claude_ai_Gmail") and "tools/telegram" not in t and "cal.py" not in t)
# Клієнту — без памʼяті й файлів Михайла: лише веб (наш сайт) і читання вкладення з inbox-files.
CLIENT_ALLOWED = "WebFetch,WebSearch,Read(" + str(MEMORY / "inbox-files") + "/**)"
TEAM_TASKS = MEMORY / "02 Задачі команди.md"
STATE = MEMORY / ".bot-state.json"
PENDING_Q = MEMORY / ".pending-questions.jsonl"   # питання Михайлу «чекаю так/ні» (пише tg-out.sh), 18.11
DIALOG = MEMORY / ".dialog.jsonl"   # останні репліки діалогу з Михайлом — контекст для нової розмови дня (у Drive не йде)
MEMORY_SYNC = REPO / "tools/assistant/bin/memory-sync.sh"   # дзеркало памʼяті на Google Drive після кожної відповіді
INBOX = MEMORY / "inbox-files"
API = f"https://api.telegram.org/bot{TOKEN}/"
LOG = lambda *a: print(datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"), *a, flush=True)
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import capabilities  # noqa: E402  що встановлено на машині й що платне — факти для моделі й /caps (23.11)
import local_mode  # noqa: E402  локальний режим, коли Claude недоступний
import menu  # noqa: E402  команди, постійна клавіатура й inline-кнопки — без моделі (23.11)
import actions  # noqa: E402  брифінг, ліди, «Так/Ні/Пізніше», reply = дія з обʼєктом — без моделі (29.11)
import estimate_cmd  # noqa: E402  /кошторис — попередній кошторис лише Михайлу, без Claude (30.11)
ROUTER = local_mode.Router()
capabilities.LOG = lambda *a: LOG("[caps]", *a)
if os.environ.get("ASSISTANT_CAPS_AUTOALLOW") == "1":   # одне місце: локальні інструменти реєстру — у дозволені, платні MCP — геть
    ALLOWED = capabilities.recommended_allowlist(ALLOWED)


class ClaudeUnavailable(Exception):
    """Claude не відповів через ліміт, підписку, вхід, таймаут чи відсутній бінарник — працюємо локально."""


def api(method, **params):
    data = urllib.parse.urlencode({k: v for k, v in params.items() if v is not None}).encode()
    with urllib.request.urlopen(urllib.request.Request(API + method, data=data), timeout=70) as r:
        return json.load(r)["result"]


def send_text(text, chat=None, reply_to=None, markup=None):
    chunks = [text[i:i + 3900] for i in range(0, len(text), 3900)] or [""]
    sent = None
    for n, part in enumerate(chunks):
        last = n == len(chunks) - 1
        sent = api("sendMessage", chat_id=chat or OWNER, text=part,
                   reply_to_message_id=reply_to if n == 0 else None,
                   allow_sending_without_reply="true" if reply_to else None,
                   reply_markup=json.dumps(markup) if markup and last else None)
    if markup and (chat or OWNER) == OWNER and isinstance(sent, dict):   # 29.11: message_id → обʼєкт (лід, задача, питання)
        try:
            actions.record(sent.get("message_id"), actions.derive(markup))
        except Exception as e:
            LOG("реєстр повідомлень:", repr(e)[:120])
    return sent


def send_file(path, caption="", chat=None):
    boundary = "----assistant" + str(int(time.time()))
    p = pathlib.Path(path)
    body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"chat_id\"\r\n\r\n{chat or OWNER}\r\n"
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"caption\"\r\n\r\n{caption}\r\n"
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"document\"; filename=\"{p.name}\"\r\n"
            f"Content-Type: application/octet-stream\r\n\r\n").encode() + p.read_bytes() + f"\r\n--{boundary}--\r\n".encode()
    req = urllib.request.Request(API + "sendDocument", data=body,
                                 headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)["ok"]


def download(file_id, name):
    info = api("getFile", file_id=file_id)
    INBOX.mkdir(parents=True, exist_ok=True)
    target = INBOX / f"{datetime.datetime.now():%Y%m%d-%H%M%S-%f}-{name}"   # %f — фото з одного альбому приходять у ту саму секунду
    with urllib.request.urlopen(f"https://api.telegram.org/file/bot{TOKEN}/{info['file_path']}", timeout=300) as r, open(target, "wb") as f:
        shutil.copyfileobj(r, f)
    return target


def load_state():
    try:
        return json.loads(STATE.read_text())
    except Exception:
        return {"offset": 0, "day": ""}


def save_state(s):
    STATE.parent.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps(s))


def describe(msg):
    """Повертає (тип, текст/шлях) для повідомлення Telegram."""
    if "text" in msg:
        return "текст", msg["text"]
    if "voice" in msg:
        return "голосове", str(download(msg["voice"]["file_id"], "voice.ogg"))
    if "audio" in msg:
        a = msg["audio"]; return "аудіозапис", str(download(a["file_id"], a.get("file_name") or "audio.mp3"))
    if "document" in msg:
        d = msg["document"]; return "файл", str(download(d["file_id"], d.get("file_name") or "file"))
    if "photo" in msg:
        return "фото", str(download(msg["photo"][-1]["file_id"], "photo.jpg"))
    if "video_note" in msg:
        return "відеоповідомлення", str(download(msg["video_note"]["file_id"], "video.mp4"))
    return "інше", json.dumps(msg, ensure_ascii=False)[:500]


# ---------- памʼять між днями ----------
# 25.10: бот починає нову розмову Claude щодня (і після 1,5 МБ), тож «нагадай завтра», сказане ввечері, зранку вже не памʼятав.
# Тепер на початку розмови в промпт іде: останні репліки діалогу, Журнал за вчора/сьогодні, відкриті задачі й нагадування з 02 Задачі.md.
def remember(who, text):
    try:
        with DIALOG.open("a", encoding="utf-8") as f:
            f.write(json.dumps({"t": datetime.datetime.now().isoformat(timespec="minutes"), "who": who, "text": str(text)[:1500]}, ensure_ascii=False) + "\n")
    except OSError as e:
        LOG("діалог не записано:", e)


def _tail_dialog(n=30):
    try:
        lines = DIALOG.read_text(encoding="utf-8").splitlines()[-n:]
    except FileNotFoundError:
        return ""
    out = []
    for l in lines:
        try:
            j = json.loads(l)
        except ValueError:
            continue
        out.append(f"{j['t'][5:16].replace('T', ' ')} {j['who']}: {j['text'][:300]}")
    return "\n".join(out)


def _journal_recent(limit=2500):
    today = datetime.date.today(); yday = today - datetime.timedelta(days=1)
    text = ""
    for d in sorted({yday.strftime("%Y-%m"), today.strftime("%Y-%m")}):
        p = MEMORY / f"Журнал {d}.md"
        if p.exists():
            text += p.read_text(encoding="utf-8") + "\n"
    parts = re.split(r"(?m)^## (?=\d{4}-\d{2}-\d{2})", text)
    keep = [x for x in parts if x.startswith(today.isoformat()) or x.startswith(yday.isoformat())]
    return ("## " + "\n## ".join(keep)).strip()[:limit] if keep else ""


def _open_tasks(max_lines=60):
    p = MEMORY / "02 Задачі.md"
    if not p.exists():
        return ""
    out, take = [], False
    for line in p.read_text(encoding="utf-8").splitlines():
        if line.startswith("## "):
            take = line.startswith(("## Сьогодні", "## Цей тиждень", "## Нагадування", "## Завтра"))
            if take:
                out.append(line)
            continue
        if take and line.strip().startswith("- [ ]"):
            out.append(line)
        if len(out) >= max_lines:
            break
    return "\n".join(out)


def _pending(hours=48, n=5):
    """Відкриті питання Михайлу за останні 2 доби (найновіше — останнім)."""
    try:
        rows = [json.loads(l) for l in PENDING_Q.read_text(encoding="utf-8").splitlines() if l.strip()]
    except (FileNotFoundError, ValueError):
        return []
    since = (datetime.datetime.now() - datetime.timedelta(hours=hours)).isoformat(timespec="minutes")
    closed = {r["id"] for r in rows if r.get("status") == "answered"}
    return [r for r in rows if r.get("status") == "open" and r["id"] not in closed and r["t"] >= since][-n:]


def close_pending(answer, qid=None):
    """Відповідь Михайла закриває останнє відкрите питання (або саме те, на яке він відповів reply / кнопкою — qid)."""
    p = _pending()
    target = next((r["id"] for r in p if qid and r["id"] == qid), None) or (p[-1]["id"] if p else None)
    if target:
        with PENDING_Q.open("a", encoding="utf-8") as f:
            f.write(json.dumps({"id": target, "t": datetime.datetime.now().isoformat(timespec="minutes"),
                                "status": "answered", "answer": answer[:300]}, ensure_ascii=False) + "\n")


def add_pending(q, qid):
    """Питання помічника (відповідь закінчилась «?») — у відкриті, як питання з tg-out.sh (29.11)."""
    try:
        with PENDING_Q.open("a", encoding="utf-8") as f:
            now = datetime.datetime.now().isoformat(timespec="minutes")
            f.write(json.dumps({"id": qid, "t": now, "q": q[:1200], "status": "open"}, ensure_ascii=False) + "\n")
    except OSError as e:
        LOG("питання не записано:", e)


def recent_block():
    """18.11: у КОЖЕН промпт — останні репліки в обидва боки (включно з tg-out від інших сесій) і відкриті питання.
    Інакше на «Публікуй сам» бот не бачив щойно надісланого питання й перепитував."""
    d, q = _tail_dialog(16), _pending()
    out = ""
    if d:
        out += f"\n\nОСТАННІ ПОВІДОМЛЕННЯ ЧАТУ (в обидва боки, найновіше внизу; «Помічник (tg-out)» — надіслали інші сесії/скрипти):\n{d}\n"
    if q:
        out += ("\nВІДКРИТІ ПИТАННЯ МИХАЙЛУ (чекаємо відповіді; найновіше внизу):\n"
                + "\n".join(f"[{r['t'][5:16].replace('T', ' ')}] {r['q'][:600]}" for r in q) + "\n"
                + "Коротка відповідь Михайла («так», «ні», «сам», «публікуй», «1», «2», «другий» тощо) — це відповідь на НАЙНОВІШЕ "
                  "відкрите питання, а не нова задача. Не перепитуй «що саме»: виконай вибраний варіант або, якщо виконати "
                  "мусить сесія Claude Code на Mac, коротко підтверди й допиши задачу в 02 Задачі.md з позначкою «для Mac».\n")
    return out


def context_block():
    d, j, t = _tail_dialog(), _journal_recent(), _open_tasks()
    if not (d or j or t):
        return ""
    return ("\n\nКОНТЕКСТ (це нова розмова дня — памʼять між днями, спирайся на неї, не перепитуй відоме):\n"
            + (f"— Останні репліки діалогу з Михайлом:\n{d}\n" if d else "")
            + (f"— Журнал за вчора/сьогодні:\n{j}\n" if j else "")
            + (f"— Відкриті задачі й нагадування (02 Задачі.md):\n{t}\n" if t else ""))


def build_prompt(kind, content, caption, fresh=False, reply_ctx=""):
    return f"""Ти персональний помічник Михайла. Ти працюєш на його Mac mini, це режим «локальний бот».
Правила: прочитай tools/assistant/playbooks/00-core.md і tools/assistant/playbooks/inbox.md (та інші сценарії за потреби).
Пам'ять — локальна папка {MEMORY} (Markdown-файли: 00 Профіль.md, 01 Цілі.md, 02 Задачі.md, 03 Звички і спорт.md,
04 Читання.md, 05 Рішення.md, 06 Люди.md, 07 Компанія.md, Журнал YYYY-MM.md, папки Зустрічі/, Тижні/, Документи/).
Редагуй файли напряму, не через Google Drive. НАГАДУВАННЯ: на «нагадай завтра / у <день> …» додай рядок «- [ ] 🔔 <що> (нагадати <дд.мм>)» у
`02 Задачі.md` у розділ «## Сьогодні / <День дд.мм>» того дня (створи розділ одразу після шапки файла, якщо його нема); календар — додатково, якщо підключений.
Пиши «записав/нагадаю» ЛИШЕ після того, як Edit/Write справді змінив файл; якщо запис не вдався — так і скажи. Ранковий і вечірній сценарії читають саме цей розділ. Google Drive, Calendar і Plaud доступні лише якщо підключені як MCP (claude mcp list); записи зустрічей бери через інструменти Plaud, якщо вони є.
Голосові/аудіо розшифровуй: tools/assistant/bin/transcribe.sh <файл>.
Голосове ГОЛОСОМ МИХАЙЛА (комусь із його акаунта чи йому): tools/assistant/bin/voice-clone.sh "текст" → шлях .ogg,
далі tools/telegram/tg.sh send-voice <чат> <файл>. НІКОЛИ не tg.sh say — там чужий жіночий голос Google.
PDF ти вмієш робити сам: запиши текст у Markdown-файл у ~/.assistant/tmp, запусти
tools/assistant/bin/md2pdf.sh <файл.md> (напряму, без «bash» попереду) і додай рядок SEND_FILE з шляхом до PDF. Ніколи не пиши,
що надіслав файл, якщо команда не повернула шлях до нього.

Зараз {datetime.datetime.now():%Y-%m-%d %H:%M} ({['пн','вт','ср','чт','пт','сб','нд'][datetime.datetime.now().weekday()]}). Між 00:00 і 05:00 «завтра» від Михайла = сьогоднішня дата (див. 00-core.md «Дати в задачах»).
Нове повідомлення від Михайла ({kind}): {content}
{('Підпис: ' + caption) if caption else ''}
{reply_ctx}

ВАЖЛИВО про відповідь: НЕ викликай tg-out.sh і tg.sh send — відповідь відправлю я. Останнім у своєму виводі напиши
текст відповіді для Telegram (коротко, до 15 рядків, українською). Обгорни її рядками ===ВІДПОВІДЬ=== і ===КІНЕЦЬ===,
без Markdown (** і ``` Telegram не малює). Якщо щось не вдалось (інструмент, файл) — коротко скажи про це в самій відповіді. Щоб надіслати файл, додай окремий рядок:
SEND_FILE: /повний/шлях/до/файлу
Коли показуєш переписку чи говориш про конкретну людину/чат із Telegram Михайла — додай окремий рядок
OPEN_CHAT: @нік | Імʼя   (або числовий id замість ніка, якщо ніка немає; до 5 таких рядків) — я зроблю кнопку «Відкрити чат».
Якщо просять «всю переписку», а повідомлень більше ~15 — у відповіді коротко, а повний текст файлом (Markdown → PDF, SEND_FILE).
{caps_section(content, fresh)}{context_block() if fresh else ""}{recent_block()}"""


def caps_section(content, fresh):
    """Факти про встановлене (реєстр capabilities.py). Повний блок — на початку розмови дня і коли питання про
    інструменти/генерацію; інакше — один рядок-нагадування (блок уже є в розмові, токени не дублюємо)."""
    try:
        if fresh or capabilities.relevant(content):
            return "\n" + capabilities.prompt_block("claude") + "\n"
        return "\n" + capabilities.short_hint() + "\n"
    except Exception as e:
        LOG("реєстр можливостей:", repr(e)[:150])
        return ""


def run_claude(prompt, session, resume, tools=ALLOWED, turns=None, _final=False):
    """session — id розмови. Михайло веде одну розмову на день (resume), задачі команди — кожна окремо.
    Раніше тут був --continue, і задача з групи ставала «останньою розмовою» — Михайло продовжив би її."""
    cmd = [CLAUDE, "-p", "--model", MODEL, "--max-turns", str(turns or MAX_TURNS), "--allowedTools", tools, "--output-format", "text"]
    cmd += ["--resume", session] if resume else ["--session-id", session]
    cmd.append(prompt)
    try:
        r = subprocess.run(cmd, cwd=REPO, capture_output=True, text=True, timeout=900)
    except (FileNotFoundError, subprocess.TimeoutExpired, OSError) as e:
        claude_down(local_mode.unavailable_reason(None, exc=e))
    out = (r.stdout or "").strip()
    if "Reached max turns" in out and not _final:
        # 20.10: задача про шпон вичерпала кроки на пошуках і віддала «Error: Reached max turns» замість відповіді.
        # Підсумовуємо в тій самій розмові вже знайдене — без нових пошуків.
        LOG("ліміт кроків — прошу підсумок", session[:8])
        return run_claude("Ліміт кроків вичерпано. Нічого більше не шукай і не відкривай — дай підсумкову відповідь "
                          "з того, що вже знайшов, у потрібному форматі; чого не встиг — так і напиши.",
                          session, True, tools, 4, True)
    reason = local_mode.unavailable_reason(r.returncode, out, r.stderr)
    if reason:
        claude_down(reason)
    if ROUTER.success():
        LOG("Claude знову доступний")
        send_text(local_mode.BACK_MSG)
    return out


def claude_down(reason):
    """Ліміт/вхід/таймаут: перемикач у локальний режим (одне повідомлення Михайлу при вході) і виняток."""
    LOG("Claude недоступний:", reason)
    if ROUTER.failure(reason):
        try:
            send_text(local_mode.ENTER_MSG)
        except Exception as e:
            LOG("не вдалося повідомити про локальний режим:", e)
    raise ClaudeUnavailable(reason)


def run_background(fn):
    """Довга робота (генерація музики тощо) — окремим потоком; тести підміняють на синхронний виклик."""
    import threading
    threading.Thread(target=fn, daemon=True).start()


def deliver_local(r):
    """Відповідь локального режиму (local_mode.Reply): текст, кнопки, файли; extra — ще повідомлення;
    background — довга робота: результат (Reply) надсилається, коли готовий."""
    send_text(r.text or "✅ Зроблено.", markup=r.markup if not r.extra else None)
    for i, part in enumerate(r.extra or []):
        send_text(part, markup=r.markup if i == len(r.extra) - 1 else None)
    for f in r.files:
        if os.path.isfile(f):
            send_file(f, pathlib.Path(f).name)
    if r.background:
        def bg():
            try:
                res = r.background()
            except Exception as e:
                res = local_mode.Reply(f"⚠️ Фонова задача впала: {e!r}"[:300])
            deliver_local(res)
        run_background(bg)
    LOG("← (локально)", (r.text or "")[:80])
    remember("Помічник", r.text)
    if MEMORY_SYNC.exists():
        subprocess.Popen([str(MEMORY_SYNC)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)


def handle(msg, state):
    text = msg.get("text") or ""
    if text.startswith("/start"):
        send_text("Привіт, Михайле! Я на зв'язку. Пиши текстом або голосовим. Кнопки внизу й меню «/» працюють "
                  "миттєво, без ШІ; /help — команди, /caps — що вмію й що встановлено, /new — нова розмова, /status.", markup=menu.KEYBOARD); return
    if text.startswith("/status"):
        send_text(f"Працюю. Модель: {MODEL}. Режим: {ROUTER.describe()}. Пам'ять: {MEMORY}. "
                  f"Розмова від {state.get('day') or 'ще не починалась'}."); return
    if text.startswith("/local"):
        arg = (text.split() + [""])[1].lower()
        if arg in ("on", "off", "auto"):
            ROUTER.set_manual(arg)
        send_text(f"Режим: {ROUTER.describe()}.\n/local on — завжди локально, /local off — завжди Claude, /local auto — автоматично."); return
    if text.startswith("/new"):
        state["day"] = ""; state.pop("sid", None); send_text("Нова розмова. Пам'ять збережена, контекст чату очищено."); return
    if handle_estimate(msg, state):                          # /кошторис … — без Claude, лише Михайлу (30.11)
        return
    reply_ctx, qid = "", None
    rt = msg.get("reply_to_message") or {}
    if rt and (rt.get("from") or {}).get("id") != OWNER:     # reply на повідомлення помічника (29.11): дія з тим обʼєктом
        ref = None
        try:
            ref = actions.resolve(rt, _pending(hours=72, n=20))
            r = actions.apply_reply(ref, text) if text and not text.startswith("/") else None
        except Exception as e:
            LOG("reply-дія:", repr(e)[:200]); r = None
        if r:
            LOG("reply-дія:", (ref or {}).get("type"), text[:40])
            remember("Михайло", f"[reply] {text}")
            if (ref or {}).get("type") == "question":
                close_pending(text, (ref or {}).get("id"))
            deliver_local(r); return
        reply_ctx = actions.describe_ref(ref, rt)
        qid = (ref or {}).get("id") if (ref or {}).get("type") == "question" else None
    if SONGS_DIRECT and SONGS_ASK.search(text or "") and not re.search(r"https?://", text or ""):   # пісні — напряму в локальний генератор (23.11)
        LOG("пісні →", text[:80]); remember("Михайло", text)
        try:
            r = subprocess.run([sys.executable, str(SONGS_BATCH), text], capture_output=True, text=True, timeout=60)
            send_text((r.stdout.strip() or "🎵 Генерую — пісні прийдуть сюди.")[:900])
        except Exception as e:
            send_text(f"Не вдалося запустити генератор пісень: {e}")
        return
    if menu_message(text, state):                            # /today, «📅 Сьогодні», «➕ Нова» … — без Claude й Ollama
        return
    kind, content = describe(msg)
    # «оздоба <id> [ціна …] [хар: …]» з фото чи без — товар на сторінці «Продукти» (~/jarvis/scripts/ozdoba.sh, без Claude).
    # Альбом: підпис лише на першому фото — решта того ж media_group_id ідуть у галерею (--add).
    cap = (msg.get("caption") or text or "").strip()
    gid, groups = msg.get("media_group_id"), state.setdefault("ozdoba_groups", {})
    m_oz = re.match(r"^(оздоба|ozdoba)\s+(\d+)\s*(.*)$", cap, re.I | re.S)
    if m_oz or (gid and gid in groups and not cap):
        oz_id, rest = (m_oz.group(2), m_oz.group(3).split()) if m_oz else (groups[gid], ["--add"])
        if gid and m_oz:
            groups[gid] = oz_id
        files = [content] if kind in ("фото", "файл") and content else []
        subprocess.Popen([str(OZDOBA), oz_id, *files, *rest], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        send_text(f"Оздоба {oz_id}: беру в роботу — прев'ю прийде сюди.") if m_oz else None
        return
    if state.get("blog_edit") and not text.startswith("/"):  # правки Михайла до статті блогу
        slug = state.pop("blog_edit")
        subprocess.Popen([str(BLOG), "revise", slug, content], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        send_text(f"Переробляю статтю «{slug}» — нове прев'ю прийде сюди (кілька хвилин)."); return
    t = state.get("tasks", {}).get(str(state.get("editing") or ""))
    if t and t.get("status") == "draft":                    # Михайло пише правки до чернетки для групи
        state.pop("editing", None)
        revise_task(t, kind, content, state); return
    today = datetime.date.today().isoformat()
    fresh = state.get("day") != today or not state.get("sid")   # нова розмова щодня або після /new
    sess = pathlib.Path.home() / ".claude/projects" / str(REPO).replace("/", "-") / f"{state.get('sid')}.jsonl"
    if not fresh and sess.exists() and sess.stat().st_size > 1_500_000:  # >1,5 МБ — відповіді сповільнюються
        LOG("розмова розрослась", sess.stat().st_size // 1024, "КБ — починаю нову (памʼять у файлах)")
        fresh = True
    if fresh:
        state["sid"] = str(uuid.uuid4())
    LOG("→", kind, content[:80])
    prompt = build_prompt(kind, content, msg.get("caption", ""), fresh, reply_ctx)   # до remember: питання бачать стан ДО відповіді
    remember("Михайло", content if kind == "текст" else f"[{kind}] {content}")
    close_pending(content, qid)
    api("sendChatAction", chat_id=OWNER, action="typing")
    timed_out = False
    out = None
    if ROUTER.use_claude():
        try:
            out = run_claude(prompt, state["sid"], not fresh)
        except ClaudeUnavailable as e:
            if ROUTER.mode() == "claude":                    # /local off — без локального режиму, лише чесна помилка
                send_text(f"⚠️ Claude недоступний: {e}. Локальний режим вимкнено (/local off); /local auto — увімкнути."); return
    if out is None:                                          # локальний режим: інтенти без LLM, решта — Ollama
        state.pop("sid", None)                               # після повернення Claude — нова розмова з контекстом діалогу
        deliver_local(local_mode.handle(kind, content, msg.get("caption", "")))
        return
    state["day"] = today
    # Михайлу голосом — коли він сам говорив голосом або попросив («голосом», «озвуч»), без ліміту довжини
    # «моїм голосом» / «запиши Сержу голосом» — це про чужі голосові, а не прохання відповісти голосом тобі
    asked = kind == "текст" and ASK_VOICE.search(content.strip())
    reply, files = split_out(out)
    if (kind == "голосове" or asked) and not timed_out and reply:
        # Лише голосом, без дубля текстом (прохання Михайла 21.10). Текст — тільки якщо озвучення не вийшло
        # або у відповіді є кнопки чи файли, які голосом не передати. Заглушку про таймаут не озвучуємо.
        import threading                                     # озвучення паралельно — наступне повідомлення не чекає

        def voice_only():
            if not speak_owner(reply) or files or chat_buttons(out):
                deliver(out)
        threading.Thread(target=voice_only, daemon=True).start()
    else:
        deliver(out)


def handle_estimate(msg, state):
    """/кошторис <опис> | фото/PDF плану з підписом «/кошторис …» | голосове з таким підписом;
    «/кошторис» без опису — чекаю наступне повідомлення 10 хв. True — оброблено (30.11.2026)."""
    text, cap = msg.get("text") or "", msg.get("caption") or ""
    gid, groups = msg.get("media_group_id"), state.setdefault("estimate_groups", [])
    if gid and gid in groups:                                # решта фото того ж альбому — не в Claude
        LOG("кошторис: ще фото з альбому — пропускаю"); return True
    arg = estimate_cmd.match(text or cap)
    waiting = time.time() - float(state.get("estimate_wait") or 0) < estimate_cmd.WAIT_SEC
    if arg is None:
        if not waiting:
            return False
        if text.startswith("/") or menu.parse(text):         # інша команда чи кнопка — очікування скасовано
            state.pop("estimate_wait", None); return False
        arg = text.strip()
    state.pop("estimate_wait", None)
    media = next((k for k in ("photo", "document", "voice", "audio") if k in msg), None)
    if not arg and not media:
        state["estimate_wait"] = time.time()
        send_text(estimate_cmd.USAGE); return True
    plan, desc = None, arg
    if media == "photo":
        plan = str(download(msg["photo"][-1]["file_id"], "plan.jpg"))
    elif media == "document":
        name = msg["document"].get("file_name") or "plan"
        if not name.lower().endswith(estimate_cmd.PLAN_EXT):
            send_text("Для кошторису потрібен план у PDF, PNG чи JPG (або опис текстом)."); return True
        plan = str(download(msg["document"]["file_id"], name))
    elif media in ("voice", "audio"):
        a = msg[media]
        path = download(a["file_id"], a.get("file_name") or "voice.ogg")
        heard = estimate_cmd.transcribe(path, REPO / "tools/assistant/bin/transcribe.sh")
        if not heard and not arg:
            send_text("Не розібрав голосове — напиши опис текстом: /кошторис …"); return True
        desc = (arg + " " + heard).strip()
        if heard:
            send_text("🎙 Почув: " + heard[:600])
    if gid:
        groups.append(gid); del groups[:-20]
    LOG("кошторис →", (desc or "")[:80], "| план:", bool(plan))
    remember("Михайло", f"[кошторис] {desc}" + (" + план" if plan else ""))
    estimate_cmd.start(desc, plan, lambda t: send_text(t), lambda p, c: send_file(p, c), run_background, LOG)
    return True


# Пісні — без Claude й Ollama-відповідей: бот сам запускає пакетний генератор (тексти — локальна модель, музика — ACE-Step).
# Урок 23.11: Claude на «10 пісень» генерував їх синхронно й падав по таймауту, а локальний режим не впізнавав «згенеруй ще 10 пісень».
SONGS_DIRECT = os.environ.get("ASSISTANT_SONGS_DIRECT") == "1"           # вмикається в ~/.assistant.env на Mac mini
SONGS_BATCH = pathlib.Path(os.path.expanduser(os.environ.get("SONGS_BATCH", "~/jarvis/scripts/songs-batch.py")))
SONGS_ASK = re.compile(r"(?=.*(пісн|песн|трек\w*|song|track|музик|мелоді|джингл|мінусовк))"
                       r"(?=.*(з?генер|зроби|створи|склади|напиши|надішл|скинь|хочу|давай|запусти|аудіо|audio|mp3|generate|make|create|compose))", re.I | re.S)


def menu_message(text, state):
    """Команда меню, кнопка постійної клавіатури або наступне повідомлення після «➕ Нова» / «/remind».
    True — оброблено локально (без моделі). Звичайний текст — False: далі Claude / локальний режим, як раніше."""
    cmd = menu.parse(text) if text else None
    if cmd:
        state.pop("menu_await", None)
        LOG("меню:", cmd[0], cmd[1][:40])
        remember("Михайло", text)
        if cmd[0] in ("today", "tomorrow", "inbox", "money", "mail", "leads", "chat"):   # скрипти календаря/банку/пошти — до хвилини
            try:
                api("sendChatAction", chat_id=OWNER, action="typing")
            except Exception:
                pass
        if cmd[0] == "caps":                                  # /caps — перевірка програм до ~3 с
            try:
                api("sendChatAction", chat_id=OWNER, action="typing")
            except Exception:
                pass
            mode = ROUTER.mode()
            line = ("Зараз локальний режим (Claude недоступний або /local on): працюють команди й локальні інструменти вище."
                    if mode == "local" else "Зараз режим Claude: модель бачить цей список і перевіряє його перед «не можу».")
            r, wait = menu.command(cmd[0], cmd[1], mode_line=line)
        else:
            r, wait = menu.command(*cmd)
        if wait:
            state["menu_await"] = {"kind": wait, "at": time.time()}
        deliver_local(r)
        return True
    aw = state.get("menu_await")
    if aw and text and not text.startswith("/"):
        state.pop("menu_await", None)
        if time.time() - aw.get("at", 0) < menu.AWAIT_MIN * 60:
            remember("Михайло", text)
            deliver_local(menu.awaited(aw["kind"], text))
            return True
    return False


def menu_button(cq, state):
    """Inline-кнопки меню «m:…»: календар, «Виконано», «➕ Нова», нагадування. Дію робить menu.button (ідемпотентно)."""
    m = cq.get("message", {})
    if (m.get("chat") or {}).get("id", OWNER) != OWNER:
        answer_cq(cq, "Не той чат"); return
    b = menu.button(cq.get("data"))
    LOG("кнопка меню", cq.get("data"), "→", b.toast[:60])
    answer_cq(cq, b.toast)
    if b.await_kind:
        state["menu_await"] = {"kind": b.await_kind, "at": time.time()}
    mid = m.get("message_id")
    if b.edit:
        try:
            api("editMessageText", chat_id=OWNER, message_id=mid, text=(b.edit.text or "—")[:3900],
                reply_markup=json.dumps(b.edit.markup) if b.edit.markup else None)
        except Exception as e:                                # «message is not modified» — те саме вже на екрані
            body = ""
            try:
                body = e.read().decode("utf-8", "replace") if hasattr(e, "read") else ""
            except Exception:
                pass
            if "not modified" not in body:
                LOG("editMessageText:", e, body[:120])
                send_text(b.edit.text, markup=b.edit.markup)
    if b.note:
        try:
            api("editMessageText", chat_id=OWNER, message_id=mid, text=((m.get("text") or "")[:3700] + "\n\n" + b.note),
                reply_markup=json.dumps({"inline_keyboard": []}))
        except Exception as e:
            LOG("editMessageText:", e)
    if b.send:
        send_text(b.send.text, markup=b.send.markup)


def sync_commands():
    """Меню «/» лише в чаті власника (scope chat). Ідемпотентно: setMyCommands — тільки коли список змінився."""
    scope = json.dumps({"type": "chat", "chat_id": OWNER})
    want = menu.commands_payload()
    try:
        if api("getMyCommands", scope=scope) != want:
            api("setMyCommands", commands=json.dumps(want, ensure_ascii=False), scope=scope)
            LOG("меню команд оновлено:", len(want))
    except Exception as e:
        LOG("setMyCommands:", e)


ANSWER_RULE = ("Саму відповідь обгорни рядками ===ВІДПОВІДЬ=== і ===КІНЕЦЬ=== — усе поза ними (хід роботи, "
               "проблеми з інструментами, пояснення для мене) отримувач не побачить. Без Markdown: без ** і ```, "
               "Telegram їх не малює.")


# ---------- відповіді клієнтам без підписки Claude ----------
# Клієнтам відповідаємо через Anthropic API (оплата за використання, як у бота CAS), а якщо API
# недоступний — локальною моделлю Ollama на Mac mini. Підписка Claude (claude -p) — лише для Михайла й команди.
API_ENV = pathlib.Path.home() / "jarvis/projects/quiz/.env"
CLIENT_MODEL = os.environ.get("ASSISTANT_CLIENT_MODEL", "claude-sonnet-5")
# Локальна модель: одна Ollama на :11434 (моделі на SSD, з 04.11), qwen3:8b — основна за бенчмарком docs/LOCAL-AI.md у ~/jarvis
LOCAL_MODELS = [("http://127.0.0.1:11434", os.environ.get("ASSISTANT_LOCAL_MODEL", "qwen3:8b"))]


def api_key():
    for line in (API_ENV.read_text().splitlines() if API_ENV.exists() else []):
        if line.startswith("ANTHROPIC_API_KEY="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    return os.environ.get("ANTHROPIC_API_KEY", "")


def client_answer(prompt):
    """Текст відповіді клієнту: API → локальна модель → чесна заглушка."""
    key = api_key()
    if key:
        try:
            body = {"model": CLIENT_MODEL, "max_tokens": 900, "messages": [{"role": "user", "content": prompt}]}
            req = urllib.request.Request("https://api.anthropic.com/v1/messages", data=json.dumps(body).encode(),
                                         headers={"content-type": "application/json", "x-api-key": key,
                                                  "anthropic-version": "2023-06-01"})
            with urllib.request.urlopen(req, timeout=90) as r:
                d = json.load(r)
            text = "".join(c.get("text", "") for c in d.get("content", []) if c.get("type") == "text").strip()
            if text:
                LOG("клієнт: відповідь через API", CLIENT_MODEL)
                return text
        except Exception as e:
            LOG("клієнт: API не відповів:", repr(e)[:200])
    for host, model in LOCAL_MODELS:
        try:
            guard = ("\n\nВАЖЛИВО: не рахуй жодних сум і не переводь у гривні — локальна модель помиляється в арифметиці. "
                     "Називай лише ціни «від» за м² з переліку вище, без підсумків. /no_think")
            body = {"model": model, "prompt": prompt + guard, "stream": False, "options": {"temperature": 0.2}}
            req = urllib.request.Request(host + "/api/generate", data=json.dumps(body).encode(),
                                         headers={"content-type": "application/json"})
            with urllib.request.urlopen(req, timeout=240) as r:
                text = re.sub(r"<think>.*?</think>", "", json.load(r).get("response", ""), flags=re.S).strip()
            if text:
                LOG("клієнт: відповідь локальною моделлю", model)
                return "(відповідь локальної моделі — перевір уважніше)\n" + text
        except Exception as e:
            LOG("клієнт: локальна модель", model, "не відповіла:", repr(e)[:150])
    return "===ВІДПОВІДЬ===\nДякую за звернення! Михайло відповість вам особисто найближчим часом.\n===КІНЕЦЬ==="


# ---------- голос (як у бота CAS) ----------
# Голосом — лише у відповідь на голосове і лише коротке (≈15 с), щоб не «жерло». Gemini TTS, голос Algieba,
# темп ×1,17, «CAS» вимовляється «КАС Девелопмент». Ключ — з облікових даних n8n (не з файлів).
VOICE_MAX = 220
import tts  # noqa: E402  синтез — спільний із чатом на сайті (tools/chat/worker/voice.py), 23.11.2026
TTS_MODEL, TTS_VOICE, TTS_TEMPO, TTS_CRED, FFMPEG, CLONE_VOICE = tts.TTS_MODEL, tts.TTS_VOICE, tts.TTS_TEMPO, tts.TTS_CRED, tts.FFMPEG, tts.CLONE_VOICE
# Клон голосу Михайла — у розмовах із ним і з довіреними (TTS_CLONE_CHATS у ~/.assistant.env), природний темп; решті — Algieba ×1,17
OWN_CHATS = {int(x) for x in os.environ.get("TTS_CLONE_CHATS", "").split(",") if x.strip()}
CLONE_ON = os.environ.get("TTS_CLONE", "all") != "off"   # Михайло 21.10: його голосом з усіма, клієнтам — як AI-помічник
AI_INTRO = "Вітаю! Я AI-помічник КАС Девелопмент. "
INTRO_FILE = MEMORY / ".voice-intro.json"
# Михайло 21.10: голосом — лише у відповідь на голосове або на прохання; клієнтам — коротко (≈15 с) і до 10 на день
ASK_VOICE = re.compile(r"(відповідай|відповідь|скажи|розкажи|поясни|відповісти)\s+(мені\s+)?голосом|голосом\s+(відповідай|скажи|будь ласка)|^озвуч|голосове\s+(надішли|запиши)\s+мені", re.I)
VOICE_DAY = 10
VOICE_COUNT = MEMORY / ".voice-daily.json"


def _voice_counts():
    try:
        d = json.loads(VOICE_COUNT.read_text())
    except Exception:
        d = {}
    today = datetime.date.today().isoformat()
    return d if d.get("day") == today else {"day": today}


def voice_left(chat):
    return int(chat) in OWN_CHATS or _voice_counts().get(str(chat), 0) < VOICE_DAY


def count_voice(chat):
    d = _voice_counts(); d[str(chat)] = d.get(str(chat), 0) + 1
    VOICE_COUNT.write_text(json.dumps(d))


def needs_intro(chat):
    if chat in OWN_CHATS:
        return False
    try:
        seen = set(json.loads(INTRO_FILE.read_text()))
    except Exception:
        seen = set()
    if chat in seen:
        return False
    seen.add(chat); INTRO_FILE.write_text(json.dumps(sorted(seen)))
    return True


def tts_key():
    return tts.key()


def speak_owner(text):
    """Михайлу — без обмеження довжини: довге ділимо по реченнях на голосові до ~800 знаків."""
    plain = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", text or "")).strip()
    parts, cur = [], ""
    for sent in re.split(r"(?<=[.!?…])\s+", plain):
        if cur and len(cur) + len(sent) > 800:
            parts.append(cur); cur = sent
        else:
            cur = (cur + " " + sent).strip()
    if cur:
        parts.append(cur)
    return all([speak(p, limit=None) for p in parts])


def speak(text, chat=None, reply_to=None, limit=VOICE_MAX):
    plain = re.sub(r"<[^>]+>", "", text or "").strip()
    if not plain or (limit and (len(plain) > limit or "|" in plain)):
        return False
    say = re.sub(r"CAS\s*Development", "КАС Девелопмент", plain, flags=re.I).replace("CAS", "КАС")
    clone = CLONE_ON
    if clone and needs_intro(int(chat or OWNER)):
        say = AI_INTRO + say
    prompt = say   # 24.10: без інструкції-префікса — Gemini TTS іноді зачитував її вголос («заглушка» на початку голосового)
    try:
        ogg_bytes = tts.synth_ogg(prompt, clone)
        boundary = "----voice" + str(int(time.time()))
        parts = [f"--{boundary}\r\nContent-Disposition: form-data; name=\"chat_id\"\r\n\r\n{chat or OWNER}\r\n".encode()]
        if reply_to:
            parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"reply_to_message_id\"\r\n\r\n{reply_to}\r\n".encode())
        parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"voice\"; filename=\"voice.ogg\"\r\nContent-Type: audio/ogg\r\n\r\n".encode()
                     + ogg_bytes + f"\r\n--{boundary}--\r\n".encode())
        rq = urllib.request.Request(API + "sendVoice", data=b"".join(parts), headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
        with urllib.request.urlopen(rq, timeout=120) as r:
            ok = json.load(r).get("ok")
        LOG("голос:", "надіслано" if ok else "не вдалось", len(plain), "зн.")
        return bool(ok)
    except Exception as e:
        LOG("голос: не вдалось", repr(e)[:200])
        return False


def split_out(out):
    files = [f.strip().strip("`'\"") for f in re.findall(r"^SEND_FILE:\s*(.+)$", out, flags=re.M)]
    body = re.sub(r"^(SEND_FILE|OPEN_CHAT):.*$", "", out, flags=re.M)
    # 20.10: у чернетку для групи потрапили робочі нотатки Claude («Bash заблоковано… Текст відповіді для групи:»).
    # Тепер відповідь — між маркерами; без маркерів — усе після заголовка «Текст відповіді…», якщо він є.
    m = re.findall(r"===ВІДПОВІДЬ===\s*(.*?)\s*(?:===КІНЕЦЬ===|\Z)", body, flags=re.S)
    if m:
        body = m[-1]
    else:
        h = list(re.finditer(r"^\W*(текст )?відповід\w* (для|клієнту|в групу|групі)[^\n]*$", body, flags=re.M | re.I))
        if h:
            body = body[h[-1].end():]
    body = re.sub(r"\*\*(.+?)\*\*", r"\1", body)                      # **жирний** → жирний
    body = re.sub(r"^```\w*\s*$", "", body, flags=re.M)
    body = re.sub(r"^\s*-{3,}\s*$", "", body, flags=re.M)
    reply = re.sub(r"\n{3,}", "\n\n", body).strip()
    # Якщо вивід довгий, беремо хвіст до 3000 символів
    return (reply[-3000:] if len(reply) > 3000 else reply), files


def chat_buttons(out):
    """Рядки «OPEN_CHAT: @нік | Назва» або «OPEN_CHAT: 123456 | Назва» → кнопки «відкрити чат» (Михайло 21.10)."""
    rows = []
    for ref, title in re.findall(r"^OPEN_CHAT:\s*([@\w]+)\s*(?:\|\s*(.+))?$", out, flags=re.M)[:5]:
        ref = ref.lstrip("@")
        url = f"tg://user?id={ref}" if ref.isdigit() else f"https://t.me/{ref}"
        rows.append([{"text": "💬 Відкрити чат" + (f" — {title.strip()[:40]}" if title else ""), "url": url}])
    return {"inline_keyboard": rows} if rows else None


def deliver(out, chat=None, reply_to=None):
    reply, files = split_out(out)
    buttons = chat_buttons(out) if chat in (None, OWNER) else None
    if not buttons and chat in (None, OWNER) and actions.is_question(reply):   # 29.11: «Так / Ні / Пізніше / Детальніше»
        key = actions.new_question(reply)
        add_pending(reply, actions.question(key)["id"])
        buttons = actions.quick_markup(key)
    try:
        send_text(reply or "✅ Зроблено.", chat, reply_to, buttons)
    except Exception as e:                                   # tg://user?id= не спрацює, якщо людина приховала профіль
        if not buttons:
            raise
        LOG("кнопка чату не пройшла:", repr(e)[:120])
        send_text(reply or "✅ Зроблено.", chat, reply_to)
    for f in files:
        if os.path.isfile(f):
            send_file(f, pathlib.Path(f).name, chat)
        else:
            send_text(f"⚠️ Файл не знайдено: {f}", chat)
    LOG("←", reply[:80])
    remember("Помічник", reply)
    if MEMORY_SYNC.exists():   # дзеркало памʼяті на Drive — хмарні сесії й Михайло бачать свіжі файли
        subprocess.Popen([str(MEMORY_SYNC)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)


# ---------- усі, крім Михайла: команда й клієнти ----------
# Підпорядковується бот лише Михайлу. Решті: стандартні відповіді — одразу й локально (без Claude),
# усе інше — задача, яку Михайло погоджує, а відповідь переглядає перед відправкою.
# Команда (учасники робочих груп) отримує робочу інформацію, клієнти — лише клієнтську.
ME = {}
from client_rules import CLIENT_RULES, PUBLIC  # noqa: E402  спільні факти з чатом на сайті (tools/chat/worker), 23.11.2026
STANDARD = [   # (шаблон, кому, відповідь) — перший збіг; повідомлення довші за 120 знаків ідуть у задачу
    (r"(команд|що ти (вмієш|можеш)|що вмієш|що можеш|допомог|help|/help)", "team", "HELP_TEAM"),
    (r"(команд|що ти (вмієш|можеш)|що вмієш|що можеш|допомог|help|/help)", "client", "HELP_CLIENT"),
    (r"^(/start|привіт|вітаю|добр(ий|ого) (день|ранок|вечір|ранку|вечора)|доброго|хай|hello|hi)[\s!.,]*$", "team", "HELP_TEAM"),
    (r"^(/start|привіт|вітаю|добр(ий|ого) (день|ранок|вечір|ранку|вечора)|доброго|хай|hello|hi)[\s!.,]*$", "client", "HELLO_CLIENT"),
    (r"(контакт|телефон|адрес|де ви |де ваш|де знаходит|ваш сайт|інстаграм|instagram)", "*", "CONTACTS"),
    (r"(скільки коштує|вартість|ціна|ціни|прайс|почім|кошторис|розрахун)", "*", "PRICE"),
    (r"^(дякую|спасибі|дяк|thanks|thank you|ок|окей|добре|зрозумів|зрозуміла)[\s!.,👍🙏]*$", "*", "THANKS"),
]


def standard_reply(text, role):
    if len(text) > 120:
        return None
    for pat, who_, key in STANDARD:
        if who_ in ("*", role) and re.search(pat, text, re.I):
            if key == "PRICE" and re.search(r"\d", text):    # з площею чи сумою — це вже запит, не довідка
                continue
            return key
    return None


def reply_text(key, role, in_group):
    u = ME.get("username", "бот")
    tag = f"@{u} " if in_group else ""
    if key == "HELP_TEAM":
        return f"""Я — AI-помічник Михайла. Ось що можу для команди:

• знайти й порівняти постачальників, підрядників, ціни
• підготувати документ: лист, ТЗ, порівняльну таблицю, PDF
• прочитати файл чи фото, розшифрувати голосове — надішліть його {('з тегом у підписі' if in_group else 'сюди')}
• зібрати інфо по обʼєкту з наших нотаток

Як поставити задачу: {tag}+ що зробити одним повідомленням.
Наприклад: {tag}знайди 3 постачальники травертину для фасаду, ціна за м²

Кожну задачу спершу погоджує Михайло, готову відповідь він теж переглядає.
Прості питання (що вмію, контакти, ціни) — відповідаю одразу."""
    if key in ("HELP_CLIENT", "HELLO_CLIENT"):
        return ("Вітаю! Я AI-помічник Михайла, CAS Development.\n\n" + PUBLIC +
                "\n\nНапишіть, що плануєте (обʼєкт, площа, місто, терміни) — передам Михайлу, "
                "і ви отримаєте відповідь після його перегляду.")
    if key == "CONTACTS":
        return PUBLIC
    if key == "PRICE":
        return ("Дизайн-проєкт — від $30/м² (мінімальний бюджет $2 500), ремонт під ключ — від $550/м², офіс — від $350/м².\n"
                "Орієнтовну суму порахуєте за 2 хвилини в калькуляторі: https://quiz.china-opt-shop.pp.ua\n"
                "Точний кошторис робимо після замірів і брифу.\n"
                "Хочете — опишіть обʼєкт (тип, площа, місто), передам Михайлу.")
    return "Будь ласка! Якщо щось ще — пишіть."


def addressed(msg):
    """Повертає текст без тега, якщо звертаються до бота; інакше None."""
    u = "@" + ME.get("username", "").lower()
    text = msg.get("text") or msg.get("caption") or ""
    to_bot = (msg.get("reply_to_message") or {}).get("from", {}).get("id") == ME.get("id")
    if u.lower() in text.lower():
        return re.sub(re.escape(u), "", text, flags=re.I).strip(" ,:—-\n")
    if to_bot or (text.startswith("/") and text.split()[0].split("@")[0] in ("/help", "/start")):
        return text.strip()
    return None


def who(m):
    f = m.get("from", {})
    return (f.get("first_name", "") + " " + f.get("last_name", "")).strip() or f.get("username") or "?"


def role_of(uid, state):
    """team — учасник хоч однієї робочої групи; інакше client. Кеш на добу."""
    if uid == OWNER:
        return "owner"
    cache = state.setdefault("roles", {})
    hit = cache.get(str(uid))
    if hit and time.time() - hit[1] < 86400:
        return hit[0]
    role = "client"
    for g in GROUPS:
        try:
            if api("getChatMember", chat_id=g, user_id=uid).get("status") in ("creator", "administrator", "member", "restricted"):
                role = "team"; break
        except Exception:
            pass
    cache[str(uid)] = [role, time.time()]
    return role


def handle_external(msg, state):
    in_group = msg["chat"].get("type") in ("group", "supergroup")
    if estimate_cmd.match(msg.get("text") or msg.get("caption") or "") is not None:   # кошториси — лише Михайлу (30.11)
        LOG("кошторис: недоступно для", who(msg), "у", msg["chat"].get("id"))
        if not in_group:
            send_text("Ця команда недоступна.", msg["chat"]["id"])
        return
    text = addressed(msg) if in_group else (msg.get("text") or msg.get("caption") or "").strip()
    if text is None:
        return
    uid = msg.get("from", {}).get("id")
    chat, mid = msg["chat"]["id"], msg["message_id"]
    role = role_of(uid, state)
    has_media = any(k in msg for k in ("photo", "document", "voice", "audio", "video_note"))
    key = "HELP_TEAM" if role in ("team", "owner") and not text and not has_media else \
          "HELLO_CLIENT" if not text and not has_media else (None if has_media else standard_reply(text, "team" if role == "owner" else role))
    if key:
        send_text(reply_text(key, role, in_group), chat, mid if in_group else None)
        LOG("стандартна відповідь", key, role, who(msg)); return

    # --- дозвіл клієнта: одне підтвердження → 30 повідомлень автономно ---
    if role == "client" and not in_group:
        cdata = state.setdefault("client_access", {})
        access = cdata.get(str(uid), {})
        if access.get("approved") and access.get("count", 0) < 30:
            att = ""
            if has_media:
                kind, path = describe(msg)
                att = f"\nВкладення ({kind}): {path}"
            prompt = (f"Ти AI-помічник Михайла, CAS Development. Пише клієнт.\n{PUBLIC}\n"
                      f"{CLIENT_RULES}"
                      f"Не пропонуй дзвінків — краще продовжити тут.\n"
                      f"Повідомлення клієнта: {text or '(без тексту)'}{att}\n"
                      f"Відповідь клієнту (до 10 рядків, ввічливо, на «ви», мовою клієнта). {ANSWER_RULE}")
            out = client_answer(prompt)
            reply_msg, _ = split_out(out)
            send_text(reply_msg or "Дякуємо! Якщо є питання — пишіть.", chat)
            count = access.get("count", 0) + 1
            cdata[str(uid)]["count"] = count
            if count >= 30:
                cdata[str(uid)]["approved"] = False
                send_text(f"🔔 Клієнт {who(msg)} вичерпав ліміт 30 повідомлень. Дозволити продовжити?",
                          markup={"inline_keyboard": [[{"text": "✅ Ще 30", "callback_data": f"allow:{uid}:{chat}"},
                                                       {"text": "❌ Завершити", "callback_data": f"deny:{uid}:{chat}"}]]})
            LOG("клієнт відповідь", who(msg), f"({count}/30)")
            return
        if access and not access.get("approved"):
            send_text("Ваш запит у черзі. Відповімо найближчим часом.", chat)
            return
        # Перший запит або після deny — запитуємо Михайла
        att_info = ""
        if has_media:
            kind, path = describe(msg)
            att_info = f"\n📎 {kind}"
        cdata[str(uid)] = {"approved": False, "count": 0,
                            "pending_text": text or "(медіа)", "pending_chat": chat, "pending_mid": mid}
        send_text("Дякуємо за звернення! Зараз підтверджу доступ у Михайла — відповімо вам найближчим часом.", chat)
        send_text(f"🔔 Новий клієнт {who(msg)} хоче спілкуватись:\n{text or '(без тексту)'}{att_info}",
                  markup={"inline_keyboard": [[{"text": "✅ Дозволити", "callback_data": f"allow:{uid}:{chat}"},
                                               {"text": "❌ Відхилити", "callback_data": f"deny:{uid}:{chat}"}]]})
        LOG("клієнт перший запит", who(msg))
        return

    tasks = state.setdefault("tasks", {})
    if role != "owner" and sum(1 for t in tasks.values() if t.get("uid") == uid and t.get("status") in (None, "work", "draft")) >= 3:
        send_text("Ваші запити вже в Михайла на розгляді — відповім, щойно він перегляне.", chat, mid if in_group else None); return
    state["task_n"] = n = state.get("task_n", 0) + 1
    att = ""
    if has_media:
        kind, path = describe(msg)
        att = f"{kind}: {path}"
    place = msg["chat"].get("title", "") if in_group else "особисто"
    t = {"n": n, "chat": chat, "mid": mid, "uid": uid, "role": role, "from": who(msg), "text": text or "(без тексту)",
         "att": att, "group": place, "at": datetime.datetime.now().strftime("%d.%m %H:%M")}
    tasks[str(n)] = t
    for k in sorted(tasks, key=int)[:-50]:               # тримаємо останні 50
        tasks.pop(k)
    label = {"team": "команда", "client": "клієнт", "owner": "Михайло"}[role]
    with TEAM_TASKS.open("a", encoding="utf-8") as f:
        f.write(f"- №{n} · {t['at']} · {t['from']} ({label}, {place}): {t['text']}{' [' + att + ']' if att else ''} — на погодженні\n")
    LOG("задача", n, label, t["from"], t["text"][:60])
    if role == "owner":                                  # задачу ставить сам Михайло — погоджувати нема кого
        t["own"] = True; start_task(t, state); return
    send_text(f"📌 Запит №{n} прийнято. Передав Михайлу — відповідь буде після його перегляду.", chat, mid if in_group else None)
    sent = send_text(f"📌 №{n} · {label} · {t['from']} ({place}):\n{t['text']}" + (f"\n📎 {att}" if att else ""),
                     markup={"inline_keyboard": [[{"text": "✅ В роботу", "callback_data": f"ok:{n}"},
                                                  {"text": "❌ Відхилити", "callback_data": f"no:{n}"}]]})
    t["owner_mid"] = sent["message_id"] if sent else None


BLOG = pathlib.Path.home() / "jarvis/scripts/blog.sh"
OZDOBA = pathlib.Path.home() / "jarvis/scripts/ozdoba.sh"


def answer_cq(cq, text):
    """Відповідь на натискання кнопки. 25.10: Telegram повертає 400, якщо натискання старше ~15 с (бот був зайнятий) —
    це не привід губити саму дію (ОК по статті губився тричі)."""
    try:
        api("answerCallbackQuery", callback_query_id=cq.get("id"), text=text)
    except Exception as e:
        LOG("answerCallbackQuery:", e)


def close_kb(cq):
    """Одноразова кнопка вже відпрацювала (01.12: «Змінити підписку AI» натискали 5 разів) — прибрати клавіатуру."""
    try:
        api("editMessageReplyMarkup", chat_id=OWNER, message_id=cq.get("message", {}).get("message_id"),
            reply_markup=json.dumps({"inline_keyboard": []}))
    except Exception as e:
        LOG("editMessageReplyMarkup:", e)


BLOG_NOTE = {"ok": "✅ на сайт — передаю", "r": "🔁 повторюю", "edit": "✏️ чекаю правки", "z": "⏰ нагадаю через 3 дні",
             "x": "🗑 не публікувати", "v": "👁 надсилаю прев'ю"}
FOLLOWUP = pathlib.Path.home() / ".jarvis-state/followup-marks.json"


def mark_rows(cq, key, status):
    """01.12: у зведеному повідомленні (кілька статей / заявок) позначити лише рядок цього обʼєкта, решту кнопок лишити.
    key — хвіст callback_data («:<slug>» / «:<id>»). Рядки без нього — без змін; url-кнопки (превʼю, WhatsApp) лишаються."""
    m = cq.get("message", {})
    kb = (m.get("reply_markup") or {}).get("inline_keyboard") or []
    out, hit = [], False
    for row in kb:
        if any(str(x.get("callback_data", "")).endswith(key) for x in row):
            if not hit:
                out.append([{"text": status, "callback_data": "n:0"}])
            hit = True
        else:
            out.append(row)
    try:
        api("editMessageReplyMarkup", chat_id=OWNER, message_id=m.get("message_id"),
            reply_markup=json.dumps({"inline_keyboard": out if hit else []}, ensure_ascii=False))
    except Exception as e:
        LOG("editMessageReplyMarkup:", e)


def blog_button(rest, cq, state):
    """Кнопки автоблогу (~/jarvis/scripts/blog.sh): ok — на сайт, r — повторити, edit — правки, z — нагадати через 3 дні,
    x — не публікувати, v — надіслати прев'ю ще раз."""
    sub, _, slug = rest.partition(":")
    LOG("блог кнопка", sub, slug)
    now = time.time()
    seen = state.get("blog_ok")
    seen = seen if isinstance(seen, dict) else {}           # до 01.12 тут був список — він більше не блокує
    if sub == "ok" and now - seen.get(slug, 0) < 600:       # повторне ✅ протягом 10 хв не публікує вдруге
        answer_cq(cq, "Вже передаю"); mark_rows(cq, ":" + slug, "✅ " + BLOG_NOTE["ok"]); return
    cmd = {"ok": "publish", "r": "publish", "z": "snooze", "x": "reject", "v": "show"}.get(sub)
    if sub in ("ok", "r"):
        seen[slug] = now
        state["blog_ok"] = dict(sorted(seen.items(), key=lambda kv: kv[1])[-50:])
    if cmd:                                                 # спершу дія, потім косметика
        subprocess.Popen([str(BLOG), cmd, slug], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    elif sub == "edit":
        state["blog_edit"] = slug
        send_text("Що змінити в статті? Напишіть у відповідь текстом або голосовим — внесу й надішлю нове прев'ю.")
    elif sub != "v":
        answer_cq(cq, "?"); return
    answer_cq(cq, BLOG_NOTE.get(sub, "?"))
    if sub != "v":
        mark_rows(cq, ":" + slug, BLOG_NOTE[sub])


def followup_button(rest, cq, state):
    """Follow-up заявок (~/jarvis/scripts/leads-followup.py): w — написав, c — подзвонив, t — нагадати через 2 год.
    Поки лише локальна позначка (~/.jarvis-state/followup-marks.json): API нотаток CRM ще немає."""
    sub, _, lid = rest.partition(":")
    LOG("follow-up кнопка", sub, lid)
    note = {"w": "✅ написав", "c": "📞 подзвонив", "t": "⏰ нагадаю через 2 год"}.get(sub)
    if not note or not lid.isdigit():
        answer_cq(cq, "?"); return
    if sub in ("w", "c"):
        try:
            d = json.loads(FOLLOWUP.read_text()) if FOLLOWUP.exists() else {}
        except ValueError:
            d = {}
        d[lid] = {"act": {"w": "wrote", "c": "called"}[sub], "t": datetime.datetime.now().isoformat(timespec="minutes")}
        FOLLOWUP.parent.mkdir(parents=True, exist_ok=True)
        FOLLOWUP.write_text(json.dumps(d, ensure_ascii=False, indent=1))
    else:
        at = (local_mode.now() + datetime.timedelta(hours=2)).replace(second=0, microsecond=0)
        local_mode.schedule_reminder(at, f"Follow-up: заявка №{lid} — написати або подзвонити клієнту")
    answer_cq(cq, note)
    mark_rows(cq, ":" + lid, f"№{lid}: {note}")


def on_button(cq, state):
    if cq.get("from", {}).get("id") != OWNER:
        answer_cq(cq, "Погоджує лише Михайло"); return
    act, _, n = (cq.get("data") or "").partition(":")
    if act == "m":                                         # меню (23.11): календар, задачі, нагадування
        menu_button(cq, state); return
    if act == "blog":                                      # автоблог (~/jarvis/scripts/blog.sh): ОК / правки до статті
        blog_button(n, cq, state); return
    if act == "fu":                                        # follow-up заявок (01.12): написав / подзвонив / нагадати
        followup_button(n, cq, state); return
    if act == "n":                                         # позначка «вже оброблено» (кнопка-статус після дії)
        answer_cq(cq, "Вже оброблено"); return
    if act in ("allow", "deny"):
        client_button(act, n, cq, state); return
    if act == "lead":                                      # пошук клієнтів (~/jarvis/scripts/tg-watch.py), 18.11 / 29.11
        lead_button(n, cq, state); return
    if act == "b":                                         # кнопки брифінгу (29.11)
        brief_button(n, cq, state); return
    if act == "q":                                         # «Так / Ні / Пізніше / Детальніше» під питанням (29.11)
        quick_button(n, cq, state); return
    if act == "cal":                                       # календар з локального режиму: подія додається ЛИШЕ тут, після кнопки
        r = local_mode.cal_button(n)
        answer_cq(cq, r.text[:190])
        try:
            api("editMessageReplyMarkup", chat_id=OWNER, message_id=cq.get("message", {}).get("message_id"),
                reply_markup=json.dumps({"inline_keyboard": []}))
        except Exception as e:
            LOG("editMessageReplyMarkup:", e)
        send_text(r.text); return
    if act == "mail":                                      # лист із локального режиму: надсилається ЛИШЕ тут, після кнопки
        r = local_mode.mail_button(n)
        answer_cq(cq, r.text[:190])
        try:
            api("editMessageReplyMarkup", chat_id=OWNER, message_id=cq.get("message", {}).get("message_id"),
                reply_markup=json.dumps({"inline_keyboard": []}))
        except Exception as e:
            LOG("editMessageReplyMarkup:", e)
        send_text(r.text, markup=r.markup); return
    t = state.get("tasks", {}).get(n)
    if act in ("send", "edit", "drop"):
        draft_button(act, t, cq, state); return
    if not t or t.get("status"):
        answer_cq(cq, "Вже оброблено" if t else "Задачу не знайдено"); close_kb(cq); return
    m = cq.get("message", {})
    if act == "ok":
        answer_cq(cq, "Беру в роботу")
        api("editMessageText", chat_id=OWNER, message_id=m.get("message_id"), text=(m.get("text") or "") + "\n\n✅ Погоджено — в роботі")
        start_task(t, state)
    else:
        t["status"] = "rejected"
        answer_cq(cq, "Відхилено")
        api("editMessageText", chat_id=OWNER, message_id=m.get("message_id"), text=(m.get("text") or "") + "\n\n❌ Відхилено")
        send_text(f"Запит №{t['n']}: Михайло відповість особисто.", t["chat"], t["mid"])
        mark(t, "відхилено")


def _drop_buttons(m, pred):
    """Прибрати з повідомлення кнопки, для яких pred(callback_data) — True (решта й посилання лишаються)."""
    try:
        kb = [[b for b in row if not pred(b.get("callback_data") or "")]
              for row in (m.get("reply_markup") or {}).get("inline_keyboard", [])]
        api("editMessageReplyMarkup", chat_id=OWNER, message_id=m.get("message_id"),
            reply_markup=json.dumps({"inline_keyboard": [r for r in kb if r]}))
    except Exception as e:
        LOG("editMessageReplyMarkup:", e)


def lead_button(rest, cq, state):
    """«✅ Взяти» (у CRM + задача), «❌ Відхилити» (лише цей), «🔽 Менше таких» (фільтр понижує схожі), «➕ Показати ще»
    (схожі відкриті), «➕ Показати ще (N)» під списком (lead:page:<зсув>); старі «В CRM» / «Не цікаво» — як раніше."""
    verdict, _, lid = rest.partition(":")
    m = cq.get("message", {})
    if verdict == "page":
        answer_cq(cq, "Показую ще")
        _drop_buttons(m, lambda d: d == f"lead:page:{lid}")
        deliver_local(actions.leads_view(offset=int(lid) if lid.isdigit() else 0)); return
    if verdict == "more":
        j = actions.lead_feedback("more", lid)
        answer_cq(cq, (j.get("msg") or "Показую схожі")[:190])
        _drop_buttons(m, lambda d: d == f"lead:more:{lid}")
        deliver_local(actions.leads_view(like=lid, n=5)); return
    if verdict in ("crm", "no"):                           # старі повідомлення (до 29.11)
        r = subprocess.run([actions._lead_py(), actions._leadfilter(), "feedback", lid, verdict], capture_output=True, text=True, timeout=60)
        answer_cq(cq, (r.stdout.strip() or r.stderr.strip() or "Готово")[:190])
        _drop_buttons(m, lambda d: d.startswith("lead:") and d.endswith(":" + lid)); return
    j = actions.lead_feedback(verdict, lid)
    answer_cq(cq, (j.get("msg") or "Готово")[:190])
    _drop_buttons(m, lambda d: d.startswith("lead:") and d.endswith(":" + lid))
    lead = j.get("lead") or {}
    if verdict == "take" and j.get("ok") and lead:
        ok = actions.take_lead(lead)
        links = actions.lead_links(lead)
        send_text(f"✅ Взяв: {actions.lead_label(lead)}\n" + ("📋 Задача на сьогодні — звʼязатися; лід у черзі CRM." if ok else
                  "⚠️ Задачу в 02 Задачі.md не записав — лід у черзі CRM."), markup={"inline_keyboard": [links]} if links else None)
        remember("Помічник", f"Взяв лід: {actions.lead_label(lead)}")
    elif j.get("ok"):
        remember("Помічник", f"{j.get('msg')}: {actions.lead_label(lead)}")


def brief_button(arg, cq, state):
    """Кнопки під ранковим і вечірнім брифінгом: задачі, вхідні, ліди, чат сайту, тихо до ранку."""
    m = cq.get("message", {})
    if (m.get("chat") or {}).get("id", OWNER) != OWNER:
        answer_cq(cq, "Не той чат"); return
    t = local_mode.now()
    if arg in ("quiet", "loud"):
        if arg == "quiet":
            u = actions.quiet_on(t)
            note = f"🔕 Тихо до {local_mode.DAY_ABBR[u.weekday()]} {u:%H:%M}"
        else:
            actions.quiet_off(); note = "🔔 Сповіщення знову як завжди"
        answer_cq(cq, note)
        try:
            api("editMessageReplyMarkup", chat_id=OWNER, message_id=m.get("message_id"),
                reply_markup=json.dumps(actions.brief_markup(quiet=arg == "quiet")))
        except Exception as e:
            LOG("editMessageReplyMarkup:", e)
        remember("Михайло", note)
        return
    views = {"tasks": lambda: menu.tasks_view(t), "inbox": menu.inbox_view, "leads": actions.leads_view,
             "chat": lambda: actions.chat_view(t)}
    if arg not in views:
        answer_cq(cq, "Невідома кнопка"); return
    answer_cq(cq, {"tasks": "Задачі", "inbox": "Збираю вхідні…", "leads": "Ліди", "chat": "Чат сайту"}[arg])
    if arg in ("inbox", "leads"):
        try:
            api("sendChatAction", chat_id=OWNER, action="typing")
        except Exception:
            pass
    deliver_local(views[arg]())


def quick_button(rest, cq, state):
    """«✅ Так» / «❌ Ні» / «🔎 Детальніше» → як reply Михайла на це питання (модель бачить, на що він відповідає);
    «⏰ Пізніше» → нагадування завтра о 10:00, без моделі. Повторне натискання — «Вже відповів»."""
    op, _, key = rest.partition(":")
    m = cq.get("message", {})
    if (m.get("chat") or {}).get("id", OWNER) != OWNER:
        answer_cq(cq, "Не той чат"); return
    word = {"y": "Так", "n": "Ні", "l": "Пізніше", "d": "Детальніше"}.get(op)
    q = actions.question(key) or {}
    if not word or not actions.close_question(key, word):
        answer_cq(cq, "Вже відповів" if word else "Невідома кнопка")
        if word:
            close_kb(cq)
        return
    answer_cq(cq, word)
    try:
        api("editMessageReplyMarkup", chat_id=OWNER, message_id=m.get("message_id"), reply_markup=json.dumps({"inline_keyboard": []}))
    except Exception as e:
        LOG("editMessageReplyMarkup:", e)
    if op == "l":
        remember("Михайло", "[кнопка] Пізніше")
        close_pending("пізніше", q.get("id"))
        deliver_local(actions.remind_obj("Відповісти на питання: " + (q.get("q") or m.get("text") or "").strip().replace("\n", " ")[:100]))
        return
    rt = dict(m)
    rt.setdefault("from", {"id": ME.get("id", 0)})
    handle({"text": word, "chat": {"id": OWNER}, "reply_to_message": rt}, state)


def mark(t, status):
    try:
        s = TEAM_TASKS.read_text(encoding="utf-8")
        TEAM_TASKS.write_text(re.sub(rf"^(- №{t['n']} · .*) — (на погодженні|в роботі|чернетка у Михайла)$", rf"\1 — {status}", s, flags=re.M), encoding="utf-8")
    except Exception as e:
        LOG("mark:", e)


def start_task(t, state):
    resumed = t.get("status") == "work"
    t["status"] = "work"; save_state(state); mark(t, "в роботі")
    send_text(f"▶️ Задача №{t['n']} — " + ("продовжую після перезапуску." if resumed else "в роботі."), t["chat"], t["mid"])
    api("sendChatAction", chat_id=t["chat"], action="typing")
    where = "в особистому чаті з працівником" if t["group"] == "особисто" else f"у робочій групі команди «{t['group']}»"
    team = f"""Ти AI-асистент Михайла (CAS Development) {where}.
Правила: прочитай tools/assistant/playbooks/00-core.md. Пам'ять — локальна папка {MEMORY}.
Задачу поставив {t['from']} із команди, Михайло її погодив. Виконай її до кінця.
{('Вкладення (' + t['att'] + ') — прочитай його; голосові розшифровуй tools/assistant/bin/transcribe.sh <файл>.') if t['att'] else ''}
PDF: запиши Markdown у ~/.assistant/tmp, запусти tools/assistant/bin/md2pdf.sh <файл.md> і додай рядок SEND_FILE.
Скрипти запускай НАПРЯМУ шляхом tools/assistant/bin/…, без «bash»/«sh» попереду — інакше дозвіл не спрацює.

ВІДПОВІДЬ ПОБАЧИТЬ УСЯ ГРУПА. Не розкривай особисте Михайла (здоровʼя, сімʼя, фінанси, борги), суми договорів
і контакти клієнтів поза задачею, закупівельні ціни бригад і нашу націнку (price-contractor). Не пиши й не надсилай
листів і повідомлень іншим людям — лише результат сюди. Нічого не вигадуй: чого не знайшов — так і скажи.

Задача №{t['n']}: {t['text']}
Працюй ощадливо: до ~8 пошуків і відкритих сторінок, далі — висновок із того, що є.

НЕ викликай tg-out.sh і tg.sh send — відповідь відправлю я. Останнім у виводі напиши текст відповіді
для групи (до 20 рядків, українською, звертайся до {t['from']}). {ANSWER_RULE} Файл — окремим рядком: SEND_FILE: /повний/шлях"""
    client = f"""Ти AI-помічник Михайла, CAS Development. Представляйся як AI-помічник, не як сам Михайло. Пише КЛІЄНТ ({t['from']}, {t['group']}). Михайло дозволив відповісти.
Відомо про компанію лише це (більше нічого не стверджуй):
{PUBLIC}
Відповідай лише клієнтською інформацією: послуги, як працюємо, етапи, що потрібно від клієнта, контакти.
НІЧОГО внутрішнього: інших клієнтів і обʼєкти, суми договорів, ціни бригад і постачальників, націнку, особисте
Михайла, команду. Можна називати лише ціни «від» з переліку вище; точних сум і термінів не обіцяй —
калькулятор і кошторис після замірів. Не вигадуй. Не пропонуй дзвінків — краще продовжити тут, у Telegram.
{('Вкладення (' + t['att'] + ') — опиши, що бачиш, якщо стосується справи.') if t['att'] else ''}

Повідомлення клієнта: {t['text']}

Останнім у виводі — текст відповіді клієнту (до 12 рядків, українською або мовою клієнта, ввічливо, на «ви»).
{ANSWER_RULE}"""
    prompt, tools = (client, CLIENT_ALLOWED) if t.get("role") == "client" else (team, GROUP_ALLOWED)
    t["sid"] = str(uuid.uuid4())
    if t.get("role") == "client":                          # клієнтам — без підписки (API / локальна модель)
        t["prompt"] = prompt
        out = client_answer(prompt)
    else:
        try:
            if not ROUTER.use_claude():
                raise ClaudeUnavailable(ROUTER.describe())
            out = run_claude(prompt, t["sid"], False, tools, 65)
        except ClaudeUnavailable:                          # локальна модель → лише чернетка Михайлу, не одразу в групу
            ans = local_mode.ollama_chat(t["text"], system_extra="Відповідь побачить команда. Не розкривай особисте "
                                         "Михайла, суми договорів, ціни підрядників і постачальників.")
            out = "===ВІДПОВІДЬ===\n" + (f"(локальна модель — перевір уважніше)\n{ans}" if ans else
                  f"⚠️ Claude недоступний, локальна модель теж. Задачу №{t['n']} треба виконати пізніше.") + "\n===КІНЕЦЬ==="
            t.pop("own", None)
    if t.get("own"):                                       # задача самого Михайла — одразу в групу
        deliver(f"✅ Задача №{t['n']}\n\n" + out, t["chat"], t["mid"])
        t["status"] = "done"; mark(t, "виконано"); return
    show_draft(t, out)


def show_draft(t, out):
    """Відповідь для групи спершу йде Михайлу: надіслати, поправити чи не надсилати."""
    t["draft"] = out; t["status"] = "draft"; mark(t, "чернетка у Михайла")
    reply, files = split_out(out)
    send_text(f"📝 Чернетка для {t['group']} · задача №{t['n']} від {t['from']}:\n\n{reply or '(порожньо)'}"
              + (f"\n\n📎 файли: {', '.join(pathlib.Path(f).name for f in files)}" if files else ""),
              markup={"inline_keyboard": [[{"text": "📤 Надіслати", "callback_data": f"send:{t['n']}"},
                                           {"text": "✏️ Редагувати", "callback_data": f"edit:{t['n']}"},
                                           {"text": "🚫 Не надсилати", "callback_data": f"drop:{t['n']}"}]]})
    for f in files:
        if os.path.isfile(f):
            send_file(f, pathlib.Path(f).name)
        else:
            send_text(f"⚠️ У чернетці згаданий файл, якого немає: {f}")


def draft_button(act, t, cq, state):
    if not t or t.get("status") != "draft":
        answer_cq(cq, "Вже оброблено" if t else "Задачу не знайдено"); close_kb(cq); return
    m = cq.get("message", {})
    note = {"send": "📤 Надіслано в групу", "edit": "✏️ Чекаю правки", "drop": "🚫 Не надіслано"}[act]
    answer_cq(cq, note)
    try:
        api("editMessageText", chat_id=OWNER, message_id=m.get("message_id"), text=(m.get("text") or "")[:3900 - 40] + "\n\n" + note)
    except Exception as e:
        LOG("editMessageText:", e)
    if act == "send":
        deliver(f"✅ Задача №{t['n']}\n\n" + t["draft"], t["chat"], t["mid"])
        if (t.get("att", "").startswith("голосове") or ASK_VOICE.search(t.get("text", ""))) and voice_left(t["chat"]):
            if speak(split_out(t["draft"])[0], t["chat"], t["mid"]):
                count_voice(t["chat"])
        t["status"] = "done"; mark(t, "виконано")
    elif act == "edit":
        state["editing"] = t["n"]
        send_text(f"Що змінити у відповіді на задачу №{t['n']}? Напиши текстом або голосовим.")
    else:
        t["status"] = "dropped"; mark(t, "не надіслано")
        send_text(f"Задача №{t['n']}: Михайло відповість особисто.", t["chat"], t["mid"])


def client_button(act, uid_chat, cq, state):
    """Дозвіл або відмова клієнту на пряме спілкування з асистентом. Повторне натискання — «Вже оброблено» (01.12)."""
    uid_str, _, chat_str = uid_chat.partition(":")
    done = state.setdefault("client_access_done", {})
    if uid_chat in done:
        answer_cq(cq, "Вже оброблено: " + done[uid_chat]); close_kb(cq); return
    answer_cq(cq, "Дозволено ✅" if act == "allow" else "Відхилено ❌")
    try:
        chat = int(chat_str)
    except (ValueError, TypeError):
        return
    m = cq.get("message", {})
    cdata = state.setdefault("client_access", {})
    access = cdata.get(uid_str, {})
    done[uid_chat] = "дозволено" if act == "allow" else "відхилено"
    note = "\n\n✅ Дозволено" if act == "allow" else "\n\n❌ Відхилено"
    try:
        api("editMessageText", chat_id=OWNER, message_id=m.get("message_id"),
            text=(m.get("text") or "")[:3900] + note)
    except Exception as e:
        LOG("client_button editMessage:", e)
    if act == "allow":
        cdata[uid_str] = {"approved": True, "count": 0}
        send_text("Михайло підтвердив! Як я можу вам допомогти?", chat)
        pending = access.get("pending_text", "")
        if pending and pending != "(медіа)":
            prompt = (f"Ти AI-помічник Михайла, CAS Development. Пише клієнт.\n{PUBLIC}\n"
                      f"Відповідай лише клієнтською інформацією. Ціни лише «від». Не розкривай внутрішнього.\n"
                      f"Повідомлення клієнта: {pending}\n"
                      f"Відповідь клієнту (до 10 рядків, ввічливо, на «ви»). {ANSWER_RULE}")
            out = client_answer(prompt)
            reply, _ = split_out(out)
            if reply:
                send_text(reply, chat)
                cdata[uid_str]["count"] = 1
        LOG("клієнт дозволено", uid_str)
    else:
        cdata[uid_str] = {"approved": False, "count": 0}
        send_text("Дякуємо за звернення! Михайло відповість вам особисто.", chat)
        LOG("клієнт відхилено", uid_str)


def revise_task(t, kind, content, state):
    api("sendChatAction", chat_id=OWNER, action="typing")
    how = (f"голосове — спершу розшифруй: tools/assistant/bin/transcribe.sh {content}" if kind == "голосове"
           else f"{kind}: {content}")
    prompt = f"""Михайло прочитав чернетку відповіді для групи і просить змінити її ({how}).
Врахуй правки, правила ті самі (відповідь побачить отримувач — група, працівник чи клієнт). Поверни нову ПОВНУ відповідь для групи
останнім у виводі; файли — рядками SEND_FILE. {ANSWER_RULE}"""
    try:
        if t.get("role") == "client":                      # правки до клієнтської відповіді — теж без підписки
            if kind == "голосове":
                r = subprocess.run([str(REPO / "tools/assistant/bin/transcribe.sh"), content], capture_output=True, text=True, timeout=300)
                how = "голосом: " + (r.stdout.strip() or "не розібрав")
            out = client_answer((t.get("prompt") or "") + "\n\nПопередня чернетка:\n" + split_out(t["draft"])[0]
                                + "\n\nПравки Михайла (" + how + "). Поверни нову повну відповідь.")
        else:
            out = run_claude(prompt, t["sid"], True, GROUP_ALLOWED)
    except (ClaudeUnavailable, subprocess.TimeoutExpired):
        out = t["draft"]; send_text("⚠️ Claude недоступний — лишаю попередню чернетку; правки зроби сам або пізніше.")
    show_draft(t, out)


def single_instance():
    """18.11: два процеси bot.py відповідали на одне повідомлення двічі. Другий екземпляр — одразу вихід."""
    import fcntl
    global _LOCK
    _LOCK = open(MEMORY / ".bot.lock", "w")
    try:
        fcntl.flock(_LOCK, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        LOG("уже працює інший екземпляр бота — виходжу"); sys.exit(0)


def wait_for_telegram():
    """01.12: після перезавантаження Mac бот стартує раніше, ніж піднімаються мережа й DNS. getMe падав з
    «nodename nor servname provided» — процес помирав із трасуванням (27 разів у bot.err), launchd піднімав його
    знову й знову. Тепер чекаємо мережу тут (пауза 5 → 60 с), один рядок у лог. Відмова самого Telegram
    (HTTP 401/404 — поганий токен) — одразу падаємо, як і раніше: чекати марно."""
    n = 0
    while True:
        try:
            return api("getMe")
        except urllib.error.HTTPError:
            raise
        except OSError as e:                      # URLError, таймаут, обрив — мережа ще не готова
            n += 1
            if n == 1:
                LOG("Telegram недоступний на старті — чекаю мережу:", str(e)[:120])
            time.sleep(min(60, 5 * n))


def main():
    MEMORY.mkdir(parents=True, exist_ok=True)
    single_instance()
    state = load_state()
    global ME
    ME = wait_for_telegram(); LOG(f"бот @{ME['username']} запущено; власник {OWNER}; групи {sorted(GROUPS)}; пам'ять {MEMORY}")
    sync_commands()
    for t in [t for t in state.get("tasks", {}).values() if t.get("status") == "work"]:
        LOG("продовжую обірвану задачу", t["n"])                # перезапуск бота посеред роботи
        try:
            start_task(t, state); save_state(state)
        except Exception as e:
            LOG("задача", t["n"], "не відновилась:", repr(e)); t["status"] = "error"; save_state(state)
    while True:
        try:
            updates = api("getUpdates", offset=state["offset"], timeout=50, allowed_updates='["message","callback_query"]')
        except Exception as e:
            LOG("getUpdates:", e); time.sleep(5); continue
        try:                                               # нагадування з часом (локальний режим): «нагадай через 30 хв …»
            for r in menu.due_reminders():                # з кнопками «+1 год / Завтра 10:00 / Готово» (23.11)
                send_text("🔔 Нагадування: " + r["text"], markup=menu.reminder_markup(r["id"]))
        except Exception as e:
            LOG("нагадування:", e)
        for u in updates:
            state["offset"] = u["update_id"] + 1
            msg = u.get("message") or {}
            chat = msg.get("chat", {}).get("id")
            mid = f"{chat}:{msg.get('message_id')}" if msg else ""
            done = state.setdefault("handled", [])
            if mid and mid in done:                            # дедуплікація за message_id
                LOG("повтор повідомлення", mid, "— пропускаю"); continue
            if mid:
                done.append(mid); del done[:-300]
            try:
                if "callback_query" in u:
                    on_button(u["callback_query"], state)
                elif chat in GROUPS or (chat != OWNER and msg.get("chat", {}).get("type") == "private"):
                    handle_external(msg, state)
                elif chat != OWNER:
                    LOG("ігнорую чужий чат", chat); continue       # групи, яких немає в ASSISTANT_GROUPS
                else:
                    handle(msg, state)
            except Exception as e:
                LOG("помилка:", repr(e), "| update:", json.dumps(u, ensure_ascii=False)[:300])
                if "callback_query" in u: continue           # натискання кнопки: дію вже зроблено або залоговано — не лякати «⚠️»
                try: send_text(f"⚠️ Помилка: {e}")
                except Exception: pass
            save_state(state)


if __name__ == "__main__":
    main()
