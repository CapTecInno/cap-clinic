-- Existing clinic-scoped schema ONLY. Back up and test on a development copy.
-- Status-only CHECK constraints are replaced by validation in the write RPC.
-- Historical statuses and unknown durations are preserved, not guessed.
begin;

do $$
declare
  status_column smallint;
  item record;
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'appointments'
      and column_name = 'appointment_date' and data_type = 'timestamp with time zone'
  ) then
    raise exception 'Expected appointments.appointment_date to be timestamptz. Review schema before applying.';
  end if;
  select attnum into strict status_column from pg_attribute
  where attrelid = 'public.appointments'::regclass and attname = 'status';
  for item in select conname, conkey from pg_constraint
    where conrelid = 'public.appointments'::regclass and contype = 'c'
      and status_column = any(conkey)
  loop
    if item.conkey <> array[status_column] then
      raise exception 'A multi-column status constraint requires manual review: %', item.conname;
    end if;
    execute format('alter table public.appointments drop constraint %I', item.conname);
  end loop;
end;
$$;

alter table public.appointments alter column status drop default;
alter table public.appointments alter column status type text using status::text;
alter table public.appointments alter column status set default 'scheduled';
alter table public.appointments
  add column duration_minutes integer check (duration_minutes between 5 and 480),
  add column schedule_version integer not null default 1;

create index appointments_clinic_date_idx on public.appointments (clinic_id, appointment_date, id);

-- Only the checked RPC below may write appointments through the public API.
revoke insert, update, delete on public.appointments from public, anon, authenticated;

do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated'] loop
    if has_any_column_privilege(api_role, 'public.appointments', 'INSERT')
      or has_any_column_privilege(api_role, 'public.appointments', 'UPDATE')
      or has_table_privilege(api_role, 'public.appointments', 'DELETE') then
      raise exception 'Inherited or column-level appointment write grants for % need manual review before applying this script.', api_role;
    end if;
  end loop;
end;
$$;

create function public.clinic_appointment_access(p_clinic_id uuid, p_write boolean default false)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.clinic_members
    where clinic_id = p_clinic_id and user_id = auth.uid()
      and (role::text in ('owner', 'admin', 'receptionist')
        or (not p_write and role::text = 'doctor'))
  ) then
    raise exception using errcode = '42501', message = 'You do not have permission to access these appointments.';
  end if;
end;
$$;
revoke all on function public.clinic_appointment_access(uuid, boolean) from public, anon, authenticated;

create function public.clinic_appointment_list(p_clinic_id uuid, p_from timestamptz, p_to timestamptz)
returns table (
  id uuid, patient_id uuid, doctor_id uuid, appointment_date timestamptz,
  duration_minutes integer, status text, reason text, schedule_version integer,
  patient_name text, patient_number text, patient_phone text, doctor_name text
) language plpgsql security definer set search_path = ''
as $$
begin
  perform public.clinic_appointment_access(p_clinic_id);
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '32 days' then
    raise exception using errcode = '22023', message = 'Choose a date range of up to 32 days.';
  end if;
  return query
    select a.id, a.patient_id, a.doctor_id, a.appointment_date,
      a.duration_minutes, a.status::text, a.reason::text, a.schedule_version,
      p.full_name::text, p.patient_number::text, p.phone::text, d.full_name::text
    from public.appointments a
    left join public.patients p on p.id = a.patient_id and p.clinic_id = a.clinic_id
    left join public.doctors d on d.id = a.doctor_id and d.clinic_id = a.clinic_id
    where a.clinic_id = p_clinic_id and a.appointment_date >= p_from and a.appointment_date < p_to
    order by a.appointment_date, a.id;
end;
$$;

