#!/usr/bin/env python3
"""Тести кнопок і reply-дій 29.11 (actions.py, bot.py, bin/tg_out_text.py) — без мережі, Telegram і Claude.

  python3 -m unittest tools/assistant/bot/test_actions.py -v

leadfilter.py — фейк, що пише аргументи у файл і віддає вигадані ліди. Дані вигадані.
"""
import datetime, importlib, json, os, pathlib, sys, unittest

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from test_local_mode import write_exec  # noqa: E402
from test_menu import MenuBase  # noqa: E402

T = datetime.datetime(2026, 11, 23, 14, 0)      # понеділок

FAKE_LF = r'''#!/usr/bin/env python3
import json, sys, os
open(os.environ["LF_LOG"], "a").write(" ".join(sys.argv[1:]) + "\n")
lead = lambda i: {"id": i, "score": 8, "service": "reno", "region": "kyiv", "estimate": "~$38 500", "chat": "Група ЖК",
                  "author": "a", "text": "Шукаю ремонт квартири 70 м2 " + i, "link": "https://t.me/c/1/" + i, "user": None}
a = sys.argv[1:]
if a[0] == "feedback":
    msg = {"take": "Взяв — у CRM і в задачі", "rej": "Відхилено (лише цей)", "less": "Ок, таких буде менше", "more": "Ок, таких більше"}
    print(json.dumps({"ok": True, "msg": msg.get(a[2], "Ок"), "lead": lead(a[1])}, ensure_ascii=False))
elif a[0] == "get":
    print(json.dumps(lead(a[1]), ensure_ascii=False))
elif a[0] == "list":
    off = int(a[a.index("--offset") + 1]) if "--offset" in a else 0
    items = [lead(x) for x in ("l1", "l2", "l3", "l4", "l5", "l6", "l7", "l8", "l9", "l10")][off:off + 8]
    print(json.dumps({"total": 10, "offset": off, "items": items}, ensure_ascii=False))
'''


class ActionsBase(MenuBase):
    def setUp(self):
        super().setUp()
        self.lf_log = self.tmp / "lf.log"
        os.environ.update({"ASSISTANT_LEADFILTER": str(write_exec(self.tmp / "leadfilter.py", FAKE_LF)),
                           "ASSISTANT_LEAD_PY": sys.executable, "LF_LOG": str(self.lf_log),
                           "ASSISTANT_QUIET_FILE": str(self.tmp / "quiet.json"),
                           "ASSISTANT_BOT_TOKEN": "test-token", "ASSISTANT_CHAT_ID": "1", "ASSISTANT_GROUPS": ""})
        self.prompts = self.tmp / "prompts"
        os.environ["CLAUDE_BIN"] = str(write_exec(self.tmp / "claude", '#!/usr/bin/env python3\nimport sys\n'
                                                  f'open({str(self.prompts)!r}, "a").write(sys.argv[-1] + "\\n=====\\n")\n'
                                                  'print("===ВІДПОВІДЬ===\\nВід Claude\\n===КІНЕЦЬ===")\n'))
        import actions, bot
        self.A = importlib.reload(actions)
        self.bot = importlib.reload(bot)
        self.sent, self.api_calls = [], []
        self.mid = 100

        def send(text, chat=None, reply_to=None, markup=None):
            self.mid += 1
            self.sent.append((text, markup, chat))
            if markup and (chat or 1) == 1:
                self.A.record(self.mid, self.A.derive(markup))
            return {"message_id": self.mid}
        self.bot.send_text = send
        self.bot.api = lambda method, **p: self.api_calls.append((method, p)) or ([] if method == "getMyCommands" else {})
        self.bot.MEMORY_SYNC = self.tmp / "no-sync"
        self.bot.LOG = lambda *a: None
        self.bot.ME = {"id": 77, "username": "example_bot"}

    def tearDown(self):
        for k in ("ASSISTANT_LEADFILTER", "ASSISTANT_LEAD_PY", "LF_LOG", "ASSISTANT_QUIET_FILE", "ASSISTANT_BOT_TOKEN",
                  "ASSISTANT_CHAT_ID", "ASSISTANT_GROUPS", "CLAUDE_BIN"):
            os.environ.pop(k, None)
        super().tearDown()

    def lf_calls(self):
        return self.lf_log.read_text().splitlines() if self.lf_log.exists() else []

    def cq(self, data, markup=None, text="повідомлення", mid=42):
        return {"id": "q1", "from": {"id": 1}, "data": data,
                "message": {"message_id": mid, "chat": {"id": 1}, "text": text, "from": {"id": 77},
                            **({"reply_markup": markup} if markup else {})}}

    def reply(self, text, to_text, markup=None, mid=500):
        rt = {"message_id": mid, "from": {"id": 77}, "text": to_text, **({"reply_markup": markup} if markup else {})}
        self.bot.handle({"text": text, "chat": {"id": 1}, "message_id": mid + 1, "reply_to_message": rt}, {})


