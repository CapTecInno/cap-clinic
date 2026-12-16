-- One-time upgrade AFTER existing_clinic_access.sql. Existing membership types stay unchanged.
begin;

create table public.clinic_custom_roles (
 id uuid primary key default gen_random_uuid(),
 clinic_id uuid not null references public.clinics(id),
 name text not null,
 description text not null default '',
 permissions text[] not null default '{}',
 version integer not null default 1,
 unique(id,clinic_id)
);
create unique index clinic_custom_role_name on public.clinic_custom_roles(clinic_id,lower(name));
create table public.clinic_member_role_assignments (
 clinic_id uuid not null,
 user_id uuid not null,
 role_id uuid not null,
 primary key(clinic_id,user_id),
 foreign key(clinic_id,user_id) references public.clinic_members(clinic_id,user_id) on delete cascade,
 foreign key(role_id,clinic_id) references public.clinic_custom_roles(id,clinic_id)
);
alter table public.clinic_staff_invitations add column custom_role_id uuid,
 add foreign key(custom_role_id,clinic_id) references public.clinic_custom_roles(id,clinic_id);
alter table public.clinic_custom_roles enable row level security;
alter table public.clinic_member_role_assignments enable row level security;
revoke all on public.clinic_custom_roles,public.clinic_member_role_assignments from public,anon,authenticated;

