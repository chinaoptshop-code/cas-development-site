"""Простий/частковий запит без сум (Михайло 29.11.2026: «щоб він не рахував по 3000 долларів прості запити, а щоб мені казав
я зорієнтую по ціні») і без повтору попередньої відповіді / «підберіть варіант» (розмова 24.11.2026). Фейкова модель, без мережі."""
import os
import pathlib
import re
import sys
import unittest
from unittest import mock

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import checks  # noqa: E402
import estimate as E  # noqa: E402
import rules as R  # noqa: E402
import test_brain as TB  # noqa: E402
import test_rules as TR  # noqa: E402
from texts import T  # noqa: E402

MONEY = re.compile(r"[$€₴]|\b(usd|eur|грн)\b", re.I)
IDEAS = "Ось кілька ідей для вашого простору: білий колористичний акцент і натуральні матеріали. Можна додати відгуки з інших проектів."


@mock.patch.dict(os.environ, TB.ENV)
class SmallJobTests(unittest.TestCase):
    brain, run_ = TR.RulesTests.brain, TR.RulesTests.run_

    def small(self, text, lang="uk", llm=None, **kw):
        o = self.run_(self.brain(llm or TB.FakeLLM()), TB.conv(text, lang=lang, **kw))
        self.assertIsNone(o.estimate, f"{text!r}: без таблиці")
        self.assertFalse(MONEY.search(o.text), f"{text!r}: без сум — {o.text}")
        self.assertEqual(o.handoff, R.SMALL_JOB_CODE, text)
        self.assertTrue(o.reason.startswith("Простий запит — зорієнтуйте по ціні:"), o.reason)
        self.assertIn("small_job", o.notes)
        return o

    def whole(self, text, lang="uk"):
        o = self.run_(self.brain(TB.FakeLLM()), TB.conv(text, lang=lang))
        self.assertIsNotNone(o.estimate, text)
        self.assertTrue(o.estimate["total_from"], text)
        self.assertNotIn("small_job", o.notes)
        return o

    def test_threshold_is_one_constant(self):
        self.assertEqual(E.WHOLE_MIN_M2, 30)
        self.assertEqual(R.SMALL_JOB_CODE, "small_job", "код handoff із functions/_chat.js")

    def test_bathroom_6(self):
        o = self.small("Скільки коштує ремонт ванної 6 м² у Києві?")
        self.assertIn(T("small_job", "uk"), o.text)
        self.assertIn("ремонт", o.reason); self.assertIn("ванна 6 м²", o.reason)
        self.assertNotIn(T("small_q", "uk"), o.text, "що зробити — уже зрозуміло (ремонт)")

    def test_kitchen_10_asks_what(self):
        o = self.small("кухня 10 м²")
        self.assertIn(T("small_q", "uk"), o.text, "бракує, що саме зробити — одне уточнення")

    def test_tiles_15(self):
        o = self.small("покласти плитку 15 м²")
        self.assertIn("плитка", o.reason)
        self.assertNotIn(T("small_q", "uk"), o.text)

    def test_one_room_18(self):
        self.small("Ремонт однієї кімнати 18 м²")

    def test_apartment_28_below_threshold(self):
        self.small("Ремонт квартири 28 м², скільки буде?")

    def test_design_small_has_no_minimum(self):
        o = self.small("Дизайн ванної кімнати 5 м²")
        self.assertNotIn("2 500", o.text)

    def test_whole_objects_counted_as_before(self):
        self.whole("Ремонт квартири 45 м² у Києві, скільки коштує?")
        o = self.run_(self.brain(TB.FakeLLM()), TB.conv("Ремонт будинку 120 м²"))
        self.assertIsNotNone(o.estimate); self.assertEqual(o.handoff, "big_project")
        o = self.run_(self.brain(TB.FakeLLM()), TB.conv("Ремонт офісу 80 м²"))
        self.assertIsNotNone(o.estimate); self.assertNotIn("small_job", o.notes)
        self.whole("Ремонт квартири 60 м², дві кімнати, кухня й ванна")

    def test_rate_question_unchanged(self):
        o = self.run_(self.brain(TB.FakeLLM()), TB.conv("Скільки коштує ремонт квартири за метр?"))
        self.assertNotIn("small_job", o.notes)
        self.assertNotIn(T("small_job", "uk"), o.text)

    def test_languages(self):
        for lang, text in (("ru", "Сколько стоит ремонт ванной 6 м²?"), ("en", "How much to tile a bathroom of 6 m2?"),
                           ("pl", "Ile kosztuje remont łazienki 6 m2?"), ("uk", "Пофарбувати стелю в коридорі")):
            o = self.small(text, lang=lang)
            self.assertIn(T("small_job", lang), o.text, lang)
        self.whole("Renovation of an apartment 60 m2", lang="en")
        self.whole("Remont mieszkania 50 m2", lang="pl")
        self.whole("Ремонт квартиры 55 м²", lang="ru")

    def test_model_sums_replaced(self):
        llm = TB.FakeLLM("Ремонт ванної коштуватиме приблизно від $3 300, це ≈ ₴136 000.")
        o = self.small("ремонт ванної 6 м²", llm=llm)
        self.assertIn(T("small_job", "uk"), o.text)
        llm = TB.FakeLLM("Ставка — $550/м², тож попередньо 3 тис. доларів.")
        self.small("ремонт ванної 6 м²", llm=llm)

    def test_voice_without_sums(self):
        said = []
        b = self.brain(TB.FakeLLM())
        b.voice = lambda text, lang: said.append(text) or b"OggS"
        audio = {"kind": "audio", "type": "голосове", "ok": True, "summary": "", "text": "", "transcript": "скільки коштує ремонт ванної шість метрів, 6 м²",
                 "warnings": [], "area_m2": None, "numbers": {}, "manager": False, "important": False}
        b.analyze = lambda d, m, l, timeout=60: audio
        c = TB.conv("", files=[{"id": 1, "name": "voice.ogg", "kind": "audio", "mime": "audio/ogg", "size": 100}])
        o = b.respond(c, fetch=lambda f: b"OggS")
        self.assertEqual(o.handoff, R.SMALL_JOB_CODE); self.assertIsNone(o.estimate)
        self.assertTrue(said, "голосова відповідь є"); self.assertFalse(MONEY.search(said[0]), said[0])

    def test_phone_known_and_no_repeat(self):
        o = self.small("ремонт ванної 6 м², мій номер +380 00 000 00 00")
        self.assertIn(T("small_job_ph", "uk"), o.text); self.assertNotIn("Залишити номер", o.text)
        h = TR.hist(("ремонт ванної 6 м²", T("small_job", "uk")))
        o = self.run_(self.brain(TB.FakeLLM()), TB.conv("Київ, Оболонь", history=h, state="waiting"))
        self.assertNotIn(T("small_job", "uk"), o.text, "шаблон — один раз")
        self.assertFalse(MONEY.search(o.text))
        self.assertIsNone(o.handoff, "у waiting повторно не кличемо")

    def test_after_hours(self):
        o = self.run_(self.brain(TB.FakeLLM(), now=TR.SAT), TB.conv("ремонт санвузла 4 м²"))
        self.assertEqual(o.handoff, R.SMALL_JOB_CODE); self.assertFalse(MONEY.search(o.text))
        self.assertIn("Пн 30.11", o.text)


