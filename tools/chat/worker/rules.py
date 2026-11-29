"""Правила ведення розмови (Михайло 28.11.2026): коли запропонувати дзвінок, що уточнити, коли раніше кликати людину,
що казати ввечері й у вихідні. Стан розмови — лише з історії (`conv.history`), як і голосові відповіді: переживає перезапуск воркера.

1. Після 2 відповідей помічника (тобто в 3-й, а якщо в ній уже є інше питання — у 4-й) — одна пропозиція дзвінка з проханням номера;
   не повторюємо, якщо вже пропонували (або просили номер, або давали проміжки), і не просимо, якщо номер уже є (заявка / номер у тексті).
2. Уточнення: площа (м²) → бюджет → коли почати; по одному питанню за відповідь, кожне — один раз, лише якщо клієнт уже сказав, що
   планує (послуга чи обʼєкт), і якщо в цій відповіді немає іншого питання.
3. Серйозний запит — раніше до людини (handoff `other`): питання про строки чи договір, або конкретний розрахунок/ціна вже не в першій відповіді.
4. Робочі години — Пн–Пт 10:00–20:00 за Києвом (як `SITE_FACTS`, `texts.HOURS`, `slots.free`). Поза ними помічник відповідає сам і
   пропонує дзвінок у найближчий робочий день (назва дня й дата).
5. Сум тут немає: питання про бюджет — без чисел; суми — лише estimate.py.
"""
import datetime
import re

import prompts  # noqa: F401  (додає tools/assistant/bot у sys.path)
import slots as SL
from client_rules import CLOSE_H, OPEN_H, WORK_DAYS
from texts import S

F = re.I | re.U

# клієнт назвав бюджет (число з валютою/«тис» або слово «бюджет» з числом)
BUDGET = (r"(бюджет\w*|budget\w*|presupuesto|budżet\w*|orçamento|预算|ميزانية)\D{0,20}\d|"
          r"[$€₴]\s?\d|\d[\d\s.,]*\s?(\$|€|₴|usd|eur|uah|грн|гривен|гривень|дол|доллар|долар|євро|евро|тис|тыс|k\b|тисяч|тысяч|thousand|mil\b|tys)")
# клієнт сказав, коли планує почати
START = (r"(почат|почина|розпоч|старт|начат|начина|start|empez|comenz|zacz|beginn|commenc|começ|开始|البدء)\w*\W+(\w+\W+){0,4}?"
         r"(зараз|одразу|негайно|сьогодні|завтра|тижн|місяц|сейчас|сразу|недел|месяц|now|asap|week|month|ahora|semana|mes|teraz|tydz|miesi|jetzt|woche|monat|"
         r"maintenant|semaine|mois|agora|semana|mês|20\d\d)|"
         r"\b(навесні|весною|влітку|літом|восени|взимку|весной|летом|осенью|зимой|in (the )?(spring|summer|autumn|fall|winter)|next (week|month|year)|asap|"
         r"наступного (тижня|місяця|року)|следующ\w* (недел|месяц|год)|цього (місяця|року)|этого (месяца|года)|через \d+|за \d+ (тижн|місяц|недел|месяц)|"
         r"(у|в|з|із|до) (січн|лют|берез|квітн|травн|червн|липн|серпн|вересн|жовтн|листопад|грудн)\w*|"
         r"(в|с|до) (январ|феврал|март|апрел|ма[еяю]|июн|июл|август|сентябр|октябр|ноябр|декабр)\w*|"
         r"in (january|february|march|april|may|june|july|august|september|october|november|december)|терміново|срочно|urgent\w*)\b")
# питання про строки або договір — серйозний запит
TIMING_Q = (r"строк|термін|терміни|сроки|скільки часу|сколько времени|як довго|как долго|коли (можете|зможете|почнете|почнете|почнемо)|"
            r"когда (можете|сможете|начнете|начнёте)|how long|when can you|timeline|deadline|cuánto tiempo|plazo|ile czasu|termin realizac|"
            r"wie lange|bis wann|combien de temps|délai|quanto tempo|prazo|多久|工期|كم من الوقت|مدة")