create function public.clinic_appointment_options(p_clinic_id uuid, p_kind text, p_search text default '')
returns table (id uuid, label text, detail text)
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.clinic_appointment_access(p_clinic_id);
  if p_kind = 'patients' then
    return query select p.id, p.full_name::text,
      concat_ws(' / ', p.patient_number, nullif(p.phone, ''))
      from public.patients p where p.clinic_id = p_clinic_id
        and strpos(lower(concat_ws(' ', p.full_name, p.patient_number, p.phone)), lower(coalesce(p_search, ''))) > 0
      order by p.full_name, p.id limit 50;
  elsif p_kind = 'doctors' then
    return query select d.id, d.full_name::text, d.specialization::text
      from public.doctors d where d.clinic_id = p_clinic_id
        and strpos(lower(d.full_name), lower(coalesce(p_search, ''))) > 0
      order by d.full_name, d.id limit 50;
  else
    raise exception using errcode = '22023', message = 'Invalid directory.';
  end if;
end;
$$;

create function public.clinic_appointment_transition(p_previous text, p_next text, p_start timestamptz)
returns void language plpgsql set search_path = ''
as $$
begin
  p_previous := coalesce(p_previous, '');
  if p_previous in ('completed', 'cancelled', 'no_show') then
    raise exception using errcode = '22023', message = 'This appointment is closed. Create a new booking instead.';
  end if;
  if p_next is null or p_next not in ('scheduled', 'confirmed', 'checked_in', 'in_progress', 'completed', 'cancelled', 'no_show') then
    raise exception using errcode = '22023', message = 'Invalid appointment status.';
  end if;
  if p_next is distinct from p_previous and not (
    (p_previous in ('scheduled', 'confirmed') and p_next in ('confirmed', 'checked_in', 'cancelled', 'no_show'))
    or (p_previous = 'checked_in' and p_next in ('in_progress', 'cancelled', 'no_show'))
    or (p_previous = 'in_progress' and p_next in ('completed', 'cancelled'))
    or (coalesce(p_previous, '') not in ('scheduled', 'confirmed', 'checked_in', 'in_progress', 'completed', 'cancelled', 'no_show')
      and p_next in ('scheduled', 'confirmed', 'cancelled'))
  ) then
    raise exception using errcode = '22023', message = 'This status change is not allowed.';
  end if;
  if p_next in ('checked_in', 'in_progress', 'completed', 'no_show') and p_start > now() then
    raise exception using errcode = '22023', message = 'This action is available once the appointment starts.';
  end if;
end;
$$;
revoke all on function public.clinic_appointment_transition(text, text, timestamptz) from public, anon, authenticated;

