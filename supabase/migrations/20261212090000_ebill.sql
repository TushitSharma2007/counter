-- eBill: the customer's bill on their phone, from the link sent on WhatsApp. Like feedback, the
-- bill's id (a UUIDv7 made on the device, never shown otherwise) is the key. The page shows what
-- the printed bill shows, except the customer's name and number: a forwarded link reveals nobody.

-- Null until the bill has reached the server, and after 90 days.
create function public.ebill_for(p_order uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'shop', org.name,
    'gstin', org.gstin,
    'outlet', o.name,
    'address', o.address,
    'city', o.city,
    'void', b.status = 'void',
    'voidReason', case when b.status = 'void' then b.void_reason end,
    -- The rating form below the bill: same rules as give_feedback.
    'canRate', b.status <> 'void' and b.channel is null and o.feedback_enabled
      and b.created_at > now() - interval '14 days',
    'rated', exists (select 1 from public.feedback f where f.order_id = b.id),
    'bill', jsonb_build_object(
      'id', b.id,
      'billNumber', b.bill_number,
      'businessDate', b.business_date,
      'createdAt', b.created_at,
      'orderType', b.order_type,
      'table', b.table_label,
      'channel', b.channel,
      'channelOrderId', b.channel_order_id,
      'billedByName', b.billed_by_name,
      'tax', jsonb_build_object(
        'gstScheme', b.gst_scheme,
        'pricesIncludeTax', b.prices_include_tax,
        'rounding', b.tax_rounding
      ),
      'totals', jsonb_build_object(
        'itemTotalPaise', b.item_total_paise,
        'taxablePaise', b.taxable_paise,
        'cgstPaise', b.cgst_paise,
        'sgstPaise', b.sgst_paise,
        'roundOffPaise', b.round_off_paise,
        'totalPaise', b.total_paise,
        'discountPaise', b.discount_paise
      ),
      'billDiscount', case when b.bill_discount is not null and b.discount_reason is not null
        then jsonb_build_object('discount', b.bill_discount, 'reason', b.discount_reason) end,
      'lines', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', l.id, 'itemId', coalesce(l.item_id::text, ''), 'name', l.name,
          'variantName', l.variant_name, 'modifiers', l.modifiers, 'unitPaise', l.unit_paise,
          'qty', l.qty, 'taxRateBp', l.tax_rate_bp, 'lineTotalPaise', l.line_total_paise,
          'discountPaise', l.discount_paise, 'note', l.note
        ) order by l.sort)
        from public.order_items l where l.order_id = b.id
      ), '[]'::jsonb),
      'payments', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', p.id, 'mode', p.mode, 'amountPaise', p.amount_paise,
          'tenderedPaise', p.tendered_paise
        ) order by p.created_at, p.id)
        from public.payments p where p.order_id = b.id
      ), '[]'::jsonb)
    )
  )
  from public.orders b
  join public.outlets o on o.id = b.outlet_id
  join public.orgs org on org.id = b.org_id
  where b.id = p_order and b.created_at > now() - interval '90 days';
$$;

revoke all on function public.ebill_for from public;
grant execute on function public.ebill_for to anon, authenticated;