CONTRACT = (r"договір|договор|контракт|підписа|подписа|аванс|предоплат|передоплат|contract|sign\w* (the )?(contract|agreement)|agreement|"
            r"contrato|umow|vertrag|contrat|合同|عقد")


def working(now):
    """Робочий час Пн–Пт 10:00–20:00 за Києвом."""
    n = now.astimezone(SL.TZ)
    return n.weekday() in WORK_DAYS and OPEN_H <= n.hour < CLOSE_H


def next_open(now):
    """Початок найближчого робочого часу після now (сьогодні до 10:00 у будній — сьогодні 10:00)."""
    n = now.astimezone(SL.TZ)
    d = n.date()
    if n.weekday() in WORK_DAYS and n.hour < OPEN_H:
        return datetime.datetime(d.year, d.month, d.day, OPEN_H, tzinfo=SL.TZ)
    for i in range(1, 8):
        x = d + datetime.timedelta(days=i)
        if x.weekday() in WORK_DAYS:
            return datetime.datetime(x.year, x.month, x.day, OPEN_H, tzinfo=SL.TZ)


def bot_answers(history):
    return sum(1 for m in history or [] if m.get("role") == "bot" and (m.get("text") or "").strip())


def _prefixes(key):
    """Незмінні початки шаблону всіма мовами (до першої підстановки) — за ними впізнаємо, що ми це вже казали."""
    out = []
    for s in S[key].values():
        head = s.split("{", 1)[0].strip()
        if len(head) >= 12:
            out.append(head[:40])
    return out


def said(history, *keys):
    texts = [m.get("text") or "" for m in history or [] if m.get("role") == "bot"]
    pre = [p for k in keys for p in _prefixes(k)]
    return any(p in t for t in texts for p in pre)


def has(rx, texts):
    return any(re.search(rx, t or "", F) for t in texts)


def serious(p, new_texts, est, prev_est, n):
    """→ причина для менеджера або None. n — номер цієї відповіді помічника (1 — перша)."""
    if has(CONTRACT, new_texts):
        return "питає про договір чи оплату"
    if has(TIMING_Q, new_texts):
        return "питає про строки"
    if n >= 2 and (est or prev_est) and (p.get("area") or p.get("sotky")):
        return "конкретний обʼєкт і розрахунок"
    return None


CALL_KEYS = ("call_offer", "call_offer_off", "leave_number", "slots", "slot_free", "small_job", "pick")    # ми вже пропонували дзвінок чи просили номер


def call_offer(history, n, phone_known, busy_with_call, other_question):
    """Чи пропонувати дзвінок з проханням номера в цій відповіді (правило 1)."""
    if phone_known or busy_with_call:
        return False
    if said(history, *CALL_KEYS):
        return False
    return n >= 4 or (n >= 3 and not other_question)


def qualify(p, user_texts, history):
    """Наступне уточнення (правило 2) — ключ шаблону або None. Лише коли зрозуміло, що клієнт планує."""
    if not (p.get("items") or p.get("object")):
        return None
    if not (p.get("area") or p.get("sotky")) and not said(history, "q_area", "ask_area", "ask_what", "ask_sotky"):
        return "q_area"
    if not has(BUDGET, user_texts) and not said(history, "q_budget"):
        return "q_budget"
    if not has(START, user_texts) and not said(history, "q_start"):
        return "q_start"
    return None


# ---------- простий / частковий запит (Михайло 29.11.2026: «щоб він не рахував по 3000 долларів прості запити, а щоб мені казав
# я зорієнтую по ціні») ----------
# Кошторис «× м²» — лише для цілого обʼєкта (квартира, будинок, офіс повністю) від estimate.WHOLE_MIN_M2. Одна кімната чи зона,
# окремий вид робіт або площа менша за поріг — без сум і таблиці: «рахуємо індивідуально, керівник зорієнтує по ціні» + handoff.
# TODO: коли на сервері (functions/_chat.js, API.md) зʼявиться код `small_job` — змінити лише цю константу.
SMALL_JOB_CODE = "other"

