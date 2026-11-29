#!/usr/bin/env python3
"""Кнопки й дії без моделі для бота помічника (Михайло 29.11.2026: «відмовлятись або відкидати запит або показувати менше …
щоб бот асистент теж став розумніший з більшою кількістю кнопок»).

  Брифінг (ранок 07:30, вечір 21:00): «📋 Задачі», «📥 Вхідні», «🎯 Ліди», «💬 Чат сайту», «🔕 Тихо до ранку» — callback b:…
  Лід пошуку клієнтів (~/jarvis/scripts/tg-watch.py): «✅ Взяти», «❌ Відхилити», «🔽 Менше таких», «➕ Показати ще» — lead:…
      рішення пише ~/jarvis/scripts/leadfilter.py (feedback / list / get); «Менше таких» → ~/.jarvis-state/lead-feedback.jsonl
  Питання помічника: «✅ Так», «❌ Ні», «⏰ Пізніше», «🔎 Детальніше» — q:<y|n|l|d>:<ключ>
  Reply на повідомлення помічника: обʼєкт (лід / задача / нагадування / питання) знаходимо за message_id у реєстрі
      <ASSISTANT_STATE_DIR>/msg-refs.json (або за кнопками самого повідомлення), а «бери», «відхили», «менше таких», «ще»,
      «готово», «нагадай завтра», «пізніше» застосовуємо до нього одразу, без перепитування й без моделі.

Нічого не надсилає клієнтам і третім особам — лише відповіді Михайлу (їх надсилає bot.py). Особистих даних у коді немає:
шляхи — змінні середовища (ASSISTANT_LEADFILTER, ASSISTANT_QUIET_FILE, CAS_CHAT_USAGE, CAS_CHAT_LOG, ASSISTANT_CHAT_ADMIN_URL).

CLI:  actions.py brief-markup           — JSON кнопок брифінгу (run-playbook.sh, local_briefing.py)
      actions.py quick-markup <ключ>    — JSON кнопок «Так / Ні / Пізніше / Детальніше»
"""
import datetime, json, os, pathlib, re, subprocess, sys, uuid

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import local_mode as L  # noqa: E402

# ---------- розмітка ----------
BRIEF = [[("📋 Задачі", "b:tasks"), ("📥 Вхідні", "b:inbox")],
         [("🎯 Ліди", "b:leads"), ("💬 Чат сайту", "b:chat")],
         [("🔕 Тихо до ранку", "b:quiet")]]
LOUD = ("🔔 Знову сповіщати", "b:loud")


def _kb(rows):
    return {"inline_keyboard": [[{"text": t, "callback_data": d} for t, d in row] for row in rows]}


def brief_markup(quiet=False):
    rows = [list(r) for r in BRIEF]
    if quiet:
        rows[-1] = [LOUD]
    return _kb(rows)


def quick_markup(key):
    return _kb([[("✅ Так", f"q:y:{key}"), ("❌ Ні", f"q:n:{key}")],
                [("⏰ Пізніше", f"q:l:{key}"), ("🔎 Детальніше", f"q:d:{key}")]])


def lead_markup(lid):
    """Та сама розмітка, що й у tg-watch.py (lead_markup) — для лідів, які показує сам бот."""
    return _kb([[("✅ Взяти", f"lead:take:{lid}"), ("❌ Відхилити", f"lead:rej:{lid}")],
                [("🔽 Менше таких", f"lead:less:{lid}"), ("➕ Показати ще", f"lead:more:{lid}")]])


def is_question(text):
    """Відповідь помічника закінчується питанням → кнопки швидкої відповіді."""
    lines = [l.strip() for l in (text or "").strip().splitlines() if l.strip()]
    if not lines:
        return False
    last = re.sub(r"[\s\U0001F300-\U0001FAFF☀-➿]+$", "", lines[-1])
    return last.endswith("?") and len(last) <= 300


# ---------- реєстр message_id → обʼєкт ----------
REFS_MAX = 500


def _refs_path():
    return L.state_dir() / "msg-refs.json"


def _refs():
    d = L._read_json(_refs_path(), {})
    return d if isinstance(d, dict) else {}


def _save_refs(d):
    keys = list(d)
    if len(keys) > REFS_MAX:
        for k in keys[:-REFS_MAX]:
            d.pop(k, None)
    L._write_json(_refs_path(), d)