create function public.clinic_role_list(p_clinic_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform public.clinic_require_permission(p_clinic_id,'settings.view');
 return jsonb_build_object('roles',coalesce((select jsonb_agg(to_jsonb(r) order by r.name)
 from (select id,name,description,permissions,version from public.clinic_custom_roles where clinic_id=p_clinic_id) r),'[]'::jsonb));
end;
$$;
create function public.clinic_role_save(p_clinic_id uuid,p_id uuid,p_version integer,p_name text,p_description text,p_permissions text[]) returns uuid
language plpgsql security definer set search_path='' as $$
declare role_id uuid; current_version integer; permission text;
begin
 perform public.clinic_access_lock(p_clinic_id);
 p_name:=trim(p_name);
 if p_name is null or length(p_name) not between 1 and 80 or lower(p_name) in ('owner','admin','administrator','doctor','receptionist')
  or p_description is null or length(p_description)>300 then
  raise exception using errcode='22023',message='Enter a unique custom role name (up to 80 characters) and description (up to 300). System role names are reserved.';
 end if;
 if p_permissions is null or array_position(p_permissions,null) is not null or cardinality(p_permissions)>14
  or not p_permissions <@ public.clinic_permission_catalog() or 'settings.view'=any(p_permissions) then
  raise exception using errcode='22023',message='Choose valid non-administrator permissions.';
 end if;
 foreach permission in array p_permissions loop
  if permission not like '%.view' and not (split_part(permission,'.',1)||'.view')=any(p_permissions) then
   raise exception using errcode='22023',message='Create, edit and workflow actions require View for that screen.';
  end if;
 end loop;
 if 'dashboard.view'=any(p_permissions) and not array['patients.view','doctors.view','appointments.view']::text[] <@ p_permissions then
  raise exception using errcode='22023',message='Dashboard requires Patients, Doctors and Appointments view permissions.';
 end if;
 if exists(select 1 from public.clinic_custom_roles where clinic_id=p_clinic_id and lower(name)=lower(p_name) and id is distinct from p_id) then
  raise exception using errcode='22023',message='A role with this name already exists.';
 end if;
 if p_id is null then
  if p_version is not null then raise exception using errcode='22023',message='New roles must not include a version.'; end if;
  insert into public.clinic_custom_roles(clinic_id,name,description,permissions)
  values(p_clinic_id,p_name,trim(p_description),p_permissions) returning id into role_id;
 else
  select version into current_version from public.clinic_custom_roles where id=p_id and clinic_id=p_clinic_id;
  if not found then raise exception using errcode='P0002',message='Custom role not found.'; end if;
  if p_version is distinct from current_version then raise exception using errcode='40001',message='This role changed. Reload before editing.'; end if;
  update public.clinic_custom_roles set name=p_name,description=trim(p_description),permissions=p_permissions,version=version+1 where id=p_id;
  role_id:=p_id;
 end if;
 insert into public.clinic_access_audit(clinic_id,actor_id,action,subject)
 values(p_clinic_id,auth.uid(),case when p_id is null then 'custom_role_created' else 'custom_role_updated' end,role_id::text);
 return role_id;
end;
$$;
create or replace function public.clinic_can(p_clinic_id uuid,p_permission text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare member_role text; custom_permissions text[]; configured jsonb;
begin
 if p_permission is null or not p_permission=any(public.clinic_permission_catalog()) then return false; end if;
 member_role:=public.clinic_member_role(p_clinic_id);
 if member_role is null then return false; end if;
 if member_role in ('owner','admin') then return true; end if;
 if p_permission='settings.view' then return false; end if;
 select r.permissions into custom_permissions from public.clinic_member_role_assignments a
 join public.clinic_custom_roles r on r.id=a.role_id and r.clinic_id=a.clinic_id
 where a.clinic_id=p_clinic_id and a.user_id=auth.uid();
 if found then return p_permission=any(custom_permissions); end if;
 select roles->member_role into configured from public.clinic_role_permissions where clinic_id=p_clinic_id;
 if configured is null then return p_permission=any(public.clinic_default_permissions(member_role)); end if;
 return configured ? p_permission;
end;
$$;
create or replace function public.clinic_access_me(p_clinic_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare member_role text; custom_name text; permissions jsonb;
begin
 member_role:=public.clinic_member_role(p_clinic_id);
 if member_role is null then raise exception using errcode='42501',message='You are not a member of this clinic.'; end if;
 select r.name into custom_name from public.clinic_member_role_assignments a
 join public.clinic_custom_roles r on r.id=a.role_id and r.clinic_id=a.clinic_id
 where a.clinic_id=p_clinic_id and a.user_id=auth.uid();
 select coalesce(jsonb_agg(key),'[]'::jsonb) into permissions
 from unnest(public.clinic_permission_catalog()) key where public.clinic_can(p_clinic_id,key);
 return jsonb_build_object('role',case when member_role in ('owner','admin') then 'administrator' when custom_name is not null then 'custom' else member_role end,
 'role_name',case when member_role in ('owner','admin') then 'Administrator' else coalesce(custom_name,initcap(member_role)) end,'permissions',permissions);
end;
$$;

alter function public.clinic_staff_role(uuid,uuid,text) rename to roles_staff_role;
revoke all on function public.roles_staff_role(uuid,uuid,text) from public,anon,authenticated;
create function public.clinic_staff_role(p_clinic_id uuid,p_user_id uuid,p_role text) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform public.roles_staff_role(p_clinic_id,p_user_id,p_role);
 delete from public.clinic_member_role_assignments where clinic_id=p_clinic_id and user_id=p_user_id;
end;
$$;
create function public.clinic_staff_assign_custom_role(p_clinic_id uuid,p_user_id uuid,p_role_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform public.clinic_access_lock(p_clinic_id);
 if not exists(select 1 from public.clinic_custom_roles where id=p_role_id and clinic_id=p_clinic_id) then
  raise exception using errcode='P0002',message='Custom role not found in this clinic.';
 end if;
 -- The existing enum retains Doctor as a non-administrator storage role.
 perform public.roles_staff_role(p_clinic_id,p_user_id,'doctor');
 insert into public.clinic_member_role_assignments(clinic_id,user_id,role_id) values(p_clinic_id,p_user_id,p_role_id)
 on conflict(clinic_id,user_id) do update set role_id=excluded.role_id;
 insert into public.clinic_access_audit(clinic_id,actor_id,action,subject) values(p_clinic_id,auth.uid(),'custom_role_assigned',p_user_id::text);
end;
$$;

alter function public.clinic_staff_invite_prepare(uuid,text,text,uuid) rename to roles_staff_invite_prepare;
revoke all on function public.roles_staff_invite_prepare(uuid,text,text,uuid) from public,anon,authenticated;
create function public.clinic_staff_invite_prepare(p_clinic_id uuid,p_email text,p_role text,p_request_key uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare invitation jsonb;
begin
 invitation:=public.roles_staff_invite_prepare(p_clinic_id,p_email,p_role,p_request_key);
 if invitation->>'custom_role_id' is not null then raise exception using errcode='40001',message='This request belongs to a custom role invitation.'; end if;
 return invitation;
end;
$$;
create function public.clinic_staff_invite_custom_prepare(p_clinic_id uuid,p_email text,p_role_id uuid,p_request_key uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare invitation jsonb;
begin
 perform public.clinic_access_lock(p_clinic_id);
 if not exists(select 1 from public.clinic_custom_roles where id=p_role_id and clinic_id=p_clinic_id) then raise exception using errcode='P0002',message='Custom role not found in this clinic.'; end if;
 invitation:=public.roles_staff_invite_prepare(p_clinic_id,p_email,'doctor',p_request_key);
 if (invitation->>'dispatch')::boolean then
  update public.clinic_staff_invitations set custom_role_id=p_role_id where id=(invitation->>'id')::uuid;
 elsif (invitation->>'custom_role_id')::uuid is distinct from p_role_id then
  raise exception using errcode='40001',message='This request belongs to a different role.';
 end if;
 return invitation||jsonb_build_object('custom_role_id',p_role_id);
end;
$$;
alter function public.clinic_staff_invite_finish(uuid,uuid,uuid) rename to roles_staff_invite_finish;
revoke all on function public.roles_staff_invite_finish(uuid,uuid,uuid) from public,anon,authenticated;
create function public.clinic_staff_invite_finish(p_clinic_id uuid,p_id uuid,p_user_id uuid default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare invitation public.clinic_staff_invitations%rowtype; account_id uuid;
begin
 perform public.clinic_access_lock(p_clinic_id);
 select * into invitation from public.clinic_staff_invitations where id=p_id and clinic_id=p_clinic_id;
 account_id:=public.roles_staff_invite_finish(p_clinic_id,p_id,p_user_id);
 if invitation.state='sending' and invitation.custom_role_id is not null then
  perform public.clinic_staff_assign_custom_role(p_clinic_id,account_id,invitation.custom_role_id);
 end if;
 return account_id;
end;
$$;
alter function public.clinic_staff_list(uuid) rename to roles_staff_list;
revoke all on function public.roles_staff_list(uuid) from public,anon,authenticated;
create function public.clinic_staff_list(p_clinic_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare directory jsonb; staff jsonb; invitations jsonb;
begin
 directory:=public.roles_staff_list(p_clinic_id);
 select coalesce(jsonb_agg(entry||jsonb_build_object('custom_role_id',r.id,'role_name',r.name)),'[]'::jsonb) into staff
 from jsonb_array_elements(directory->'staff') entry
 left join public.clinic_member_role_assignments a on a.clinic_id=p_clinic_id and a.user_id=(entry->>'user_id')::uuid
 left join public.clinic_custom_roles r on r.id=a.role_id and r.clinic_id=a.clinic_id;
 select coalesce(jsonb_agg(entry||jsonb_build_object('custom_role_id',i.custom_role_id,'role_name',r.name)),'[]'::jsonb) into invitations
 from jsonb_array_elements(directory->'invitations') entry
 join public.clinic_staff_invitations i on i.id=(entry->>'id')::uuid and i.clinic_id=p_clinic_id
 left join public.clinic_custom_roles r on r.id=i.custom_role_id and r.clinic_id=i.clinic_id;
 return jsonb_build_object('staff',staff,'invitations',invitations);
end;
$$;

revoke all on function public.clinic_role_list(uuid),public.clinic_role_save(uuid,uuid,integer,text,text,text[]),
 public.clinic_staff_role(uuid,uuid,text),public.clinic_staff_assign_custom_role(uuid,uuid,uuid),
 public.clinic_staff_invite_prepare(uuid,text,text,uuid),public.clinic_staff_invite_custom_prepare(uuid,text,uuid,uuid),
 public.clinic_staff_invite_finish(uuid,uuid,uuid),public.clinic_staff_list(uuid) from public,anon,authenticated;
grant execute on function public.clinic_role_list(uuid),public.clinic_role_save(uuid,uuid,integer,text,text,text[]),
 public.clinic_staff_role(uuid,uuid,text),public.clinic_staff_assign_custom_role(uuid,uuid,uuid),
 public.clinic_staff_invite_prepare(uuid,text,text,uuid),public.clinic_staff_invite_custom_prepare(uuid,text,uuid,uuid),
 public.clinic_staff_invite_finish(uuid,uuid,uuid),public.clinic_staff_list(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
