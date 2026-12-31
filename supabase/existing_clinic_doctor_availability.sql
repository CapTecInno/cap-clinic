-- One-time upgrade AFTER existing_clinic_access.sql and existing_clinic_roles.sql.
-- Back up and test on a development copy before applying to an existing clinic.
begin;

create table public.doctor_accounts (
 doctor_id uuid primary key references public.doctors(id) on delete cascade,
 clinic_id uuid not null references public.clinics(id),
 user_id uuid not null,
 unique(clinic_id,user_id),
 foreign key(clinic_id,user_id) references public.clinic_members(clinic_id,user_id) on delete cascade
);
create table public.doctor_availability (
 doctor_id uuid primary key references public.doctors(id) on delete cascade,
 clinic_id uuid not null references public.clinics(id),
 available boolean not null,
 recorded_at timestamptz not null,
 recorded_by uuid not null,
 version integer not null
);
create table public.doctor_availability_records (
 id bigint generated always as identity primary key,
 doctor_id uuid not null references public.doctors(id) on delete cascade,
 clinic_id uuid not null references public.clinics(id),
 available boolean not null,
 recorded_at timestamptz not null,
 recorded_by uuid not null
);
create index doctor_availability_records_clinic_date on public.doctor_availability_records(clinic_id,recorded_at desc,id desc);
alter table public.doctor_accounts enable row level security;
alter table public.doctor_availability enable row level security;
alter table public.doctor_availability_records enable row level security;
revoke all on public.doctor_accounts,public.doctor_availability,public.doctor_availability_records from public,anon,authenticated;
revoke all on sequence public.doctor_availability_records_id_seq from public,anon,authenticated;

