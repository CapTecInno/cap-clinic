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
VITE_APP_URL=https://YOUR_DEPLOYED_APP_DOMAIN
```

Find these values in your Supabase project's API settings. `.env.local` is
ignored by Git; keep your local copy and do not commit it. The frontend requires
the two Supabase `VITE_` variables shown above. Set `VITE_APP_URL` to the
public HTTPS app URL when generating registration and email confirmation links.
Do not use `localhost` or `127.0.0.1` for links that will be opened on another
device.

Never put a Supabase secret or service-role key in a `VITE_` variable or
frontend code. The publishable key is intended for client use; database access
must still be restricted by reviewed Supabase policies.

To onboard someone, a clinic administrator signs in, opens **Settings > Staff
access**, selects **Copy sign-up link**, and shares the copied URL with the
intended user. The user opens that clinic-specific link, creates an account,
and confirms their email. Their request then appears under **Pending sign-up
requests** on the same Staff access screen. The administrator reviews the
request and assigns a role; only then can the user access clinic data.
In Supabase **Authentication > URL Configuration**, set **Site URL** to the
public HTTPS app URL and add its `/register/complete` and `/set-password` URLs
to the redirect allowlist. For the current Vercel deployment, use
`https://clinic-captec.vercel.app` as the app URL. Keep the Site URL and
allowlist aligned with `VITE_APP_URL`. In the confirmation email template, use
`{{ .ConfirmationURL }}` for the confirmation link; do not hard-code a local
URL or use a redirect that bypasses Supabase's requested redirect.

In Supabase **Authentication > Providers > Email**, enable email confirmations
for signups. Configure a working SMTP provider and verified sender under
**Project Settings > Authentication > SMTP Settings** for reliable delivery;
the application can request a confirmation email but cannot override Supabase
email-provider settings or guarantee delivery to the recipient's inbox.

### 3. Start the app

```powershell
npm run dev
```

Open the local URL printed by Vite (normally `http://localhost:5173`). The
Fastify API is mounted on the same origin under `/api`; you do not need to
start a second API process. Restart Vite after changing `.env.local`.

## Phone and tablet access

The interface adapts to phones and tablets. Below 992px, use the header menu
button to open navigation. Forms and dialogs fit the screen; wide data tables
and the weekly appointment calendar scroll horizontally without hiding columns
or actions.

On another device, open the application's deployed **HTTPS URL**. `localhost`
on a phone refers to the phone, not your development computer.

For testing with synthetic data on trusted Wi-Fi only, run:

```powershell
npm run dev -- --host 0.0.0.0
```

Connect the phone or tablet to the same network and open the **Network** URL
printed by Vite. Allow access only on your trusted private network; do not
expose the development server to the public internet. Production access still
requires reviewed hosting, authentication, and database policies as noted above.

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
8. To enable recorded doctor presence, apply
   `supabase/existing_clinic_doctor_availability.sql` **after** the access and
   custom roles upgrades.
9. To enable recurring doctor hours and enforce them for new/rescheduled
   appointments, apply `supabase/existing_clinic_doctor_schedules.sql`
   **after** the doctor availability upgrade. Configure each doctor's weekly
   hours before accepting new appointments.

Do not apply these scripts to an unrelated or unreviewed schema. Existing
restrictive policies, unexpected columns or constraints, custom triggers, and
other privileged database functions may require a database specialist to adapt
or reject an upgrade.

## Interface styling

Action buttons share the Doctors screen's modern rounded styling throughout
the app, including dialogs and drawers. Primary, danger, disabled and
icon-only buttons retain their distinct roles. Inline patient/invoice links
and pagination keep their existing presentation.

Create and update forms share rounded inputs, clearer labels and spacing,
and softly bordered cards and dialogs. The main workspace, header and sidebar
use rounded panels with responsive spacing. Validation states and existing
form behavior are preserved.

## Directory search

Doctors and Patients have a search bar with **All fields** or a selected
criterion. Doctors can be searched by name, specialization, registration
number, phone or email. Patients can be searched by name, patient number,
date of birth (`YYYY-MM-DD`), phone or email.

