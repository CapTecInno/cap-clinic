-- Existing clinic schema only. Apply AFTER patient numbering, appointments and billing.
-- Back up and review existing policies, grants and privileged functions first.
begin;

do $$
declare role_type oid; role_kind text; role_name text; role_width integer;
begin
  select a.atttypid,t.typtype::text,pg_catalog.format_type(a.atttypid,a.atttypmod),
    case when a.atttypid='pg_catalog.varchar'::regtype and a.atttypmod>=4 then a.atttypmod-4 end
    into role_type,role_kind,role_name,role_width
    from pg_catalog.pg_attribute a join pg_catalog.pg_type t on t.oid=a.atttypid
    where a.attrelid='public.clinic_members'::regclass and a.attname='role' and not a.attisdropped;
  if role_type is null or (role_type not in ('pg_catalog.text'::regtype,'pg_catalog.varchar'::regtype) and role_kind<>'e') then
    raise exception 'Unsupported clinic_members.role type: %. Expected text, varchar or a staff-role enum.',coalesce(role_name,'missing column');
  end if;
  if role_width<length('receptionist') then
    raise exception 'clinic_members.role is too short for the receptionist role. Review its length before applying.';
  end if;
  if role_kind='e' and exists (
    select 1 from unnest(array['admin','doctor','receptionist']) required(value)
    where not exists(select 1 from pg_catalog.pg_enum e where e.enumtypid=role_type and e.enumlabel::text=required.value)
  ) then
    raise exception 'Role enum % must include admin, doctor and receptionist. Review its labels before applying.',role_name;
  end if;
  if exists (select 1 from public.clinic_members where role is null or role::text not in ('owner','admin','doctor','receptionist')) then
    raise exception 'Unknown clinic membership roles need manual review.';
  end if;
  if exists (select 1 from pg_policy where not polpermissive and polrelid in
    ('public.patients'::regclass,'public.doctors'::regclass,'public.clinics'::regclass,
     'public.clinic_members'::regclass,'public.services'::regclass,'public.appointments'::regclass,'public.invoices'::regclass)) then
    raise exception 'Existing restrictive policies require manual review before applying the access upgrade.';
  end if;
end;
$$;
create unique index clinic_access_members_unique on public.clinic_members(clinic_id,user_id);

create function public.clinic_permission_catalog() returns text[]
language sql immutable set search_path='' as $$
select array['dashboard.view','patients.view','patients.create','patients.edit',
 'doctors.view','doctors.create','doctors.edit','appointments.view','appointments.create',
 'appointments.edit','appointments.status','billing.view','billing.create','billing.pay','settings.view']::text[];
$$;
create function public.clinic_default_permissions(p_role text) returns text[]
language sql immutable set search_path='' as $$
select case when p_role in ('owner','admin') then public.clinic_permission_catalog()
 when p_role='doctor' then array['dashboard.view','patients.view','doctors.view','appointments.view']::text[]
 when p_role='receptionist' then array['dashboard.view','patients.view','patients.create','patients.edit',
 'doctors.view','appointments.view','appointments.create','appointments.edit','appointments.status',
 'billing.view','billing.create','billing.pay']::text[] else array[]::text[] end;
$$;
create table public.clinic_role_permissions (
 clinic_id uuid primary key references public.clinics(id) on delete cascade,
 version bigint not null default 1,
 roles jsonb not null
);
create table public.clinic_staff_invitations (
 id uuid primary key default gen_random_uuid(),
 clinic_id uuid not null references public.clinics(id),
 request_key uuid not null,
 email text not null,
 role text not null check(role in ('admin','doctor','receptionist')),
 state text not null check(state in ('sending','complete','failed','cancelled')),
 user_id uuid,
 created_by uuid not null,
 created_at timestamptz not null default now(),
 unique(clinic_id,request_key)
);
create unique index clinic_pending_invitation_email on public.clinic_staff_invitations(clinic_id,email) where state='sending';
create table public.clinic_access_audit (
 id bigint generated always as identity primary key,
 clinic_id uuid not null references public.clinics(id),
 actor_id uuid not null,
 action text not null,
 subject text,
 created_at timestamptz not null default now()
);
alter table public.clinic_role_permissions enable row level security;
alter table public.clinic_staff_invitations enable row level security;
alter table public.clinic_access_audit enable row level security;
revoke all on public.clinic_role_permissions,public.clinic_staff_invitations,public.clinic_access_audit from public,anon,authenticated;
revoke all on sequence public.clinic_access_audit_id_seq from public,anon,authenticated;