class UnitTests(ActionsBase):
    def test_parse_action(self):
        P = self.A.parse_action
        self.assertEqual(P("Бери")[0], "take")
        self.assertEqual(P("відхили 1, 3"), ("reject", "", [1, 3]))
        self.assertEqual(P("2 бери"), ("take", "", [2]))
        self.assertEqual(P("менше таких")[0], "less")
        self.assertEqual(P("ще")[0], "more")
        self.assertEqual(P("готово 2"), ("done", "", [2]))
        self.assertEqual(P("нагадай завтра о 12"), ("remind", "завтра о 12", []))
        self.assertEqual(P("пізніше")[0], "later")
        for s in ("так", "розкажи про цей лід", "бери на себе переговори з постачальником", "ще напиши лист", "", "x" * 90):
            self.assertIsNone(P(s), s)

    def test_derive(self):
        D = self.A.derive
        self.assertEqual(D(self.A.lead_markup("ab12")), {"type": "lead", "id": "ab12"})
        dig = {"inline_keyboard": [[{"text": "1 ✅", "callback_data": "lead:take:a1"}, {"text": "1 ✖", "callback_data": "lead:rej:a1"}],
                                   [{"text": "2 ✖", "callback_data": "lead:no:a2"}]]}
        self.assertEqual(D(dig), {"type": "leads", "ids": ["a1", "a2"]})
        self.assertEqual(D(self.M.reminder_markup("r1")), {"type": "reminder", "id": "r1"})
        self.assertEqual(D({"inline_keyboard": [[{"text": "✅ В роботу", "callback_data": "ok:5"}]]}), {"type": "team", "n": "5"})
        self.assertEqual(D(self.A.brief_markup()), {"type": "brief"})
        self.assertIsNone(D({"inline_keyboard": [[{"text": "x", "url": "https://t.me/x"}]]}))
        key = self.A.new_question("Публікувати пост?")
        self.assertEqual(D(self.A.quick_markup(key))["q"], "Публікувати пост?")

    def test_markups_valid(self):
        for mk in (self.A.brief_markup(), self.A.brief_markup(quiet=True), self.A.quick_markup("abcdef12"),
                   self.A.lead_markup("0123456789"), self.A.leads_view().markup):
            self.assertTrue(self.M.valid_markup(mk))
        texts = [b["text"] for row in self.A.brief_markup()["inline_keyboard"] for b in row]
        self.assertEqual(texts, ["📋 Задачі", "📥 Вхідні", "🎯 Ліди", "💬 Чат сайту", "🔕 Тихо до ранку"])
        self.assertEqual([b["text"] for row in self.A.quick_markup("k")["inline_keyboard"] for b in row],
                         ["✅ Так", "❌ Ні", "⏰ Пізніше", "🔎 Детальніше"])

    def test_is_question(self):
        self.assertTrue(self.A.is_question("Зробив чернетку.\nПублікувати? 🙂"))
        self.assertFalse(self.A.is_question("Зроблено. Чому так — бо ліміт? Ні, все ок."))

    def test_quiet_until_morning(self):
        u = self.A.quiet_on(datetime.datetime(2026, 11, 23, 21, 0))
        self.assertEqual(u, datetime.datetime(2026, 11, 24, 8, 0))
        self.assertEqual(self.A.quiet_on(datetime.datetime(2026, 11, 24, 2, 0)), datetime.datetime(2026, 11, 24, 8, 0))
        self.assertEqual(json.loads((self.tmp / "quiet.json").read_text())["until"], "2026-11-24T08:00")
        self.assertIsNotNone(self.A.quiet_until(datetime.datetime(2026, 11, 24, 7, 0)))
        self.A.quiet_off()
        self.assertIsNone(self.A.quiet_until())

    def test_chat_view(self):
        usage, log = self.tmp / "usage.json", self.tmp / "worker.log"
        day = T.strftime("%Y-%m-%d")
        usage.write_text(json.dumps({"day": day, "local": {"calls": 4}, "voice": 1, "limited": 0}))
        log.write_text(f"{day} 10:00:01 aa11bb відповідь 3.1с handoff=-\n{day} 10:05:00 cc22dd відповідь 4.0с handoff=big_project\n"
                       "2026-11-22 09:00:00 old000 відповідь 1с handoff=-\n")
        os.environ.update({"CAS_CHAT_USAGE": str(usage), "CAS_CHAT_LOG": str(log), "CAS_CHAT_SERVICE": "com.example.none"})
        try:
            r = self.A.chat_view(T)
        finally:
            for k in ("CAS_CHAT_USAGE", "CAS_CHAT_LOG", "CAS_CHAT_SERVICE"):
                os.environ.pop(k)
        self.assertIn("Розмов: 2, відповідей бота: 2, передано людині: 1", r.text)
        self.assertIn("big_project", r.text)
        self.assertIn("url", r.markup["inline_keyboard"][0][0])


