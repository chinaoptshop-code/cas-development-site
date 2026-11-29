"""Правила розмови (Михайло 28.11.2026, rules.py): дзвінок після 2–3 відповідей, уточнення по одному, раніше до людини,
вечір і вихідні, суми лише кодом. Без мережі й моделі: фейкова модель із test_brain, фіксований час."""
import datetime
import os
import pathlib
import re
import sys
import unittest
from unittest import mock

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import parsers  # noqa: E402
import prompts  # noqa: E402
import rules as R  # noqa: E402
import slots as SL  # noqa: E402
import test_brain as TB  # noqa: E402
from brain import Brain  # noqa: E402
from config import Config  # noqa: E402
from texts import S, T  # noqa: E402

TUE_NOON = datetime.datetime(2026, 11, 24, 12, 0, tzinfo=SL.TZ)      # вівторок, робочий час
SAT = datetime.datetime(2026, 11, 28, 15, 0, tzinfo=SL.TZ)           # субота
FRI_EVE = datetime.datetime(2026, 11, 27, 20, 0, tzinfo=SL.TZ)       # пʼятниця 20:00 — уже неробочий


def hist(*pairs):
    """(user, bot) → історія розмови."""
    out, i = [], 1
    for u, b in pairs:
        out += [{"id": i, "role": "user", "text": u}, {"id": i + 1, "role": "bot", "text": b}]
        i += 2
    return out


