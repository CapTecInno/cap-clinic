<<<<<<< HEAD
# Cap Clinic

## Clinic development status

**Existing clinic databases:** Do not run the bundled foundation migration
over an existing database. The application currently uses the existing
`clinics`, `profiles` and `clinic_members` schema. The bundled foundation
migration and staff-invitation function use a different, incompatible schema.
They must not be used to set up or modify an existing clinic database.

The dashboard and development patient and doctor directory screens use the
existing clinic-scoped schema. Owners and admins can add and edit patients and
doctors; receptionists can add and edit patients. These screens have not yet
been verified against the database or protected by reviewed role policies.
Without the access upgrade below, existing database policies permit clinic
members broader access than the intended staff-role restrictions; hiding actions
in the app does not enforce security. Do not use this system with real patient or financial data until
the policies and application have been independently reviewed and tested.

Appointments use a Node.js API with day/week agendas, a searchable list,
booking, rescheduling and visit-status actions. Scheduling requires the
separate database upgrade and API setup below. Billing supports service-based
invoices, recorded payments, details and printing after its separate upgrade.
Administrator-only staff invitations and role permission definitions require
the access upgrade and server invitation configuration below.
Administrators can edit the registered clinic name, email,
phone, and address in Settings; timezone, currency, and module controls are
not editable. Historical payment balances remain unknown.

### Interface styling

Action buttons use a shared pill-shaped radius defined by `--button-radius` in
[the global stylesheet](src/styles/index.css), including authentication forms,
clinical screens, pagination and dialog actions. Input and card shapes remain unchanged.

### Clinic dashboard

The dashboard uses the authenticated Node.js API at
`/api/clinics/:clinicId/dashboard`. It shows clinic directory counts, today's
recorded patient flow, the earliest six active visits, and appointment activity
for the last seven clinic-calendar days. It does not invent revenue, growth,
waiting times or practitioner availability. Unknown historical visit statuses
are counted separately rather than treated as scheduled or completed.

Quick actions respect the staff role and enabled navigation modules. The clinic
name and symbol come from the shared branding configuration. Refresh reloads
the overview; the displayed time and clinic day update automatically, but the
dashboard does not claim a realtime subscription. Clinic changes cancel pending
requests and clear the previous clinic's overview.
The signed-in workspace fills the viewport: the sidebar and header remain
stationary while the main screen scrolls independently. On short screens,
the sidebar menu can scroll within its own area without hiding its branding.

No new SQL migration is required: reads use the existing clinic-scoped tables,
verified membership and the signed-in user's database permissions. Run
`npm run dev`, or restart it after the API update. Production still requires
the Node API deployment described below. Weekly activity is paginated up to
10,000 records; unavailable or excessive data returns an explicit error instead
of a partial total. `npm run test:dashboard` checks access, local-day boundaries,
status totals, pagination and error handling with synthetic API fixtures.

Settings also supports the existing clinic service catalogue and its base
prices. Active catalogue prices are used for new invoices; doctor-specific
rates are not implemented. Invoice field settings
and appointment configuration are listed but not implemented. Existing
database policies do not enforce the administrator-only service editor until
the access upgrade is applied.

### Staff invitations and role permissions

1. Bootstrap the existing clinic's first owner/admin **before** applying the
   access upgrade. Back up the database, then review and apply the numbering,
   appointment and billing upgrades first. On a development copy apply
   `supabase/existing_clinic_access.sql`, then review before production use.
   This is a one-time transaction, not a rerunnable migration. It expects
   `clinic_members.role` to be text, varchar (at least 12 characters), or an enum
   containing `admin`, `doctor` and `receptionist`; its type and existing owner
   membership are preserved. It also expects unique clinic/user memberships, the existing
   `profiles(id, full_name)` shape, and Supabase Authentication's `auth.users`.
   Additional required profile columns, existing restrictive policies, unknown
   roles, duplicate memberships and custom privileged triggers/functions need
   operator review. Do not apply the incompatible foundation migration.
