// ═══════════════════════════════════════════════════════════════════════════
//  v2/functions/api/v2/payment-fields/index.js
//  GET   /api/v2/payment-fields   → active field definitions (Payment Info panel)
//  POST  /api/v2/payment-fields   → create/rename/reorder/deactivate one field
//
//  Backs the dynamic payment fields beyond the 4 core boxes (Local Cash, Driver
//  Fee, Company Fee, Deposit — those stay fixed in app code because they feed
//  Calendar-DASH's revenue formula). Rows live in public.payment_field_defs, Booking's own table (not shared
//  with Calendar; each system keeps its own field labels), so a
//  field is added independently in each system.
//
//  Only rename/reorder/deactivate are exposed — a field's `key` is immutable and
//  there is no hard delete, so past bookings' values stay attributable.
// ═══════════════════════════════════════════════════════════════════════════

const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json' } });

const KEY_RE = /^[a-z][a-z0-9_]{1,39}$/;

export async function onRequestGet({ data }) {
  const { sb } = data;
  const { data: rows, error } = await sb.from('payment_field_defs')
    .select('id, key, label, kind, order_no, active')
    .eq('active', true)
    .order('order_no');
  if (error) return json({ error: 'db_error', detail: error.message }, 500);
  return json({ ok: true, fields: rows });
}

// body: { action: 'create', key, label:{ko,en,...}, kind } |
//       { action: 'update', id, label?, order_no?, active? }
export async function onRequestPost({ request, data }) {
  const { sb } = data;
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad_request' }, 400); }

  if (body.action === 'create') {
    const key = String(body.key || '').trim();
    if (!KEY_RE.test(key)) return json({ error: 'invalid_key', hint: 'lowercase letters, numbers, underscore, 2-40 chars' }, 400);
    if (!body.label || typeof body.label !== 'object' || !body.label.ko) return json({ error: 'label_required' }, 400);
    const kind = ['amount', 'number', 'text'].includes(body.kind) ? body.kind : 'amount';
    const { data: max } = await sb.from('payment_field_defs')
      .select('order_no').order('order_no', { ascending: false }).limit(1).maybeSingle();
    const { data: row, error } = await sb.from('payment_field_defs')
      .insert({ key, label: body.label, kind, order_no: (max?.order_no ?? 0) + 1 })
      .select('id, key, label, kind, order_no, active').single();
    if (error) return json({ error: error.code === '23505' ? 'key_taken' : 'db_error', detail: error.message }, error.code === '23505' ? 409 : 500);
    return json({ ok: true, field: row });
  }

  if (body.action === 'update') {
    const id = String(body.id || '');
    if (!id) return json({ error: 'id_required' }, 400);
    const patch = {};
    if (body.label && typeof body.label === 'object') patch.label = body.label;
    if (Number.isFinite(body.order_no)) patch.order_no = body.order_no;
    if (typeof body.active === 'boolean') patch.active = body.active;
    if (!Object.keys(patch).length) return json({ error: 'nothing_to_update' }, 400);
    const { data: row, error } = await sb.from('payment_field_defs')
      .update(patch).eq('id', id).select('id, key, label, kind, order_no, active').single();
    if (error) return json({ error: 'db_error', detail: error.message }, 500);
    return json({ ok: true, field: row });
  }

  return json({ error: 'unknown_action' }, 400);
}