@mock.patch.dict(os.environ, TB.ENV)
class RepeatPickTests(unittest.TestCase):
    brain, run_ = TR.RulesTests.brain, TR.RulesTests.run_

    def test_similar(self):
        self.assertTrue(checks.similar(IDEAS, IDEAS + " "))
        self.assertFalse(checks.similar(IDEAS, T("pick", "uk", url="https://cas-develop.com/portfolio")))

    def test_invented_reviews_rejected(self):
        self.assertIn("вигадана пропозиція", checks.problems(IDEAS))
        o = self.run_(self.brain(TB.FakeLLM([IDEAS, "Дизайн підбираємо під ваш стиль і бюджет."])), TB.conv("Що порадите для вітальні?"))
        self.assertNotIn("відгуки", o.text)

    def test_yes_does_not_repeat(self):
        prev = "Ось кілька ідей для вашого простору: білий колористичний акцент і натуральні матеріали, світла підлога."
        h = TR.hist(("Хочу оновити інтерʼєр", prev))
        o = self.run_(self.brain(TB.FakeLLM(prev)), TB.conv("Так", history=h))
        self.assertFalse(checks.similar(o.text, prev), o.text)
        self.assertIn("portfolio", o.text)
        self.assertIsNone(o.handoff, "повтор — уточнення, а не людина")

    def test_pick_variant(self):
        prev = "Ось кілька ідей для вашого простору: білий колористичний акцент і натуральні матеріали, світла підлога."
        h = TR.hist(("Хочу оновити інтерʼєр", prev))
        llm = TB.FakeLLM(prev)
        o = self.run_(self.brain(llm), TB.conv("Підберіть варіант", history=h))
        self.assertIn(T("pick", "uk", url="https://cas-develop.com/portfolio"), o.text)
        self.assertNotIn("ідей", o.text)
        self.assertIn("pick", o.notes)
        o = self.run_(self.brain(TB.FakeLLM()), TB.conv("Can you suggest an option?", lang="en"))
        self.assertIn("https://cas-develop.com/en/portfolio", o.text)


if __name__ == "__main__":
    unittest.main()
