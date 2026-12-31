-- One-time upgrade AFTER existing_clinic_doctor_availability.sql.
-- New and rescheduled appointments require configured weekly hours.
-- Existing appointments are preserved; test on a development copy first.
begin;

create table public.doctor_schedules (
 doctor_id uuid primary key references public.doctors(id) on delete cascade,
 clinic_id uuid not null references public.clinics(id),
 timezone text not null default 'Asia/Colombo' check(timezone='Asia/Colombo'),
 version integer not null,
 updated_at timestamptz not null default now(),
 updated_by uuid not null
);
create table public.doctor_schedule_hours (
 doctor_id uuid not null references public.doctor_schedules(doctor_id) on delete cascade,
 weekday integer not null check(weekday between 0 and 6),
 start_time time not null,
 end_time time not null,
 primary key(doctor_id,weekday),
 check(start_time<end_time)
);
alter table public.doctor_schedules enable row level security;
alter table public.doctor_schedule_hours enable row level security;
revoke all on public.doctor_schedules,public.doctor_schedule_hours from public,anon,authenticated;

create function public.clinic_doctor_schedule_can_edit(p_clinic_id uuid,p_doctor_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.clinic_is_admin(p_clinic_id) or (
  (public.clinic_access_me(p_clinic_id)->>'role')='doctor' and exists(
   select 1 from public.doctor_accounts where clinic_id=p_clinic_id and doctor_id=p_doctor_id and user_id=auth.uid()));
$$;

create function public.clinic_doctor_schedule_get(p_clinic_id uuid,p_doctor_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare editable boolean; doctor_name text; schedule public.doctor_schedules%rowtype; weekly jsonb;
begin
 editable:=public.clinic_doctor_schedule_can_edit(p_clinic_id,p_doctor_id);
 if not (editable or public.clinic_can(p_clinic_id,'doctors.view') or public.clinic_can(p_clinic_id,'appointments.view')) then
  raise exception using errcode='42501',message='You do not have permission to view doctor schedules.';
 end if;
 select full_name into doctor_name from public.doctors where id=p_doctor_id and clinic_id=p_clinic_id;
 if not found then raise exception using errcode='P0002',message='Doctor not found in this clinic.'; end if;
 select * into schedule from public.doctor_schedules where doctor_id=p_doctor_id and clinic_id=p_clinic_id;
 select coalesce(jsonb_agg(jsonb_build_object('weekday',h.weekday,'start_time',left(h.start_time::text,5),
  'end_time',left(h.end_time::text,5)) order by h.weekday),'[]'::jsonb) into weekly
 from public.doctor_schedule_hours h where h.doctor_id=p_doctor_id;
 return jsonb_build_object('doctor_id',p_doctor_id,'doctor_name',doctor_name,'timezone',coalesce(schedule.timezone,'Asia/Colombo'),
  'version',coalesce(schedule.version,0),'weekly',weekly,'can_edit',editable);
end;
$$;

create function public.clinic_doctor_schedule_save(p_clinic_id uuid,p_doctor_id uuid,p_version integer,p_weekly jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare current_version integer; entry jsonb;
begin
 perform 1 from public.clinics where id=p_clinic_id for update;
 if not public.clinic_doctor_schedule_can_edit(p_clinic_id,p_doctor_id) then
  raise exception using errcode='42501',message='Only administrators or the linked doctor can edit this schedule.';
 end if;
 perform 1 from public.doctors where id=p_doctor_id and clinic_id=p_clinic_id for update;
 if not found then raise exception using errcode='P0002',message='Doctor not found in this clinic.'; end if;
 if p_version is null or p_version<0 or p_weekly is null or jsonb_typeof(p_weekly)<>'array' then
  raise exception using errcode='22023',message='Provide the current schedule version and weekly hours.';
 end if;
 if jsonb_array_length(p_weekly)>7 then
  raise exception using errcode='22023',message='Use at most one time range per weekday.';
 end if;
 for entry in select value from jsonb_array_elements(p_weekly) loop
  if jsonb_typeof(entry)<>'object' then
   raise exception using errcode='22023',message='Provide a weekday, start time and end time for each scheduled day.';
  end if;
  if not entry ?& array['weekday','start_time','end_time'] or (entry-'weekday'-'start_time'-'end_time')<>'{}'::jsonb
   or jsonb_typeof(entry->'weekday')<>'number' or (entry->>'weekday')!~'^[0-6]$'
   or jsonb_typeof(entry->'start_time')<>'string' or (entry->>'start_time')!~'^([01][0-9]|2[0-3]):[0-5][0-9]$'
   or jsonb_typeof(entry->'end_time')<>'string' or (entry->>'end_time')!~'^([01][0-9]|2[0-3]):[0-5][0-9]$' then
   raise exception using errcode='22023',message='Use valid weekdays and 24-hour times (HH:mm).';
  end if;
  if (entry->>'start_time')::time>=(entry->>'end_time')::time then
   raise exception using errcode='22023',message='End time must be later than start time on the same day.';
  end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(p_weekly) item group by item->>'weekday' having count(*)>1) then
  raise exception using errcode='22023',message='Use at most one time range per weekday.';
 end if;
 select version into current_version from public.doctor_schedules where doctor_id=p_doctor_id and clinic_id=p_clinic_id;
 if p_version is distinct from coalesce(current_version,0) then
  raise exception using errcode='40001',message='This schedule changed. Reload before saving.';
 end if;
 insert into public.doctor_schedules(doctor_id,clinic_id,version,updated_at,updated_by)
 values(p_doctor_id,p_clinic_id,p_version+1,clock_timestamp(),auth.uid())
 on conflict(doctor_id) do update set version=excluded.version,updated_at=excluded.updated_at,updated_by=excluded.updated_by;
 delete from public.doctor_schedule_hours where doctor_id=p_doctor_id;
 insert into public.doctor_schedule_hours(doctor_id,weekday,start_time,end_time)
 select p_doctor_id,(item->>'weekday')::integer,(item->>'start_time')::time,(item->>'end_time')::time
 from jsonb_array_elements(p_weekly) item;
 insert into public.clinic_access_audit(clinic_id,actor_id,action,subject)
 values(p_clinic_id,auth.uid(),'doctor_schedule_updated',p_doctor_id::text);
 return public.clinic_doctor_schedule_get(p_clinic_id,p_doctor_id);
end;
$$;

create function public.clinic_appointment_check_doctor_schedule() returns trigger
language plpgsql security definer set search_path='' as $$
declare schedule_timezone text; local_start timestamp; local_end timestamp;
begin
 if new.status::text in ('cancelled','no_show','completed') then return new; end if;
 if tg_op='UPDATE' then
  if coalesce(old.status::text,'') not in ('cancelled','no_show','completed')
   and new.clinic_id is not distinct from old.clinic_id and new.doctor_id is not distinct from old.doctor_id
   and new.appointment_date is not distinct from old.appointment_date and new.duration_minutes is not distinct from old.duration_minutes then
   return new;
  end if;
 end if;
 perform 1 from public.clinics where id=new.clinic_id for update;
 select timezone into schedule_timezone from public.doctor_schedules where doctor_id=new.doctor_id and clinic_id=new.clinic_id;
 if not found then
  raise exception using errcode='22023',message='No weekly schedule is configured for this doctor. Ask an administrator or the doctor to set it.';
 end if;
 if new.appointment_date is null or not isfinite(new.appointment_date) or new.duration_minutes is null or new.duration_minutes not between 5 and 480 then
  raise exception using errcode='22023',message='Provide a valid appointment time and duration (5-480 minutes).';
 end if;
 local_start:=new.appointment_date at time zone schedule_timezone;
 local_end:=(new.appointment_date+new.duration_minutes*interval '1 minute') at time zone schedule_timezone;
 if local_end::date<>local_start::date or not exists(
  select 1 from public.doctor_schedule_hours h where h.doctor_id=new.doctor_id
   and h.weekday=extract(dow from local_start)::integer and h.start_time<=local_start::time and h.end_time>=local_end::time) then
  raise exception using errcode='22023',message='The doctor is not scheduled for the full appointment duration. Choose a scheduled day and time.';
 end if;
 return new;
end;
$$;
create trigger appointment_doctor_schedule_guard before insert or update of clinic_id,doctor_id,appointment_date,duration_minutes,status
 on public.appointments for each row execute function public.clinic_appointment_check_doctor_schedule();

revoke all on function public.clinic_doctor_schedule_can_edit(uuid,uuid),public.clinic_doctor_schedule_get(uuid,uuid),
 public.clinic_doctor_schedule_save(uuid,uuid,integer,jsonb),public.clinic_appointment_check_doctor_schedule() from public,anon,authenticated;
grant execute on function public.clinic_doctor_schedule_get(uuid,uuid),public.clinic_doctor_schedule_save(uuid,uuid,integer,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