create function public.clinic_appointment_save(
  p_clinic_id uuid, p_id uuid, p_version integer, p_patient_id uuid,
  p_doctor_id uuid, p_start timestamptz, p_duration integer, p_status text, p_reason text
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  previous public.appointments%rowtype;
  result_id uuid;
  conflict_row record;
begin
  perform public.clinic_appointment_access(p_clinic_id, true);
  -- Serialize all bookings in a clinic BEFORE reading conflicts or versions.
  perform 1 from public.clinics where id = p_clinic_id for update;
  if p_id is not null then
    select * into previous from public.appointments where id = p_id and clinic_id = p_clinic_id;
    if not found then
      raise exception using errcode = 'P0002', message = 'Appointment not found.';
    end if;
    if p_version is distinct from previous.schedule_version then
      raise exception using errcode = '40001', message = 'This appointment changed. Refresh and try again.';
    end if;
  end if;
  if p_start is null or not isfinite(p_start) or p_duration is null or p_duration not between 5 and 480
    or p_patient_id is null or p_doctor_id is null or p_status is null
    or p_status not in ('scheduled', 'confirmed', 'checked_in', 'in_progress', 'completed', 'cancelled', 'no_show')
    or length(coalesce(p_reason, '')) > 2000 then
    raise exception using errcode = '22023', message = 'Enter a patient, doctor, valid date, duration (5-480 minutes) and status.';
  end if;
  if not exists (select 1 from public.patients where id = p_patient_id and clinic_id = p_clinic_id)
    or not exists (select 1 from public.doctors where id = p_doctor_id and clinic_id = p_clinic_id) then
    raise exception using errcode = '22023', message = 'The patient and doctor must belong to this clinic.';
  end if;
  if p_start < now() and (p_id is null or p_start is distinct from previous.appointment_date) then
    raise exception using errcode = '22023', message = 'New and rescheduled appointments must be in the future.';
  end if;
  if p_id is null and p_status not in ('scheduled', 'confirmed') then
    raise exception using errcode = '22023', message = 'New appointments must be scheduled or confirmed.';
  end if;
  if p_id is not null then
    perform public.clinic_appointment_transition(previous.status, p_status, p_start);
  end if;

  if p_status not in ('cancelled', 'no_show', 'completed') then
    select a.duration_minutes into conflict_row from public.appointments a
    where a.clinic_id = p_clinic_id and (p_id is null or a.id <> p_id)
      and coalesce(a.status::text, '') not in ('cancelled', 'no_show', 'completed')
      and (a.doctor_id = p_doctor_id or a.patient_id = p_patient_id)
      and (
        (a.duration_minutes is not null
          and a.appointment_date < p_start + p_duration * interval '1 minute'
          and a.appointment_date + a.duration_minutes * interval '1 minute' > p_start)
        or (a.duration_minutes is null
          and a.appointment_date < p_start + p_duration * interval '1 minute')
      )
    limit 1;
    if found then
      if conflict_row.duration_minutes is null then
        raise exception using errcode = '23P01', message = 'An earlier appointment for this doctor or patient has no duration. Set its duration before booking this slot.';
      end if;
      raise exception using errcode = '23P01', message = 'The doctor or patient already has an appointment at this time. Choose another slot.';
    end if;
  end if;
  if p_id is null then
    insert into public.appointments (clinic_id, patient_id, doctor_id, appointment_date, duration_minutes, status, reason)
    values (p_clinic_id, p_patient_id, p_doctor_id, p_start, p_duration, p_status, nullif(trim(p_reason), ''))
    returning id into result_id;
  else
    update public.appointments set patient_id = p_patient_id, doctor_id = p_doctor_id,
      appointment_date = p_start, duration_minutes = p_duration, status = p_status,
      reason = nullif(trim(p_reason), ''), schedule_version = schedule_version + 1
      where id = p_id and clinic_id = p_clinic_id returning id into result_id;
  end if;
  return result_id;
end;
$$;

create function public.clinic_appointment_status(p_clinic_id uuid, p_id uuid, p_version integer, p_status text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  previous public.appointments%rowtype;
begin
  perform public.clinic_appointment_access(p_clinic_id, true);
  perform 1 from public.clinics where id = p_clinic_id for update;
  select * into previous from public.appointments where id = p_id and clinic_id = p_clinic_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Appointment not found.';
  end if;
  if p_version is distinct from previous.schedule_version then
    raise exception using errcode = '40001', message = 'This appointment changed. Refresh and try again.';
  end if;
  perform public.clinic_appointment_transition(previous.status, p_status, previous.appointment_date);
  update public.appointments set status = p_status, schedule_version = schedule_version + 1
  where id = p_id and clinic_id = p_clinic_id;
  return p_id;
end;
$$;

revoke all on function public.clinic_appointment_list(uuid, timestamptz, timestamptz) from public, anon;
revoke all on function public.clinic_appointment_options(uuid, text, text) from public, anon;
revoke all on function public.clinic_appointment_save(uuid, uuid, integer, uuid, uuid, timestamptz, integer, text, text) from public, anon;
revoke all on function public.clinic_appointment_status(uuid, uuid, integer, text) from public, anon;
grant execute on function public.clinic_appointment_list(uuid, timestamptz, timestamptz) to authenticated;
grant execute on function public.clinic_appointment_options(uuid, text, text) to authenticated;
grant execute on function public.clinic_appointment_save(uuid, uuid, integer, uuid, uuid, timestamptz, integer, text, text) to authenticated;
grant execute on function public.clinic_appointment_status(uuid, uuid, integer, text) to authenticated;

notify pgrst, 'reload schema';
commit;
