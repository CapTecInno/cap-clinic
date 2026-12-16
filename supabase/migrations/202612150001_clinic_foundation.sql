-- Each clinic uses its own Supabase project. No account receives access merely
-- by signing up; the operator provisions the first administrator separately.
do $$
begin
  if exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname in ('staff_profiles', 'clinic_settings', 'patients', 'doctors', 'appointments', 'invoices', 'payments', 'invoice_balances', 'clinics', 'clinic_members')
  ) or exists (
    select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typname in ('staff_role', 'appointment_status', 'invoice_status')
  ) or exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('has_staff_role', 'check_payment', 'clinic_dashboard', 'admin_update_staff')
  ) then
    raise exception 'Foundation migration requires an empty clinic schema. Do not run it over existing clinic tables.';
  end if;
end;
$$;

create extension if not exists btree_gist;

create type public.staff_role as enum ('administrator', 'doctor', 'receptionist');
create type public.appointment_status as enum ('scheduled', 'confirmed', 'completed', 'cancelled');
create type public.invoice_status as enum ('draft', 'issued', 'void');

create table public.staff_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (length(trim(full_name)) > 0),
  role public.staff_role not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create function public.has_staff_role(allowed_roles public.staff_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.staff_profiles
    where user_id = auth.uid() and active and role = any(allowed_roles)
  );
$$;

revoke all on function public.has_staff_role(public.staff_role[]) from public;
grant execute on function public.has_staff_role(public.staff_role[]) to authenticated;

create table public.clinic_settings (
  id boolean primary key default true check (id),
  clinic_name text not null check (length(trim(clinic_name)) > 0),
  address text not null default '',
  phone text not null default '',
  currency text not null default 'LKR' check (currency = 'LKR'),
  updated_at timestamptz not null default now()
);

insert into public.clinic_settings (id, clinic_name) values (true, 'Cap Clinic');

create table public.patients (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (length(trim(full_name)) > 0),
  date_of_birth date,
  phone text not null default '',
  email text not null default '',
  address text not null default '',
  created_at timestamptz not null default now()
);

create table public.doctors (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (length(trim(full_name)) > 0),
  specialty text not null default '',
  phone text not null default '',
  email text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id),
  doctor_id uuid not null references public.doctors(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status public.appointment_status not null default 'scheduled',
  reason text not null default '',
  created_at timestamptz not null default now(),
  unique (id, patient_id),
  check (ends_at > starts_at),
  exclude using gist (
    doctor_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status <> 'cancelled')
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id),
  appointment_id uuid,
  description text not null check (length(trim(description)) > 0),
  amount_cents bigint not null check (amount_cents between 1 and 100000000000),
  status public.invoice_status not null default 'issued',
  created_at timestamptz not null default now(),
  foreign key (appointment_id, patient_id) references public.appointments(id, patient_id)
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id),
  amount_cents bigint not null check (amount_cents between 1 and 100000000000),
  method text not null check (method in ('cash', 'card', 'bank_transfer')),
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);

-- Lock the invoice before summing payments so concurrent requests cannot overpay.
create function public.check_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  invoice_amount bigint;
  invoice_state public.invoice_status;
  paid numeric;
begin
  if not public.has_staff_role(array['administrator', 'receptionist']::public.staff_role[]) then
    raise exception 'Office staff access required';
  end if;
  select amount_cents, status into invoice_amount, invoice_state
  from public.invoices where id = new.invoice_id for update;
  if not found or invoice_state <> 'issued' then
    raise exception 'Payments require an issued invoice';
  end if;
  select coalesce(sum(amount_cents), 0) into paid
  from public.payments where invoice_id = new.invoice_id;
  if paid + new.amount_cents > invoice_amount then
    raise exception 'Payment exceeds the outstanding balance';
  end if;
  if new.created_by is distinct from auth.uid() then
    raise exception 'Payment creator must be the current user';
  end if;
  return new;
end;
$$;
revoke all on function public.check_payment() from public;
create trigger payment_balance_check before insert on public.payments
for each row execute function public.check_payment();

alter table public.staff_profiles enable row level security;
alter table public.clinic_settings enable row level security;
alter table public.patients enable row level security;
alter table public.doctors enable row level security;
alter table public.appointments enable row level security;
alter table public.invoices enable row level security;
alter table public.payments enable row level security;

create policy "Staff can read their own profile" on public.staff_profiles
for select to authenticated using (user_id = auth.uid() or public.has_staff_role(array['administrator']::public.staff_role[]));

create policy "Staff can read settings" on public.clinic_settings
for select to authenticated using (public.has_staff_role(array['administrator', 'doctor', 'receptionist']::public.staff_role[]));
create policy "Administrators can update settings" on public.clinic_settings
for update to authenticated using (public.has_staff_role(array['administrator']::public.staff_role[]))
with check (public.has_staff_role(array['administrator']::public.staff_role[]));

create policy "Staff can read patients" on public.patients
for select to authenticated using (public.has_staff_role(array['administrator', 'doctor', 'receptionist']::public.staff_role[]));
create policy "Office staff can add patients" on public.patients
for insert to authenticated with check (public.has_staff_role(array['administrator', 'receptionist']::public.staff_role[]));
create policy "Office staff can update patients" on public.patients
for update to authenticated using (public.has_staff_role(array['administrator', 'receptionist']::public.staff_role[]))
with check (public.has_staff_role(array['administrator', 'receptionist']::public.staff_role[]));