def record(mid, ref):
    """Запамʼятати, про що повідомлення mid (ref — dict з полем type)."""
    if not mid or not ref:
        return
    d = _refs()
    d.pop(str(mid), None)
    d[str(mid)] = {**ref, "t": L.now().isoformat(timespec="minutes")}
    _save_refs(d)


def lookup(mid):
    return _refs().get(str(mid)) if mid else None


def new_question(text, pending_id=None):
    """Питання з кнопками: ключ (8 hex) → текст і id рядка в .pending-questions.jsonl."""
    key = uuid.uuid4().hex[:8]
    d = _refs()
    d["q:" + key] = {"type": "question", "key": key, "id": pending_id or f"bot-{key}", "q": (text or "")[:600],
                     "t": L.now().isoformat(timespec="minutes")}
    _save_refs(d)
    return key


def question(key):
    return _refs().get("q:" + str(key))


def close_question(key, answer):
    """False — уже відповіли (повторне натискання)."""
    d = _refs()
    q = d.get("q:" + str(key))
    if not q or q.get("answer"):
        return False
    q["answer"] = answer
    _save_refs(d)
    return True


def derive(markup):
    """Обʼєкт за кнопками повідомлення (працює й для повідомлень tg-watch / tg-out, яких немає в реєстрі)."""
    datas = [b.get("callback_data", "") for row in (markup or {}).get("inline_keyboard", []) for b in row]
    leads, tasks = [], []
    for c in datas:
        p = c.split(":")
        if p[0] == "lead" and len(p) >= 3 and p[1] in ("take", "rej", "less", "more", "crm", "no") and p[2] not in leads:
            leads.append(p[2])
        elif p[0] == "m" and len(p) >= 3 and p[1] == "d":
            tasks.append(p[2])
        elif p[0] == "m" and len(p) >= 3 and p[1] in ("rh", "rt", "rd"):
            return {"type": "reminder", "id": p[2]}
        elif p[0] == "q" and len(p) >= 3:
            q = question(p[2])
            return q or {"type": "question", "key": p[2], "q": ""}
        elif p[0] in ("ok", "no", "send", "edit", "drop") and len(p) == 2:
            return {"type": "team", "n": p[1]}
        elif p[0] in ("allow", "deny"):
            return {"type": "client"}
    if len(leads) == 1:
        return {"type": "lead", "id": leads[0]}
    if leads:
        return {"type": "leads", "ids": leads}
    if tasks:
        return {"type": "tasks", "ids": tasks}
    if any(c.startswith("b:") for c in datas):
        return {"type": "brief"}
    return None


def resolve(reply_to, pending=None):
    """Обʼєкт повідомлення, на яке відповів Михайло: реєстр → кнопки → текст відкритого питання."""
    if not reply_to:
        return None
    ref = lookup(reply_to.get("message_id")) or derive(reply_to.get("reply_markup"))
    if ref:
        return ref
    text = (reply_to.get("text") or reply_to.get("caption") or "").strip()
    for p in reversed(pending or []):
        q = (p.get("q") or "").strip()
        if q and text and (text[:80] == q[:80] or q.startswith(text[:60])):
            return {"type": "question", "id": p.get("id"), "q": q[:600]}
    return None


# ---------- що сказав Михайло у відповідь ----------
_W = r"(?=$|[\s,.!:;—-])"
ACTIONS = [
    ("take", re.compile(r"^(бери|беру|беремо|берем|берём|візьми|взяти|взяв|взяла|в роботу|у роботу|в crm|в срм|возьми|берите|✅)" + _W)),
    ("reject", re.compile(r"^(відхили|відхилити|відхиляю|відхилено|відкинь|відкинути|відмова|відмовляюсь|не цікаво|нецікаво|не треба|"
                          r"не потрібно|не підходить|отклони|отклонить|отказ|не интересно|неинтересно|не надо|❌|✖)" + _W)),
    ("less", re.compile(r"^(менше таких|меньше таких|таких менше|таких меньше|менше|меньше|🔽)" + _W)),
    ("more", re.compile(r"^(ще таких|покажи ще|показати ще|більше таких|ще|ещё|еще|покажи еще|больше таких|➕)" + _W)),
    ("done", re.compile(r"^(готово|виконано|зроблено|зробив|зробила|сделано|выполнено|done)" + _W)),
    ("later", re.compile(r"^(пізніше|потім|позже|потом|⏰)" + _W)),
    ("remind", re.compile(r"^(нагадай|нагадати|напомни|напомнить)" + _W)),
]


