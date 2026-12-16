-- One-time upgrade for the existing clinic-scoped schema, NOT the foundation.
-- Back up and test on a development copy. Historical balances stay unknown.
begin;

do $$
declare
  status_column smallint;
  item record;
  api_role text;
begin
  if not exists (
    select 1 from information_schema.columns where table_schema = 'public'
      and table_name = 'invoices' and column_name = 'total_amount' and data_type = 'numeric'
  ) or not exists (
    select 1 from information_schema.columns where table_schema = 'public'
      and table_name = 'invoices' and column_name = 'issued_at' and data_type = 'timestamp with time zone'
  ) or not exists (
    select 1 from information_schema.columns where table_schema = 'public'
      and table_name = 'services' and column_name = 'price' and data_type = 'numeric'
  ) then
    raise exception 'Expected numeric invoice totals and timestamptz issue dates. Review the existing schema first.';
  end if;
  if exists (select 1 from public.invoices where total_amount is null or total_amount < 0
    or total_amount > 9999999999.99 or total_amount <> trunc(total_amount, 2)) then
    raise exception 'Existing invoice totals require manual review; no totals have been rounded or changed.';
  end if;
  select attnum into strict status_column from pg_attribute
  where attrelid = 'public.invoices'::regclass and attname = 'status';
  for item in select conname, conkey from pg_constraint
    where conrelid = 'public.invoices'::regclass and contype = 'c' and status_column = any(conkey)
  loop
    if item.conkey <> array[status_column] then
      raise exception 'A multi-column invoice status constraint requires manual review: %', item.conname;
    end if;
    execute format('alter table public.invoices drop constraint %I', item.conname);
  end loop;
  revoke insert, update, delete on public.invoices from public, anon, authenticated;
  foreach api_role in array array['anon', 'authenticated'] loop
    if has_any_column_privilege(api_role, 'public.invoices', 'INSERT')
      or has_any_column_privilege(api_role, 'public.invoices', 'UPDATE')
      or has_table_privilege(api_role, 'public.invoices', 'DELETE') then
      raise exception 'Inherited or column-level invoice write grants for % need manual review.', api_role;
    end if;
  end loop;
end;
$$;

alter table public.invoices alter column status drop default;
alter table public.invoices alter column status type text using status::text;
alter table public.invoices alter column status set default 'unpaid';

create sequence public.billing_invoice_number_seq;
create index billing_invoice_number_idx on public.invoices (invoice_number);
create index billing_invoice_date_idx on public.invoices (clinic_id, issued_at, id);

create table public.billing_invoice_details (
  invoice_id uuid primary key references public.invoices(id),
  clinic_id uuid not null references public.clinics(id),
  request_key uuid not null,
  request_payload jsonb not null,
  created_by uuid not null,
  currency text not null default 'LKR' check (currency = 'LKR'),
  clinic_name text not null,
  clinic_email text,
  clinic_phone text,
  clinic_address text,
  patient_name text not null,
  patient_number text,
  unique (clinic_id, request_key)
);
create table public.billing_invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.billing_invoice_details(invoice_id),
  position integer not null,
  service_id uuid references public.services(id) on delete set null,
  description text not null,
  quantity integer not null check (quantity between 1 and 999),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  line_total numeric(12,2) generated always as (quantity * unit_price) stored,
  unique (invoice_id, position)
);
create table public.billing_payments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  invoice_id uuid not null references public.billing_invoice_details(invoice_id),
  request_key uuid not null,
  amount numeric(12,2) not null check (amount > 0),
  method text not null check (method in ('cash', 'card', 'bank_transfer')),
  reference text,
  received_at timestamptz not null default now(),
  recorded_by uuid not null,
  unique (clinic_id, request_key)
);
create index billing_payment_invoice_idx on public.billing_payments (invoice_id);

alter table public.billing_invoice_details enable row level security;
alter table public.billing_invoice_items enable row level security;
alter table public.billing_payments enable row level security;
revoke all on public.billing_invoice_details, public.billing_invoice_items, public.billing_payments from public, anon, authenticated;
revoke all on sequence public.billing_invoice_number_seq from public, anon, authenticated;