create policy "Staff can read doctors" on public.doctors
for select to authenticated using (public.has_staff_role(array['administrator', 'doctor', 'receptionist']::public.staff_role[]));
create policy "Administrators can add doctors" on public.doctors
for insert to authenticated with check (public.has_staff_role(array['administrator']::public.staff_role[]));
create policy "Administrators can update doctors" on public.doctors
for update to authenticated using (public.has_staff_role(array['administrator']::public.staff_role[]))
with check (public.has_staff_role(array['administrator']::public.staff_role[]));

create policy "Staff can read appointments" on public.appointments
for select to authenticated using (public.has_staff_role(array['administrator', 'doctor', 'receptionist']::public.staff_role[]));
create policy "Office staff can add appointments" on public.appointments
for insert to authenticated with check (public.has_staff_role(array['administrator', 'receptionist']::public.staff_role[]));
create policy "Office staff can update appointments" on public.appointments
for update to authenticated using (public.has_staff_role(array['administrator', 'receptionist']::public.staff_role[]))
with check (public.has_staff_role(array['administrator', 'receptionist']::public.staff_role[]));

create policy "Office staff can read invoices" on public.invoices
for select to authenticated using (public.has_staff_role(array['administrator', 'receptionist']::public.staff_role[]));
create policy "Office staff can add invoices" on public.invoices
for insert to authenticated with check (public.has_staff_role(array['administrator', 'receptionist']::public.staff_role[]));

create policy "Office staff can read payments" on public.payments
for select to authenticated using (public.has_staff_role(array['administrator', 'receptionist']::public.staff_role[]));
create policy "Office staff can add payments" on public.payments
for insert to authenticated with check (public.has_staff_role(array['administrator', 'receptionist']::public.staff_role[]));

revoke all on public.staff_profiles, public.clinic_settings, public.patients,
  public.doctors, public.appointments, public.invoices, public.payments from anon, authenticated;
grant select on public.staff_profiles to authenticated;
grant select, update on public.clinic_settings to authenticated;
grant select, insert, update on public.patients, public.doctors, public.appointments to authenticated;
grant select on public.invoices, public.payments to authenticated;
grant insert (patient_id, appointment_id, description, amount_cents, status) on public.invoices to authenticated;
grant insert (invoice_id, amount_cents, method) on public.payments to authenticated;

create view public.invoice_balances with (security_invoker = true) as
select i.id, i.patient_id, i.description, i.amount_cents, i.status, i.created_at,
  coalesce(sum(p.amount_cents), 0)::bigint as paid_cents
from public.invoices i left join public.payments p on p.invoice_id = i.id
group by i.id;
grant select on public.invoice_balances to authenticated;

create function public.clinic_dashboard(p_timezone text)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  day_start timestamptz;
  day_end timestamptz;
  revenue bigint;
begin
  if not public.has_staff_role(array['administrator', 'doctor', 'receptionist']::public.staff_role[]) then
    raise exception 'Active staff access required';
  end if;
  day_start := date_trunc('day', now() at time zone p_timezone) at time zone p_timezone;
  day_end := (date_trunc('day', now() at time zone p_timezone) + interval '1 day') at time zone p_timezone;
  if public.has_staff_role(array['administrator', 'receptionist']::public.staff_role[]) then
    select coalesce(sum(amount_cents), 0) into revenue
    from public.payments where created_at >= day_start and created_at < day_end;
  end if;
  return jsonb_build_object(
    'patients', (select count(*) from public.patients),
    'doctors', (select count(*) from public.doctors where active),
    'appointments', (select count(*) from public.appointments where starts_at >= day_start and starts_at < day_end),
    'scheduled', (select count(*) from public.appointments where starts_at >= day_start and starts_at < day_end and status in ('scheduled', 'confirmed')),
    'completed', (select count(*) from public.appointments where starts_at >= day_start and starts_at < day_end and status = 'completed'),
    'cancelled', (select count(*) from public.appointments where starts_at >= day_start and starts_at < day_end and status = 'cancelled'),
    'revenue_cents', revenue
  );
end;
$$;
revoke all on function public.clinic_dashboard(text) from public;
grant execute on function public.clinic_dashboard(text) to authenticated;

create function public.admin_update_staff(target_user uuid, new_role public.staff_role, new_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_profile public.staff_profiles%rowtype;
begin
  perform pg_advisory_xact_lock(73584231);
  if not public.has_staff_role(array['administrator']::public.staff_role[]) then
    raise exception 'Administrator access required';
  end if;
  if target_user is null or new_role is null or new_active is null then
    raise exception 'Staff member, role, and status are required';
  end if;
  select * into old_profile from public.staff_profiles where user_id = target_user for update;
  if not found then
    raise exception 'Staff member not found';
  end if;
  if target_user = auth.uid() and (new_role <> 'administrator' or not new_active) then
    raise exception 'You cannot remove your own administrator access';
  end if;
  if old_profile.role = 'administrator' and old_profile.active
      and (new_role <> 'administrator' or not new_active)
      and (select count(*) from public.staff_profiles where role = 'administrator' and active) <= 1 then
    raise exception 'The clinic must have at least one active administrator';
  end if;
  update public.staff_profiles set role = new_role, active = new_active where user_id = target_user;
end;
$$;
revoke all on function public.admin_update_staff(uuid, public.staff_role, boolean) from public;
grant execute on function public.admin_update_staff(uuid, public.staff_role, boolean) to authenticated;