Search is case-insensitive and supports partial matches; every entered word
must match an allowed field. Phone searches ignore common spaces, brackets
and separators. Results cover all loaded clinic records, not just the current
table page. Changing the search returns to page one; **Clear search** restores
the full list.

## Doctor availability

**Doctor Availability** is visible only to clinic administrators and doctors,
not receptionists or custom roles. Administrators can link a doctor directory
record to an existing doctor login account in the same clinic. Each account
can be linked to one doctor per clinic; directory records still do not create
login accounts.

Doctors toggle their own status on when arriving at the hospital and off when
leaving. Administrators can record any doctor's status. Each change stores the
server timestamp and recording user, with the latest 100 arrival/departure
records shown on the screen. Mark a doctor not available before changing their
linked account.

The Doctors directory shows **Available now**, and the appointment editor
shows the selected doctor's current presence. These screens refresh status
every 15 seconds and when returning to the window. Presence remains as
recorded until toggled off; it does not reset automatically at midnight.
It is informational, not a guarantee of availability at a future appointment
time, and does not block bookings. Failed status reads show availability as
unknown, not as an absence.

## Doctor weekly schedules

Open **Doctors > Actions > View** for a read-only view of the doctor's available
days and times each week, with no editing controls or save action.
Use **More > Schedule** to manage recurring weekly hours.
Administrators can edit every doctor in their clinic; doctors
can edit only the directory record linked to their login account through
**Doctor Availability**. Other staff with Doctors or Appointments view access
can read schedules but cannot edit them.

Enable the working days and set one start/end time range per day, then select
**Save schedule**. Times use **Asia/Colombo**, matching the current clinic
configuration. The end must be later than the start on the same day;
overnight shifts and date-specific exceptions are not supported.

New and rescheduled appointments must fit entirely inside the doctor's weekly
hours. An unconfigured schedule or no enabled days blocks new bookings.
The appointment editor displays the selected doctor's hours, and database
checks enforce them even if a client bypasses the screen. Existing appointments
are not cancelled by schedule changes; unchanged visits can still be managed
or cancelled. Changing the doctor, start time or duration checks the current
schedule. Arrival/departure status remains separate and informational.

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
| `npm run test:access` | Run staff access, role, doctor availability and weekly schedule database tests |
| `node --test server\doctor-availability.test.mjs` | Run doctor availability and weekly schedule API tests |
| `node --test server\directory-search.test.mjs` | Run doctor/patient directory search tests |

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

### Deploy to Vercel

The repository includes a Vercel Node.js function at `api/router.mjs`.
`vercel.json` rewrites every `/api/*` request to this function while preserving
the complete API path and query string, including deeply nested clinic routes.
Keep that rewrite in place. Keep the Vercel project root set to this repository.
Use the Vite framework preset, `npm run build` as the build command, and
`dist` as the output directory.

Configure these variables for each Vercel environment where the app should
run:

- `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for the frontend
  build.
- `VITE_APP_URL=https://clinic-captec.vercel.app` for canonical registration,
  confirmation, and password-reset links.
- `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` for the API function.
- `SUPABASE_SECRET_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`) and
  `STAFF_INVITE_REDIRECT_URL` only when staff invitations are enabled. Keep
  these server-only; never use a `VITE_` prefix for secrets.
- Set `STAFF_INVITE_REDIRECT_URL` to
  `https://clinic-captec.vercel.app/set-password` when using this Vercel domain.

After deploying, `https://<your-domain>/api/health` should return
`{"status":"ok"}`. An unauthenticated clinic API request should return a JSON
401 response; an HTML response indicates the API function is not being reached.
Redeploy after changing environment variables.

When changing the app domain, update `VITE_APP_URL`, Supabase **Site URL**, the
Supabase redirect allowlist, and `STAFF_INVITE_REDIRECT_URL` together. Signup,
resend, and password-reset emails are blocked from using a loopback URL such as
`127.0.0.1`; already-sent emails cannot be changed, so issue a fresh sign-up
link after correcting the configuration.

For other production hosts, run the Node API with `npm run api` and configure a
same-origin reverse proxy that forwards `/api/*` to it. The Vite development
and preview servers are for local use, not production hosting. Review the
deployment and database security before handling real data.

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