# (підпис для менеджера, регулярний вираз 10 мов) — одна кімната чи зона
ZONES = [
    ("ванна", r"ванн(а|ої|у|ій|ою|ая|ой|ую|ые)\b|ванн\w* кімнат|ванн\w* комнат|bathroom|\bbath\b|łazienk|badezimmer|\bbad\b|salle de bain|\bbaño|casa de banho|banheiro|卫生间|浴室|حمام"),
    ("санвузол", r"санвуз|санузел|санузл|туалет|убиральн|\bwc\b|toilet|toalet|\bwc\b|gäste-?wc|toilettes|aseo|lavabo|卫生间|厕所|مرحاض"),
    ("кухня", r"кухн|kitchen|kuchn|küche|cuisine|cocina|cozinha|厨房|مطبخ"),
    ("балкон", r"балкон|лоджі|лоджи|balcon|balkon|balcony|loggia|balcón|varanda|阳台|شرفة|بلكون"),
    ("коридор", r"коридор|передпок|прихож|hallway|corridor|\bhall\b|korytarz|przedpok|\bflur\b|diele|couloir|entrée|pasillo|recibidor|corredor|hall de entrada|走廊|玄关|ممر|مدخل"),
    ("кімната", r"\b(одн\w*|одна|одну|одной|окрем\w*|отдельн\w*)\s+(кімнат|комнат)|\bкімнат(а|у|і|и)\b|\bкомнат(а|у|ы)\b|спальн|дитяч\w* кімнат|детск\w* комнат|вітальн|гостин(ая|ую|ой)\b|кабінет|"
                r"\b(one|a|single)\s+room\b|bedroom|living room|nursery|\bpokój|\bpokoju|sypialni|\bzimmer\b|schlafzimmer|wohnzimmer|kinderzimmer|"
                r"\bchambre|une pièce|\bséjour|habitación|dormitorio|\bsala\b|\bquarto\b|房间|卧室|客厅|غرفة"),
]
# окремий вид робіт
WORKS = [
    ("плитка", r"плитк|кахл|укласти плит|покласти плит|плитк|tiles?\b|tiling|płytk|glazur|fliesen|carrelage|azulejo|alicatad|baldos|ladrilh|瓷砖|贴砖|بلاط"),
    ("фарбування", r"фарбув|пофарб|покрас|окрас|шпалер|обо[ії]\b|поклеїти|поклеить|paint|wallpaper|malowan|tapet|streichen|maler|tapezier|peinture|peindre|papier peint|pintar|pintura|empapel|"
                   r"刷漆|油漆|墙纸|دهان|ورق جدران"),
    ("електрика", r"електрик|електропровод|проводк|розетк|электрик|электропровод|розетк|electric|wiring|socket|elektryk|instalacj\w* elektr|gniazd|elektrik|steckdose|électricit|prise|"
                  r"electricidad|enchufe|eletricidade|tomada|电路|电线|插座|كهرباء|مقبس"),
    ("сантехніка", r"сантехн|plumbing|hydraulik|sanitär|installateur|plomberie|fontaner|canaliza|水管|管道|سباكة"),
    ("підлога", r"підлог|ламінат|паркет|стяжк|\bпол[аы]?\b|\bполов|ламинат|floor|laminate|parquet|podłog|panele|boden\b|fußboden|laminat|\bsols?\b|parquet|suelo|tarima|pavimento|soalho|地板|أرضية"),
    ("стеля", r"стел[яіьюі]|натяжн|потол|ceiling|sufit|\bdecke\b|plafond|\btecho\b|\bteto\b|吊顶|天花板|سقف"),
    ("двері", r"двер|door|drzwi|\btür|\bporte\b|puerta|\bporta\b|房门|木门|入户门|باب"),
    ("дрібний ремонт", r"дрібн\w* ремонт|невелик\w* ремонт|косметичн\w* ремонт|мелк\w* ремонт|небольш\w* ремонт|minor repair|small repair|handyman|odd jobs|drobn\w* napraw|"
                       r"kleinreparatur|petits travaux|pequeñ\w* reparac|pequenas repara|小修|إصلاحات بسيطة"),
]
# цілий обʼєкт названо явно (квартира, будинок, офіс… повністю)
WHOLE = (r"квартир|apartment|\bflat\b|condo|\bpiso\b|apartamento|公寓|mieszkan|wohnung|appartement|شقة|"
         r"будин|котедж|\bдом\b|дом[аеу]\b|коттедж|\bhouse\b|villa|cottage|\bcasa\b|chalet|别墅|房子|\bdom\b|domu|\bhaus\b|maison|moradia|vivenda|منزل|فيلا|"
         r"офіс|офис|office|oficina|办公|biur|büro|bureau|escritório|مكتب|"
         r"повніст|цілком|весь обʼєкт|полностью|entire|whole|całe|komplett|entièrement|completo|全屋|كامل|під ключ|под ключ|turn[- ]?key|pod klucz|schlüsselfertig|clé en main")