def parse_action(text):
    """(дія, решта, номери) або None. Лише короткі репліки — довгі інструкції йдуть у модель."""
    s = re.sub(r"\s+", " ", (text or "").strip().lower())
    if not s or len(s) > 80:
        return None
    nums = []
    m = re.match(r"^((?:\d{1,2}\s*[,і та и]*\s*)+)\s+(.+)$", s)      # «2 бери», «1, 3 відхили»
    if m:
        nums = [int(x) for x in re.findall(r"\d{1,2}", m.group(1))]
        s = m.group(2)
    for op, rx in ACTIONS:
        mm = rx.match(s)
        if mm:
            rest = s[mm.end():].strip(" ,.!:;—-")
            if op not in ("remind",):
                tail = re.match(r"^((?:№?\s*\d{1,2}\s*[,і та и]*\s*)+)$", rest)   # «бери 2», «відхили 1,3»
                if tail:
                    nums += [int(x) for x in re.findall(r"\d{1,2}", tail.group(1))]
                    rest = ""
            if op in ("take", "reject", "less", "done", "later") and rest and not re.match(r"^(його|її|цей|цю|це|все|всі|їх|таких|будь ласка|пж)$", rest):
                return None                                    # «бери на себе …» — це вже інструкція, не кнопка
            if op == "more" and rest and not re.match(r"^(таких|схожих|будь ласка|пж)$", rest):
                return None
            return op, rest, nums
    return None


# ---------- ліди: ~/jarvis/scripts/leadfilter.py ----------
SVC = {"reno": "Ремонт", "office": "Офіс", "commercial": "Комерція", "design": "Дизайн", "house": "Будинок", "bath": "Баня/сауна"}
REG = {"kyiv": "Київ+обл.", "ukraine": "Україна", "abroad": "за кордоном", "unknown": "регіон ?"}


def _leadfilter():
    return os.path.expanduser(os.environ.get("ASSISTANT_LEADFILTER", "~/jarvis/scripts/leadfilter.py"))


def _lead_py():
    p = os.environ.get("ASSISTANT_LEAD_PY") or "/opt/homebrew/bin/python3"
    return p if os.path.exists(p) else sys.executable


def lead_cli(*args, timeout=60):
    """(код, stdout) виклику leadfilter.py."""
    try:
        r = subprocess.run([_lead_py(), _leadfilter(), *args], capture_output=True, text=True, timeout=timeout)
        return r.returncode, (r.stdout or r.stderr or "").strip()
    except (OSError, subprocess.TimeoutExpired) as e:
        return 99, f"leadfilter недоступний: {e}"


def _json(out, default):
    try:
        return json.loads(out.splitlines()[-1]) if out else default
    except (ValueError, IndexError):
        return default


def lead_feedback(verdict, lid):
    """take | rej | less | more (нові кнопки) або crm | no (старі) → {"ok", "msg", "lead"}."""
    code, out = lead_cli("feedback", lid, verdict, "--json")
    j = _json(out, None)
    if isinstance(j, dict):
        return j
    return {"ok": code == 0, "msg": (out or "Готово")[:190], "lead": {}}


def lead_get(lid):
    return _json(lead_cli("get", lid)[1], {}) or {}


def lead_label(lead):
    if not lead:
        return "Лід"
    return (f"Лід: {SVC.get(lead.get('service'), 'запит')} · {lead.get('chat') or '?'} — "
            f"«{(lead.get('text') or '').strip()[:90]}»")


def lead_links(lead, n=None):
    p = f"{n} · " if n else ""
    row = []
    if lead.get("link"):
        row.append({"text": f"{p}повідомлення", "url": lead["link"]})
    if lead.get("user"):
        row.append({"text": f"{p}написати", "url": f"https://t.me/{lead['user']}"})
    return row