2. The app uses the access RPCs to load screen permissions. If an RPC is not
   installed yet, the Node API verifies the signed-in user's existing
   `owner`/`admin` membership for the requested clinic and preserves their
   normal administrator access, including the dashboard. Settings explicitly
   reports the pending upgrade; invitations and permission editing stay disabled.
   The dashboard directly verifies owner/admin clinic membership and does not
   depend on configurable permission RPCs for these fixed-access roles.
   Other roles still need the upgrade. Permission denials, membership lookup
   errors and outages never activate this compatibility path.
   Database checks are authoritative.
   Existing owner/admin accounts retain every permission. Administrators can
   configure Doctor and Receptionist permissions in Settings > System permission
   grants and invite/change staff roles in Settings > Staff access.
3. Configure `SUPABASE_SECRET_KEY` (or legacy `SUPABASE_SERVICE_ROLE_KEY`) in the
   **Node server process environment / deployment secret manager only**.
   Configure `STAFF_INVITE_REDIRECT_URL`, e.g.
   `http://localhost:5173/set-password` for local development or the HTTPS
   application's `/set-password` URL in production. Add that exact URL to
   Supabase Authentication's redirect allowlist and configure its SMTP/email
   delivery. Never prefix these secrets with `VITE_`, commit them, put them in
   frontend code or expose them to staff. Restart the Node/Vite server after
   changing its environment. Browsing and normal clinical workflows continue
   using user-scoped publishable-key clients; only invitation delivery uses the
   privileged Authentication client.
4. An administrator enters the new staff member's email and clinic role.
   Supabase sends the password-setup invitation. The staff member sets their
   own name/password; displayed names and staff email identities come from
   Authentication. Authorization comes from clinic memberships, not user-editable
   Authentication metadata. Existing Authentication
   accounts cannot be added through this new-invitation workflow.
5. Unknown delivery outcomes remain pending. Check delivery reconciles a
   newly invited Authentication account without resending; it does not guess
   success. Closing/reopening a submitted form creates a new request key.
   Cancel closes an unconfirmed request without deleting an account or revoking
   email already sent. Inspect Supabase Authentication/email delivery before
   cancelling uncertain requests. Invitations are limited to 20 per clinic/hour.

Permissions cover View/Create/Edit for patients and doctors, View/Create/Edit/
Change status for appointments, and View/Create/Record payment for billing.
Invoices/payments remain immutable; there is no delete/refund permission.
Dashboard access requires Patients, Doctors and Appointments view permissions.
Settings and access administration cannot be granted to non-admin roles.
Permission edits use optimistic versions, while privileged changes serialize on
the clinic row. Own-role changes and owner membership changes are blocked;
the clinic must retain an administrator. New clinic/owner provisioning after
the upgrade requires a separately reviewed database-operator procedure.

Navigation, direct routes, forms and shortcuts use the configured permissions.
Other sessions refresh their UI on focus or within a minute; database checks
apply to subsequent operations even while an old button remains visible.
Broad legacy directory policies are constrained by restrictive policies. Existing
scheduling/ledger RPCs are retained privately behind action-checked wrappers;
public direct appointment/invoice writes remain revoked. Audit records capture
permission, role and completed-invitation changes.
Trusted owners/service roles and unrelated existing privileged functions/views
still require independent review; this upgrade is not an audit of the remote
project. Test real multi-connection races, auth/profile triggers and invitation
delivery on a development copy. `npm run test:access` uses synthetic API and
embedded PostgreSQL fixtures; it never sends real invitations.

### Custom role management

After the access upgrade, review and apply
[existing_clinic_roles.sql](supabase/existing_clinic_roles.sql) **once** in the
same Supabase project. Do not rerun the previous access upgrade. Back up and
test on a development copy first. The additional upgrade preserves the existing
text/varchar/enum membership column and all current owner/admin assignments.

**Settings > Role management** now opens its own screen. Administrators can
create roles such as Nurse, Pharmacist or Lab Assistant, edit their names and
descriptions, and choose screen/action permissions. New roles start with no
permissions. Administrator, Doctor and Receptionist remain protected system
roles; their existing permission definitions stay under System permission grants.
Custom roles cannot grant Settings or access administration.

