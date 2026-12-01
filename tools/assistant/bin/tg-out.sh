#!/usr/bin/env bash
# Надіслати Михайлу повідомлення/файл/голосове.
#   tg-out.sh text "Текст"            [--md|--html] (розмітка Markdown або HTML <b>; кнопки — JSON у змінній TG_OUT_MARKUP)
#   tg-out.sh file шлях.pdf ["Підпис"]
#   tg-out.sh voice запис.mp3                      (готовий аудіофайл як голосове)
#   tg-out.sh say "Текст, який озвучити"           (лише режим personal: озвучує tg.sh)
# Режим обирається автоматично: бот (ASSISTANT_BOT_TOKEN) або особистий акаунт (tg.sh).
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../config.sh"

kind="${1:?text|file|voice|say}"; shift

api() {                                                # TG_OUT_DRY=1 — сухий прогін: друкує запит, нічого не шле (01.12)
  if [ -n "${TG_OUT_DRY:-}" ]; then echo "DRY $1 ${*:2}" >&2; echo '{"ok":true,"result":[]}'; return; fi
  curl -sS --fail-with-body -m 60 "https://api.telegram.org/bot${ASSISTANT_BOT_TOKEN}/$1" "${@:2}"
}

bot_chat_id() {
  if [ -n "$ASSISTANT_CHAT_ID" ]; then echo "$ASSISTANT_CHAT_ID"; return; fi
  # Беремо chat_id з останнього апдейту (Михайло має хоча б раз написати боту /start)
  local id
  id=$(api getUpdates -d limit=1 -d offset=-1 | python3 -c 'import sys,json;u=json.load(sys.stdin)["result"];print(u[-1]["message"]["chat"]["id"] if u else "")')
  [ -n "$id" ] || { echo "❌ Не знаю chat_id: напишіть боту /start або задайте ASSISTANT_CHAT_ID" >&2; exit 2; }
  echo "$id"
}

if [ "$(assistant_mode)" = bot ]; then
  cid=$(bot_chat_id)
  # 01.12: зрозуміла помилка замість «line 28: 1: текст» / «curl: (26)», коли викликач передав порожнє/відсутнє
  case "$kind" in
    text) [ -n "${1:-}" ] || { echo "tg-out: порожній текст — нічого не надсилаю (перевір, що згенерував викликач)" >&2; exit 2; } ;;
    file|voice) [ -f "${1:-}" ] || { echo "tg-out: файлу «${1:-}» немає — нічого не надсилаю" >&2; exit 2; } ;;
  esac
  case "$kind" in
    text)
      # 29.11: надсилання, діалог, відкриті питання й реєстр message_id → обʼєкт — у tg_out_text.py
      # (кнопки лише під останньою частиною; питання без кнопок отримує «Так / Ні / Пізніше / Детальніше», TG_OUT_QUICK=0 — без них)
      ASSISTANT_MEMORY_DIR="${ASSISTANT_MEMORY_DIR:-$HOME/assistant-memory}" ASSISTANT_BOT_TOKEN="$ASSISTANT_BOT_TOKEN" \
        python3 "$(dirname "${BASH_SOURCE[0]}")/tg_out_text.py" "$cid" "${1:?текст}" "${2:-}"
      ;;
    file)  api sendDocument -F chat_id="$cid" -F document=@"${1:?файл}" -F caption="${2:-}" >/dev/null ;;
    voice)
      f="${1:?аудіо}"; ogg="$ASSISTANT_TMP/$(basename "${f%.*}").ogg"
      ffmpeg -y -loglevel error -i "$f" -c:a libopus -b:a 48k -ac 1 "$ogg"
      api sendVoice -F chat_id="$cid" -F voice=@"$ogg" >/dev/null ;;
    say)   echo "❌ У режимі бота озвучування недоступне; надішліть текст" >&2; exit 2 ;;
    *) echo "невідомий тип: $kind" >&2; exit 2 ;;
  esac
  echo "✅ надіслано через бота"
else
  chat="$ASSISTANT_INBOX_CHAT"
  case "$kind" in
    text)
      msg="${1:?текст}"; parse=(); [ "${2:-}" = "--md" ] && parse=(--parse md)
      "$TG" send "$chat" "${parse[@]}" "$ASSISTANT_PREFIX $msg" ;;
    file)  "$TG" send-file "$chat" "${1:?файл}" --caption "$ASSISTANT_PREFIX ${2:-}" ;;
    voice) "$TG" send-voice "$chat" "${1:?аудіо}" ;;
    say)   "$TG" say "$chat" "${1:?текст}" --lang uk ;;
    *) echo "невідомий тип: $kind" >&2; exit 2 ;;
  esac
fi
