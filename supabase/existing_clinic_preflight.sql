-- Read-only compatibility check for an existing clinic project.
-- Returns schema metadata and aggregate counts, not patient records.
-- Run in the SQL Editor of the existing project, not the foundation migration.

with column_info as (
select table_name, column_name, udt_name, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name in ('clinics', 'profiles', 'clinic_members', 'patients',
                     'doctors', 'appointments', 'invoices', 'services',
                     'payments', 'clinic_settings')
), policy_info as (
select tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('clinics', 'profiles', 'clinic_members', 'patients',
                    'doctors', 'appointments', 'invoices', 'services',
                    'payments', 'clinic_settings')
), rls_info as (
select c.relname as table_name, c.relrowsecurity as rls_enabled,
       c.relforcerowsecurity as rls_forced
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p')
  and c.relname in ('clinics', 'profiles', 'clinic_members', 'patients',
                    'doctors', 'appointments', 'invoices', 'services',
                    'payments', 'clinic_settings')
), constraint_info as (
select c.relname as table_name, con.conname as constraint_name,
       con.convalidated as validated, pg_get_constraintdef(con.oid) as definition
from pg_constraint con
join pg_class c on c.oid = con.conrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('clinics', 'profiles', 'clinic_members', 'patients',
                    'doctors', 'appointments', 'invoices', 'services',
                    'payments', 'clinic_settings')
), trigger_info as (
select event_object_table as table_name, trigger_name, action_timing,
       event_manipulation, action_statement
from information_schema.triggers
where event_object_schema = 'public'
  and event_object_table in ('clinics', 'profiles', 'clinic_members', 'patients',
                             'doctors', 'appointments', 'invoices', 'services',
                             'payments', 'clinic_settings')
), grant_info as (
select c.relname as table_name,
       case when acl.grantee = 0 then 'PUBLIC' else pg_get_userbyid(acl.grantee) end as grantee,
       acl.privilege_type, acl.is_grantable
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) acl
where n.nspname = 'public' and c.relkind in ('r', 'p')
  and c.relname in ('clinics', 'profiles', 'clinic_members', 'patients',
                    'doctors', 'appointments', 'invoices', 'services',
                    'payments', 'clinic_settings')
), consistency_info as (
select 'appointments_with_missing_or_other_clinic_patient' as check_name, count(*) as row_count
from public.appointments a
left join public.patients p on p.id = a.patient_id and p.clinic_id = a.clinic_id
where p.id is null
union all
select 'appointments_with_missing_or_other_clinic_doctor', count(*)
from public.appointments a
left join public.doctors d on d.id = a.doctor_id and d.clinic_id = a.clinic_id
where a.doctor_id is not null and d.id is null
union all
select 'invoices_with_missing_or_other_clinic_patient', count(*)
from public.invoices i
left join public.patients p on p.id = i.patient_id and p.clinic_id = i.clinic_id
where p.id is null
union all
select 'future_appointments_with_doctor', count(*)
from public.appointments
where appointment_date >= now() and doctor_id is not null
), status_info as (
select 'appointments' as table_name, status, count(*) as row_count
from public.appointments
group by status
union all
select 'invoices', status, count(*)
from public.invoices
group by status
)
select 'columns' as section, to_jsonb(info) as details from column_info info
union all select 'policies', to_jsonb(info) from policy_info info
union all select 'rls', to_jsonb(info) from rls_info info
union all select 'constraints', to_jsonb(info) from constraint_info info
union all select 'triggers', to_jsonb(info) from trigger_info info
union all select 'grants', to_jsonb(info) from grant_info info
union all select 'consistency', to_jsonb(info) from consistency_info info
union all select 'statuses', to_jsonb(info) from status_info info
order by section, details;