Custom roles appear in Staff access for existing staff assignments and new
email invitations. They use independent, clinic-scoped permissions rather than
inheriting Doctor defaults. The underlying membership retains the non-admin
Doctor enum value for compatibility; authorization and displayed custom role
names come from the protected role/assignment records. Any old privileged
functions or external clients that authorize solely from the legacy enum need
independent review before deployment.

Owner/self-administrator protections remain enforced. Switching a staff member
back to a system role removes the custom assignment. Retrying a completed
invitation never overwrites later role changes. Permission changes apply to
subsequent checked database operations; staff UI refreshes on focus or within
a minute. Concurrent edits use versions and report conflicts. Role deletion,
deactivation, multiple simultaneous roles and per-user permission overrides are
not included.

The Node API exposes clinic-scoped role listing, creation and versioned editing.
Without the new upgrade, only custom role management is unavailable; existing
system-role workflows remain usable, with an explicit setup error for custom
roles. `npm run test:access` includes custom-role HTTP and database regressions
for text, varchar and enum memberships using synthetic accounts only.

Patient numbers are assigned on insert, starting with `PT0001`. Administrators
can change the prefix and minimum digit count in Settings > Patient number
definitions. The sequence continues across format changes; existing numbers
are unchanged. The number displayed before saving is a preview and may change
if another patient is saved first.

This feature requires a trusted operator to back up the existing database,
review its schema, policies, patient-number constraints and triggers, check
for duplicate `(clinic_id, patient_number)` pairs, and apply
`supabase/existing_clinic_patient_numbering.sql` in its SQL Editor. Do not run
the incompatible foundation migration. The script adds a unique index and
an insert trigger that overrides any supplied patient number, including for
other clients. Existing global uniqueness constraints or other insert triggers
may require separate review. Previously used numbers are skipped if present;
the sequence starts at the first available number, not necessarily above all
existing numbers. The database changes must be tested against a development
copy before deployment. Until the script is applied, adding patients and
loading patient-number settings will show an error.

Doctor directory records do not create login accounts. The doctor form
requires all displayed fields and accepts Sri Lankan phone numbers in local
or +94 format. These form validations do not replace database-side validation
or access controls.

### Clinic name and symbol

Edit `src/config/clinic.config.ts` to set the application-wide display name and
symbol/logo. It currently imports `src/assets/ClinicLogo.jpeg`:

```ts
import clinicLogo from "../assets/ClinicLogo.jpeg";

// Inside clinicConfig:
clinicName: "Your Clinic",
// Inside branding:
logoUrl: clinicLogo,
```

Replace that image or change the import to another image in `src/assets`.
Alternatively, place an image at `public/branding/clinic-logo.png` (create the
folder if needed) and set `logoUrl: "/branding/clinic-logo.png"`.
Local JPEG, PNG, SVG and WebP images are supported. Keep `logoUrl` empty
to display the first letter of `clinicName` instead. A configured image must
exist; a failed image request is not silently replaced with another symbol.

The same name and symbol appear in the sidebar (including collapsed mode),
header, authentication screens, configuration overview and printable invoices.
The browser title uses the name; its icon uses the configured image when set.
`branding.tagline` controls the authentication-screen tagline. Restart the dev
server if necessary; rebuild and redeploy the frontend for production changes.
No database migration or API change is required.

Display branding overrides registered clinic names in these branding locations,
including **all invoice reprints**, as requested. Stored invoice snapshots,
patient data, prices, contacts and payments are not changed. The editable
registered clinic name and multi-clinic selection labels remain database-backed
so different clinic records can still be distinguished. This configuration is
shared by the deployed application, not a per-clinic branding setting.

### Appointment scheduling setup

1. Back up the existing database and review its appointment schema, grants,
   triggers, and any integrations that write appointments. On a development
   copy, apply `supabase/existing_clinic_appointments.sql` in Supabase SQL Editor.
   **Do not run the incompatible foundation migration.**
2. The script expects UUID IDs and `appointments.appointment_date` as
   `timestamptz`. It adds nullable `duration_minutes` and a `schedule_version`,
   converts `status` to text, removes single-column status CHECK constraints,
   and preserves existing status values. Multi-column status constraints and
   remaining inherited/column-level write grants cause a rollback for manual
   review. Back up first; this is a one-time script, not a rerunnable migration.
