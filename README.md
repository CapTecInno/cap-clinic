# CapClinic

CapClinic is a React and TypeScript clinic-management application backed by
Supabase. The Vite development server also runs the Node.js API used by the
application.

> **Database and data warning:** The application expects an existing,
> compatible clinic database. A complete, reviewed migration for a new
> Supabase project is not available. Do not use this application with real
> patient or financial data until the database schema, access policies, and
> deployment have been independently reviewed and tested.

## Requirements

- Node.js 24.x (the repository pins Node.js 24.24.0 with Volta)
- npm
- A Supabase project with the compatible tables described below

## Run locally

### 1. Clone and install

```powershell
git clone https://github.com/CapTecInno/CapClinic.git
cd CapClinic
npm ci
```

### 2. Configure Supabase

Create a file named `.env.local` in the project root and add your project's
URL and **publishable** key:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
```

Find these values in your Supabase project's API settings. `.env.local` is
ignored by Git; keep your local copy and do not commit it. The frontend requires
the `VITE_` variable names shown above.

Never put a Supabase secret or service-role key in a `VITE_` variable or
frontend code. The publishable key is intended for client use; database access
must still be restricted by reviewed Supabase policies.

To onboard someone, a clinic administrator signs in, opens **Settings > Staff
access**, selects **Copy sign-up link**, and shares the copied URL with the
intended user. The user opens that clinic-specific link, creates an account,
and confirms their email. Their request then appears under **Pending sign-up
requests** on the same Staff access screen. The administrator reviews the
request and assigns a role; only then can the user access clinic data.
The Supabase Authentication redirect allowlist must include the application's
`/register/complete` URL for confirmation links.

### 3. Start the app

```powershell
npm run dev
```

Open the local URL printed by Vite (normally `http://localhost:5173`). The
Fastify API is mounted on the same origin under `/api`; you do not need to
start a second API process. Restart Vite after changing `.env.local`.

## Supabase database requirements

This application uses an existing clinic-scoped schema, including
`public.clinics`, `public.profiles`, and `public.clinic_members`. The first
owner setup below applies only when these tables already exist in a compatible
form.

**Do not run** `supabase/migrations/202612150001_clinic_foundation.sql` on this
application's existing clinic database. That foundation migration defines a
different schema and is incompatible with the tables this application uses.
Do not treat it as a migration for a fresh Supabase project either.

### Create the first clinic owner

The app's highest role is `owner`, and it applies to **one clinic**. There is
no product-wide or cross-clinic "super admin" role. A trusted operator with
access to the Supabase Dashboard and SQL Editor can bootstrap the first owner
for an existing clinic:

1. In Supabase, create or invite the intended user under **Authentication >
   Users**. Have the user complete any required email confirmation or
   password-setup steps.
2. In **SQL Editor**, look up the user's Authentication UUID and the existing
   clinic ID. Replace the example email and clinic name with the real values:

   ```sql
   select id, email
   from auth.users
   where lower(email) = lower('owner@example.com');

   select id, name
   from public.clinics
   where name = 'Your Clinic Name';
   ```

   Confirm that the user is the intended person and that each query identifies
   the expected single record. Check that the user's profile exists:

   ```sql
   select id
   from public.profiles
   where id = 'AUTH_USER_UUID'::uuid;
   ```

   If the profile or clinic is missing, stop and investigate the project's
   user/profile setup or clinic provisioning. Do not create a duplicate clinic
   or grant access to a different account.
3. Check whether the user already belongs to that clinic:

   ```sql
   select clinic_id, user_id, role
   from public.clinic_members
   where clinic_id = 'CLINIC_UUID'::uuid
     and user_id = 'AUTH_USER_UUID'::uuid;
   ```

   If a membership exists, do not overwrite its role blindly. If an `owner` or
   `admin` already exists for the clinic, stop; do not bootstrap a second
   administrator. Ask the existing operator to manage staff after the access
   upgrade is applied.
