-- Після заявки (Михайло 28–29.11.2026: «Нагадування менеджеру», «Ланцюжок касань», «Причина відмови»; tools/admin/README.md, розділи 22–23).
-- Лише додавання. Код працює й до застосування міграції: закриття без причини, нагадувань і ланцюжка просто немає (no such column → як раніше).
--
-- Причина відмови: заявку «Скасовано» (кінець воронки без угоди) закривають лише з причиною зі списку LOST_REASONS (functions/_leads.js):
-- expensive | other_contractor | postponed | not_profile | no_contact | spam | other (+ коментар, для other — обовʼязковий).
ALTER TABLE orders ADD COLUMN lost_reason TEXT;
ALTER TABLE orders ADD COLUMN lost_note TEXT;
ALTER TABLE orders ADD COLUMN lost_at TEXT;            -- UTC «YYYY-MM-DD HH:MM:SS»: коли закрили (місячний звіт «Чому втрачаємо»)
-- Остання дія з заявкою (зміна стадії, нотатка, «Подзвонив», правка картки, «Взяв у роботу») — від неї рахуються
-- «24 робочі години без дії» і касання через 3 і 7 днів.
ALTER TABLE orders ADD COLUMN last_action_at TEXT;     -- UTC
ALTER TABLE orders ADD COLUMN idle_notified_at TEXT;   -- нагадування «без дії 24 робочі год» надіслано (один раз на заявку)
-- Ланцюжок касань: від якої останньої дії (touch_base = last_action_at) і скільки задач уже поставлено (0 / 1 — через 3 дні / 2 — через 7)
ALTER TABLE orders ADD COLUMN touch_base TEXT;
ALTER TABLE orders ADD COLUMN touch_step INTEGER NOT NULL DEFAULT 0;
-- Задача, яку поставила система: touch3 | touch7 (ланцюжок касань). Знімається (cancelled) при новій дії із заявкою або її закритті.
ALTER TABLE tasks ADD COLUMN auto TEXT;

-- Відкриті заявки без угоди, які вже взяли в роботу, — відлік від моменту оновлення (без «повені» нагадувань про старі заявки одразу після деплою)
UPDATE orders SET last_action_at = datetime('now') WHERE kind = 'lead' AND taken_at IS NOT NULL AND status IN ('new', 'in_work', 'quote_sent');
-- Вибірка розкладу (кожні 5 хв) — лише відкриті заявки без угоди; умова запитів у functions/_leads.js дослівно як в індексі
CREATE INDEX IF NOT EXISTS orders_lead_open ON orders(last_action_at) WHERE kind = 'lead' AND status IN ('new', 'in_work', 'quote_sent');
CREATE INDEX IF NOT EXISTS orders_lost ON orders(lost_at) WHERE lost_reason IS NOT NULL;
CREATE INDEX IF NOT EXISTS tasks_auto ON tasks(order_id) WHERE auto IS NOT NULL;
