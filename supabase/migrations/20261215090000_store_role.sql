-- Store staff: work at the central store on a store tablet with a PIN (purchases with their
-- rates, batches made, dispatches, counts). On its own: a new enum value can't be used in the
-- transaction that adds it.
alter type public.app_role add value if not exists 'store';
