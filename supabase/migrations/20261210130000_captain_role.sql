-- Captain: takes orders at the tables and sends KOTs. No payments, discounts or cash drawer.
-- On its own: a new enum value can't be used in the transaction that adds it.
alter type public.app_role add value if not exists 'captain' before 'kitchen';