create function public.clinic_member_role(p_clinic_id uuid) returns text
language sql stable security definer set search_path='' as $$
 select role::text from public.clinic_members where clinic_id=p_clinic_id and user_id=auth.uid();
$$;
create function public.clinic_is_admin(p_clinic_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(public.clinic_member_role(p_clinic_id) in ('owner','admin'),false);
$$;
create function public.clinic_can(p_clinic_id uuid,p_permission text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare member_role text; configured jsonb;
begin
 if p_permission is null or not p_permission=any(public.clinic_permission_catalog()) then return false; end if;
 member_role:=public.clinic_member_role(p_clinic_id);
 if member_role is null then return false; end if;
 if member_role in ('owner','admin') then return true; end if;
 if p_permission='settings.view' then return false; end if;
 select roles->member_role into configured from public.clinic_role_permissions where clinic_id=p_clinic_id;
 if configured is null then return p_permission=any(public.clinic_default_permissions(member_role)); end if;
 return configured ? p_permission;
end;
$$;
create function public.clinic_require_permission(p_clinic_id uuid,p_permission text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.clinic_can(p_clinic_id,p_permission) then
  raise exception using errcode='42501',message='You do not have permission for this action.';
 end if;
end;
$$;
create function public.clinic_access_lock(p_clinic_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.clinic_is_admin(p_clinic_id) then raise exception using errcode='42501',message='Only clinic administrators can manage staff and permissions.'; end if;
 perform 1 from public.clinics where id=p_clinic_id for update;
 if not public.clinic_is_admin(p_clinic_id) then raise exception using errcode='42501',message='Your administrator access changed. Sign in again.'; end if;
end;
$$;
create function public.clinic_access_me(p_clinic_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare member_role text; permissions jsonb;
begin
 member_role:=public.clinic_member_role(p_clinic_id);
 if member_role is null then raise exception using errcode='42501',message='You are not a member of this clinic.'; end if;
 select coalesce(jsonb_agg(key),'[]'::jsonb) into permissions
 from unnest(public.clinic_permission_catalog()) key where public.clinic_can(p_clinic_id,key);
 return jsonb_build_object('role',case when member_role in ('owner','admin') then 'administrator' else member_role end,'permissions',permissions);
end;
$$;
create function public.clinic_access_definitions(p_clinic_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare stored public.clinic_role_permissions%rowtype;
begin
 perform public.clinic_require_permission(p_clinic_id,'settings.view');
 select * into stored from public.clinic_role_permissions where clinic_id=p_clinic_id;
 return jsonb_build_object('version',coalesce(stored.version,1),'roles',coalesce(stored.roles,
  jsonb_build_object('doctor',to_jsonb(public.clinic_default_permissions('doctor')),
  'receptionist',to_jsonb(public.clinic_default_permissions('receptionist')))));
end;
$$;
create function public.clinic_access_save(p_clinic_id uuid,p_version bigint,p_roles jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare r text; key text; granted text[]; existing_version bigint;
begin
 perform public.clinic_access_lock(p_clinic_id);
 select version into existing_version from public.clinic_role_permissions where clinic_id=p_clinic_id;
 if p_version is distinct from coalesce(existing_version,1) then raise exception using errcode='40001',message='Permissions changed. Reload before saving.'; end if;
 if p_roles is null or jsonb_typeof(p_roles)<>'object' or not p_roles ?& array['doctor','receptionist']
  or (p_roles-'doctor'-'receptionist')<>'{}'::jsonb then raise exception using errcode='22023',message='Provide permissions for Doctor and Receptionist only.'; end if;
 foreach r in array array['doctor','receptionist'] loop
  if jsonb_typeof(p_roles->r)<>'array' then raise exception using errcode='22023',message='Permissions must be an array.'; end if;
  if exists(select 1 from jsonb_array_elements(p_roles->r) item where jsonb_typeof(item)<>'string') then raise exception using errcode='22023',message='Invalid permission value.'; end if;
  select coalesce(array_agg(value),array[]::text[]) into granted from jsonb_array_elements_text(p_roles->r);
  if not granted <@ public.clinic_permission_catalog() or 'settings.view'=any(granted) then raise exception using errcode='22023',message='Unknown or administrator-only permission.'; end if;
  foreach key in array granted loop
   if key not like '%.view' and not (split_part(key,'.',1)||'.view')=any(granted) then
    raise exception using errcode='22023',message='Create, edit and workflow actions require View permission for that screen.';
   end if;
  end loop;
  if 'dashboard.view'=any(granted) and not array['patients.view','doctors.view','appointments.view']::text[] <@ granted then
   raise exception using errcode='22023',message='Dashboard access requires viewing patients, doctors and appointments. Remove Dashboard access first.';
  end if;
 end loop;
 insert into public.clinic_role_permissions(clinic_id,version,roles) values(p_clinic_id,coalesce(existing_version,1)+1,p_roles)
 on conflict(clinic_id) do update set version=excluded.version,roles=excluded.roles;
 insert into public.clinic_access_audit(clinic_id,actor_id,action) values(p_clinic_id,auth.uid(),'permissions_changed');
end;
$$;
create function public.clinic_staff_list(p_clinic_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform public.clinic_require_permission(p_clinic_id,'settings.view');
 return jsonb_build_object(
 'staff',coalesce((select jsonb_agg(jsonb_build_object('user_id',m.user_id,'role',m.role::text,
 'email',u.email,'full_name',coalesce(nullif(u.raw_user_meta_data->>'full_name',''),u.email),
 'last_sign_in_at',u.last_sign_in_at) order by u.email)
 from public.clinic_members m join auth.users u on u.id=m.user_id where m.clinic_id=p_clinic_id),'[]'::jsonb),
 'invitations',coalesce((select jsonb_agg(to_jsonb(i) order by i.created_at desc) from
 (select id,email,role,state,request_key,created_at from public.clinic_staff_invitations where clinic_id=p_clinic_id order by created_at desc limit 100) i),'[]'::jsonb));
end;
$$;
create function public.clinic_staff_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
 target:=case when tg_op='DELETE' then old.clinic_id else new.clinic_id end;
 perform public.clinic_access_lock(target);
 if tg_op<>'INSERT' then
  if old.role::text='owner' then raise exception using errcode='42501',message='Clinic owner membership cannot be changed here.'; end if;
  if old.user_id=auth.uid() and (tg_op='DELETE' or new.role is distinct from old.role) then raise exception using errcode='42501',message='You cannot remove or change your own administrator role.'; end if;
  if old.role::text='admin' and (tg_op='DELETE' or new.role::text not in ('admin','owner'))
   and not exists(select 1 from public.clinic_members where clinic_id=target and role::text in ('admin','owner') and user_id<>old.user_id) then
   raise exception using errcode='42501',message='A clinic must retain an administrator.';
  end if;
 end if;
 if tg_op='UPDATE' and (new.clinic_id is distinct from old.clinic_id or new.user_id is distinct from old.user_id) then raise exception using errcode='42501',message='Membership identity cannot be changed.'; end if;
 if tg_op<>'DELETE' and new.role::text not in ('admin','doctor','receptionist') then raise exception using errcode='22023',message='Choose a supported staff role.'; end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end;
$$;
create trigger clinic_staff_guard before insert or update or delete on public.clinic_members for each row execute function public.clinic_staff_guard();
create function public.clinic_staff_role(p_clinic_id uuid,p_user_id uuid,p_role text) returns void
language plpgsql security definer set search_path='' as $$
declare assigned_role public.clinic_members.role%type;
begin
 perform public.clinic_access_lock(p_clinic_id);
 if p_role is null or p_role not in ('admin','doctor','receptionist') then raise exception using errcode='22023',message='Choose a supported staff role.'; end if;
 assigned_role:=p_role;
 update public.clinic_members set role=assigned_role where clinic_id=p_clinic_id and user_id=p_user_id;
 if not found then raise exception using errcode='P0002',message='Staff member not found.'; end if;
 insert into public.clinic_access_audit(clinic_id,actor_id,action,subject) values(p_clinic_id,auth.uid(),'staff_role_changed',p_user_id::text);
end;
$$;
create function public.clinic_staff_invite_prepare(p_clinic_id uuid,p_email text,p_role text,p_request_key uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare invitation public.clinic_staff_invitations%rowtype;
begin
 perform public.clinic_access_lock(p_clinic_id);
 p_email:=lower(trim(p_email));
 if p_email is null or length(p_email)>254 or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  or p_role is null or p_role not in ('admin','doctor','receptionist') or p_request_key is null then raise exception using errcode='22023',message='Enter a valid email address and role.'; end if;
 select * into invitation from public.clinic_staff_invitations where clinic_id=p_clinic_id and request_key=p_request_key;
 if found then
  if invitation.email<>p_email or invitation.role<>p_role then raise exception using errcode='40001',message='This invitation key belongs to a different email or role.'; end if;
  return to_jsonb(invitation)||jsonb_build_object('dispatch',false);
 end if;
 if exists(select 1 from public.clinic_members m join auth.users u on u.id=m.user_id where m.clinic_id=p_clinic_id and lower(u.email)=p_email) then raise exception using errcode='22023',message='This account is already a clinic member.'; end if;
 if exists(select 1 from public.clinic_staff_invitations where clinic_id=p_clinic_id and email=p_email and state='sending') then raise exception using errcode='40001',message='An invitation is already pending for this address. Check its delivery instead.'; end if;
 if (select count(*) from public.clinic_staff_invitations where clinic_id=p_clinic_id and created_at>now()-interval '1 hour')>=20 then raise exception using errcode='22023',message='The clinic invitation limit has been reached. Try again later.'; end if;
 insert into public.clinic_staff_invitations(clinic_id,email,role,state,request_key,created_by)
 values(p_clinic_id,p_email,p_role,'sending',p_request_key,auth.uid()) returning * into invitation;
 return to_jsonb(invitation)||jsonb_build_object('dispatch',true);
end;
$$;
create function public.clinic_staff_invite_finish(p_clinic_id uuid,p_id uuid,p_user_id uuid default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare invitation public.clinic_staff_invitations%rowtype; account auth.users%rowtype; assigned_role public.clinic_members.role%type;
begin
 perform public.clinic_access_lock(p_clinic_id);
 select * into invitation from public.clinic_staff_invitations where id=p_id and clinic_id=p_clinic_id for update;
 if not found then raise exception using errcode='P0002',message='Invitation not found.'; end if;
 if invitation.state='complete' then return invitation.user_id; end if;
 if invitation.state<>'sending' then raise exception using errcode='22023',message='This invitation is closed. Create a new invitation.'; end if;
 select * into account from auth.users where lower(email)=invitation.email and (p_user_id is null or id=p_user_id)
 and invited_at>=invitation.created_at;
 if not found then raise exception using errcode='40001',message='Invitation delivery is not confirmed. Check Supabase Authentication before retrying; no duplicate email was sent.'; end if;
 insert into public.profiles(id,full_name) values(account.id,coalesce(nullif(account.raw_user_meta_data->>'full_name',''),account.email)) on conflict(id) do nothing;
 assigned_role:=invitation.role;
 insert into public.clinic_members(clinic_id,user_id,role) values(p_clinic_id,account.id,assigned_role);
 update public.clinic_staff_invitations set state='complete',user_id=account.id where id=p_id;
 insert into public.clinic_access_audit(clinic_id,actor_id,action,subject) values(p_clinic_id,auth.uid(),'staff_invited',account.id::text);
 return account.id;
end;
$$;
create function public.clinic_staff_invite_close(p_clinic_id uuid,p_id uuid,p_state text) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform public.clinic_access_lock(p_clinic_id);
 if p_state is null or p_state not in ('failed','cancelled') then raise exception using errcode='22023',message='Invalid invitation state.'; end if;
 update public.clinic_staff_invitations set state=p_state where id=p_id and clinic_id=p_clinic_id and state='sending';
 if not found then raise exception using errcode='40001',message='The invitation has already changed. Refresh the list.'; end if;
end;
$$;

-- Explicit permissive policies allow newly granted roles; restrictive policies
-- prevent older broad policies from bypassing the same permission checks.
do $$
declare t text; verb text; permission text;
begin
 foreach t in array array['patients','doctors'] loop
  execute format('alter table public.%I enable row level security',t);
  foreach verb in array array['select','insert','update','delete'] loop
   permission:=t||'.'||case verb when 'select' then 'view' when 'insert' then 'create' when 'update' then 'edit' else 'delete' end;
   if verb='select' or verb='delete' then
    execute format('create policy access_%s_allow on public.%I for %s to authenticated using(public.clinic_can(clinic_id,%L))',verb,t,verb,permission);
    execute format('create policy access_%s_guard on public.%I as restrictive for %s to public using(public.clinic_can(clinic_id,%L))',verb,t,verb,permission);
   elsif verb='insert' then
    execute format('create policy access_insert_allow on public.%I for insert to authenticated with check(public.clinic_can(clinic_id,%L))',t,permission);
    execute format('create policy access_insert_guard on public.%I as restrictive for insert to public with check(public.clinic_can(clinic_id,%L))',t,permission);
   else
    execute format('create policy access_update_allow on public.%I for update to authenticated using(public.clinic_can(clinic_id,%L)) with check(public.clinic_can(clinic_id,%L))',t,permission,permission);
    execute format('create policy access_update_guard on public.%I as restrictive for update to public using(public.clinic_can(clinic_id,%L)) with check(public.clinic_can(clinic_id,%L))',t,permission,permission);
   end if;
  end loop;
  execute format('grant select,insert,update on public.%I to authenticated',t);
 end loop;
end;
$$;
alter table public.clinic_members enable row level security;
create policy access_member_read on public.clinic_members for select to authenticated using(user_id=auth.uid() or public.clinic_is_admin(clinic_id));
create policy access_member_guard on public.clinic_members as restrictive for select to public using(user_id=auth.uid() or public.clinic_is_admin(clinic_id));
revoke insert,update,delete on public.clinic_members from public,anon,authenticated;
create policy access_member_write_guard on public.clinic_members as restrictive for all to public
 using(user_id=auth.uid() or public.clinic_is_admin(clinic_id)) with check(public.clinic_is_admin(clinic_id));
alter table public.clinics enable row level security;
create policy access_clinic_read on public.clinics for select to authenticated using(exists(select 1 from public.clinic_members m where m.clinic_id=clinics.id and m.user_id=auth.uid()));
create policy access_clinic_read_guard on public.clinics as restrictive for select to public using(exists(select 1 from public.clinic_members m where m.clinic_id=clinics.id and m.user_id=auth.uid()));
create policy access_clinic_update on public.clinics for update to authenticated using(public.clinic_is_admin(id)) with check(public.clinic_is_admin(id));
create policy access_clinic_write_guard on public.clinics as restrictive for update to public using(public.clinic_is_admin(id)) with check(public.clinic_is_admin(id));
grant select,update on public.clinics to authenticated;
alter table public.services enable row level security;
create policy access_service_read on public.services for select to authenticated using(public.clinic_is_admin(clinic_id) or public.clinic_can(clinic_id,'billing.view'));
create policy access_service_insert on public.services for insert to authenticated with check(public.clinic_is_admin(clinic_id));
create policy access_service_update on public.services for update to authenticated using(public.clinic_is_admin(clinic_id)) with check(public.clinic_is_admin(clinic_id));
create policy access_service_write_guard on public.services as restrictive for all to public
 using(public.clinic_is_admin(clinic_id) or public.clinic_can(clinic_id,'billing.view')) with check(public.clinic_is_admin(clinic_id));
create policy access_service_update_guard on public.services as restrictive for update to public using(public.clinic_is_admin(clinic_id)) with check(public.clinic_is_admin(clinic_id));
create policy access_service_delete_guard on public.services as restrictive for delete to public using(public.clinic_is_admin(clinic_id));
grant select,insert,update on public.services to authenticated;
alter table public.appointments enable row level security;
create policy access_appointment_read on public.appointments for select to authenticated using(public.clinic_can(clinic_id,'appointments.view'));
create policy access_appointment_read_guard on public.appointments as restrictive for select to public using(public.clinic_can(clinic_id,'appointments.view'));
alter table public.invoices enable row level security;
create policy access_invoice_read on public.invoices for select to authenticated using(public.clinic_can(clinic_id,'billing.view'));
create policy access_invoice_read_guard on public.invoices as restrictive for select to public using(public.clinic_can(clinic_id,'billing.view'));
grant select on public.appointments,public.invoices,public.clinic_members to authenticated;

create or replace function public.clinic_appointment_access(p_clinic_id uuid,p_write boolean default false) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform public.clinic_require_permission(p_clinic_id,'appointments.view');
 if p_write and not (public.clinic_can(p_clinic_id,'appointments.create') or public.clinic_can(p_clinic_id,'appointments.edit') or public.clinic_can(p_clinic_id,'appointments.status')) then
  raise exception using errcode='42501',message='You cannot change appointments.';
 end if;
end;
$$;
create or replace function public.clinic_billing_access(p_clinic_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin perform public.clinic_require_permission(p_clinic_id,'billing.view'); end;
$$;

-- Preserve the existing scheduling/ledger implementations behind checked wrappers.
alter function public.clinic_appointment_save(uuid,uuid,integer,uuid,uuid,timestamptz,integer,text,text) rename to access_appointment_save;
alter function public.clinic_appointment_status(uuid,uuid,integer,text) rename to access_appointment_status;
alter function public.clinic_billing_create(uuid,uuid,uuid,jsonb) rename to access_billing_create;
alter function public.clinic_billing_payment(uuid,uuid,uuid,text,text,text) rename to access_billing_payment;
revoke all on function public.access_appointment_save(uuid,uuid,integer,uuid,uuid,timestamptz,integer,text,text),
 public.access_appointment_status(uuid,uuid,integer,text),public.access_billing_create(uuid,uuid,uuid,jsonb),
 public.access_billing_payment(uuid,uuid,uuid,text,text,text) from public,anon,authenticated;
create function public.clinic_appointment_save(p_clinic_id uuid,p_id uuid,p_version integer,p_patient_id uuid,p_doctor_id uuid,p_start timestamptz,p_duration integer,p_status text,p_reason text) returns uuid
language plpgsql security definer set search_path='' as $$
declare previous_status text;
begin
 perform public.clinic_require_permission(p_clinic_id,case when p_id is null then 'appointments.create' else 'appointments.edit' end);
 perform 1 from public.clinics where id=p_clinic_id for update;
 perform public.clinic_require_permission(p_clinic_id,case when p_id is null then 'appointments.create' else 'appointments.edit' end);
 if p_id is not null then
  select status::text into previous_status from public.appointments where id=p_id and clinic_id=p_clinic_id;
  if found and p_status is distinct from previous_status then perform public.clinic_require_permission(p_clinic_id,'appointments.status'); end if;
 end if;
 return public.access_appointment_save(p_clinic_id,p_id,p_version,p_patient_id,p_doctor_id,p_start,p_duration,p_status,p_reason);
end;
$$;
create function public.clinic_appointment_status(p_clinic_id uuid,p_id uuid,p_version integer,p_status text) returns uuid
language plpgsql security definer set search_path='' as $$
begin
 perform public.clinic_require_permission(p_clinic_id,'appointments.status');
 perform 1 from public.clinics where id=p_clinic_id for update;
 perform public.clinic_require_permission(p_clinic_id,'appointments.status');
 return public.access_appointment_status(p_clinic_id,p_id,p_version,p_status);
end;
$$;
create function public.clinic_billing_create(p_clinic_id uuid,p_request_key uuid,p_patient_id uuid,p_items jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
begin
 perform public.clinic_require_permission(p_clinic_id,'billing.create');
 perform 1 from public.clinics where id=p_clinic_id for update;
 perform public.clinic_require_permission(p_clinic_id,'billing.create');
 return public.access_billing_create(p_clinic_id,p_request_key,p_patient_id,p_items);
end;
$$;
create function public.clinic_billing_payment(p_clinic_id uuid,p_invoice_id uuid,p_request_key uuid,p_amount text,p_method text,p_reference text) returns uuid
language plpgsql security definer set search_path='' as $$
begin
 perform public.clinic_require_permission(p_clinic_id,'billing.pay');
 perform 1 from public.clinics where id=p_clinic_id for update;
 perform public.clinic_require_permission(p_clinic_id,'billing.pay');
 return public.access_billing_payment(p_clinic_id,p_invoice_id,p_request_key,p_amount,p_method,p_reference);
end;
$$;
create or replace function public.get_patient_numbering(p_clinic_id uuid)
returns table(prefix text,number_width integer,preview text)
language plpgsql security definer set search_path='' as $$
declare p text; w integer; n bigint;
begin
 perform public.clinic_require_permission(p_clinic_id,'patients.create');
 select s.prefix,s.number_width,s.next_number into p,w,n from public.patient_numbering_settings s where clinic_id=p_clinic_id;
 if not found then p:='PT';w:=4;n:=1; end if;
 n:=public.patient_number_available(p_clinic_id,p,w,n);
 return query select p,w,p||lpad(n::text,greatest(w,length(n::text)),'0');
end;
$$;
do $$
declare item record;
begin
 for item in select oid::regprocedure as signature from pg_proc where pronamespace='public'::regnamespace
 and proname in ('clinic_permission_catalog','clinic_default_permissions','clinic_member_role','clinic_is_admin','clinic_can',
 'clinic_require_permission','clinic_access_lock','clinic_access_me','clinic_access_definitions','clinic_access_save',
 'clinic_staff_list','clinic_staff_guard','clinic_staff_role','clinic_staff_invite_prepare','clinic_staff_invite_finish','clinic_staff_invite_close',
 'clinic_appointment_save','clinic_appointment_status','clinic_billing_create','clinic_billing_payment')
 loop
  execute format('revoke all on function %s from public,anon,authenticated',item.signature);
  if item.signature::text !~ 'clinic_access_lock|clinic_staff_guard|clinic_default_permissions|clinic_permission_catalog|clinic_member_role' then
   execute format('grant execute on function %s to authenticated',item.signature);
  end if;
 end loop;
end;
$$;
notify pgrst,'reload schema';
commit;