class BotButtonTests(ActionsBase):
    def test_brief_buttons(self):
        self.bot.on_button(self.cq("b:tasks", self.A.brief_markup()), {})
        self.assertIn("Погодити кошторис", self.sent[-1][0])
        self.bot.on_button(self.cq("b:leads", self.A.brief_markup()), {})
        self.assertIn("🎯 Відкриті ліди (10)", self.sent[-1][0])
        ids = [b.get("callback_data") for row in self.sent[-1][1]["inline_keyboard"] for b in row]
        self.assertIn("lead:take:l1", ids); self.assertIn("lead:page:8", ids)
        self.bot.on_button(self.cq("b:quiet", self.A.brief_markup()), {})
        self.assertIsNotNone(self.A.quiet_until())
        edit = [p for m, p in self.api_calls if m == "editMessageReplyMarkup"][-1]
        self.assertIn("b:loud", edit["reply_markup"])
        self.bot.on_button(self.cq("b:loud"), {})
        self.assertIsNone(self.A.quiet_until())
        self.assertFalse(self.prompts.exists())                # жодного Claude

    def test_lead_take_writes_task_and_drops_buttons(self):
        self.bot.on_button(self.cq("lead:take:ab12", self.A.lead_markup("ab12")), {})
        self.assertEqual(self.lf_calls()[-1], "feedback ab12 take --json")
        self.assertIn("📞 Звʼязатися з лідом", self.tasks())
        edit = [p for m, p in self.api_calls if m == "editMessageReplyMarkup"][-1]
        self.assertEqual(json.loads(edit["reply_markup"]), {"inline_keyboard": []})
        self.assertIn("✅ Взяв", self.sent[-1][0])
        self.assertEqual(self.sent[-1][1]["inline_keyboard"][0][0]["url"], "https://t.me/c/1/ab12")

    def test_lead_less_more_page(self):
        self.bot.on_button(self.cq("lead:less:ab12", self.A.lead_markup("ab12")), {})
        self.assertEqual(self.lf_calls()[-1], "feedback ab12 less --json")
        self.bot.on_button(self.cq("lead:more:ab12", self.A.lead_markup("ab12")), {})
        self.assertEqual(self.lf_calls()[-2:], ["feedback ab12 more --json", "list --n 5 --offset 0 --like ab12 --mark-shown"])
        self.assertIn("Схожі", self.sent[-1][0])
        self.bot.on_button(self.cq("lead:page:8"), {})
        self.assertIn("9. 8/10", self.sent[-1][0])

    def test_quick_buttons(self):
        state = {}
        self.bot.deliver("===ВІДПОВІДЬ===\nЧернетка поста готова.\nПублікувати?\n===КІНЕЦЬ===")
        text, mk, _ = self.sent[-1]
        self.assertEqual([b["text"] for b in mk["inline_keyboard"][0]], ["✅ Так", "❌ Ні"])
        self.assertTrue(self.bot._pending())                    # питання відкрите
        data = mk["inline_keyboard"][0][0]["callback_data"]
        self.bot.on_button(self.cq(data, mk, text=text, mid=self.mid), state)
        prompt = self.prompts.read_text()
        self.assertIn("Нове повідомлення від Михайла (текст): Так", prompt)
        self.assertIn("відповідає (reply) на твоє питання", prompt)
        self.assertIn("Публікувати?", prompt)
        self.api_calls.clear()
        self.bot.on_button(self.cq(data, mk, text=text, mid=self.mid), state)   # повтор — без другого запуску
        self.assertTrue([1 for m, _ in self.api_calls if m == "editMessageReplyMarkup"])   # 01.12: кнопки прибрано
        self.assertEqual(prompt.count("====="), self.prompts.read_text().count("====="))
        # «Пізніше» — нагадування без моделі
        self.bot.deliver("===ВІДПОВІДЬ===\nДзвонити підряднику сьогодні?\n===КІНЕЦЬ===")
        mk2 = self.sent[-1][1]
        self.bot.on_button(self.cq(mk2["inline_keyboard"][1][0]["callback_data"], mk2, mid=self.mid), state)
        self.assertIn("🔔 Нагадаю", self.sent[-1][0])
        self.assertIn("Відповісти на питання: Дзвонити підряднику", self.tasks())
        self.assertEqual(self.prompts.read_text().count("====="), 1)


