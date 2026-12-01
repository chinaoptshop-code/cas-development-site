-- Реле бота сайту в Telegram (01.12.2026; functions/_tgrelay.js, tools/admin/README.md — розділ 29).
-- Апдейти Telegram, які бот сайту не обробляє сам (чужі кнопки, невідомі команди, текст без заявки, повідомлення клієнтів), чекають тут,
-- доки їх не забере локальний помічник на Mac mini (POST /api/bot/tg/updates, ключ X-Bot-Key). Лише додавання; код працює й до міграції.
-- payload — сирий апдейт Telegram (JSON, ≤ 16 КБ); рядок видаляється, щойно помічник підтвердив його (after), інакше — через 24 год.
CREATE TABLE IF NOT EXISTS tg_relay (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id TEXT NOT NULL,
  kind TEXT NOT NULL,            -- message | callback
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL    -- unix
);
CREATE INDEX IF NOT EXISTS tg_relay_chat ON tg_relay(chat_id, created_at);