create function public.clinic_billing_access(p_clinic_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.clinic_members
    where clinic_id = p_clinic_id and user_id = auth.uid() and role::text in ('owner', 'admin', 'receptionist')) then
    raise exception using errcode = '42501', message = 'You do not have permission to access this clinic billing.';
  end if;
end;
$$;
revoke all on function public.clinic_billing_access(uuid) from public, anon, authenticated;

create view public.billing_invoice_rows as
select i.id, i.clinic_id, i.patient_id, i.invoice_number::text, i.issued_at,
  i.total_amount::text as total_amount, coalesce(d.currency, 'LKR') as currency,
  coalesce(d.patient_name, p.full_name)::text as patient_name,
  (case when d.invoice_id is not null then d.patient_number else p.patient_number end)::text as patient_number,
  d.invoice_id is not null as managed,
  case when d.invoice_id is null then null else coalesce(pay.amount, 0)::text end as paid_amount,
  case when d.invoice_id is null then null else (i.total_amount - coalesce(pay.amount, 0))::text end as balance,
  case when d.invoice_id is null then i.status::text
    when coalesce(pay.amount, 0) >= i.total_amount then 'paid'
    when coalesce(pay.amount, 0) > 0 then 'partially_paid' else 'unpaid' end as status
from public.invoices i
left join public.billing_invoice_details d on d.invoice_id = i.id and d.clinic_id = i.clinic_id
left join public.patients p on p.id = i.patient_id and p.clinic_id = i.clinic_id
left join lateral (select sum(amount) as amount from public.billing_payments where invoice_id = i.id) pay on true;
revoke all on public.billing_invoice_rows from public, anon, authenticated;

create function public.clinic_billing_list(p_clinic_id uuid, p_from timestamptz, p_to timestamptz)
returns setof public.billing_invoice_rows
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.clinic_billing_access(p_clinic_id);
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '366 days' then
    raise exception using errcode = '22023', message = 'Choose an invoice date range of up to 366 days.';
  end if;
  return query select * from public.billing_invoice_rows
    where clinic_id = p_clinic_id and issued_at >= p_from and issued_at < p_to
    order by issued_at desc, id;
end;
$$;

create function public.clinic_billing_options(p_clinic_id uuid, p_kind text, p_search text default '')
returns table (id uuid, label text, detail text, price text)
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.clinic_billing_access(p_clinic_id);
  if p_kind = 'patients' then
    return query select p.id, p.full_name::text, p.patient_number::text, null::text
      from public.patients p where p.clinic_id = p_clinic_id
        and strpos(lower(concat_ws(' ', p.full_name, p.patient_number, p.phone)), lower(coalesce(p_search, ''))) > 0
      order by p.full_name, p.id limit 50;
  elsif p_kind = 'services' then
    if exists (select 1 from public.services s where s.clinic_id = p_clinic_id and s.is_active
      and (s.price is null or s.price < 0 or s.price > 9999999999.99 or s.price <> trunc(s.price, 2))) then
      raise exception using errcode = '22023', message = 'An active service has an invalid price. Ask an administrator to correct the service catalogue.';
    end if;
    return query select s.id, s.name::text, s.description::text, round(s.price, 2)::text
      from public.services s where s.clinic_id = p_clinic_id and s.is_active
        and strpos(lower(s.name), lower(coalesce(p_search, ''))) > 0
      order by s.name, s.id limit 50;
  else
    raise exception using errcode = '22023', message = 'Invalid billing directory.';
  end if;
end;
$$;

