-- WhatsApp Cloud API (Михайло 29.11.2026: «давай ще додамо верифікацію через вотсап… А ще давай додамо бота помічника… в вотсап»;
-- tools/admin/README.md, розділ 28). Усе вимкнено, доки немає секретів WA_TOKEN, WA_PHONE_ID, WA_VERIFY_TOKEN, WA_APP_SECRET, WA_NUMBER.
-- Лише додавання.
--
-- Канал розмови чату: web (віконце на сайті) | whatsapp; далі — інші (Viber тощо). wa_id — номер клієнта у WhatsApp (лише цифри),
-- wa_last_in — unix останнього вхідного повідомлення (24-годинне вікно: відповідати можна лише в ньому).
ALTER TABLE chat_sessions ADD COLUMN channel TEXT NOT NULL DEFAULT 'web';
ALTER TABLE chat_sessions ADD COLUMN wa_id TEXT;
ALTER TABLE chat_sessions ADD COLUMN wa_last_in INTEGER;
CREATE INDEX IF NOT EXISTS chat_sessions_wa ON chat_sessions(wa_id) WHERE wa_id IS NOT NULL;
-- що сталося з відповіддю в WhatsApp: sent | window_closed | failed (NULL — повідомлення не з WhatsApp-розмови)
ALTER TABLE chat_messages ADD COLUMN wa_status TEXT;

-- Вебхук ідемпотентний: id повідомлення Meta, яке вже обробили (повтор доставки — без дубля). Старі рядки прибирає розклад (7 діб).
CREATE TABLE IF NOT EXISTS wa_seen (
  msg_id     TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);

-- Вхід через WhatsApp: одноразовий код «CAS-123456» (TTL 10 хв), привʼязаний до браузера (cookie cas_wl, у БД — лише sha256 секрету).
-- Клієнт надсилає код зі свого WhatsApp → вебхук бачить номер відправника → вхід із підтвердженим номером (phone_verified).
CREATE TABLE IF NOT EXISTS wa_logins (
  code         TEXT PRIMARY KEY,                 -- 6 цифр
  browser_hash TEXT NOT NULL,
  ip_hash      TEXT,
  lang         TEXT NOT NULL DEFAULT 'uk',
  status       TEXT NOT NULL DEFAULT 'pending',  -- pending | confirmed | used | expired
  phone        TEXT,
  client_id    INTEGER REFERENCES clients(id),
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS wa_logins_ip ON wa_logins(ip_hash, created_at);
