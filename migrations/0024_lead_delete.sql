-- Видалення заявок (Михайло 29.11.2026: «Також треба додати можливість видаляти заявки, якщо це тестові або підрядники»;
-- tools/admin/README.md, розділ 26). Мʼяке: рядок лишається 30 днів у «Кошику» (відновлення одним дотиком), далі розклад lead-sla
-- видаляє його остаточно разом із привʼязаними даними (functions/_del.js runPurge). Лише додавання полів; код працює й до міграції
-- (видалення відповідає 503 «оновлюється»). Видалені заявки не бачить ніхто й ніщо: CRM, бот, звіти, SLA, нагадування, касання.
ALTER TABLE orders ADD COLUMN deleted_at TEXT;         -- UTC «YYYY-MM-DD HH:MM:SS»; NULL — не видалено
ALTER TABLE orders ADD COLUMN deleted_by TEXT;         -- хто видалив (імʼя працівника)
ALTER TABLE orders ADD COLUMN deleted_by_staff INTEGER REFERENCES staff(id);
ALTER TABLE orders ADD COLUMN deleted_reason TEXT;     -- test | contractor | duplicate | other (DEL_REASONS у functions/_del.js)
ALTER TABLE orders ADD COLUMN deleted_note TEXT;       -- коментар (для other — обовʼязковий), ≤ 300

-- «Кошик» і остаточне видалення — лише видалені рядки
CREATE INDEX IF NOT EXISTS orders_deleted ON orders(deleted_at) WHERE deleted_at IS NOT NULL;
-- Вибірки розкладу «після заявки» (functions/_leads.js, умова OPEN — дослівно як тут): відкриті заявки без угоди й не видалені
DROP INDEX IF EXISTS orders_lead_open;
CREATE INDEX IF NOT EXISTS orders_lead_open ON orders(last_action_at) WHERE kind = 'lead' AND status IN ('new', 'in_work', 'quote_sent') AND deleted_at IS NULL;
