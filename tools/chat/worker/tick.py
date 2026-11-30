"""Тік розкладу CRM з Mac mini (30.11.2026): один POST /api/bot/tick з ключем LEADBOT_KEY — сайт робить звичайний прохід розкладу
(SLA заявок 15 хв, «без дії», касання, зведення о 10:00, звіт о 20:45, нагадування клієнтам, задачі, чат, кошик) — functions/_tick.js.

Основний тік — тут, кожні 5 хв (launchd com.cas.tick, StartInterval 300; ставить install.sh). GitHub Actions lead-sla.yml лишається
запасним: його cron */5 фактично спрацьовує раз на кілька годин. Частіше ніж раз на 4 хв сайт відповідає {"skipped": true}.
Ключ і адресу бере з тих самих налаштувань, що й воркер чату (~/.cas-chat/env, ~/.assistant.env, змінні оточення) — config.Config.
Без сторонніх бібліотек. Код виходу: 0 — 2xx (у т. ч. skipped), 1 — помилка / не 2xx, 2 — немає ключа. Ключ ніде не друкується.

  python3 tools/chat/worker/tick.py          # один тік, коротко в stdout
"""
import json
import sys
import urllib.error
import urllib.request

from config import Config

TIMEOUT = 30


def tick(cfg, opener=urllib.request.urlopen):
    req = urllib.request.Request(cfg.base + "/api/bot/tick", data=b"{}", method="POST",
                                 headers={"content-type": "application/json", "x-bot-key": cfg.key, "user-agent": "cas-tick/1"})
    try:
        with opener(req, timeout=TIMEOUT) as r:
            body = r.read(64 * 1024)
            return r.status, json.loads(body or b"{}")
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read(4096) or b"{}")
        except ValueError:
            return e.code, {}
    except (urllib.error.URLError, OSError, ValueError) as e:
        return 0, {"error": str(e)[:200]}


def main(argv=None, cfg=None, opener=urllib.request.urlopen):
    cfg = cfg or Config()
    if not cfg.key:
        print("Немає LEADBOT_KEY (~/.cas-chat/env або змінна оточення)", file=sys.stderr)
        return 2
    status, data = tick(cfg, opener)
    ok = 200 <= status < 300
    sla = data.get("sla") or {}
    print(("skipped" if data.get("skipped") else f"ok sla.sent={sla.get('sent', 0)}") if ok else f"error {status}: {str(data.get('error', ''))[:120]}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
