-- One-time upgrade AFTER existing_clinic_access.sql.
-- Adds clinic-scoped, admin-reviewed requests from self-registered accounts.
begin;

do $$
begin
  if to_regprocedure('public.clinic_access_lock(uuid)') is null
    or to_regclass('public.clinic_access_audit') is null
    or to_regprocedure('public.clinic_staff_guard()') is null then
    raise exception 'Apply existing_clinic_access.sql before this upgrade.';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema='auth' and table_name='users' and column_name='email_confirmed_at'
  ) then
    raise exception 'Supabase Authentication email confirmation is required.';
  end if;
end;
$$;

create table public.clinic_signup_requests (
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  state text not null check (state in ('pending','assigned','declined')),
  requested_at timestamptz not null default now(),
  primary key (clinic_id,user_id)
);
create index clinic_signup_pending_by_clinic on public.clinic_signup_requests(clinic_id,requested_at)
 where state='pending';
create index clinic_signup_requests_by_user_date on public.clinic_signup_requests(user_id,requested_at);
alter table public.clinic_signup_requests enable row level security;
revoke all on public.clinic_signup_requests from public,anon,authenticated;

create function public.clinic_signup_request(p_clinic_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare applicant auth.users%rowtype;
begin
 if auth.uid() is null then raise exception using errcode='42501',message='Sign in with a confirmed account to request clinic access.'; end if;
 select * into applicant from auth.users where id=auth.uid() and email_confirmed_at is not null;
 if not found then raise exception using errcode='42501',message='Confirm your email before requesting clinic access.'; end if;
 if not exists(select 1 from public.clinics where id=p_clinic_id) then
  raise exception using errcode='22023',message='This clinic registration link is invalid.';
 end if;
 if exists(select 1 from public.clinic_members where clinic_id=p_clinic_id and user_id=applicant.id) then
  raise exception using errcode='22023',message='You are already a member of this clinic.';
 end if;
 if exists(select 1 from public.clinic_signup_requests where clinic_id=p_clinic_id and user_id=applicant.id and state='pending') then
  return;
 end if;
 if (select count(*) from public.clinic_signup_requests where user_id=applicant.id and requested_at>now()-interval '1 hour')>=5 then
  raise exception using errcode='22023',message='Too many clinic access requests. Try again later.';
 end if;
 insert into public.clinic_signup_requests(clinic_id,user_id,state,requested_at)
 values(p_clinic_id,applicant.id,'pending',now())
 on conflict(clinic_id,user_id) do update
  set state='pending',requested_at=excluded.requested_at
  where public.clinic_signup_requests.state in ('assigned','declined');
 insert into public.clinic_access_audit(clinic_id,actor_id,action,subject)
 values(p_clinic_id,applicant.id,'self_signup_requested',applicant.id::text);
end;
$$;

create function public.clinic_signup_list(p_clinic_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform public.clinic_require_permission(p_clinic_id,'settings.view');
 select coalesce(jsonb_agg(jsonb_build_object(
  'user_id',r.user_id,
  'email',u.email,
  'full_name',coalesce(nullif(left(trim(u.raw_user_meta_data->>'full_name'),120),''),u.email),
  'requested_at',r.requested_at
 ) order by r.requested_at),'[]'::jsonb)
 into result
 from public.clinic_signup_requests r
 join auth.users u on u.id=r.user_id
 where r.clinic_id=p_clinic_id and r.state='pending' and u.email_confirmed_at is not null;
 return result;
end;
$$;

create function public.clinic_signup_assign(p_clinic_id uuid,p_user_id uuid,p_role text) returns void
language plpgsql security definer set search_path='' as $$
declare request_row public.clinic_signup_requests%rowtype;
 account auth.users%rowtype;
 assigned_role public.clinic_members.role%type;
begin
 perform public.clinic_access_lock(p_clinic_id);
 if p_role is null or p_role not in ('admin','doctor','receptionist') then
  raise exception using errcode='22023',message='Choose a supported clinic role.';
 end if;
 select * into request_row from public.clinic_signup_requests
  where clinic_id=p_clinic_id and user_id=p_user_id for update;
 if not found or request_row.state<>'pending' then
  raise exception using errcode='40001',message='This access request has changed. Reload the staff list.';
 end if;
 select * into account from auth.users
  where id=p_user_id and email_confirmed_at is not null for update;
 if not found then raise exception using errcode='22023',message='The account must confirm its email before assignment.'; end if;
 if exists(select 1 from public.clinic_members where clinic_id=p_clinic_id and user_id=p_user_id) then
  raise exception using errcode='40001',message='This account is already a clinic member.';
 end if;
 insert into public.profiles(id,full_name)
 values(account.id,coalesce(nullif(left(trim(account.raw_user_meta_data->>'full_name'),120),''),account.email))
 on conflict(id) do nothing;
 assigned_role:=p_role;
 insert into public.clinic_members(clinic_id,user_id,role)
 values(p_clinic_id,account.id,assigned_role);
 update public.clinic_signup_requests set state='assigned'
  where clinic_id=p_clinic_id and user_id=p_user_id;
 insert into public.clinic_access_audit(clinic_id,actor_id,action,subject)
 values(p_clinic_id,auth.uid(),'self_signup_assigned',p_user_id::text);
end;
$$;

create function public.clinic_signup_decline(p_clinic_id uuid,p_user_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform public.clinic_access_lock(p_clinic_id);
 update public.clinic_signup_requests set state='declined'
  where clinic_id=p_clinic_id and user_id=p_user_id and state='pending';
 if not found then raise exception using errcode='40001',message='This access request has changed. Reload the staff list.'; end if;
 insert into public.clinic_access_audit(clinic_id,actor_id,action,subject)
 values(p_clinic_id,auth.uid(),'self_signup_declined',p_user_id::text);
end;
$$;

revoke all on function public.clinic_signup_request(uuid),
 public.clinic_signup_list(uuid),public.clinic_signup_assign(uuid,uuid,text),
 public.clinic_signup_decline(uuid,uuid) from public,anon,authenticated;
grant execute on function public.clinic_signup_request(uuid),
 public.clinic_signup_list(uuid),public.clinic_signup_assign(uuid,uuid,text),
 public.clinic_signup_decline(uuid,uuid) to authenticated;

notify pgrst,'reload schema';
commit;
