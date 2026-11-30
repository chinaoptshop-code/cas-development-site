-- Бот у Telegram: «відмовлятись, відкидати, показувати менше, відповідати боту» (Михайло 29.11.2026; tools/admin/README.md, розділ 27).
-- Лише додавання; код працює й до міграції (налаштування — типові, відповідь у чат сайту з Telegram — без пересилання нових повідомлень).
--
-- Особисті налаштування сповіщень працівника (/settings, «🔕 Менше сповіщень»), JSON:
--   {"leads": "all" | "mine" | "off", "chat": 1|0, "remind": 1|0, "digest": 1|0, "tasks": 1|0}; NULL — типово (усе ввімкнено, як було).
--   Власнику SLA-ескалацію й «потрібна людина» вимкнути не можна; якщо нові заявки вимкнули всі — вони йдуть власнику.
ALTER TABLE staff ADD COLUMN notify TEXT;
-- Розмова чату, на яку відповіли з Telegram (reply на «нова розмова» / «потрібна людина»): нові повідомлення відвідувача — тому, хто
-- відповів (tg_follow — чат Telegram), не частіше ніж раз на 20 с (tg_follow_at — unix), до якого повідомлення вже переслано (tg_follow_upto)
ALTER TABLE chat_sessions ADD COLUMN tg_follow TEXT;
ALTER TABLE chat_sessions ADD COLUMN tg_follow_at INTEGER;
ALTER TABLE chat_sessions ADD COLUMN tg_follow_upto INTEGER NOT NULL DEFAULT 0;
-- запасний прохід розкладу (5 хв): що ще не переслали через ліміт частоти — лише розмови з Telegram-адресатом
CREATE INDEX IF NOT EXISTS chat_sessions_follow ON chat_sessions(tg_follow) WHERE tg_follow IS NOT NULL;