class ReplyActionTests(ActionsBase):
    def test_reply_take_on_hot_lead(self):
        self.reply("бери", "🔥 Гарячий лід · 8/10", self.A.lead_markup("ab12"))
        self.assertEqual(self.lf_calls()[-1], "feedback ab12 take --json")
        self.assertIn("Взяв", self.sent[-1][0])
        self.assertFalse(self.prompts.exists())

    def test_reply_by_registry_after_buttons_gone(self):
        self.A.record(700, {"type": "lead", "id": "zz9"})
        self.reply("менше таких", "лід без кнопок", None, mid=700)
        self.assertEqual(self.lf_calls()[-1], "feedback zz9 less --json")

    def test_reply_number_in_digest(self):
        dig = {"inline_keyboard": [[{"text": "1 ✅", "callback_data": "lead:take:a1"}], [{"text": "2 ✅", "callback_data": "lead:take:a2"}]]}
        self.reply("відхили 2", "🎯 Ліди за день", dig)
        self.assertEqual(self.lf_calls()[-1], "feedback a2 rej --json")
        self.reply("бери", "🎯 Ліди за день", dig)                # без номера — перепитує номер, нічого не робить
        self.assertIn("Який номер", self.sent[-1][0])
        self.assertEqual(len(self.lf_calls()), 1)

    def test_reply_remind_tomorrow_on_lead(self):
        self.reply("нагадай завтра", "🔥 Гарячий лід", self.A.lead_markup("ab12"))
        self.assertIn("🔔 Нагадаю", self.sent[-1][0])
        self.assertIn("о 10:00", self.sent[-1][0])
        rs = json.loads((self.state / "reminders.json").read_text())
        self.assertTrue(rs[-1]["text"].startswith("Лід: Ремонт · Група ЖК"))
        self.assertTrue(rs[-1]["at"].endswith("10:00"))

    def test_reply_done_on_task_list(self):
        r, _ = self.M.command("tasks", "")
        self.reply("готово 2", r.text, r.markup)
        self.assertIn("✅ Виконано", self.sent[-1][0])
        self.assertIn("- [x] 🔔 Дзвінок з підрядником", self.tasks())

    def test_reply_on_reminder(self):
        self.L.schedule_reminder(datetime.datetime.now() - datetime.timedelta(minutes=1), "Дзвінок з підрядником")
        rid = self.M.due_reminders()[0]["id"]
        self.reply("готово", "🔔 Нагадування: Дзвінок з підрядником", self.M.reminder_markup(rid))
        self.assertIn("✅ Готово", self.sent[-1][0])

    def test_team_task_not_touched_by_reply(self):
        mk = {"inline_keyboard": [[{"text": "✅ В роботу", "callback_data": "ok:5"}, {"text": "❌ Відхилити", "callback_data": "no:5"}]]}
        self.reply("відхили", "📌 №5 · команда", mk)
        self.assertIn("лише кнопками", self.sent[-1][0])
        self.assertEqual([c for c in self.sent if c[2] not in (None, 1)], [])   # нікому, крім Михайла

    def test_other_reply_goes_to_claude_with_context(self):
        self.reply("а скільки там метрів?", "🔥 Гарячий лід · ремонт 70 м2", self.A.lead_markup("ab12"))
        p = self.prompts.read_text()
        self.assertIn("відповідає (reply) на лід пошуку клієнтів", p)
        self.assertIn("ремонт 70 м2", p)
        self.assertEqual(self.lf_calls(), [])

    def test_reply_to_pending_question_text(self):
        with (self.mem / ".pending-questions.jsonl").open("w", encoding="utf-8") as f:
            f.write(json.dumps({"id": "2026-11-23T13:00", "t": datetime.datetime.now().isoformat(timespec="minutes"),
                                "q": "Публікувати рілс про кухню?", "status": "open"}, ensure_ascii=False) + "\n")
        self.reply("пізніше", "Публікувати рілс про кухню?", None, mid=900)
        self.assertIn("🔔 Нагадаю", self.sent[-1][0])
        self.assertFalse(self.bot._pending())                  # питання закрито


