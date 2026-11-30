#!/usr/bin/env python3
"""Тести /кошторис 30.11 (estimate_cmd.py, bot.py) — без мережі, Telegram, Google і Ollama.

  python3 -m unittest tools/assistant/bot/test_estimate.py -v

estimate.py — фейк: пише аргументи в лог і віддає вигаданий результат у --json. Дані вигадані.
"""
import importlib, json, os, pathlib, sys, unittest

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from test_local_mode import write_exec  # noqa: E402
from test_actions import ActionsBase  # noqa: E402

FAKE_EST = r'''#!/usr/bin/env python3
import json, os, sys
a = sys.argv[1:]
open(os.environ["EST_LOG"], "a").write(json.dumps(a, ensure_ascii=False) + "\n")
if os.environ.get("EST_FAIL"):
    sys.exit("Не вдалося визначити площу")
pdf = os.path.join(os.path.dirname(a[a.index("--json") + 1]), "k.pdf")
open(pdf, "wb").write(b"%PDF-1.4 test")
res = {"spec": {"object": "Квартира 65 м²", "area": 65, "level": "comfort", "scope": "turnkey", "condition": "new",
                "flags": ["Висота стелі — типова 2.7 м", "Площі приміщень — типовий розподіл"]},
       "totals": {"total": 1909784, "total_usd": 42250, "usd_per_m2": 650, "floor": 858081, "price_usd_per_m2": 343, "unpriced": 1},
       "sheet_url": "https://docs.google.com/spreadsheets/d/TEST/edit", "pdf": pdf}
json.dump(res, open(a[a.index("--json") + 1], "w"), ensure_ascii=False)
'''


