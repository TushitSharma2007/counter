-- Pilot NFC stamps (NTAG213/215) are written from a phone with NFC Tools, and keep a write
-- password so nobody else can rewrite them (docs/NFC_STAMP_HARDWARE.md §3.1). The owner needs it
-- again to rewrite a tag (a new link, a replacement), so it is kept with the stamp point. It only
-- guards against rewriting the tag; it is not a secret that protects stamps.

alter table public.loyalty_stamp_points add column tag_password text
  check (tag_password ~ '^[0-9A-F]{8}$');
comment on column public.loyalty_stamp_points.tag_password is
  'NFC tags: the write password set on the tag (8 hex). Owners and managers read it.';

-- New NFC stamps get a password; a printed QR needs none.
create or replace function public.loyalty_add_stamp_point(p_outlet uuid, p_kind text, p_label text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_outlet public.outlets := private.runs_outlet(p_outlet);
  v_point public.loyalty_stamp_points;
begin
  insert into public.loyalty_stamp_points (org_id, outlet_id, kind, label, token, tag_password)
  values (v_outlet.org_id, v_outlet.id, p_kind, trim(p_label), private.loyalty_token(),
          case when p_kind = 'nfc_basic' then upper(encode(extensions.gen_random_bytes(4), 'hex')) end)
  returning * into v_point;
  return jsonb_build_object('id', v_point.id, 'token', v_point.token, 'kind', v_point.kind,
    'tagPassword', v_point.tag_password);
end;
$$;