create function public.clinic_require_doctor_availability(p_clinic_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if (public.clinic_access_me(p_clinic_id)->>'role') not in ('administrator','doctor') then
  raise exception using errcode='42501',message='Only administrators and doctors can record doctor availability.';
 end if;
end;
$$;

create function public.clinic_doctor_availability_status(p_clinic_id uuid,p_doctor_id uuid default null)
returns table(doctor_id uuid,available boolean,recorded_at timestamptz,version integer)
language plpgsql security definer set search_path='' as $$
begin
 if not (public.clinic_can(p_clinic_id,'doctors.view') or public.clinic_can(p_clinic_id,'appointments.view')) then
  raise exception using errcode='42501',message='You do not have permission to view doctor availability.';
 end if;
 if p_doctor_id is not null and not exists(select 1 from public.doctors where id=p_doctor_id and clinic_id=p_clinic_id) then
  raise exception using errcode='P0002',message='Doctor not found in this clinic.';
 end if;
 return query select d.id,coalesce(a.available,false),a.recorded_at,coalesce(a.version,0)
 from public.doctors d left join public.doctor_availability a on a.doctor_id=d.id and a.clinic_id=d.clinic_id
 where d.clinic_id=p_clinic_id and (p_doctor_id is null or d.id=p_doctor_id) order by d.id;
end;
$$;

create function public.clinic_doctor_availability_list(p_clinic_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare administrator boolean; doctors jsonb; accounts jsonb; records jsonb;
begin
 perform public.clinic_require_doctor_availability(p_clinic_id);
 administrator:=public.clinic_is_admin(p_clinic_id);
 select coalesce(jsonb_agg(to_jsonb(entry) order by entry.full_name,entry.doctor_id),'[]'::jsonb) into doctors
 from (
  select d.id as doctor_id,d.full_name,d.specialization,l.user_id,
   coalesce(a.available,false) as available,a.recorded_at,coalesce(a.version,0) as version
  from public.doctors d left join public.doctor_accounts l on l.doctor_id=d.id and l.clinic_id=d.clinic_id
  left join public.doctor_availability a on a.doctor_id=d.id and a.clinic_id=d.clinic_id
  where d.clinic_id=p_clinic_id and (administrator or l.user_id=auth.uid())
 ) entry;
 select coalesce(jsonb_agg(to_jsonb(entry) order by entry.full_name,entry.user_id),'[]'::jsonb) into accounts
 from (
  select m.user_id,coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'),''),u.email) as full_name,u.email
  from public.clinic_members m join auth.users u on u.id=m.user_id
  where administrator and m.clinic_id=p_clinic_id and m.role::text='doctor'
   and not exists(select 1 from public.clinic_member_role_assignments c where c.clinic_id=m.clinic_id and c.user_id=m.user_id)
 ) entry;
 select coalesce(jsonb_agg(to_jsonb(entry) order by entry.recorded_at desc,entry.id desc),'[]'::jsonb) into records
 from (
  select r.id,r.doctor_id,d.full_name as doctor_name,r.available,r.recorded_at,r.recorded_by,
   coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'),''),u.email,r.recorded_by::text) as actor_name
  from public.doctor_availability_records r join public.doctors d on d.id=r.doctor_id and d.clinic_id=r.clinic_id
  left join auth.users u on u.id=r.recorded_by
  where r.clinic_id=p_clinic_id and (administrator or exists(
   select 1 from public.doctor_accounts l where l.doctor_id=r.doctor_id and l.clinic_id=r.clinic_id and l.user_id=auth.uid()))
  order by r.recorded_at desc,r.id desc limit 100
 ) entry;
 return jsonb_build_object('doctors',doctors,'accounts',accounts,'records',records);
end;
$$;

create function public.clinic_doctor_account_link(p_clinic_id uuid,p_doctor_id uuid,p_user_id uuid,p_expected_user_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare linked_user uuid;
begin
 perform public.clinic_access_lock(p_clinic_id);
 perform 1 from public.doctors where id=p_doctor_id and clinic_id=p_clinic_id for update;
 if not found then raise exception using errcode='P0002',message='Doctor not found in this clinic.'; end if;
 select user_id into linked_user from public.doctor_accounts where doctor_id=p_doctor_id and clinic_id=p_clinic_id;
 if linked_user is distinct from p_expected_user_id then
  raise exception using errcode='40001',message='The linked account changed. Refresh before trying again.';
 end if;
 if linked_user is not distinct from p_user_id then return; end if;
 if exists(select 1 from public.doctor_availability where doctor_id=p_doctor_id and available) then
  raise exception using errcode='22023',message='Mark the doctor not available before changing their linked account.';
 end if;
 if p_user_id is not null then
  if not exists(select 1 from public.clinic_members m where m.clinic_id=p_clinic_id and m.user_id=p_user_id and m.role::text='doctor'
   and not exists(select 1 from public.clinic_member_role_assignments c where c.clinic_id=m.clinic_id and c.user_id=m.user_id)) then
   raise exception using errcode='22023',message='Select a doctor login account belonging to this clinic.';
  end if;
  if exists(select 1 from public.doctor_accounts where clinic_id=p_clinic_id and user_id=p_user_id and doctor_id<>p_doctor_id) then
   raise exception using errcode='22023',message='This account is already linked to another doctor in this clinic.';
  end if;
  insert into public.doctor_accounts(doctor_id,clinic_id,user_id) values(p_doctor_id,p_clinic_id,p_user_id)
  on conflict(doctor_id) do update set user_id=excluded.user_id;
 else
  delete from public.doctor_accounts where doctor_id=p_doctor_id and clinic_id=p_clinic_id;
 end if;
 insert into public.clinic_access_audit(clinic_id,actor_id,action,subject)
 values(p_clinic_id,auth.uid(),'doctor_account_linked',p_doctor_id::text);
end;
$$;

create function public.clinic_doctor_availability_save(p_clinic_id uuid,p_doctor_id uuid,p_available boolean,p_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare current_version integer; current_available boolean; recorded timestamptz;
begin
 perform 1 from public.clinics where id=p_clinic_id for update;
 perform public.clinic_require_doctor_availability(p_clinic_id);
 perform 1 from public.doctors where id=p_doctor_id and clinic_id=p_clinic_id for update;
 if not found then raise exception using errcode='P0002',message='Doctor not found in this clinic.'; end if;
 if not public.clinic_is_admin(p_clinic_id) and not exists(
  select 1 from public.doctor_accounts where doctor_id=p_doctor_id and clinic_id=p_clinic_id and user_id=auth.uid()) then
  raise exception using errcode='42501',message='Doctors can record only their own availability. Ask an administrator to link your account.';
 end if;
 if p_available is null or p_version is null or p_version<0 then
  raise exception using errcode='22023',message='Provide an availability status and its current version.';
 end if;
 select version,available into current_version,current_available from public.doctor_availability where doctor_id=p_doctor_id and clinic_id=p_clinic_id;
 if p_version is distinct from coalesce(current_version,0) then
  raise exception using errcode='40001',message='Availability changed. Refresh before recording another status.';
 end if;
 if p_available=coalesce(current_available,false) then
  raise exception using errcode='22023',message='The doctor already has this availability status.';
 end if;
 recorded:=clock_timestamp();
 insert into public.doctor_availability(doctor_id,clinic_id,available,recorded_at,recorded_by,version)
 values(p_doctor_id,p_clinic_id,p_available,recorded,auth.uid(),p_version+1)
 on conflict(doctor_id) do update set available=excluded.available,recorded_at=excluded.recorded_at,recorded_by=excluded.recorded_by,version=excluded.version;
 insert into public.doctor_availability_records(doctor_id,clinic_id,available,recorded_at,recorded_by)
 values(p_doctor_id,p_clinic_id,p_available,recorded,auth.uid());
 return jsonb_build_object('doctor_id',p_doctor_id,'available',p_available,'recorded_at',recorded,'version',p_version+1);
end;
$$;

revoke all on function public.clinic_require_doctor_availability(uuid),public.clinic_doctor_availability_status(uuid,uuid),
 public.clinic_doctor_availability_list(uuid),public.clinic_doctor_account_link(uuid,uuid,uuid,uuid),
 public.clinic_doctor_availability_save(uuid,uuid,boolean,integer) from public,anon,authenticated;
grant execute on function public.clinic_doctor_availability_status(uuid,uuid),public.clinic_doctor_availability_list(uuid),
 public.clinic_doctor_account_link(uuid,uuid,uuid,uuid),public.clinic_doctor_availability_save(uuid,uuid,boolean,integer) to authenticated;
notify pgrst,'reload schema';
commit;