def take_lead(lead, t=None):
    """«✅ Взяти»: задача на сьогодні «Звʼязатися з лідом» (лід уже в черзі CRM — це робить leadfilter)."""
    t = t or L.now()
    what = f"📞 Звʼязатися з лідом: {SVC.get(lead.get('service'), 'запит')} · {lead.get('chat') or '?'} — " \
           f"{(lead.get('text') or '').strip()[:80]}" + (f" ({lead['link']})" if lead.get("link") else "")
    try:
        ok = L.add_to_day(t.date(), f"- [ ] {what}")
    except OSError:
        ok = False
    return ok


def leads_view(offset=0, like=None, n=8):
    """«🎯 Ліди» з брифінгу / «➕ Показати ще»: відкриті ліди (без рішення) з кнопками на кожен."""
    args = ["list", "--n", str(n), "--offset", str(offset)] + (["--like", like, "--mark-shown"] if like else [])
    code, out = lead_cli(*args)
    j = _json(out, None)
    if not isinstance(j, dict):
        return L.Reply(f"⚠️ Ліди зараз недоступні: {out[:200]}")
    items, total = j.get("items") or [], j.get("total", 0)
    if not items:
        return L.Reply("🎯 Схожих відкритих лідів немає." if like else
                       ("🎯 Більше відкритих лідів немає." if offset else "🎯 Відкритих лідів за 3 дні немає — усі розібрані."))
    head = "🎯 Схожі відкриті ліди:" if like else f"🎯 Відкриті ліди ({total}), за балом:"
    lines, rows = [head], []
    for i, r in enumerate(items, offset + 1):
        lines.append(f"{i}. {r.get('score')}/10 · {SVC.get(r.get('service'), '?')} · {REG.get(r.get('region'), '?')}"
                     + (f" · {r['estimate']}" if r.get("estimate") else "")
                     + f"\n   {(r.get('text') or '').strip()[:140]} — {r.get('chat') or '?'}")
        rows.append(lead_links(r, i)[:1] + [{"text": f"{i} ✅", "callback_data": f"lead:take:{r['id']}"},
                                             {"text": f"{i} ✖", "callback_data": f"lead:rej:{r['id']}"},
                                             {"text": f"{i} 🔽", "callback_data": f"lead:less:{r['id']}"}])
    if not like and total > offset + len(items):
        rows.append([{"text": f"➕ Показати ще ({total - offset - len(items)})", "callback_data": f"lead:page:{offset + len(items)}"}])
    lines.append("Відповідай на це повідомлення: «2 бери», «відхили 1», «менше таких 3».")
    return L.Reply("\n".join(lines), markup={"inline_keyboard": rows})


# ---------- чат сайту ----------
def chat_view(t=None):
    """«💬 Чат сайту»: чи працює воркер, скільки розмов і передач людині сьогодні, останні події (локальні файли воркера)."""
    t = t or L.now()
    usage = L._read_json(os.path.expanduser(os.environ.get("CAS_CHAT_USAGE", "~/.cas-chat/usage.json")), {})
    logp = pathlib.Path(os.path.expanduser(os.environ.get("CAS_CHAT_LOG", "~/Library/Logs/cas-chat/worker.log")))
    day = t.strftime("%Y-%m-%d")
    try:
        lines = logp.read_text(encoding="utf-8", errors="replace").splitlines()[-4000:]
    except OSError:
        lines = []
    today = [l for l in lines if l.startswith(day)]
    answers = [l for l in today if " відповідь " in l]
    convs = {l.split()[2] for l in answers if len(l.split()) > 2}
    handoffs = [l for l in answers if re.search(r"handoff=(?!-)\S+", l)]
    errors = [l for l in today if "помилка" in l]
    alive = None
    try:
        r = subprocess.run(["launchctl", "list", os.environ.get("CAS_CHAT_SERVICE", "com.cas.chatworker")],
                           capture_output=True, text=True, timeout=5)
        alive = r.returncode == 0 and '"PID"' in r.stdout
    except (OSError, subprocess.TimeoutExpired):
        pass
    out = ["💬 Чат сайту — сьогодні",
           "Воркер: " + ({True: "✅ працює", False: "⚠️ не запущений"}.get(alive, "? (не перевірив)"))
           + (f", останній запис {lines[-1][11:16]}" if lines else ""),
           f"Розмов: {len(convs)}, відповідей бота: {len(answers)}, передано людині: {len(handoffs)}"]
    if usage.get("day") == day:
        loc = usage.get("local") or {}
        out.append(f"Локальна модель: {loc.get('calls', 0)} викликів; голосових: {usage.get('voice', 0)}; через ліміт людині: {usage.get('limited', 0)}")
    for l in handoffs[-3:]:
        m = re.search(r"handoff=(\S+)", l)
        out.append(f"  🙋 {l[11:16]} розмова {l.split()[2]} — {m.group(1) if m else '?'}")
    if errors:
        out.append(f"⚠️ Помилок у журналі сьогодні: {len(errors)} (остання {errors[-1][11:16]}: {errors[-1][20:80]})")
    url = os.environ.get("ASSISTANT_CHAT_ADMIN_URL", "https://cas-develop.com/admin")
    return L.Reply("\n".join(out), markup={"inline_keyboard": [[{"text": "Відкрити адмінку", "url": url}]]})


