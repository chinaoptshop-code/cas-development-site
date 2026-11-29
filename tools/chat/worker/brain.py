"""Обробка однієї розмови з черги: файли → паспорти, параметри → кошторис кодом, модель → текст (з перевірками),
handoff, дзвінок, голос. Результат — Outcome для POST /api/bot/chat.

Модель не рахує й не пише сум: числа в тексті — лише з estimate (шаблон texts.py), речення моделі з чужими сумами викидаються.
"""
import datetime
import re

import checks
import config
import estimate as E
import params as P
import prompts
import rules as R
import slots as SL
from api import ApiError, TooBig
from llm import parse_json
from outcome import Outcome
from texts import T

LANGS = E.LANGS
COST_WORDS = (r"скільки|вартість|ціна|ціни|кошторис|порахуй|розрахун|сколько|стоимост|цена|смет|посчита|how much|cost|price|quote|estimate|"
              r"cuánto|precio|presupuesto|ile kosztuje|koszt|cena|wycen|was kostet|kosten|preis|combien|coût|prix|devis|quanto|custo|preço|orçamento|"
              r"多少钱|价格|费用|报价|كم|تكلفة|سعر")


def portfolio_url(lang):
    return "https://cas-develop.com/" + ("" if lang == "uk" else lang + "/") + "portfolio"


