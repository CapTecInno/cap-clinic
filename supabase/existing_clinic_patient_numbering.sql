-- Apply only to the existing clinic-scoped schema, after backing up and
-- checking for duplicate (clinic_id, patient_number) values.
begin;

create table public.patient_numbering_settings (
  clinic_id uuid primary key references public.clinics(id) on delete cascade,
  prefix text not null default 'PT' check (prefix ~ '^[A-Za-z0-9_-]{1,20}$'),
  number_width integer not null default 4 check (number_width between 1 and 12),
  next_number bigint not null default 1 check (next_number between 1 and 999999999999999999)
);

alter table public.patient_numbering_settings enable row level security;
revoke all on public.patient_numbering_settings from public, anon, authenticated;

create unique index patient_clinic_number_unique on public.patients (clinic_id, patient_number);

create function public.patient_number_available(
  p_clinic_id uuid, p_prefix text, p_width integer, p_start bigint
) returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  candidate bigint := p_start;
  formatted text;
begin
  loop
    if candidate >= 999999999999999999 then
      raise exception 'Patient numbering sequence exhausted';
    end if;
    formatted := p_prefix || pg_catalog.lpad(candidate::text, greatest(p_width, length(candidate::text)), '0');
    exit when not exists (
      select 1 from public.patients
      where clinic_id = p_clinic_id and patient_number = formatted
    );
    candidate := candidate + 1;
  end loop;
  return candidate;
end;
$$;
revoke all on function public.patient_number_available(uuid, text, integer, bigint) from public, anon, authenticated;

create function public.get_patient_numbering(p_clinic_id uuid)
returns table (prefix text, number_width integer, preview text)
language plpgsql security definer set search_path = ''
as $$
declare
  v_prefix text;
  v_width integer;
  v_next bigint;
begin
  if not exists (
    select 1 from public.clinic_members
    where clinic_id = p_clinic_id and user_id = auth.uid()
      and role::text in ('owner', 'admin', 'receptionist')
  ) then
    raise exception 'Not authorized to access patient numbering';
  end if;

  select s.prefix, s.number_width, s.next_number into v_prefix, v_width, v_next
  from public.patient_numbering_settings s where s.clinic_id = p_clinic_id;
  if not found then
    v_prefix := 'PT'; v_width := 4; v_next := 1;
  end if;
  v_next := public.patient_number_available(p_clinic_id, v_prefix, v_width, v_next);
  return query select v_prefix, v_width,
    v_prefix || pg_catalog.lpad(v_next::text, greatest(v_width, length(v_next::text)), '0');
end;
$$;
revoke all on function public.get_patient_numbering(uuid) from public, anon;
grant execute on function public.get_patient_numbering(uuid) to authenticated;

create function public.set_patient_numbering(p_clinic_id uuid, p_prefix text, p_number_width integer)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.clinic_members
    where clinic_id = p_clinic_id and user_id = auth.uid()
      and role::text in ('owner', 'admin')
  ) then
    raise exception 'Only clinic administrators can change patient numbering';
  end if;
  if p_prefix is null or p_prefix !~ '^[A-Za-z0-9_-]{1,20}$'
     or p_number_width is null or p_number_width not between 1 and 12 then
    raise exception 'Invalid patient numbering format';
  end if;

  insert into public.patient_numbering_settings (clinic_id, prefix, number_width)
  values (p_clinic_id, p_prefix, p_number_width)
  on conflict (clinic_id) do update
  set prefix = excluded.prefix, number_width = excluded.number_width;
end;
$$;
revoke all on function public.set_patient_numbering(uuid, text, integer) from public, anon;
grant execute on function public.set_patient_numbering(uuid, text, integer) to authenticated;

create function public.assign_patient_number()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  settings public.patient_numbering_settings%rowtype;
  candidate bigint;
begin
  insert into public.patient_numbering_settings (clinic_id)
  values (new.clinic_id) on conflict (clinic_id) do nothing;
  select * into strict settings from public.patient_numbering_settings
  where clinic_id = new.clinic_id for update;
  candidate := public.patient_number_available(new.clinic_id, settings.prefix, settings.number_width, settings.next_number);
  new.patient_number := settings.prefix || pg_catalog.lpad(candidate::text, greatest(settings.number_width, length(candidate::text)), '0');
  update public.patient_numbering_settings set next_number = candidate + 1
  where clinic_id = new.clinic_id;
  return new;
end;
$$;
revoke all on function public.assign_patient_number() from public, anon, authenticated;

create trigger assign_patient_number_before_insert
before insert on public.patients
for each row execute function public.assign_patient_number();

commit;