SMALL_ITEMS = {"design", "reno", "furn"}          # будівництво, архпроєкт, ландшафт — не «простий запит»


def _labels(pairs, texts):
    return [name for name, rx in pairs if has(rx, texts)]


def small_job(p, user_texts, whole_min):
    """Простий/частковий запит → dict {zones, works, area, need_what} або None.
    p — параметри після params.finalize; user_texts — усі повідомлення відвідувача (старі + нові)."""
    items = set(p.get("items") or {})
    if items - SMALL_ITEMS:
        return None
    zones, works = _labels(ZONES, user_texts), _labels(WORKS, user_texts)
    area = p.get("area")
    whole = has(WHOLE, user_texts)
    if area and area < whole_min:
        small = True                            # навіть «квартира 28 м²»
    elif area:
        small = bool(zones or works) and not whole        # «кухня 35 м²» — частина; «квартира 60 м², ще й ванна» — цілий обʼєкт
    else:
        small = bool(zones) or (bool(works) and not (whole and items))   # «ремонт квартири з плиткою» — цілий, спершу площа
    if not small:
        return None
    if not (items or zones or works):           # лише площа без жодної послуги («28 м²?») — звичайне уточнення
        return None
    return {"zones": zones, "works": works, "area": area, "need_what": not (items or works)}


def small_reason(sj, p, last_text):
    """Суть для менеджера одним рядком."""
    what = [{"reno": "ремонт", "design": "дизайн", "furn": "меблювання"}[i] for i in ("reno", "design", "furn") if i in (p.get("items") or {})]
    what += sj["works"] + sj["zones"]
    s = ", ".join(dict.fromkeys(what)) or "роботи"
    if sj.get("area"):
        s += f" {int(sj['area']) if float(sj['area']).is_integer() else sj['area']} м²"
    q = re.sub(r"\s+", " ", last_text or "").strip()
    if q:
        s += f" · «{q[:90]}»"
    return ("Простий запит — зорієнтуйте по ціні: " + s)[:200]


# ---------- «підберіть варіант» і повтори (розмова 24.11.2026) ----------
PICK = (r"підбер|подбер|підібрати|подобрать|запропонуйте варіант|предложите вариант|які є варіанти|какие есть варианты|варіант\w* для мене|"
        r"\bpick\b|suggest (an? |some )?(option|variant|idea)|recommend|what (do you|would you) suggest|dobierz|zaproponuj|doradź|vorschlag|empfehlen|"
        r"proposez|suggérez|recommandez|sugiera|proponga|recomiend|sugira|recomende|推荐|建议|اقترح|رشح")
YES = r"^\W*(так|да|ага|yes|yep|sure|ok|окей|ок|tak|ja|oui|sí|si|sim|是|好|نعم)\W*$"