class TgOutTextTests(ActionsBase):
    def test_question_gets_quick_buttons_and_ref(self):
        sys.path.insert(0, str(HERE.parent / "bin"))
        import tg_out_text as O
        O = importlib.reload(O)
        calls = []
        O.send = lambda token, chat, text, parse=None, markup=None: calls.append((text, markup)) or {"message_id": 321}
        os.environ.pop("TG_OUT_MARKUP", None)
        self.assertEqual(O.main(["1", "Публікувати пост?"]), 0)
        mk = calls[-1][1]
        self.assertEqual(mk["inline_keyboard"][1][0]["text"], "⏰ Пізніше")
        self.assertEqual(self.A.lookup(321)["type"], "question")
        self.assertIn("Публікувати пост?", (self.mem / ".pending-questions.jsonl").read_text())
        # довгий текст із кнопками — кнопки лише під останньою частиною; лід — у реєстрі
        os.environ["TG_OUT_MARKUP"] = json.dumps(self.A.lead_markup("ab12"))
        try:
            calls.clear()
            O.main(["1", "x" * 8000])
        finally:
            os.environ.pop("TG_OUT_MARKUP")
        self.assertEqual([c[1] is not None for c in calls], [False, False, True])
        self.assertEqual(self.A.lookup(321), {**self.A.lookup(321), "type": "lead", "id": "ab12"})
        os.environ["TG_OUT_ASK"] = "0"
        try:
            calls.clear(); O.main(["1", "Звіт без питань?"])
        finally:
            os.environ.pop("TG_OUT_ASK")
        self.assertIsNone(calls[-1][1])


if __name__ == "__main__":
    unittest.main()