@mock.patch.dict(os.environ, TB.ENV)
class RulesTests(unittest.TestCase):
    def brain(self, llm=None, now=TUE_NOON):
        return Brain(Config(env={"CHAT_CALENDAR": "on"}, files=[]), llm=llm, voice=None, calendar=True,
                     analyze=lambda d, m, l, timeout=60: parsers.analyze(d, m, l, inproc=True), now=lambda: now)

    def run_(self, b, c):
        return b.respond(c, fetch=lambda f: None)

    # ----- правило 1: дзвінок після 2–3 відповідей, один раз -----
    def test_call_offer_after_two_answers_once(self):
        b = self.brain(TB.FakeLLM())
        h = hist(("Привіт, хто ви?", "Студія CAS Development."), ("Де ви знаходитесь?", "Київ, вул. Антоновича, 44."))
        o = self.run_(b, TB.conv("Як з вами працювати?", history=h))
        self.assertIn(T("call_offer", "uk"), o.text); self.assertIn("Залишити номер", o.text)
        self.assertIn("call_offer", o.notes)
        self.assertIsNone(o.handoff, "пропозиція дзвінка — не handoff")
        # друга відповідь — ще рано
        o = self.run_(b, TB.conv("Як з вами працювати?", history=h[:2]))
        self.assertNotIn(T("call_offer", "uk"), o.text)
        # уже пропонували — не повторюємо
        h2 = h + hist(("Як з вами працювати?", "Етапами. " + T("call_offer", "uk") + "\n\n" + T("leave_number", "uk")))
        o = self.run_(b, TB.conv("Дякую, подумаю", history=h2))
        self.assertNotIn(T("call_offer", "uk"), o.text); self.assertNotIn("Залишити номер", o.text)

    def test_old_call_request_not_repeated(self):
        llm = TB.FakeLLM(extract={"wants_call": True})                  # модель «бачить» дзвінок у наших же репліках історії
        b = self.brain(llm)
        h = hist(("Хто ви?", "Студія. " + T("call_offer", "uk") + "\n\n" + T("leave_number", "uk")))
        o = self.run_(b, TB.conv("А що входить у ремонт?", history=h))
        self.assertNotIn("зручний день і час", o.text); self.assertNotIn("Залишити номер", o.text)
        self.assertNotEqual(o.handoff, "asks_human")
        o = self.run_(self.brain(TB.FakeLLM(extract={"asks_human": True})), TB.conv("А що входить у ремонт квартири 60 м²?", history=h, state="waiting"))
        self.assertIn(T("q_budget", "uk"), o.text, "у waiting здогад моделі «просить людину» не глушить уточнення")
        o = self.run_(b, TB.conv("Так, зателефонуйте мені завтра", history=h))
        self.assertEqual(o.handoff, "asks_human", "нове прохання клієнта — працює як раніше")

    def test_no_offer_when_phone_known(self):
        b = self.brain(TB.FakeLLM())
        h = hist(("Мій номер +380 00 000 00 00, хто ви?", "Студія."), ("Де ви знаходитесь?", "Київ."))
        self.assertNotIn("Залишити номер", self.run_(b, TB.conv("Як працюєте?", history=h)).text)
        h = hist(("Хто ви?", "Студія."), ("Де ви знаходитесь?", "Київ."))
        self.assertNotIn("Залишити номер", self.run_(b, TB.conv("Як працюєте?", history=h, lead={"number": "LD-1"})).text)
        self.assertIn("Залишити номер", self.run_(b, TB.conv("Як працюєте?", history=h)).text)

    def test_offer_waits_for_free_turn(self):
        b = self.brain(TB.FakeLLM())
        h = hist(("Привіт", "Вітаю!"), ("Розкажіть про студію", "Ми студія дизайну й ремонту."))
        o = self.run_(b, TB.conv("Скільки коштує ремонт квартири?", history=h))      # 3-тя відповідь, але є питання про площу
        self.assertIn("площу", o.text); self.assertNotIn(T("call_offer", "uk"), o.text)
        h += hist(("Скільки коштує ремонт квартири?", o.text))
        o = self.run_(b, TB.conv("Ще не знаю площу", history=h))                     # 4-та — пропонуємо все одно
        self.assertIn(T("call_offer", "uk"), o.text)

    # ----- правило 2: площа, бюджет, коли почати — по одному -----
    def test_qualify_one_question_at_a_time(self):
        b = self.brain(TB.FakeLLM())
        o = self.run_(b, TB.conv("Скільки коштує ремонт квартири 60 м² у Києві?"))
        self.assertEqual(TB.money(o.text), [33000.0])
        self.assertIn(T("q_budget", "uk"), o.text); self.assertNotIn(T("q_start", "uk"), o.text)
        self.assertEqual(o.text.count("?"), 1, "одне питання за раз")
        h = hist(("Скільки коштує ремонт квартири 60 м² у Києві?", o.text))
        o = self.run_(b, TB.conv("Орієнтуюсь на бюджет до 40 тис. доларів", history=h))
        self.assertIn(T("q_start", "uk"), o.text); self.assertNotIn(T("q_budget", "uk"), o.text)
        h += hist(("Орієнтуюсь на бюджет до 40 тис. доларів", o.text))
        o = self.run_(b, TB.conv("Почати хочемо навесні", history=h))
        for k in ("q_area", "q_budget", "q_start"):
            self.assertNotIn(T(k, "uk"), o.text, k)

    def test_qualify_skips_known_and_asked(self):
        p = {"items": {"reno": None}, "area": 60}
        self.assertEqual(R.qualify(p, ["ремонт 60 м², бюджет $40 000"], []), "q_start")
        self.assertIsNone(R.qualify(p, ["ремонт 60 м², бюджет 40 тис, почати в березні"], []))
        self.assertEqual(R.qualify({"items": {"reno": None}}, ["ремонт"], []), "q_area")
        self.assertEqual(R.qualify({"items": {"reno": None}}, ["ремонт"], hist(("ремонт", T("ask_area", "uk")))), "q_budget",
                         "площу вже питали — не повторюємо")
        self.assertIsNone(R.qualify({"items": {}}, ["Привіт"], []), "поки не ясно, що планує, — не допитуємо")

    def test_qualify_texts_all_languages_without_numbers(self):
        for k in ("q_area", "q_budget", "q_start", "call_offer", "call_offer_off", "handoff_off"):
            self.assertEqual(len(S[k]), 10, k)
            for lang, s in S[k].items():
                self.assertFalse(re.search(r"[$€₴]|\d", s.replace("{day}", "")), f"{k}/{lang}: без сум і чисел")

    # ----- правило 3: раніше до людини -----
    def test_serious_handoff_early(self):
        b = self.brain(TB.FakeLLM())
        o = self.run_(b, TB.conv("Які строки ремонту квартири 60 м²?"))
        self.assertEqual(o.handoff, "other"); self.assertIn("строки", o.reason); self.assertIn("Квартира 60 м²", o.reason)
        self.assertIn("Підключаю менеджера", o.text)
        o = self.run_(b, TB.conv("Як у вас укладається договір на дизайн?"))
        self.assertEqual(o.handoff, "other"); self.assertIn("договір", o.reason)
        first = self.run_(b, TB.conv("Скільки коштує ремонт квартири 60 м²?"))
        self.assertIsNone(first.handoff, "перша відповідь з розрахунком — ще сам")
        h = [{"id": 1, "role": "user", "text": "Скільки коштує ремонт квартири 60 м²?"}, {"id": 2, "role": "bot", "text": first.text, "estimate": first.estimate}]
        o = self.run_(b, TB.conv("А що входить у цю ціну?", history=h))
        self.assertEqual(o.handoff, "other"); self.assertIn("$33 000", o.reason)
        o = self.run_(b, TB.conv("А що входить у цю ціну?", history=h, state="waiting"))
        self.assertIsNone(o.handoff, "у waiting повторно не кличемо")
        self.assertIsNone(self.run_(b, TB.conv("Робите дизайн?")).handoff, "загальне питання — без людини")

    # ----- правило 4: вечір і вихідні -----
    def test_working_hours_and_next_day(self):
        self.assertTrue(R.working(TUE_NOON)); self.assertFalse(R.working(SAT)); self.assertFalse(R.working(FRI_EVE))
        self.assertTrue(R.working(datetime.datetime(2026, 11, 27, 19, 59, tzinfo=SL.TZ)))
        self.assertEqual(R.next_open(SAT), datetime.datetime(2026, 11, 30, 10, tzinfo=SL.TZ))
        self.assertEqual(R.next_open(FRI_EVE), datetime.datetime(2026, 11, 30, 10, tzinfo=SL.TZ))
        mon_early = datetime.datetime(2026, 11, 30, 7, 30, tzinfo=SL.TZ)
        self.assertEqual(R.next_open(mon_early), datetime.datetime(2026, 11, 30, 10, tzinfo=SL.TZ), "зранку в будній — сьогодні")
        self.assertEqual(R.next_open(TUE_NOON + datetime.timedelta(hours=9)).date(), datetime.date(2026, 11, 25))

    def test_after_hours_answers_itself_and_names_day(self):
        llm = TB.FakeLLM()
        b = self.brain(llm, now=SAT)
        o = self.run_(b, TB.conv("Які строки ремонту квартири 60 м²?"))
        self.assertEqual(o.handoff, "other", "менеджер однаково отримає сповіщення")
        self.assertIn("Пн 30.11, 10:00", o.text); self.assertIn("відповідаю сам", o.text)
        self.assertNotIn("Підключаю менеджера", o.text)
        self.assertIn("Залишити номер", o.text, "одразу пропонуємо дзвінок у робочий день")
        self.assertIn("hours=off", o.notes)
        h = hist(("Who are you?", "CAS Development studio."), ("Where are you located?", "Kyiv."))
        o = self.run_(self.brain(TB.FakeLLM("Thank you, we work in clear stages with a contract."), now=SAT),
                      TB.conv("How do you work with clients?", history=h, lang="en"))
        self.assertIsNone(o.handoff)
        self.assertIn(T("call_offer_off", "en", day="Mon 30.11, 10:00"), o.text)

    def test_prompt_after_hours(self):
        self.assertNotIn("неробочий", prompts.reply_system("uk", "https://x"))
        s = prompts.reply_system("uk", "https://x", "Пн 30.11, 10:00")
        self.assertIn("неробочий час", s); self.assertIn("Пн 30.11, 10:00", s)
        self.assertIn("не пропонуй дзвінок", s); self.assertIn("бюджет", s)
        llm = TB.FakeLLM()
        self.run_(self.brain(llm, now=SAT), TB.conv("Робите дизайн?"))
        reply_sys = [s for s, _ in llm.calls if "Твоє завдання" not in s]
        self.assertTrue(reply_sys and "Пн 30.11, 10:00" in reply_sys[0])
        llm = TB.FakeLLM()
        self.run_(self.brain(llm), TB.conv("Скільки коштує ремонт квартири 60 м²?"))
        user = [u for s, u in llm.calls if "Твоє завдання" not in s][0]
        self.assertIn(T("q_budget", "uk"), user, "модель знає, яке питання додасть система")

    # ----- правило 5: суми лише кодом, без КП у PDF -----
    def test_money_only_from_code(self):
        b = self.brain(TB.FakeLLM("Для вашого бюджету підійде варіант за $20 000, а дизайн — $1 000."))
        o = self.run_(b, TB.conv("Ремонт квартири 60 м², бюджет $25 000, скільки буде?"))
        self.assertEqual(o.estimate["total_from"], 33000)
        self.assertEqual(TB.money(o.text), [33000.0], "у тексті лише сума з estimate")
        b = self.brain(TB.FakeLLM("Надішлю вам КП у PDF сьогодні."))
        o = self.run_(b, TB.conv("Ремонт квартири 60 м², надішліть КП"))
        self.assertNotIn("PDF", o.text)


if __name__ == "__main__":
    unittest.main()