create function public.clinic_billing_create(p_clinic_id uuid, p_request_key uuid, p_patient_id uuid, p_items jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  existing public.billing_invoice_details%rowtype;
  patient public.patients%rowtype;
  clinic public.clinics%rowtype;
  service public.services%rowtype;
  item jsonb;
  lines jsonb := '[]'::jsonb;
  payload jsonb := jsonb_build_object('patient_id', p_patient_id, 'items', p_items);
  total numeric := 0;
  quantity integer;
  number text;
  sequence_number bigint;
  result_id uuid;
begin
  perform public.clinic_billing_access(p_clinic_id);
  select * into clinic from public.clinics where id = p_clinic_id for update;
  if p_request_key is null then
    raise exception using errcode = '22023', message = 'A request key is required.';
  end if;
  select * into existing from public.billing_invoice_details where clinic_id = p_clinic_id and request_key = p_request_key;
  if found then
    if existing.request_payload is distinct from payload then
      raise exception using errcode = '40001', message = 'This request key was already used for a different invoice.';
    end if;
    return existing.invoice_id;
  end if;
  select * into patient from public.patients where id = p_patient_id and clinic_id = p_clinic_id for share;
  if not found then
    raise exception using errcode = '22023', message = 'Select a patient from this clinic.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception using errcode = '22023', message = 'Add between 1 and 50 invoice items.';
  end if;
  if jsonb_array_length(p_items) not between 1 and 50 then
    raise exception using errcode = '22023', message = 'Add between 1 and 50 invoice items.';
  end if;
  for item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(item) <> 'object'
      or coalesce(item->>'service_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or coalesce(item->>'quantity', '') !~ '^[1-9][0-9]{0,2}$'
      or coalesce(item->>'expected_unit_price', '') !~ '^(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?$' then
      raise exception using errcode = '22023', message = 'Each item needs a service, quantity from 1 to 999, and a valid price.';
    end if;
    select * into service from public.services where id = (item->>'service_id')::uuid
      and clinic_id = p_clinic_id and is_active for share;
    if not found or service.price is null or service.price < 0 or service.price > 9999999999.99
      or service.price <> trunc(service.price, 2) then
      raise exception using errcode = '22023', message = 'A selected service is unavailable or has an invalid price.';
    end if;
    if service.price <> (item->>'expected_unit_price')::numeric then
      raise exception using errcode = '40001', message = 'A service price changed. Refresh the service prices and review the invoice before saving.';
    end if;
    quantity := (item->>'quantity')::integer;
    total := total + service.price * quantity;
    if total > 9999999999.99 then
      raise exception using errcode = '22023', message = 'The invoice total exceeds the supported limit.';
    end if;
    lines := lines || jsonb_build_object('service_id', service.id, 'description', service.name,
      'quantity', quantity, 'unit_price', service.price);
  end loop;
  loop
    sequence_number := nextval('public.billing_invoice_number_seq');
    number := 'INV' || lpad(sequence_number::text, greatest(6, length(sequence_number::text)), '0');
    exit when not exists (select 1 from public.invoices where invoice_number = number);
  end loop;
  insert into public.invoices (clinic_id, patient_id, invoice_number, total_amount, status, issued_at)
    values (p_clinic_id, p_patient_id, number, total, case when total = 0 then 'paid' else 'unpaid' end, now())
    returning id into result_id;
  insert into public.billing_invoice_details (invoice_id, clinic_id, request_key, request_payload, created_by,
    clinic_name, clinic_email, clinic_phone, clinic_address, patient_name, patient_number)
    values (result_id, p_clinic_id, p_request_key, payload, auth.uid(),
      clinic.name, clinic.email, clinic.phone, clinic.address, patient.full_name, patient.patient_number);
  insert into public.billing_invoice_items (invoice_id, position, service_id, description, quantity, unit_price)
    select result_id, ordinality::integer, (value->>'service_id')::uuid, value->>'description',
      (value->>'quantity')::integer, (value->>'unit_price')::numeric
    from jsonb_array_elements(lines) with ordinality;
  return result_id;
end;
$$;

create function public.clinic_billing_payment(
  p_clinic_id uuid, p_invoice_id uuid, p_request_key uuid, p_amount text, p_method text, p_reference text
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  existing public.billing_payments%rowtype;
  invoice public.invoices%rowtype;
  amount numeric;
  paid numeric;
  result_id uuid;
begin
  perform public.clinic_billing_access(p_clinic_id);
  perform 1 from public.clinics where id = p_clinic_id for update;
  if p_invoice_id is null or p_request_key is null or p_amount is null or p_amount !~ '^(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?$'
    or p_method is null or p_method not in ('cash', 'card', 'bank_transfer') or length(coalesce(p_reference, '')) > 120 then
    raise exception using errcode = '22023', message = 'Enter a valid payment amount, method and reference.';
  end if;
  amount := p_amount::numeric;
  if amount <= 0 then
    raise exception using errcode = '22023', message = 'Payment must be greater than zero.';
  end if;
  select * into existing from public.billing_payments where clinic_id = p_clinic_id and request_key = p_request_key;
  if found then
    if existing.invoice_id <> p_invoice_id or existing.amount <> amount or existing.method <> p_method
      or existing.reference is distinct from nullif(trim(p_reference), '') then
      raise exception using errcode = '40001', message = 'This request key was already used for a different payment.';
    end if;
    return existing.id;
  end if;
  select i.* into invoice from public.invoices i join public.billing_invoice_details d on d.invoice_id = i.id
    where i.id = p_invoice_id and i.clinic_id = p_clinic_id and d.clinic_id = p_clinic_id;
  if not found then
    raise exception using errcode = '22023', message = 'Payments can only be recorded for invoices created in the new billing workflow.';
  end if;
  select coalesce(sum(p.amount), 0) into paid from public.billing_payments p where invoice_id = p_invoice_id;
  if amount > invoice.total_amount - paid then
    raise exception using errcode = '22023', message = 'Payment exceeds the current outstanding balance. Refresh the invoice and try again.';
  end if;
  insert into public.billing_payments (clinic_id, invoice_id, request_key, amount, method, reference, recorded_by)
    values (p_clinic_id, p_invoice_id, p_request_key, amount, p_method, nullif(trim(p_reference), ''), auth.uid())
    returning id into result_id;
  update public.invoices set status = case when paid + amount = total_amount then 'paid' else 'partially_paid' end
    where id = p_invoice_id and clinic_id = p_clinic_id;
  return result_id;
end;
$$;

create function public.clinic_billing_detail(p_clinic_id uuid, p_invoice_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare result jsonb;
begin
  perform public.clinic_billing_access(p_clinic_id);
  select jsonb_build_object(
    'invoice', to_jsonb(r),
    'clinic', jsonb_build_object('name', coalesce(d.clinic_name, c.name),
      'email', case when r.managed then d.clinic_email else c.email end,
      'phone', case when r.managed then d.clinic_phone else c.phone end,
      'address', case when r.managed then d.clinic_address else c.address end),
    'items', case when r.managed then coalesce((select jsonb_agg(jsonb_build_object(
      'id', id, 'description', description, 'quantity', quantity, 'unit_price', unit_price::text, 'line_total', line_total::text)
      order by position) from public.billing_invoice_items where invoice_id = r.id), '[]'::jsonb) else null end,
    'payments', case when r.managed then coalesce((select jsonb_agg(jsonb_build_object(
      'id', id, 'amount', amount::text, 'method', method, 'reference', reference, 'received_at', received_at)
      order by received_at, id) from public.billing_payments where invoice_id = r.id), '[]'::jsonb) else null end
  ) into result from public.billing_invoice_rows r
    join public.clinics c on c.id = r.clinic_id
    left join public.billing_invoice_details d on d.invoice_id = r.id
    where r.clinic_id = p_clinic_id and r.id = p_invoice_id;
  if result is null then
    raise exception using errcode = 'P0002', message = 'Invoice not found.';
  end if;
  return result;
end;
$$;

revoke all on function public.clinic_billing_list(uuid, timestamptz, timestamptz) from public, anon;
revoke all on function public.clinic_billing_options(uuid, text, text) from public, anon;
revoke all on function public.clinic_billing_create(uuid, uuid, uuid, jsonb) from public, anon;
revoke all on function public.clinic_billing_payment(uuid, uuid, uuid, text, text, text) from public, anon;
revoke all on function public.clinic_billing_detail(uuid, uuid) from public, anon;
grant execute on function public.clinic_billing_list(uuid, timestamptz, timestamptz) to authenticated;
grant execute on function public.clinic_billing_options(uuid, text, text) to authenticated;
grant execute on function public.clinic_billing_create(uuid, uuid, uuid, jsonb) to authenticated;
grant execute on function public.clinic_billing_payment(uuid, uuid, uuid, text, text, text) to authenticated;
grant execute on function public.clinic_billing_detail(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
