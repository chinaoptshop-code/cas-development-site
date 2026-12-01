#!/usr/bin/env python3
"""Текст Михайлу через Bot API для tg-out.sh (29.11.2026). Лише стандартна бібліотека, Python 3.9+.

  tg_out_text.py <chat_id> <текст> [--md|--html]
  Змінні: TG_OUT_DRY=1 (сухий прогін, нічого не шле), ASSISTANT_BOT_TOKEN, ASSISTANT_MEMORY_DIR, TG_OUT_MARKUP (JSON кнопок), TG_OUT_ASK (auto|1|0),
          TG_OUT_QUICK (типово 1: питання без своїх кнопок отримує «Так / Ні / Пізніше / Детальніше»).

Що робить (як і раніше tg-out.sh, плюс реєстр):
- ріже текст на частини по 3900 знаків; кнопки — лише під останньою частиною;
- пише репліку в .dialog.jsonl, питання — у .pending-questions.jsonl;
- message_id останньої частини → обʼєкт (лід / задача / питання) у реєстрі бота (bot/actions.py), щоб reply Михайла
  «бери», «відхили», «нагадай завтра» застосовувався саме до нього.
Код виходу ≠ 0, якщо Telegram не прийняв повідомлення (tg-watch тоді шле без кнопок).
"""
import datetime, json, os, pathlib, re, sys, urllib.error, urllib.parse, urllib.request

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "bot"))


def send(token, chat, text, parse=None, markup=None):
    data = {"chat_id": chat, "text": text}
    if os.environ.get("TG_OUT_DRY"):                         # сухий прогін (01.12): друк замість відправки
        print("DRY sendMessage", json.dumps({**data, "parse_mode": parse, "reply_markup": markup}, ensure_ascii=False), file=sys.stderr)
        return {}
    if parse:
        data["parse_mode"] = parse
    if markup:
        data["reply_markup"] = json.dumps(markup, ensure_ascii=False)
    req = urllib.request.Request(f"https://api.telegram.org/bot{token}/sendMessage", data=urllib.parse.urlencode(data).encode())
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r).get("result") or {}
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", "replace")[:300]
        print(f"Telegram {e.code}: {body}", file=sys.stderr)
        raise SystemExit(1)


def main(argv):
    if len(argv) < 2:
        print(__doc__, file=sys.stderr); return 2
    chat, text = argv[0], argv[1]
    parse = {"--md": "Markdown", "--html": "HTML"}.get(argv[2] if len(argv) > 2 else "")
    token = os.environ.get("ASSISTANT_BOT_TOKEN") or sys.exit("немає ASSISTANT_BOT_TOKEN")
    mem = pathlib.Path(os.environ.get("ASSISTANT_MEMORY_DIR") or pathlib.Path.home() / "assistant-memory")
    raw = os.environ.get("TG_OUT_MARKUP") or ""
    try:
        markup = json.loads(raw) if raw else None
    except ValueError:
        markup = None
    ask = os.environ.get("TG_OUT_ASK", "auto")
    now = datetime.datetime.now().isoformat(timespec="minutes")
    is_q = ask == "1" or (ask == "auto" and bool(re.search(r"\?|«так", text)))
    key = None
    try:
        import actions
    except Exception as e:                                   # реєстр — зручність, повідомлення важливіше
        actions = None
        print("реєстр недоступний:", e, file=sys.stderr)
    if is_q and not markup and actions and os.environ.get("TG_OUT_QUICK", "1") != "0":
        key = actions.new_question(text, now)
        markup = actions.quick_markup(key)
    parts = [text[i:i + 3900] for i in range(0, len(text), 3900)] or [""]
    last = {}
    for n, part in enumerate(parts):
        last = send(token, chat, part, parse, markup if n == len(parts) - 1 else None)
    try:
        with (mem / ".dialog.jsonl").open("a", encoding="utf-8") as f:
            f.write(json.dumps({"t": now, "who": "Помічник (tg-out)", "text": text[:1500]}, ensure_ascii=False) + "\n")
        if is_q:
            with (mem / ".pending-questions.jsonl").open("a", encoding="utf-8") as f:
                f.write(json.dumps({"id": now, "t": now, "q": text[:1200], "status": "open"}, ensure_ascii=False) + "\n")
    except OSError as e:
        print("діалог не записано:", e, file=sys.stderr)
    if actions and last.get("message_id"):
        try:
            ref = actions.derive(markup) if markup else None
            if not ref and is_q:
                ref = {"type": "question", "id": now, "q": text[:600]}
            actions.record(last["message_id"], ref)
        except Exception as e:
            print("реєстр не записано:", e, file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