class EstimateTests(ActionsBase):
    def setUp(self):
        super().setUp()
        self.est_log = self.tmp / "est.log"
        os.environ.update({"ASSISTANT_ESTIMATE_SCRIPT": str(write_exec(self.tmp / "estimate.py", FAKE_EST)),
                           "ASSISTANT_ESTIMATE_PY": sys.executable, "EST_LOG": str(self.est_log),
                           "ASSISTANT_WHISPER_URL": "http://127.0.0.1:9"})   # недоступний — тест запасного шляху
        import estimate_cmd
        self.E = importlib.reload(estimate_cmd)
        self.bot.estimate_cmd = self.E
        self.files = []
        self.bot.send_file = lambda path, caption="", chat=None: self.files.append(path) or True
        self.bot.run_background = lambda fn: fn()
        self.bot.download = lambda file_id, name: self._dl(name)

    def tearDown(self):
        for k in ("ASSISTANT_ESTIMATE_SCRIPT", "ASSISTANT_ESTIMATE_PY", "EST_LOG", "EST_FAIL", "ASSISTANT_WHISPER_URL"):
            os.environ.pop(k, None)
        super().tearDown()

    def _dl(self, name):
        p = self.tmp / ("dl-" + name)
        p.write_bytes(b"x")
        return p

    def calls(self):
        return [json.loads(x) for x in self.est_log.read_text().splitlines()] if self.est_log.exists() else []

    def own(self, state=None, **msg):
        st = {} if state is None else state
        self.bot.handle({"chat": {"id": 1}, "message_id": 900 + len(self.sent), **msg}, st)
        return st

    def test_match(self):
        M = self.E.match
        self.assertEqual(M("/кошторис квартира 65 м²"), "квартира 65 м²")
        self.assertEqual(M("/Кошторис"), "")
        self.assertEqual(M("/estimate@example_bot 50 м2"), "50 м2")
        for s in ("кошторис 65 м²", "/кошториси", "/today", "", None):
            self.assertIsNone(M(s), s)

    def test_text_command_runs_in_background_and_replies_owner_only(self):
        self.own(text="/кошторис квартира 65 м², 2 кімнати, під ключ, середній рівень")
        c = self.calls()
        self.assertEqual(len(c), 1)
        self.assertIn("--sheet", c[0])
        self.assertEqual(c[0][-2:], ["--", "квартира 65 м², 2 кімнати, під ключ, середній рівень"])
        self.assertNotIn("--plan", c[0])
        final = self.sent[-1][0]
        self.assertIn("1 909 784 грн", final)
        self.assertIn("$650/м²", final)
        self.assertIn("Уточнити: 2", final)
        self.assertIn("docs.google.com/spreadsheets/d/TEST", final)
        self.assertTrue(all(chat in (None, 1) for _, _, chat in self.sent))
        self.assertEqual(len(self.files), 1)
        self.assertFalse(self.prompts.exists())               # Claude не викликався

    def test_option_injection_is_just_text(self):
        self.own(text="/кошторис --level premium 65 м²")
        self.assertEqual(self.calls()[0][-2:], ["--", "--level premium 65 м²"])

    def test_plan_photo_with_caption(self):
        self.own(photo=[{"file_id": "a"}], caption="/кошторис під ключ, базовий")
        c = self.calls()[0]
        self.assertIn("--plan", c)
        self.assertTrue(c[c.index("--plan") + 1].endswith("plan.jpg"))

    def test_pdf_document_and_bad_extension(self):
        self.own(document={"file_id": "d", "file_name": "план.pdf"}, caption="/кошторис комфорт")
        self.assertIn("--plan", self.calls()[0])
        self.own(document={"file_id": "d", "file_name": "план.dwg"}, caption="/кошторис")
        self.assertEqual(len(self.calls()), 1)
        self.assertIn("PDF, PNG чи JPG", self.sent[-1][0])

    def test_bare_command_waits_for_next_message(self):
        st = self.own(text="/кошторис")
        self.assertIn("estimate_wait", st)
        self.assertEqual(self.calls(), [])
        self.own(st, text="52 м², вторинка, преміум")
        self.assertEqual(self.calls()[0][-1], "52 м², вторинка, преміум")
        self.assertNotIn("estimate_wait", st)

    def test_wait_cancelled_by_other_command(self):
        st = self.own(text="/кошторис")
        self.own(st, text="/today")
        self.assertEqual(self.calls(), [])
        self.assertNotIn("estimate_wait", st)

    def test_voice_uses_transcriber_fallback(self):
        fb = write_exec(self.tmp / "repo/tools/assistant/bin/transcribe.sh", "#!/bin/sh\necho 'квартира 70 метрів квадратних комфорт'\n")
        self.assertTrue(fb.exists())
        st = self.own(text="/кошторис")
        self.own(st, voice={"file_id": "v"})
        self.assertEqual(self.calls()[0][-1], "квартира 70 метрів квадратних комфорт")
        self.assertTrue(any("Почув" in t for t, _, _ in self.sent))

    def test_album_extra_photos_skipped(self):
        st = self.own(photo=[{"file_id": "a"}], caption="/кошторис", media_group_id="g1")
        self.own(st, photo=[{"file_id": "b"}], media_group_id="g1")
        self.assertEqual(len(self.calls()), 1)
        self.assertFalse(self.prompts.exists())

    def test_failure_reported(self):
        os.environ["EST_FAIL"] = "1"
        self.own(text="/кошторис щось")
        self.assertIn("Не вдалося визначити площу", self.sent[-1][0])
        self.assertEqual(self.files, [])

    def test_not_available_for_others(self):
        self.bot.handle_external({"chat": {"id": 555, "type": "private"}, "from": {"id": 555}, "message_id": 1,
                                  "text": "/кошторис 65 м²"}, {})
        self.assertEqual(self.calls(), [])
        self.assertEqual(self.sent[-1][0], "Ця команда недоступна.")
        n = len(self.sent)
        self.bot.handle_external({"chat": {"id": -100, "type": "supergroup"}, "from": {"id": 556}, "message_id": 2,
                                  "text": "/кошторис 65 м²"}, {})
        self.assertEqual(self.calls(), [])
        self.assertEqual(len(self.sent), n)                   # у групі — мовчки

    def test_plain_text_not_estimate(self):
        self.assertFalse(self.bot.handle_estimate({"text": "порахуй, скільки коштує кошторис"}, {}))


if __name__ == "__main__":
    unittest.main()