3. Appointment writes by `anon`/`authenticated` are revoked. Authorized RPCs
   check clinic membership, doctor/patient ownership, status transitions,
   optimistic versions, and overlapping bookings. Clinic-row locks serialize
   competing writes. Existing clients/integrations must use the RPCs or Node
   API, not direct table writes. Trusted database owners and service roles are
   outside this public-client enforcement boundary.
4. Existing durations are **not guessed**. An earlier active appointment with
   an unknown duration blocks later overlapping-resource bookings until staff
   set its duration or close/cancel the visit. Cancel/no-show actions work
   without a duration. Back-to-back visits are permitted; a doctor or patient
   cannot have overlapping active bookings. No automatic clinic-hours or
   doctor-availability assumptions are made.
5. Install the declared dependencies with `npm install`. With Node.js 22+
   (the project config selects Node.js 24), run `npm run dev`. Vite starts the
   real Fastify API on the same origin under `/api`; a second terminal or
   listener on port `3001` is **not** needed. Restart an already-running dev
   server after updating its configuration. `npm run preview` also mounts the
   API for local preview.
6. The API reads the existing Supabase URL and **publishable** key from
   `.env.local`; these clinical endpoints need no service-role key. Optional server variables are
   `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. The same authentication,
   validation and booking handlers run in development and standalone mode.
7. For Vercel, configure `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_PUBLISHABLE_KEY` in the project's Production environment.
   The Vercel function under `api/` serves the Fastify API; optional staff
   invitations also need the server-only `SUPABASE_SECRET_KEY` (or legacy
   `SUPABASE_SERVICE_ROLE_KEY`) and `STAFF_INVITE_REDIRECT_URL`. Never expose
   those secret keys with a `VITE_` prefix. Deploy a preview and verify the
   application before deploying to production. Alternatively, run the
   standalone Node API using `npm run api` and reverse-proxy `/api` on the
   same HTTPS origin as the frontend. Standalone settings are `API_PORT`
   (default `3001`) and `API_HOST` (default `127.0.0.1`). Built frontend files
   alone do **not** run the API; the Vite development and preview servers are
   not production application servers.

By default, administrators and receptionists can manage bookings; doctors have read-only
access. After the access upgrade, the saved role permissions control individual actions. Terminal visits cannot be reopened; book a follow-up instead. New or
rescheduled times must be in the future. Check-in, consultation, completion
and no-show actions are available from the scheduled start time. Times use
the clinic timezone configured in the app. Searches and patient details are
not included in normal API request logs.

`npm run test:appointments` runs API tests and the SQL upgrade/rules against an
isolated embedded PostgreSQL database using synthetic records. These tests do
not connect to the configured Supabase project and do not certify its existing
schema, policies, triggers or concurrent multi-connection behavior. Test the
upgrade and concurrent bookings on a development copy before production use.
SMS/WhatsApp reminders, payment processing, teleconsultation, recurring visits and doctor
working-hours configuration are not included.

### Billing setup

1. Back up the existing database and review its invoice/service schema,
   triggers, grants and existing payment integrations. Test
   `supabase/existing_clinic_billing.sql` on a development copy, then apply it
   using Supabase SQL Editor. Do not run the incompatible foundation migration.
   The one-time script expects UUID IDs, numeric invoice totals and service
   prices, and a `timestamptz` invoice issue date. Existing invoice totals that
   are negative, out of range or have sub-cent precision stop the upgrade.
2. The script converts invoice status to text, removes single-column status
   CHECK constraints, and revokes direct public-client invoice writes.
   Multi-column status constraints and remaining inherited/column write grants
   require manual review. Other clients must migrate to the checked API/RPC
   workflows. New private item, snapshot and payment-ledger tables use RLS;
   membership is checked in every exposed billing function.
3. Run `npm run dev`. The existing Node.js/Fastify API automatically serves
   `/api/clinics/:clinicId/billing/*` in development and local preview.
   Standalone production API setup is the same as for appointments above.
4. By default, administrators and receptionists can issue invoices and record payments.
   The access upgrade allows administrators to configure these role permissions.
   Add patients and active services first. Service prices are checked again
   at issue time; if a price changes, close/reopen the invoice form and review
   the latest catalogue prices before submitting.

Invoices use LKR and global `INV000001`-style numbers; existing matching numbers
are skipped. Sequence gaps after failed/rolled-back transactions are expected.
Quantity, prices and totals are calculated with exact decimal arithmetic in
PostgreSQL and integer cents in the browser. Invoice totals are limited to
9,999,999,999.99 LKR. Invoices snapshot clinic, patient and item descriptions and
prices, so subsequent directory/catalogue edits do not rewrite issued bills.
The name and logo displayed on prints use the current application branding
configuration, including reprints; stored snapshots remain unchanged.
Tax, discounts, invoice editing, voids, refunds and reconciliation of historical
payments are not implemented.

Payments record money already received; card/bank-transfer methods do not
process a charge or initiate a transfer. Never enter card numbers, CVVs or
bank credentials. Payment history is append-only through the public API.
Clinic-row locking prevents overpayment races; per-form idempotency keys
prevent repeated submissions from recording the same invoice/payment twice.
If a request has an uncertain network outcome, retry the same form rather
than starting a new transaction; inspect the invoice history before recording
a different payment. Trusted database owners/service roles and old privileged
triggers are outside these public-client protections and must be reviewed.

Historical invoices retain their recorded status and total, but their item
and payment history and balances remain **unknown**. They cannot accept new
ledger payments or be printed as reconstructed itemized invoices. Summary
cards cover invoices issued in the selected date range: payment/outstanding
totals include only invoices created by the new workflow, and payments are
amounts applied to those invoices, not cash collected within that date range.

`npm run test:billing` checks the SQL upgrade, exact totals, stale prices,
idempotency, overpayments, access control, historical balances, snapshots and
API-to-ledger persistence using synthetic embedded PostgreSQL fixtures.
Production compatibility and real multi-connection concurrency must still be
tested against a development copy of the actual Supabase project.

### Read-only compatibility check

Before adapting the remaining workflows, a project operator can run
`supabase/existing_clinic_preflight.sql` in the SQL Editor of the **existing**
project. It only reads schema metadata and aggregate counts; it does not
change the database or return individual patient records. It expects the
existing tables described above and will report an error if they are missing.
Review the output before sharing it, since policy or trigger definitions and
free-text status values can contain sensitive information. Do not share keys,
credentials, or patient details.

The check is not a migration or a security certification. The incompatible
foundation migration and its bundled staff invitation function must not be used on this
database.

## Initial clinic setup

These are **development instructions**, not a production deployment procedure.
Each clinic is intended to have its own Supabase project. A reviewed migration
to create the current clinic-scoped schema in a new project is not yet available.
Do not assume the bundled foundation migration creates the schema needed by
the current app.

Bootstrap the first owner using steps 2 and 3 **before** applying the access
upgrade. After applying it, use the application's checked staff APIs rather than
manual membership writes.

The steps below apply only to a development project that **already has** the
compatible `clinics`, `profiles`, and `clinic_members` tables. A trusted project
operator needs access to its Supabase dashboard and SQL Editor. Back up
important data before making database changes.

### 1. Connect the app

1. Copy the project's Supabase URL and publishable key from its API settings.
2. Set these values in `.env.local`:

   ```env
   VITE_SUPABASE_URL=your_project_url
   VITE_SUPABASE_PUBLISHABLE_KEY=your_publishable_key
   ```

3. Configure the app's actual URL in Supabase Authentication URL Configuration.
   Allow its `/login` and `/set-password` URLs in the redirect allowlist.
   For local development, use the URL shown by Vite, for example
   `http://localhost:5173/set-password`. An invitation must redirect to
   `/set-password` so the invited user can set their password.
4. Install dependencies with `npm ci`, then start the app with `npm run dev`.
   Restart the server after changing `.env.local`.

Never put a Supabase service-role or secret key in `.env.local` or frontend
code, and never share it with clinic staff.

### 2. Invite the first clinic owner

The `owner` role is the highest **clinic-specific** role in the existing
schema. It is not a product-wide super administrator and does not automatically
grant access to other clinics. The app displays both `owner` and `admin` as
administrators.

1. The project operator invites the intended owner in Supabase
   **Authentication > Users**. Configure the invitation redirect to the app's
   `/set-password` URL. The owner uses the email link to set their password.
2. In Authentication > Users, copy the invited user's UUID. Confirm the user
   is the intended owner before granting access.
3. In **Table Editor > profiles**, confirm a profile exists with that UUID as
   its `id`. If it does not, stop and investigate the user-profile setup;
   membership requires a matching profile.

### 3. Assign the owner to the clinic

1. In **Table Editor > clinics**, find the correct clinic and copy its `id`.
   Do not create another clinic if it already exists.
2. If the clinic does not yet exist, a trusted operator may create it in SQL
   Editor by replacing the placeholders below. Use the intended owner's UUID
   as `created_by`, and copy the returned clinic ID:

   ```sql
   insert into public.clinics (name, created_by)
   values ('<CLINIC_NAME>', '<OWNER_USER_UUID>')
   returning id;
   ```

3. Check whether this user is already a member of that clinic:

   ```sql
   select role from public.clinic_members
   where clinic_id = '<CLINIC_ID>' and user_id = '<OWNER_USER_UUID>';
   ```

4. Only if the query returns **no rows**, the operator can grant the first
   owner access:

   ```sql
   insert into public.clinic_members (clinic_id, user_id, role)
   values ('<CLINIC_ID>', '<OWNER_USER_UUID>', 'owner');
   ```

   If a membership already exists, do not overwrite it blindly; review the
   existing role with the project operator.
5. Apply the numbering, appointment, billing and access upgrades, and configure
   server invitations as described above. The owner can then sign in and select
   the clinic if prompted. An account without a clinic membership cannot view
   the clinic dashboard.

### 4. Add other clinic staff

Sign in as the clinic administrator and open **Settings > Staff access**.
Choose **Invite staff**, enter the new account's email and select Administrator,
Doctor or Receptionist. The recipient follows the email to choose their name
and password. Use **Change role** for existing members and **System permission
grants** to configure Doctor/Receptionist screen actions. The selected clinic
scopes all assignments; no global Authentication user directory is exposed.

### Troubleshooting

- **Not a member of a clinic:** Verify the app points to the correct project
  and that the signed-in user's UUID and clinic ID match a row in
  `clinic_members`.
- **Missing profile:** A trusted project operator should inspect the profile
  creation trigger and user setup. Do not grant a role to another account.
- **Missing `clinic_members`:** The project does not have the compatible schema
  expected by this app. Do not run the incompatible foundation migration over
  existing tables.

## Email confirmation

Supabase may require users to confirm their email before signing in. Open the
confirmation link in the email; if it is expired or already used, enter the
email address on the sign-in page and select **Resend confirmation email**.
Check the spam folder and use the newest link.

Keep the local dev server running when opening local email links. `localhost`
and `127.0.0.1` on another device refer to that device, not the development
computer. Configure a public app URL for links opened on other devices.

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react/README.md) uses [Babel](https://babeljs.io/) for Fast Refresh
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react-swc) uses [SWC](https://swc.rs/) for Fast Refresh

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type aware lint rules:

- Configure the top-level `parserOptions` property like this:

```js
   parserOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
    project: ['./tsconfig.json', './tsconfig.node.json'],
    tsconfigRootDir: __dirname,
   },
```

- Replace `plugin:@typescript-eslint/recommended` to `plugin:@typescript-eslint/recommended-type-checked` or `plugin:@typescript-eslint/strict-type-checked`
- Optionally add `plugin:@typescript-eslint/stylistic-type-checked`
- Install [eslint-plugin-react](https://github.com/jsx-eslint/eslint-plugin-react) and add `plugin:react/recommended` & `plugin:react/jsx-runtime` to the `extends` list
=======
# CapClinic
Cap Tec Clinic Management System
>>>>>>> origin/main