class Brain:
    def __init__(self, cfg, llm=None, voice=None, calendar=True, analyze=None, now=None, log=None):
        self.cfg, self.llm, self.voice, self.calendar = cfg, llm, voice, calendar
        if analyze is None:
            import parsers
            analyze = parsers.analyze
        self.analyze = analyze
        self.now = now or (lambda: datetime.datetime.now(SL.TZ))
        self.log = log or (lambda *a: None)
        self._llm_ok = None
        self.lim = config.limits(cfg)

    # ---------- модель ----------
    def llm_ok(self):
        if self.llm is None:
            return False
        if self._llm_ok is None or self._llm_ok[1] < self.now().timestamp() - 60:
            try:
                self._llm_ok = (bool(self.llm.available()), self.now().timestamp())
            except Exception:
                self._llm_ok = (False, self.now().timestamp())
        return self._llm_ok[0]

    # ---------- файли ----------
    def files(self, pending, fetch, lang):
        out = []
        limit = int(self.cfg.num("CHAT_MAX_FILE_MB", 12) * 1024 * 1024)
        for m in pending:
            for f in (m.get("files") or [])[:12]:
                meta = {"name": f.get("name"), "kind": f.get("kind"), "mime": f.get("mime")}
                if (f.get("size") or 0) > limit:
                    out.append({"name": f.get("name"), "kind": f.get("kind"), "type": "файл", "ok": False, "manager": True, "important": True,
                                "summary": "", "text": "", "warnings": ["файл завеликий для автоматичного розбору"], "area_m2": None, "numbers": {}})
                    continue
                try:
                    data = fetch(f)
                except TooBig:
                    out.append({"name": f.get("name"), "kind": f.get("kind"), "type": "файл", "ok": False, "manager": True, "important": True,
                                "summary": "", "text": "", "warnings": ["файл завеликий"], "area_m2": None, "numbers": {}})
                    continue
                except ApiError as e:
                    if e.status == 404:
                        continue           # файл уже видалено за терміном
                    raise
                p = self.analyze(data, meta, lang, timeout=self.cfg.num("CHAT_FILE_TIMEOUT", 240))
                del data
                out.append(p)
        return out

    # ---------- головне ----------
    def respond(self, conv, fetch):
        lang = conv.get("lang") if conv.get("lang") in LANGS else "uk"
        pending, history = conv.get("pending") or [], conv.get("history") or []
        # бюджет моделі вичерпано (розмова або доба; llm.Metered) — нічого не розбираємо й не генеруємо: handoff limit без тексту,
        # сайт сам додає «Далі відповість менеджер…» мовою розмови (functions/_chat.js capConversation)
        why = getattr(self.llm, "exhausted", lambda: None)() if self.llm is not None else None
        if why:
            self.log("ліміт:", why, "— розмову передано людині")
            return Outcome(text="", handoff="limit", reason=why, notes=["limit"])
        passports = self.files(pending, fetch, lang)
        transcripts = [p.get("transcript") for p in passports if p.get("kind") in ("audio", "video") and p.get("transcript")]
        voice_in = any(p.get("kind") == "audio" for p in passports)
        new_texts = [m.get("text") or "" for m in pending] + transcripts
        # мова клієнта: якщо пише явно іншою мовою сайту — відповідаємо нею
        said = checks.detect_lang(" ".join(new_texts))
        if said in LANGS and said != lang:
            lang = said
        old_user = [m.get("text") or "" for m in history if m.get("role") == "user"]
        p = {"items": {}}
        for t in old_user + new_texts:
            P.from_text(t, p)
        area_src = None
        if not p.get("area"):
            for ps in passports:
                if ps.get("area_m2") and ps.get("kind") in ("cad", "pdf", "doc", "model"):
                    p["area"], area_src = ps["area_m2"], ps
                    break
        # модель лише пропонує параметри — код перевіряє
        lines = self.conv_lines(history, pending, transcripts, self.lim["CHAT_HISTORY_LINES"], self.lim["CHAT_HISTORY_CHARS"])
        pp = self.prompt_passports(passports)
        model_on = self.llm_ok()
        if model_on:
            m = parse_json(self.llm.complete(prompts.EXTRACT_SYSTEM, prompts.extract_user(lines, pp), json_mode=True, max_tokens=self.lim["CHAT_EXTRACT_TOKENS"]))
            ev_nums = [ps.get("area_m2") for ps in passports] + [a for ps in passports for a in (ps.get("numbers") or {}).get("areas", []) or []]
            P.merge_model(p, m, old_user + new_texts + [ps.get("text", "") for ps in passports], ev_nums)
        p = P.finalize(p, lang)
        # дзвінок уже пропонували, а в нових повідомленнях клієнт про дзвінок не пише — давнє «подзвоніть» (чи здогад моделі з наших же
        # реплік в історії) не повторює пропозицію щоразу (правило 1: один раз)
        if p.get("wants_call") and R.said(history, *R.CALL_KEYS) and not R.has(P.CALL, new_texts):
            p["wants_call"] = False
        if p.get("asks_human") and conv.get("state") == "waiting" and not R.has(P.HUMAN, new_texts):
            p["asks_human"] = False           # людину вже покликали; «менеджер» у наших репліках — не нове прохання клієнта

        # простий/частковий запит (Михайло 29.11.2026): одна зона, окремий вид робіт або < WHOLE_MIN_M2 — без сум, керівник зорієнтує
        sj = R.small_job(p, old_user + new_texts, E.WHOLE_MIN_M2)
        pick = not sj and R.has(R.PICK, new_texts)          # «підберіть варіант» — уточнення + портфоліо/дзвінок, без «ідей» моделі

        # ---------- дзвінок ----------
        last_bot = next((m.get("text") or "" for m in reversed(history) if m.get("role") == "bot"), "")
        offers = SL.offered(last_bot, self.now())
        chosen = None
        if offers:
            for t in new_texts:
                chosen = SL.choose(t, offers) or chosen
        wants_call = bool(p.get("wants_call")) and not chosen
        slot_list = None
        if wants_call and not offers and self.calendar and self.cfg.get("CHAT_CALENDAR", "on") != "off":
            ev = SL.busy()
            slot_list = SL.free(ev, self.now()) if ev is not None else []

        # ---------- кошторис ----------
        if sj:
            est, info = None, {"missing": [], "big": False}          # жодних сум і таблиці
        else:
            est, info = (E.build(p, lang) if p["items"] else (None, {"missing": ["items"], "big": p.get("object") in ("house",) + E.COMMERCIAL}))
        prev_est = next((m.get("estimate") for m in reversed(history) if m.get("role") == "bot" and m.get("estimate")), None)
        asks_cost = any(re.search(COST_WORDS, t, re.I) for t in new_texts)
        if est and prev_est and self.same_est(est, prev_est) and not asks_cost:
            est = None                      # той самий розрахунок уже показано — не повторюємо
        question = None
        if pick and not est:
            question = None
        elif not est and not chosen and not sj:
            miss = info.get("missing") or []
            if "items" in miss and (asks_cost or not model_on) and not wants_call and not prev_est:
                question = T("ask_what", lang)
            elif "area" in miss:
                question = T("ask_area", lang)
            elif "sotky" in miss:
                question = T("ask_sotky", lang)

        # ---------- handoff ----------
        manager_files = [ps for ps in passports if ps.get("manager")]
        failed = [ps for ps in passports if ps.get("important") and not ps.get("ok")]
        reason_code, reason = None, None
        if p.get("complaint"):
            reason_code, reason = "complaint", "Скарга клієнта в чаті"
        elif chosen:
            reason_code, reason = "asks_human", f"Клієнт просить дзвінок {SL.label(chosen, 'uk')} (Київ)"
        elif p.get("asks_human") or p.get("wants_call"):
            reason_code, reason = "asks_human", "Просить дзвінок" + (", запропоновано вільні проміжки" if slot_list else "") if p.get("wants_call") else "Просить людину"
        elif sj:
            reason_code, reason = R.SMALL_JOB_CODE, R.small_reason(sj, p, (new_texts or [""])[-1])
        elif info.get("big") or p.get("object") in ("house",) + E.COMMERCIAL or "build" in p["items"]:
            reason_code, reason = "big_project", self.big_reason(p, est)
        elif manager_files or failed:
            names = ", ".join(ps.get("name", "файл") for ps in (manager_files or failed))[:120]
            reason_code, reason = "complex", f"Файли для менеджера: {names}"

        # ---------- правила розмови (rules.py, Михайло 28.11.2026) ----------
        n = R.bot_answers(history) + 1                    # номер цієї відповіді помічника
        off = not R.working(self.now())
        day = SL.label(R.next_open(self.now()), lang)
        phone_known = bool(conv.get("lead")) or bool(p.get("phone_given"))
        if not reason_code:                               # правило 3: серйозний запит — людині раніше
            why_s = R.serious(p, new_texts, est, prev_est, n)
            if why_s:
                reason_code, reason = "other", f"Серйозний запит ({why_s}): {self.big_reason(p, est or prev_est)}"[:200]
        phone_asked_before = R.said(history, "leave_number", "call_offer", "call_offer_off", "small_job")
        sj_text = None
        if sj and not R.said(history, "small_job", "small_job_ph"):
            sj_text = T("small_job_ph" if phone_known else "small_job", lang) + (" " + T("small_q", lang) if sj.get("need_what") else "")
        pick_text = T("pick", lang, url=portfolio_url(lang)) if pick and not est else None
        ask_phone = bool(chosen or (reason_code == "asks_human" and not slot_list and not phone_asked_before)) and not phone_known and not sj_text
        call_flow = bool(chosen or slot_list or wants_call or reason_code == "asks_human")
        offer = R.call_offer(history, n, phone_known, call_flow, bool(question)) and not (sj_text or pick_text)   # правило 1
        if off and reason_code and not phone_known and not call_flow and not (sj_text or pick_text) and not R.said(history, *R.CALL_KEYS):
            offer = True                                  # правило 4: людини зараз немає — одразу дзвінок у робочий день
        qual = None
        if not (question or offer or call_flow or sj or pick_text) and reason_code != "complaint":
            qual = R.qualify(p, old_user + new_texts, history)                             # правило 2: одне уточнення

        # ---------- текст моделі ----------
        allowed = set() if sj else E.allowed_numbers(est)     # простий запит — жодних чисел грошей, навіть публічних ставок
        plan = {"estimate": E.summary(est, lang) or None, "question": question or (T(qual, lang) if qual else None), "handoff": bool(reason_code),
                "call_slots": bool(slot_list), "call_offer": offer, "file_notes": bool(manager_files or failed)}
        if sj:
            plan["small_job"] = True
        model_text, unsure, why = "", False, None
        if model_on and not pick_text:
            model_text, unsure, why = self.generate(lang, lines, pp, plan, allowed, after_hours=day if off else None, last_bot=last_bot)
            if sj and checks.money_in(model_text):
                model_text = ""                 # сума у відповіді на простий запит — лише шаблон
            if why == "repeat":                 # модель двічі повторила попередню відповідь — уточнення замість повтору, без handoff
                model_text, pick_text = "", T("pick", lang, url=portfolio_url(lang))
            elif why == "checks":
                model_text = ""
                if not reason_code:
                    reason_code, reason = "complex", "Відповідь не пройшла перевірку — потрібна людина"
        if unsure and not reason_code:
            reason_code, reason = "complex", "Складне питання — бот не впевнений"
        nothing = not (est or question or chosen or slot_list is not None or passports or model_text or sj_text or pick_text)
        open_q = any("?" in t or "؟" in t or "？" in t for t in new_texts) and not est and not chosen and not p["items"] and not asks_cost
        if not model_on and (nothing or open_q):
            nothing, question = True, None     # питання без моделі не вгадуємо — людині
            if not reason_code:
                reason_code, reason = "complex", "Локальна модель недоступна — питання без відповіді"

        # ---------- збираємо відповідь ----------
        parts = [model_text] if model_text else []
        for ps in passports:
            if ps.get("for_manager") or (ps.get("manager") and not ps.get("ok") and not ps.get("important")):
                parts.append(T("file_mgr", lang, name=ps.get("name", "файл")))
            elif ps.get("important") and not ps.get("ok"):
                parts.append(T("file_fail", lang, name=ps.get("name", "файл")))
            elif ps.get("kind") == "audio" and not ps.get("ok") and not any(t.strip() for t in new_texts):
                parts.append(T("voice_fail", lang))
        if area_src:
            parts.append(T("area_file", lang, name=area_src.get("name", "файл"), area=self.fmt_area(area_src["area_m2"], lang)))
        if est:
            parts.append(E.summary(est, lang))
        if question:
            parts.append(question)
        if reason_code == "complaint":
            parts.insert(0, T("complaint", lang))
        if chosen:
            parts.append(T("slot_ok", lang, slot=SL.label(chosen, lang)))
        elif slot_list:
            parts.append(T("slots", lang) + "\n" + SL.block(slot_list, lang) + "\n" + T("slot_pick", lang))
        elif wants_call:
            parts.append(T("slot_free", lang))
        if reason_code == "big_project":
            parts.append(T("big", lang))
        if sj_text:
            parts.append(sj_text)
        if pick_text:
            parts.append(pick_text)
        handoff_said = bool(reason_code) and not (reason_code == "complex" and nothing and not model_on) and conv.get("state") != "waiting"
        if handoff_said and not (sj and not off):        # простий запит: «передав керівнику» вже сказано; ввечері — ще й коли підключиться
            parts.append(T("handoff_off", lang, day=day) if off else T("handoff", lang))
        if reason_code == "complex" and nothing and not model_on:
            parts.append(T("fallback", lang))
        if ask_phone:
            parts.append(T("leave_number", lang))
        elif offer:
            if not (off and handoff_said):                # handoff_off уже назвав робочий день
                parts.append(T("call_offer_off", lang, day=day) if off else T("call_offer", lang))
            parts.append(T("leave_number", lang))
        if qual and not (reason_code == "complex" and nothing and not model_on):
            parts.append(T(qual, lang))
        text = "\n\n".join(x.strip() for x in parts if x and x.strip()) or T("thanks", lang)
        if sj and checks.money_in(text):            # страховка: у відповіді на простий запит — жодних сум
            text = sj_text or T("small_job_ph" if phone_known else "small_job", lang)
        if last_bot and checks.similar(text, last_bot):   # без дослівного повтору попередньої відповіді (24.11.2026)
            alt = T("pick", lang, url=portfolio_url(lang))
            text = alt if not checks.similar(alt, last_bot) else T("call_offer", lang) + "\n\n" + T("leave_number", lang)

        # ---------- handoff: у waiting — повторно лише з обраним часом ----------
        out = Outcome(text=text[:8000], estimate=est)
        if reason_code:
            if conv.get("state") == "waiting":
                if chosen:
                    out.handoff, out.reason, out.renotify = reason_code, reason, True
            else:
                out.handoff, out.reason = reason_code, reason
        if voice_in and self.voice and self.cfg.get("CHAT_TTS", "on") != "off" and self.voice_left(conv) > 0:
            out.audio = self.voice(text, lang)
        out.notes = [f"lang={lang}", f"files={len(passports)}", f"model={'on' if model_on else 'off'}", f"est={'yes' if est else 'no'}",
                     f"n={n}", f"hours={'off' if off else 'on'}"] + (["call_offer"] if offer else []) + ([qual] if qual else []) + \
                    (["small_job"] if sj else []) + (["pick"] if pick_text else [])
        return out

    # ---------- допоміжне ----------
    def voice_left(self, conv):
        """Голосових відповідей ще можна в цій розмові (Михайло 23.11.2026: «одне або два… а потім лише текстом»).
        Рахуємо з історії (відповіді бота з audio — переживає перезапуск воркера) і з бюджету черги сайту (voice_left), менше з двох."""
        used = sum(1 for m in conv.get("history") or [] if m.get("role") == "bot" and m.get("audio"))
        left = self.lim["CHAT_VOICE_PER_CONV"] - used
        b = (conv.get("budget") or {}).get("voice_left")
        return min(left, b) if isinstance(b, int) else left

    def prompt_passports(self, passports):
        """Паспорти файлів для запиту моделі: не більше CHAT_PASSPORTS, витяг кожного — до CHAT_PASSPORT_CHARS знаків."""
        n, c = self.lim["CHAT_PASSPORTS"], self.lim["CHAT_PASSPORT_CHARS"]
        return [{**p, "text": (p.get("text") or "")[:c]} for p in passports[:n]]

    def generate(self, lang, lines, passports, plan, allowed, after_hours=None, last_bot=""):
        """→ (текст, unsure, причина невдачі). Дві спроби; не пройшло — (\"\", True, \"checks\"),
        а якщо друга спроба лише повторила попередню відповідь помічника — (\"\", False, \"repeat\")."""
        feedback = ""
        for attempt in range(2):
            # друга спроба — єдина перегенерація; кожна (і невдала) рахується в бюджет (llm.Metered → usage.py)
            raw = self.llm.complete(prompts.reply_system(lang, "https://cas-develop.com/" + E.CALC_PAGES.get(lang, E.CALC_PAGES["uk"]), after_hours) + feedback,
                                    prompts.reply_user(lines, passports, plan), json_mode=True, max_tokens=self.lim["CHAT_MAX_TOKENS"])
            if raw is None:
                return "", False, "no_model"
            d = parse_json(raw) or {"reply": raw}
            txt = checks.clean_markup(str(d.get("reply") or ""))
            probs = checks.problems(txt)                       # до вирізання сум: «знижка 50%, ціна $10» — порушення, а не лише чужа сума
            txt, dropped = checks.strip_money(txt, allowed)
            txt = checks.shorten(txt)
            lg = checks.lang_mismatch(txt, lang)
            if lg:
                probs.append(f"мова {lg} замість {lang}")
            if not txt.strip():
                probs.append("порожня відповідь")
            if last_bot and checks.similar(txt, last_bot):
                probs.append("повтор попередньої відповіді")
            if plan.get("small_job") and checks.money_in(txt):
                probs.append("суми у відповіді на простий запит")
            if not probs:
                return txt, d.get("unsure") is True, None
            self.log("модель: перевірка не пройшла", attempt + 1, ",".join(probs))
            feedback = ("\n\nПОПЕРЕДНЯ ВІДПОВІДЬ ВІДХИЛЕНА: " + "; ".join(probs) +
                        f". Напиши заново, лише {prompts.LANG_NAME.get(lang)}, без сум і без заборонених тем, не повторюючи попередню відповідь помічника.")
        if probs == ["повтор попередньої відповіді"]:
            return "", False, "repeat"
        return "", True, "checks"

    @staticmethod
    def conv_lines(history, pending, transcripts, keep=12, max_chars=6000):
        """Рядки розмови для запиту: останні keep реплік історії + нові; разом ≤ max_chars (відкидаємо найстаріші рядки історії)."""
        who = {"user": "Клієнт", "bot": "Помічник", "staff": "Менеджер", "system": "Система"}
        out = []
        for m in history[-keep:]:
            t = (m.get("text") or "").strip()
            if t:
                out.append(f"{who.get(m.get('role'), 'Клієнт')}: {t[:800]}")
        for m in pending:
            t = (m.get("text") or "").strip()
            fs = ", ".join(f.get("name", "") for f in m.get("files") or [])
            out.append("Клієнт (нове): " + (t[:2000] or "(без тексту)") + (f" [файли: {fs}]" if fs else ""))
        for t in transcripts:
            out.append("Клієнт (голос/звук, розпізнано): " + t[:2000])
        n_hist = min(len(history[-keep:]), sum(1 for m in history[-keep:] if (m.get("text") or "").strip()))
        while n_hist and sum(len(x) for x in out) > max_chars:
            out.pop(0); n_hist -= 1
        if sum(len(x) for x in out) > max_chars:   # самі нові вже довші — обрізаємо кожне пропорційно
            k = max_chars / max(1, sum(len(x) for x in out))
            out = [x[: max(80, int(len(x) * k))] for x in out]
        return out

    @staticmethod
    def same_est(a, b):
        key = lambda e: (e.get("total_from"), [(l.get("label"), l.get("qty"), l.get("from")) for l in e.get("lines", [])], e.get("region"))  # noqa: E731
        return key(a) == key(b)

    @staticmethod
    def fmt_area(v, lang):
        s = f"{v:,.1f}".rstrip("0").rstrip(".")
        return s if lang in ("en", "zh") else s.replace(",", " ").replace(".", ",")

    @staticmethod
    def big_reason(p, est):
        obj = {"house": "Будинок", "office": "Офіс", "restaurant": "Ресторан", "hotel": "Готель", "shop": "Магазин", "resort": "База відпочинку",
               "commercial": "Комерційний обʼєкт", "apartment": "Квартира"}.get(p.get("object"), "Обʼєкт")
        if "build" in p.get("items", {}):
            obj = "Будівництво будинку"
        s = obj + (f" {int(p['area'])} м²" if p.get("area") else "")
        if est and est.get("total_from"):
            s += ", попередньо від $" + f"{est['total_from']:,}".replace(",", " ")
        return s[:200]
