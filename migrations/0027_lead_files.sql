-- Файли до заявки з вікна заявки (ПРОТОТИП 01.12.2026, гілка feat/lead-window-0112; рішення власника з опитування 28.11.2026:
-- «прикріпити план чи фото»). До 3 файлів на заявку: як у чаті — з binding MEDIA (R2) до 10 МБ на файл у R2, без нього (або на стелі R2) — до 1,5 МБ у D1 (фото браузер стискає до 2000 px JPEG);
-- типи — jpg/png/webp/heic/pdf з перевіркою сигнатури (functions/_leadfiles.js). Віддаємо лише вкладенням і лише працівникам,
-- що бачать заявку (functions/api/admin/lead-file.js). Зберігання — 180 днів, як файли чату із заявкою (runLeadFilesCleanup у розкладі).
CREATE TABLE IF NOT EXISTS lead_files (
  id         TEXT PRIMARY KEY,                       -- 24 hex
  order_id   INTEGER NOT NULL,                       -- orders.id
  name       TEXT NOT NULL,
  mime       TEXT NOT NULL,
  kind       TEXT NOT NULL,                          -- image | pdf
  size       INTEGER NOT NULL,
  data       BLOB,                                   -- байти в D1 (без R2 або на стелі R2); інакше NULL
  r2_key     TEXT,                                   -- з binding MEDIA (R2): lead/<order_id>/<id>, до 10 МБ
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS lead_files_order ON lead_files(order_id);
CREATE INDEX IF NOT EXISTS lead_files_created ON lead_files(created_at);