4. Only when the checks above confirm the right user and clinic, and there is
   no existing membership or clinic administrator, run the following in SQL
   Editor. Replace both UUID placeholders with the values you verified:

   ```sql
   do $bootstrap$
   declare
     target_user_id uuid := 'AUTH_USER_UUID'::uuid;
     target_clinic_id uuid := 'CLINIC_UUID'::uuid;
   begin
     if not exists (
       select 1 from auth.users where id = target_user_id
     ) then
       raise exception 'Authentication user not found.';
     end if;

     if not exists (
       select 1 from public.profiles where id = target_user_id
     ) then
       raise exception 'User profile not found; investigate profile setup first.';
     end if;

     if not exists (
       select 1 from public.clinics where id = target_clinic_id
     ) then
       raise exception 'Clinic not found.';
     end if;

     if exists (
       select 1
       from public.clinic_members
       where clinic_id = target_clinic_id
         and user_id = target_user_id
     ) then
       raise exception 'User already has a membership in this clinic.';
     end if;

     if exists (
       select 1
       from public.clinic_members
       where clinic_id = target_clinic_id
         and role::text in ('owner', 'admin')
     ) then
       raise exception 'Clinic already has an administrator; use the app workflow.';
     end if;

     insert into public.clinic_members (clinic_id, user_id, role)
     values (target_clinic_id, target_user_id, 'owner');
   end
   $bootstrap$;
   ```

5. The user can now sign in and open the clinic. After the database access
   upgrade below is applied, use the application's **Settings > Staff access**
   workflow for subsequent staff invitations and role changes.

This SQL is an operator-only bootstrap for the first clinic owner, not a way to
create a global administrator. Do not run it against an unverified clinic or
user.

### Existing-database SQL upgrades

Back up the database and test each change on a development copy first. A
trusted operator can run `supabase/existing_clinic_preflight.sql` in SQL Editor
to inspect compatibility; it is read-only and is not a security certification.

The following scripts are **one-time upgrades**, not rerunnable migrations.
Review each script and the project's schema, policies, grants, triggers, and
integrations before applying:

1. Bootstrap the clinic's first owner as described above.
2. Apply `supabase/existing_clinic_patient_numbering.sql`.
3. Apply `supabase/existing_clinic_appointments.sql`.
4. Apply `supabase/existing_clinic_billing.sql`.
5. Apply `supabase/existing_clinic_access.sql`.
6. To enable self-registration requests, apply
   `supabase/existing_clinic_self_registration.sql` **after** the access
   upgrade. This adds clinic-scoped pending requests that administrators can
   approve or decline in **Settings > Staff access**.
7. To enable custom staff roles, apply
   `supabase/existing_clinic_roles.sql` **after** the access upgrade.

Do not apply these scripts to an unrelated or unreviewed schema. Existing
restrictive policies, unexpected columns or constraints, custom triggers, and
other privileged database functions may require a database specialist to adapt
or reject an upgrade.

## Useful commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the local Vite app and API |
| `npm run build` | Type-check and create a production frontend build |
| `npm run preview` | Preview the frontend and API locally |
| `npm run lint` | Run ESLint |
| `npm run test:dashboard` | Run dashboard API tests |
| `npm run test:appointments` | Run appointment API and database tests |
| `npm run test:billing` | Run billing API and database tests |
| `npm run test:access` | Run staff access and role tests |

Tests use synthetic fixtures and do not validate or connect to your Supabase
project.

## Invitations and deployment

Staff invitations require a server-only Supabase secret/service-role key and a
configured `STAFF_INVITE_REDIRECT_URL`. Keep these in the server process
environment or deployment secret manager only; never expose them through
frontend variables or to clinic staff. Add the redirect URL to Supabase
Authentication's redirect allowlist and configure email delivery before using
invitations. Self-registration confirmation links redirect to
`/register/complete`; allow that URL in Supabase Authentication as well.

`npm run build` builds the frontend. The Vite development and preview servers
are for local use, not production hosting. Production needs the Node API
started separately with `npm run api` and a reverse proxy that serves `/api`
on the same HTTPS origin as the frontend. Configure production credentials
through the deployment environment/secret manager and review the deployment
and database security before handling real data.

## Troubleshooting

- **"Set the Supabase URL and publishable key..."**: Confirm `.env.local` is in
  the repository root, both `VITE_` variables are spelled correctly, and Vite
  was restarted after saving the file.
- **"Vite is not recognized"**: Run `npm ci` from the repository root, then
  retry `npm run dev`.
- **No clinic appears after sign-in**: Verify the configured Supabase project,
  Authentication user UUID, profile, and `clinic_members` row all match.
- **A table or column is missing**: The configured project may not have the
  compatible existing schema. Run the read-only preflight and ask a trusted
  database operator to review it. Do not run the incompatible foundation
  migration as a shortcut.
- **Email confirmation link expired**: Resend confirmation from the sign-in
  action on the clinic-specific registration page and use the newest email
  link. For an invitation email, ask the clinic administrator to help. Keep
  the local server running while opening a link to `localhost`.