# ---------- «🔕 Тихо до ранку» ----------
def _quiet_path():
    return pathlib.Path(os.path.expanduser(os.environ.get("ASSISTANT_QUIET_FILE", "~/.jarvis-state/quiet-until.json")))


def quiet_until(t=None):
    t = t or L.now()
    try:
        u = datetime.datetime.fromisoformat(L._read_json(_quiet_path(), {}).get("until", ""))
    except (ValueError, TypeError):
        return None
    return u if u > t else None


def quiet_on(t=None):
    """До 08:00 найближчого ранку: зведення Telegram, ліди й дайджести (tg-watch.py) чекають; нагадування, які ти сам
    поставив, і відповіді бота — як завжди."""
    t = t or L.now()
    day = t.date() if t.time() < datetime.time(8, 0) else t.date() + datetime.timedelta(days=1)
    until = datetime.datetime.combine(day, datetime.time(8, 0))
    p = _quiet_path()
    p.parent.mkdir(parents=True, exist_ok=True)
    L._write_json(p, {"until": until.isoformat(timespec="minutes"), "set": t.isoformat(timespec="minutes")})
    return until


def quiet_off():
    try:
        _quiet_path().unlink()
    except FileNotFoundError:
        pass


# ---------- дії з обʼєктами ----------
def remind_obj(label, phrase="", t=None):
    """Нагадування про обʼєкт: «завтра», «через 2 год», «у пт о 12» (без часу — о 10:00; без дати — завтра о 10:00)."""
    t = t or L.now()
    date, hm, at, _ = L.parse_when(phrase or "", t)
    if not date:
        date = L._night_tomorrow(t)
    if not hm:
        hm = (10, 0)
    at = at or datetime.datetime.combine(date, datetime.time(*hm))
    if at <= t:
        at = t + datetime.timedelta(hours=1)
        date, hm = at.date(), (at.hour, at.minute)
    label = (label or "").strip()[:160]
    try:
        L.add_to_day(date, f"- [ ] 🔔 {label} (нагадати {date:%d.%m} о {hm[0]:02d}:{hm[1]:02d})")
    except OSError:
        pass
    L.schedule_reminder(at, label)
    return L.Reply(f"🔔 Нагадаю {L.DAY_ABBR[date.weekday()]} {date:%d.%m} о {hm[0]:02d}:{hm[1]:02d}: {label}")


def _pick(ids, nums):
    """Номери з репліки → id. Без номерів — лише якщо обʼєкт один."""
    if nums:
        return [ids[n - 1] for n in nums if 1 <= n <= len(ids)]
    return ids if len(ids) == 1 else []


def _task_text(tid):
    import menu
    for l in L._read_lines():
        s = l.strip()
        if s.startswith("- [ ]") and menu.task_id(s[6:]) == tid:
            return s[6:]
    return ""


