"""/кошторис (/estimate) — попередній кошторис ремонту для Михайла, без Claude (30.11.2026).

Михайло пише «/кошторис <опис>», надсилає фото чи PDF плану з підписом «/кошторис …» або голосове з таким підписом;
«/кошторис» без опису — бот чекає наступне повідомлення 10 хв (текст, голосове, фото, PDF).
Бот запускає ~/jarvis/projects/estimates/estimate.py у фоні (таймаут 15 хв) і відповідає ЛИШЕ Михайлу:
зведення, посилання на таблицю (приватна тека Drive), PDF файлом. Клієнтам і групам команда недоступна (bot.py).
Голос → Whisper :8089 (whisper.cpp), запасний шлях — bin/transcribe.sh.
"""
import json, os, pathlib, re, subprocess, sys, tempfile, threading, time, urllib.request, uuid

SCRIPT = pathlib.Path(os.path.expanduser(os.environ.get("ASSISTANT_ESTIMATE_SCRIPT", "~/jarvis/projects/estimates/estimate.py")))
PY = os.environ.get("ASSISTANT_ESTIMATE_PY") or sys.executable
TIMEOUT = int(os.environ.get("ASSISTANT_ESTIMATE_TIMEOUT", "900"))
WHISPER = os.environ.get("ASSISTANT_WHISPER_URL", "http://127.0.0.1:8089")
WAIT_SEC = 600
PLAN_EXT = (".pdf", ".png", ".jpg", ".jpeg", ".webp")
CMD = re.compile(r"^\s*/(?:кошторис|estimate)(?:@\w+)?(?:\s+(.*))?$", re.I | re.S)
_busy = threading.Lock()

USAGE = ("🧮 Кошторис: напиши опис наступним повідомленням (10 хв) — текстом, голосовим, або надішли фото/PDF плану.\n"
         "Приклад: /кошторис квартира 65 м², 2 кімнати, під ключ, комфорт, новобудова\n"
         "Рівні: базовий / комфорт (= середній) / преміум. Результат — лише тобі: таблиця в приватній теці Drive і PDF.")


def match(text):
    """Текст після /кошторис (може бути '') або None, якщо це не команда."""
    m = CMD.match(text or "")
    return None if m is None else (m.group(1) or "").strip()


def transcribe(path, fallback=None):
    """Голосове → текст: whisper.cpp :8089 (/inference), інакше fallback (bin/transcribe.sh)."""
    try:
        b = "----est" + uuid.uuid4().hex
        p = pathlib.Path(path)
        body = (f"--{b}\r\nContent-Disposition: form-data; name=\"response_format\"\r\n\r\njson\r\n"
                f"--{b}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{p.name}\"\r\n"
                "Content-Type: application/octet-stream\r\n\r\n").encode() + p.read_bytes() + f"\r\n--{b}--\r\n".encode()
        req = urllib.request.Request(WHISPER + "/inference", data=body, headers={"Content-Type": f"multipart/form-data; boundary={b}"})
        with urllib.request.urlopen(req, timeout=300) as r:
            txt = (json.load(r).get("text") or "").strip()
        if txt:
            return txt
    except Exception:
        pass
    if fallback and pathlib.Path(fallback).exists():
        r = subprocess.run([str(fallback), str(path)], capture_output=True, text=True, timeout=600)
        return r.stdout.strip()
    return ""


def command(text, plan=None, out_json=None):
    cmd = [PY, str(SCRIPT), "--sheet", "--json", str(out_json)]
    if plan:
        cmd += ["--plan", str(plan)]
    if text:
        cmd += ["--", text]          # опис — один аргумент після «--»: жодних ключів з тексту
    return cmd


def fmt_money(x):
    return f"{round(x):,}".replace(",", " ")


def reply_text(res):
    s, t = res["spec"], res["totals"]
    lv = {"base": "Базовий", "comfort": "Комфорт", "premium": "Преміум"}.get(s["level"], s["level"])
    scope = {"turnkey": "під ключ", "rough": "чорновий", "cosmetic": "косметичний"}.get(s["scope"], s["scope"])
    obj = s.get("object") or "Квартира"
    area = f"{s['area']:g}"
    if area not in obj:
        obj += f" · {area} м²"
    lines = [f"🧮 Кошторис (попередній, лише тобі)",
             f"{obj} · {scope} · рівень «{lv}» · {'вторинка' if s.get('condition') == 'old' else 'новобудова'}",
             f"Разом {fmt_money(t['total'])} грн ≈ ${fmt_money(t['total_usd'])} · ${t['usd_per_m2']}/м²"]
    if t.get("floor"):
        lines.append(f"За прайсом ${t.get('price_usd_per_m2')}/м²; рядок вирівнювання до рівня +{fmt_money(t['floor'])} грн "
                     "(тимчасово, до оновлення прайсу)")
    if t.get("unpriced"):
        lines.append(f"Позицій «за кошторисом»: {t['unpriced']}")
    lines.append(f"Уточнити: {len(s.get('flags') or [])} (список — у таблиці)")
    if res.get("sheet_url"):
        lines.append("Таблиця: " + res["sheet_url"])
    lines.append("Клієнту нічого не надсилалось.")
    return "\n".join(lines)


def run(text, plan=None, timeout=TIMEOUT):
    """Синхронно: (текст відповіді, шлях PDF | None). Помилки — текстом, без винятків."""
    if not SCRIPT.exists():
        return f"⚠️ Не знайдено {SCRIPT}", None
    tmp = pathlib.Path(tempfile.mkdtemp(prefix="est-bot-"))
    out_json = tmp / "estimate.json"
    try:
        r = subprocess.run(command(text, plan, out_json), capture_output=True, text=True, timeout=timeout, cwd=str(SCRIPT.parent))
    except subprocess.TimeoutExpired:
        return f"⚠️ Кошторис не встиг за {timeout // 60} хв — спробуй коротший опис або план меншого розміру.", None
    if r.returncode != 0 or not out_json.exists():
        err = (r.stderr or r.stdout or "").strip().splitlines()
        return "⚠️ Кошторис не вийшов: " + (err[-1] if err else f"код {r.returncode}")[:400], None
    try:
        res = json.loads(out_json.read_text(encoding="utf-8"))
    except ValueError as e:
        return f"⚠️ Не прочитав результат: {e}", None
    pdf = res.get("pdf")
    return reply_text(res), (pdf if pdf and os.path.isfile(pdf) else None)


def start(text, plan, send_text, send_file, background, log=print):
    """Фоново порахувати й надіслати Михайлу. Один кошторис за раз (Ollama на 16 ГБ)."""
    if not _busy.acquire(blocking=False):
        send_text("⏳ Уже рахую попередній кошторис — надішли цей, коли прийде результат.")
        return False
    send_text("🧮 Рахую кошторис" + (" за планом (розпізнавання 1–3 хв)" if plan else "") + " — таблиця й PDF прийдуть сюди.")

    def job():
        t0 = time.time()
        try:
            msg, pdf = run(text, plan)
        except Exception as e:
            msg, pdf = f"⚠️ Кошторис упав: {e!r}"[:400], None
        finally:
            _busy.release()
        log("кошторис:", f"{time.time() - t0:.0f} с", msg.splitlines()[0][:80] if msg else "")
        send_text(msg)
        if pdf:
            send_file(pdf, "Кошторис PDF — попередній, лише для тебе")
    background(job)
    return True
