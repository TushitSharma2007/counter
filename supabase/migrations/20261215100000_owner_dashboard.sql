-- The owner dashboard (CLAUDE.md §13, 15 Dec 2026): one Google Sheet per café across every
-- outlet, in the café's folder, written by the hourly sheets sync. Owners already read
-- org_sheets; only the server writes it.
alter table public.org_sheets add column dashboard_spreadsheet_id text
  check (dashboard_spreadsheet_id ~ '^[A-Za-z0-9_-]{10,100}$');
comment on column public.org_sheets.dashboard_spreadsheet_id is
  'The café''s "Owner dashboard" sheet: every outlet together. Null until the sync makes it.';