def apply_reply(ref, text, t=None):
    """Reply Михайла на повідомлення з обʼєктом → Reply (дію виконано без моделі) або None (далі — модель з контекстом)."""
    t = t or L.now()
    act = parse_action(text)
    if not ref or not act:
        return None
    op, rest, nums = act
    kind = ref.get("type")
    if kind in ("team", "client"):
        if op in ("take", "reject", "done", "less", "more"):
            return L.Reply("Запити команди й клієнтів — лише кнопками під тим повідомленням (вони пишуть людям у групу/чат).")
        return None
    if kind in ("lead", "leads"):
        ids = [ref["id"]] if kind == "lead" else ref.get("ids") or []
        chosen = _pick(ids, nums)
        if not chosen:
            return L.Reply(f"Який номер? Напиши, напр.: «2 бери» або «відхили 1,3» (у повідомленні {len(ids)} лідів).")
        if op in ("remind", "later"):
            lead = lead_get(chosen[0]) or {"id": chosen[0]}
            return remind_obj(lead_label(lead), rest if op == "remind" else "", t)
        verdict = {"take": "take", "reject": "rej", "less": "less", "more": "more"}.get(op)
        if not verdict:
            return None
        if verdict == "more":
            lead_feedback("more", chosen[0])
            return leads_view(like=chosen[0], n=5)
        out, links = [], []
        for lid in chosen:
            j = lead_feedback(verdict, lid)
            lead = j.get("lead") or {}
            line = ("✅ " if j.get("ok") else "") + (j.get("msg") or "Готово") + (f" — {lead_label(lead)}" if lead else "")
            if verdict == "take" and j.get("ok") and lead:
                line += "\n   📋 задача на сьогодні: звʼязатися" if take_lead(lead, t) else "\n   ⚠️ задачу не записав"
                links += lead_links(lead, chosen.index(lid) + 1 if len(chosen) > 1 else None)
            out.append(line)
        return L.Reply("\n".join(out), markup={"inline_keyboard": [links[i:i + 2] for i in range(0, len(links), 2)]} if links else None)
    if kind in ("task", "tasks"):
        import menu
        ids = [ref["id"]] if kind == "task" else ref.get("ids") or []
        chosen = _pick(ids, nums)
        if not chosen:
            return L.Reply(f"Яку саме? Напиши номер: «готово 2» (кнопки ✅ — для перших {len(ids)}).")
        if op in ("done", "reject"):
            msgs = []
            for tid in chosen:
                ok, msg = menu.mark_done(tid)
                msgs.append(("✅ Виконано: " if ok else "") + msg if ok else msg)
            return L.Reply("\n".join(msgs))
        if op in ("remind", "later"):
            label = _task_text(chosen[0]) or "Задача зі списку"
            return remind_obj(label, rest if op == "remind" else "", t)
        return None
    if kind == "reminder":
        import menu
        if op in ("done", "reject"):
            ok, msg = menu.reminder_action("rd", ref["id"], t)
            return L.Reply(msg)
        if op == "later":
            ok, msg = menu.reminder_action("rt", ref["id"], t)
            return L.Reply(msg)
        if op == "remind":
            rs = L._read_json(L._rem_path(), [])
            r = next((x for x in rs if x.get("id") == ref["id"]), None)
            if r:
                r["acted"] = "snoozed"
                L._write_json(L._rem_path(), rs)
            return remind_obj((r or {}).get("text") or "Нагадування", rest, t)
        return None
    if kind == "question":
        if op in ("later", "remind"):
            if ref.get("key"):
                close_question(ref["key"], "пізніше")
            return remind_obj("Відповісти на питання: " + (ref.get("q") or "").strip().replace("\n", " ")[:100],
                              rest if op == "remind" else "", t)
        return None                                          # «так», «ні», «2» — відповідь моделі з контекстом питання
    return None


def describe_ref(ref, reply_to):
    """Рядок для промпту Claude: на що саме відповідає Михайло."""
    text = (reply_to.get("text") or reply_to.get("caption") or "").strip().replace("\n", " ")[:500]
    what = {"lead": "лід пошуку клієнтів", "leads": "список лідів", "task": "задача", "tasks": "список задач",
            "reminder": "нагадування", "question": "твоє питання", "team": "запит команди", "client": "запит клієнта",
            "brief": "брифінг"}.get((ref or {}).get("type"), "повідомлення")
    return (f"Михайло відповідає (reply) на {what} від тебе: «{text}». Його слова стосуються саме цього — "
            f"не перепитуй, про що мова.") if text else ""


def main(argv):
    if argv[:1] == ["brief-markup"]:
        print(json.dumps(brief_markup(), ensure_ascii=False)); return 0
    if argv[:1] == ["quick-markup"] and len(argv) > 1:
        print(json.dumps(quick_markup(argv[1]), ensure_ascii=False)); return 0
    print(__doc__); return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
