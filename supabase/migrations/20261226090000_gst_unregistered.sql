-- A café with no GST registration (CLAUDE.md §13, 26 Dec 2026). It can issue neither a tax invoice
-- ('regular') nor a bill of supply ('composition'), so it gets its own setting: bills print as a
-- plain "Bill", with no GST lines and no GST statement. The database charges tax only on
-- 'regular', so sums and reports treat it like composition: the whole price is sales.
alter table public.orgs
  drop constraint orgs_gst_scheme_check,
  add constraint orgs_gst_scheme_check
    check (gst_scheme in ('regular', 'composition', 'unregistered'));

alter table public.orders
  drop constraint orders_gst_scheme_check,
  add constraint orders_gst_scheme_check
    check (gst_scheme in ('regular', 'composition', 'platform', 'unregistered'));
