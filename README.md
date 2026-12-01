# PayPilot HRMS & Payroll SaaS

A multi-tenant Human Resource Management System (HRMS) and Payroll platform foundation built with React, Express, TypeScript, Tailwind CSS, Prisma, self-managed PostgreSQL, and Keycloak OpenID Connect.

---

## 1. Project Overview

**PayPilot** provides growing and enterprise organizations with a unified interface for workforce administration:

- **Workforce & Department Directory:** Centralized employee records, job profiles, and structural hierarchy.
- **Attendance & Time Logs:** Daily check-in tracking, on-site vs. remote workforce indicators, and shift durations.
- **Leave Request Management:** Tiered manager→HR approvals, per-step history, cancellation, and an org-wide holiday calendar.
- **Payroll Cycles & Payslips:** Batch period runs, gross-to-net salary reconciliations, and payslip distribution.
- **Multi-Tenant Foundation:** Database-enforced tenant isolation plus role-based access levels (`SUPER_ADMIN`, `ADMIN`, `HR_MANAGER`, `MANAGER`, `EMPLOYEE`).

> **Current state:** The Supabase-era runtime has been replaced with self-managed PostgreSQL and Keycloak. Authentication uses Authorization Code + PKCE S256; the API verifies Keycloak JWTs through JWKS; PostgreSQL RLS isolates tenants using transaction-local context. The employee directory, dashboard, attendance, leave, payroll imports, payroll calculations, payslips, and settings-backed statutory payroll features are connected to live APIs. The demo data and observability stack are optional local-development tooling.

### Product Screenshots

The following images show the main HR and employee-facing screens. They use isolated illustrative fixture data, not real employee records.

| Sign in | HR dashboard |
|---|---|
| ![PayPilot sign-in page](docs/screenshots/login.png) | ![Organization dashboard](docs/screenshots/dashboard.png) |

| Employee directory | Departments |
|---|---|
| ![Employee directory](docs/screenshots/employees.png) | ![Departments](docs/screenshots/departments.png) |

| Attendance | Leave approvals |
|---|---|
| ![Attendance records](docs/screenshots/attendance.png) | ![Leave requests](docs/screenshots/leave.png) |

| Payroll runs | Employee payslips |
|---|---|
| ![Payroll runs](docs/screenshots/payroll.png) | ![Employee payslips](docs/screenshots/my-payslips.png) |

---

## 2. Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 18, Vite, TypeScript, Tailwind CSS, React Router 6, Lucide React, Recharts, `keycloak-js` |
| **Backend** | Node.js, Express, TypeScript, Zod, `jose`, `dotenv` |
| **Database & ORM** | Self-managed PostgreSQL 16, Prisma ORM 5.x, native Row-Level Security |
| **Identity provider** | Keycloak 26.2.5 (Authorization Code + PKCE S256, JWKS) |
| **Local infrastructure** | Docker Compose (PostgreSQL, Keycloak, Prometheus, Grafana) |
| **Workspace & Tooling** | `npm` Workspaces, TypeScript (strict mode) |

---

## 3. Repository Architecture

```text
paypilot/
├── apps/
│   ├── web/                          # Frontend React SPA
│   │   ├── public/silent-check-sso.html
│   │   └── src/
│   │       ├── app/                  # App entry & React Router setup
│   │       ├── components/           # Layout, auth guard, UI primitives
│   │       ├── contexts/             # AuthContext (Keycloak session in memory)
│   │       ├── pages/                # Navigable views
│   │       ├── lib/                  # Keycloak, API client, feature clients
│   │       ├── types/                # Shared frontend DTOs
│   │       └── main.tsx
│   │
│   └── api/                          # Backend Express service
│       └── src/
│           ├── config/               # Zod-validated environment config
│           ├── features/             # Attendance, dashboard, leave, payroll/imports
│           ├── lib/                  # Prisma, tenant context, Keycloak admin, metrics
│           ├── middleware/           # JWT verification, errors, logging
│           ├── routes/               # Auth, employees, departments, health
│           ├── types/                # Authenticated request/auth context types
│           └── server.ts             # Express bootstrap & graceful shutdown
│
├── prisma/
│   ├── schema.prisma                 # Canonical schema (provider-neutral identity)
│   └── migrations/                   # Active forward-only migrations
├── prisma/migrations-legacy-supabase/# Archived Supabase-era history (not applied)
├── docker/
│   ├── postgres/init/01-init.sh      # Roles, databases, default privileges
│   ├── keycloak/realm/               # Realm/client/audience import
│   ├── prometheus/                   # Scrape config, alert rules, rule tests
│   └── grafana/                      # Provisioned datasource and dashboards
├── scripts/provision-dev-user.ts     # Controlled Keycloak + PayPilot provisioning
├── docs/
│   ├── architecture.md
│   ├── authentication.md
│   ├── OBSERVABILITY.md              # Metrics, dashboards, alerts, runbook
│   └── RLS-IMPLEMENTATION.md
├── docker-compose.yml
├── .env.example
└── package.json
```

---

## 4. Prerequisites

- **Node.js:** v18 or later (tested on Node.js v24)
- **npm:** v9 or later
- **Docker:** with either the `docker compose` plugin or the standalone `docker-compose` command
- **Ports:** `5433` (PostgreSQL), `8080` (Keycloak), `4000` (API), `9090` (Prometheus), and `3000` (Grafana) by default

Port `5433` is the default host port so the stack does not collide with a local PostgreSQL listening on `5432`. Change `POSTGRES_PORT` if needed. Prometheus and Grafana publish on `127.0.0.1` only; change `PROMETHEUS_PORT` or `GRAFANA_PORT` if those ports are already in use.

---

## 5. Installation & Setup

### 5.1 Install dependencies

```bash
npm install
```

### 5.2 Configure environment

```bash
cp .env.example .env
```

Replace every `change-me` value in `.env` with a strong, unique secret. The file is gitignored. At minimum these must be set:

- `POSTGRES_ADMIN_PASSWORD`
- `PAYPILOT_MIGRATOR_PASSWORD`
- `PAYPILOT_APP_PASSWORD`
- `KEYCLOAK_DB_PASSWORD`
- `KEYCLOAK_ADMIN_PASSWORD`
- `KEYCLOAK_DEV_USER_PASSWORD`

For a repeatable presentation setup, use the [presentation runbook](docs/DEMO.md). It covers the idempotent demo seed, preflight checks, authenticated Grafana traffic, and recovery steps.

Connection strings in `.env` must embed the same role credentials:

```ini
# Runtime: least-privileged role used by the API (no BYPASSRLS, does not own tables)
DATABASE_URL="postgresql://paypilot_app:<app-password>@localhost:5433/paypilot?schema=public"

# Migrations and controlled provisioning only
DIRECT_URL="postgresql://paypilot_migrator:<migrator-password>@localhost:5433/paypilot?schema=public"
```

### 5.3 Start PostgreSQL and Keycloak

```bash
npm run infra:up
# equivalent: docker-compose up -d postgres keycloak
```

`infra:up` starts only PostgreSQL and Keycloak so a fresh clone does not need the metrics token yet. The full observability stack is started separately in [section 10.2](#102-start-the-stack) after generating the token. Docker Compose validates the whole file, so `.env` must still define `GRAFANA_ADMIN_PASSWORD` (copy it from `.env.example`) even for this partial start.

Wait until the containers are healthy:

```bash
docker ps --filter name=paypilot
```

The PostgreSQL init script creates:

- database `paypilot`, owned by `paypilot_migrator`
- database `keycloak`, owned by the `keycloak` role
- runtime role `paypilot_app` with connection and DML privileges only
- no shared database credentials between PayPilot and Keycloak

### 5.4 Apply migrations and generate Prisma Client

```bash
npm run prisma:generate
npm run db:migrate
npm run db:status
```

`db:migrate` runs `prisma migrate deploy` against `DIRECT_URL`. Do not use `prisma db push`; the RLS policies and grants are part of the migration history.

### 5.5 Provision a development user

The provisioning script creates the Keycloak user when needed, then links that **exact Keycloak subject** to a PayPilot user. It never links accounts by email during authentication.

```bash
npm run provision:user -- \
  --email admin@paypilot.local \
  --org-name "PayPilot Demo" \
  --role ADMIN
```

The password for the created Keycloak user is `KEYCLOAK_DEV_USER_PASSWORD` from `.env`.

### 5.6 Seed demo departments

Seed the six demo departments (idempotent, requires the demo organization):

```bash
npm run seed:dev
```

Override the organization with `SEED_ORGANIZATION_SLUG`. The script never creates employees or organizations.

### 5.7 Run the applications

```bash
npm run dev
```

- Frontend: http://localhost:5173
- API: http://localhost:4000
- Keycloak: http://localhost:8080

Vite binds strictly to port `5173`, which must match the Keycloak redirect URI.
If the API listens on a different port or host, set `API_PROXY_TARGET` in the
root `.env` (for example, `http://localhost:4100`).

Or run them separately:

```bash
npm run dev:web
npm run dev:api
```

Sign in at http://localhost:5173/login with the provisioned email and development password.

---

## 6. Environment Variables

| Variable | Purpose |
|---|---|
| `POSTGRES_PORT`, `POSTGRES_ADMIN_USER`, `POSTGRES_ADMIN_PASSWORD` | PostgreSQL container and bootstrap admin |
| `PAYPILOT_DB_NAME`, `PAYPILOT_MIGRATOR_USER`, `PAYPILOT_MIGRATOR_PASSWORD` | PayPilot database and table-owning migration role |
| `PAYPILOT_APP_USER`, `PAYPILOT_APP_PASSWORD` | Least-privileged runtime role |
| `KEYCLOAK_DB_NAME`, `KEYCLOAK_DB_USER`, `KEYCLOAK_DB_PASSWORD` | Separate Keycloak database credentials |
| `KEYCLOAK_PORT`, `KEYCLOAK_ADMIN_USER`, `KEYCLOAK_ADMIN_PASSWORD` | Keycloak bootstrap admin |
| `PORT`, `CORS_ORIGIN`, `NODE_ENV` | API runtime settings; Vite uses fixed port `5173` for Keycloak redirects |
| `HOST` | API listen interface; `0.0.0.0` is required for Docker-hosted Prometheus |
| `METRICS_TOKEN_FILE` | Path to the `/metrics` bearer token; relative paths resolve from the repo root |
| `HOST_GID` | Host group id that owns the metrics token; Prometheus joins this group via `group_add` to read the Compose secret |
| `DATABASE_URL`, `DIRECT_URL` | Runtime and migration connection strings |
| `PAYROLL_IMPORT_STORAGE_DIR` | Optional private directory for raw payroll registers; defaults to `<repo>/var/payroll-imports` |
| `KEYCLOAK_URL`, `KEYCLOAK_REALM`, `KEYCLOAK_CLIENT_ID` | Keycloak server and public client |
| `KEYCLOAK_ISSUER`, `KEYCLOAK_AUDIENCE` | Exact JWT issuer and API audience |
| `KEYCLOAK_JWKS_URI` | Optional JWKS override; defaults to issuer `/protocol/openid-connect/certs` |
| `KEYCLOAK_ADMIN_CLIENT_ID`, `KEYCLOAK_ADMIN_CLIENT_SECRET` | Confidential service-account client used to invite employees; existing accounts are not password-reset |
| `KEYCLOAK_DEV_USER_PASSWORD` | Development-only password used by provisioning |
| `VITE_API_URL`, `VITE_KEYCLOAK_URL`, `VITE_KEYCLOAK_REALM`, `VITE_KEYCLOAK_CLIENT_ID` | Frontend build-time configuration |
| `API_PROXY_TARGET` | Optional Vite development proxy target; defaults to `http://localhost:4000` |
| `PROMETHEUS_PORT`, `GRAFANA_PORT` | Localhost-bound Prometheus and Grafana ports |
| `GRAFANA_ADMIN_USER`, `GRAFANA_ADMIN_PASSWORD` | Grafana admin login |

---

## 7. Authentication Flow

1. The SPA calls `keycloak.login()` with Authorization Code flow and PKCE S256.
2. Keycloak redirects back to `http://localhost:5173/` with an authorization code.
3. `keycloak-js` exchanges the code and keeps the access token in memory.
4. The SPA calls `GET /api/auth/me` with `Authorization: Bearer <token>`.
5. The API verifies signature, `RS256`, issuer, `paypilot-api` audience, `exp`, and `nbf` against the realm JWKS.
6. The API resolves the exact `(issuer, subject)` pair with `public.paypilot_resolve_identity(text, text)`.
7. The API loads the user and organization inside a tenant-scoped transaction and updates `lastLoginAt`.
8. Invalid, expired, tampered, or unprovisioned identities receive `401`. Inactive users receive `403`.

Tokens are never written to `localStorage` or `sessionStorage`. The realm disables implicit and hybrid flows, and the public client has restricted redirect URIs and web origins. See [docs/authentication.md](./docs/authentication.md).

---

## 8. Database & RLS Operations

```bash
npm run prisma:validate     # validate schema
npm run prisma:generate     # generate Prisma Client
npm run db:migrate          # apply forward-only migrations via DIRECT_URL
npm run db:status           # show migration status
npm run purge:payroll-imports  # remove raw import files past 90-day retention
```

Key security properties:

- The API connects as `paypilot_app`, which is not a table owner, is not a superuser, and does **not** have `BYPASSRLS`.
- RLS is enabled and forced on all tenant-owned tables.
- `withOrganizationContext()` sets `app.current_organization_id` transaction-locally in the same Prisma interactive transaction as the query.
- Missing or invalid tenant context returns no rows and rejects writes.
- The migration role cannot be assumed by the runtime role.
- Audit logs are append-only for the runtime role.

See [docs/RLS-IMPLEMENTATION.md](./docs/RLS-IMPLEMENTATION.md).

### Migration history note

The active history begins at `20261014000000_baseline_schema`. Supabase-era migrations are retained under `prisma/migrations-legacy-supabase/` for historical reference but are not executed against native PostgreSQL. Existing databases that already applied those migrations should mark the baseline as applied once and then deploy the forward migrations:

```bash
npx prisma migrate resolve --applied 20261014000000_baseline_schema
npm run db:migrate
```

---

## 9. Verification Commands

```bash
npm run prisma:validate
npm run typecheck
npm run typecheck:tests --workspace=apps/api
npm test
npm run build

# Requires a disposable PostgreSQL database and valid DATABASE_URL/DIRECT_URL.
npm run test:integration
```

`npm test` runs API tests (database suites are skipped by default) and web behavior tests. `npm run test:integration` sets `RUN_DB_INTEGRATION=1` and runs the API suite against PostgreSQL. It mutates fixed test fixtures: use only a disposable local database, never a shared or production database. See [docs/TESTING.md](docs/TESTING.md) for test scope, setup, CI coverage, and safety details.

---

## 10. Observability

Prometheus and Grafana run in the local Docker Compose stack. The API runs on the host and exposes a token-protected `GET /metrics` endpoint.

```text
Host API (HOST=0.0.0.0, PORT=4000)
  GET /metrics  ->  Bearer token required
        ^
        | host.docker.internal:4000
Prometheus (127.0.0.1:9090) -> 15s scrape, 15d retention
Grafana    (127.0.0.1:3000) -> provisioned datasource + two dashboards
```

### 10.1 Generate the metrics token

```bash
mkdir -p .secrets
chmod 700 .secrets
printf '%s' "$(openssl rand -hex 32)" > .secrets/paypilot_metrics_token
chmod 640 .secrets/paypilot_metrics_token
```

`.secrets/` is git-ignored. The API reads the token from `METRICS_TOKEN_FILE`; Prometheus reads the same file through a Compose secret at `/run/secrets/paypilot_metrics_token`. Set `HOST_GID` in `.env` to the token file's group (`stat -c '%g' .secrets/paypilot_metrics_token` on Linux, `stat -f '%g' .secrets/paypilot_metrics_token` on macOS) so Prometheus can read it without the token being world-readable. Rotating the token requires restarting the API; Prometheus picks up the new file on its next scrape.

### 10.2 Start the stack

The API must be running on the host for Prometheus to scrape it; start it with `npm run dev:api` (or `npm run dev`) before or after the containers.

Add `GRAFANA_ADMIN_PASSWORD` to `.env` if it is missing, then:

```bash
docker-compose up -d prometheus grafana
```

- Prometheus: <http://localhost:9090> (targets at `/targets`, alerts at `/alerts`)
- Grafana: <http://localhost:3000> (login with `GRAFANA_ADMIN_USER` / `GRAFANA_ADMIN_PASSWORD`)

These are the default ports; if you changed `PROMETHEUS_PORT` or `GRAFANA_PORT`, use those values instead. Both ports bind to `127.0.0.1`. Grafana anonymous access and sign-up are disabled.

### 10.3 Verify `/metrics`

```bash
curl -i http://localhost:4000/metrics
# HTTP/1.1 401 Unauthorized
# WWW-Authenticate: Bearer

curl -s -H "Authorization: Bearer $(cat .secrets/paypilot_metrics_token)" \
  http://localhost:4000/metrics | head
# prints metric lines beginning with # HELP paypilot_...
```

`/metrics` is not proxied by Vite and never emits CORS headers.

### 10.4 Firewall requirement (Linux)

Because `host.docker.internal` cannot reach a loopback-only listener, the API binds `0.0.0.0`. On Linux, restrict port 4000 to loopback and the Docker network subnet:

```bash
sudo iptables -N PAYPILOT_API 2>/dev/null || true
sudo iptables -F PAYPILOT_API
sudo iptables -A PAYPILOT_API -s 127.0.0.0/8 -j ACCEPT
sudo iptables -A PAYPILOT_API -s 172.16.0.0/12 -j ACCEPT
sudo iptables -A PAYPILOT_API -j DROP
sudo iptables -I INPUT -p tcp --dport 4000 -j PAYPILOT_API
```

`172.16.0.0/12` covers Docker's default address pools, including the Compose network that Prometheus uses. If you changed Docker's `default-address-pools`, inspect the Compose network instead:

```bash
docker network inspect payroll_default --format '{{(index .IPAM.Config 0).Subnet}}'
```

Replace `payroll_default` with the actual network name (`<compose-project>_default`).

These rules are session-only and disappear on reboot. Persist them with `sudo netfilter-persistent save` or your distribution's firewall tool. Binding `HOST` to the Docker bridge gateway address would avoid the firewall rule, but it makes the API unreachable at `localhost:4000`, so you would also have to point the Vite proxy (`apps/web/vite.config.ts`) and local health checks at that address. On macOS and Windows, Docker Desktop routes `host.docker.internal` without a host firewall change; this section does not apply.

### 10.5 Dashboards and alerts

Grafana provisions two dashboards from JSON in the **PayPilot** folder:

- **PayPilot API Overview** — target/DB health, request rate, 5xx ratio, latency, in-flight requests, process CPU/memory, event loop, DB probe, top routes.
- **PayPilot Business Activity** — attendance punches, leave requests and reviews, payroll imports.

Prometheus provisions five alerts: `PayPilotApiDown`, `PayPilotHigh5xxRate`, `PayPilotHighP95Latency`, `PayPilotDatabaseDown`, and `PayPilotDatabaseProbeStale`. There is no Alertmanager; firing alerts appear in the Prometheus UI and can be added to a Grafana panel.

Rule files are not hot-reloaded (the stack does not enable the lifecycle API). After editing `docker/prometheus/alerts.yml`, run `docker-compose restart prometheus`.

Dashboard JSON is the source of truth. UI edits are overwritten on restart. Export changes back to JSON. Changing histogram buckets requires updating dashboard and alert queries in the same change.

See [docs/OBSERVABILITY.md](./docs/OBSERVABILITY.md) for the metric catalog, label policy, alert thresholds, and troubleshooting.

---

## 11. Payroll Calculation Engine

Payroll runs are calculated from each active employee's base salary, prorated over
Monday–Friday working days, with approved unpaid leave and `ABSENT`/`HALF_DAY`
attendance reducing gross pay. Paid leave and `PRESENT`/`REMOTE` attendance count
fully. Deductions come from per-organization rules (`RATE` or `FIXED`) stored in
`payroll_deduction_rules` and seeded with defaults on first use.

Organizations whose currency is `INR` additionally receive employee-side
statutory deductions: PF (12% of basic pay capped at ₹15,000), ESI (0.75% when
gross is at or below ₹21,000), state professional tax, and monthly TDS projected
from annual base salary under the new income-tax regime. Rates and slabs are
effective-dated, editable from **Payroll Settings**, and seeded with FY 2025-26
values. Non-INR organizations keep the custom-rule behavior only.

**Lifecycle:** `DRAFT → CALCULATING → CALCULATED → APPROVED → PAID`, with `VOID`
available from `APPROVED` or `PAID`. Recalculation is allowed from `DRAFT` and
`CALCULATED`; `APPROVED` freezes amounts; `PAID` and `VOID` are terminal. Every
transition writes an audit log entry.

**Roles:** `SUPER_ADMIN`, `ADMIN`, and `HR_MANAGER` create, calculate, approve,
pay, void, and manage deduction rules and statutory settings. `MANAGER` reads
runs and payslips. `EMPLOYEE` sees only their own payslips through **My
Payslips**.

**Output:** structured payslips with earning and deduction line items, run totals,
and CSV export. India new-regime TDS is calculated; PDF generation and old-regime
tax planning are not implemented.

See [`docs/PAYROLL.md`](docs/PAYROLL.md) for the algorithm, API, and operational
details.

## 12. Attendance System

Attendance is live at `/attendance`. Employees clock in and out from the page;
HR can upsert records for any employee. Each record is one employee-day and
stores status, check-in/out instants, notes, and optional location/device
metadata.

- **Office locations:** HR defines one or more offices with latitude, longitude,
  and an allowed radius from the **Locations** panel on the Attendance page.
- **Geofence enforcement:** Off by default. When enabled, clock-in and clock-out
  require a browser location within an allowed office. Employees assigned to an
  office are checked against that office; unassigned employees may match any
  active office.
- **Device awareness:** The browser stores a device ID and label. The first punch
  from a device is flagged as a new device. Flagging never blocks a punch.
- **Timezone:** Work dates default to today in the organization timezone, and
  exported times use that timezone.
- **Timesheet export:** HR exports any date range; managers and employees export
  their own records. CSV columns cover employee, date, status, times, hours,
  office, geofence result, device flag, and notes. Exports are capped at 92 days
  and 50,000 rows.
- **Privacy:** Raw coordinates and device IDs are not returned by the attendance
  list; HR sees office and geofence summaries.

## 13. Leave Approval Engine

Leave requests follow a two-tier approval chain and use an organization holiday
calendar for working-day math.

- **Reporting lines:** HR assigns an optional manager in the Employee Directory.
  The API rejects cross-tenant managers, self-management, and two-person cycles.
- **Approval chain:** A request goes to the direct manager first, then HR. HR can
  act at any tier as an override. Employees without an active manager account go
  straight to the HR queue.
- **Approval history:** Each tier is a `leave_approval_steps` row with approver,
  status, comment, and decision time. The request detail modal shows the
  timeline, and managers get an "Awaiting my approval" filter.
- **Decisions:** Nobody can decide their own request, including HR. A concurrent
  second decision returns `409`. Rejections close the remaining steps as skipped.
- **Cancellation:** Employees can cancel their own pending or approved requests;
  HR can cancel any request. Cancelling approved leave does not rewrite a payroll
  run that was already calculated, approved, or paid.
- **Holiday calendar:** HR maintains an org-wide list. Weekends and holidays are
  excluded from leave `totalDays` and from payroll working-day proration. A range
  with no working days is rejected with `LEAVE_NO_WORKING_DAYS`.
- **Visibility:** HR sees the whole organization, managers see their own and
  their direct reports' requests, and employees see only their own.

The old `PATCH /leave-requests/:id/review` endpoint is replaced by
`PATCH /leave-requests/:id/decision`.

---

## 14. Employee Accounts & Dashboard

HR invites an employee from the **Employee Directory** using the invite action on
any employee row without an account. The dialog asks for the account role
(`EMPLOYEE` or `MANAGER`); a newly created account receives a one-time temporary
password, while an already-linked identity is not reset.

A new account is created in Keycloak through the confidential `paypilot-admin`
service-account client, then linked to the employee by the exact Keycloak
subject. There is no email auto-linking at login. New invitations do not mark an
email address verified; configure and use an email-verification flow before
relying on verified email as an identity proof.

- A newly generated temporary password is shown once in the dialog and is never
  logged, stored, or written to the audit log. Keycloak requires the employee to
  change it at first sign-in.
- An existing Keycloak account is never password-reset. It can only be linked
  when its subject already matches the same-tenant PayPilot user's stored
  identity; otherwise the invite is rejected for administrator review.
- If an unlinked PayPilot user already exists for that email in the same
  organization, it is reused instead of duplicated. Inviting an email that
  belongs to another organization or to another employee fails with `409`.
- Changing an employee to `TERMINATED` deactivates the linked user and disables
  the Keycloak account (best effort). Re-activating reverses both.

New and updated Keycloak volumes both need the admin client. The realm import
creates it on a fresh volume; for an existing volume run:

```bash
npm run setup:keycloak-admin
```

The script is idempotent and grants `view-users`, `query-users`, and
`manage-users` from `realm-management` to the service account. The API reads
`KEYCLOAK_ADMIN_CLIENT_ID` and `KEYCLOAK_ADMIN_CLIENT_SECRET`; when either is
missing, invitations return `503 ACCOUNT_PROVISIONING_UNAVAILABLE` and the rest
of the app keeps working.

The home page at `/` is a live, role-aware dashboard from `GET /api/dashboard`:

- **HR** (`SUPER_ADMIN`, `ADMIN`, `HR_MANAGER`) sees organization headcount,
  today's attendance, leave counts, the latest payroll run, and upcoming
  holidays.
- **Managers** see their team's attendance, pending team leave, the requests
  awaiting their approval, and their own day.
- **Employees** see only their own attendance, pending leave, latest payslip, and
  upcoming holidays. Users without a linked employee profile are prompted to ask
  HR for an invitation.

`/settings` is read-only: it shows the signed-in user and organization, not
editable configuration.

---

## 15. API Endpoints

### Public

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | API status, uptime, and memory usage |
| `GET` | `/api/health/db` | Live database connectivity check |
| `GET` | `/api/` | API version metadata banner |

### Protected (Bearer token required)

| Route group | Main operations |
|---|---|
| `/api/auth` | Current profile and organization (`GET /me`) |
| `/api/employees`, `/api/departments` | Directory search, create/update/status, invitations, and department lookup |
| `/api/dashboard` | Role-aware organization, team, or employee summary |
| `/api/attendance` | Attendance listing/punches, HR record upsert, offices, settings, assignments, and timesheet export |
| `/api/leave-requests`, `/api/holidays` | Leave requests, approval decisions/cancellation, and organization holiday calendar |
| `/api/payroll-runs`, `/api/payslips` | Payroll run lifecycle, payslips, and CSV export |
| `/api/payroll-deduction-rules`, `/api/payroll-tax-slabs`, `/api/payroll-statutory-settings`, `/api/payroll-professional-tax` | Organization payroll and statutory settings |
| `/api/payroll-imports` | CSV upload, history/detail/records/findings, and exception report download |

Employee and department mutations require `SUPER_ADMIN`, `ADMIN`, or
`HR_MANAGER`. Attendance, leave, payroll, and export authorization varies by
role; the API applies tenant scope and role checks on each operation. Employee
numbers are generated server-side (`PP-1001`, `PP-1002`, …). Employees are
offboarded by changing status, never by hard delete.

### Payroll register imports

Upload one CSV per batch with exactly these columns:

```csv
employee_number,pay_period_start,pay_period_end,currency,gross_pay,total_deductions,net_pay
PP-1001,2026-10-01,2026-10-31,INR,75000.00,12500.00,62500.00
```

- Dates are ISO `YYYY-MM-DD`; currency is a three-letter uppercase code; money allows at most two decimal places.
- Limits are 5 MB per request and 10,000 data rows. Files must use one currency and one pay period per batch.
- File-level problems (empty file, invalid header, CSV parse error, row limit) persist a `FAILED` batch. Row-level problems keep the batch `COMPLETED` with invalid rows and findings.
- Rules include missing/invalid values, invalid dates and periods, unknown employees, negative amounts, arithmetic mismatches, duplicate employee periods, inconsistent currency/period, inactive employees, and periods before the join date. Findings carry a stable rule code, severity, row/field, explanation, and expected/actual values under ruleset `payroll-import-rules/v1`.
- The invariant is `gross_pay - total_deductions = net_pay`, compared as decimal cents rather than floating point.
- Employees are resolved only within the authenticated organization. Inactive employees are not rejected for status alone.
- Re-uploading identical bytes is rejected with `409 DUPLICATE_IMPORT` when a completed batch with the same SHA-256 hash exists. Failed batches may be retried.
- Raw files are stored privately outside the web root with `0700` directories and `0600` files, retained for 90 days, then removed by `npm run purge:payroll-imports`. Batch metadata, records, and findings remain. There is no raw-file download endpoint.
- Imported records never write to `payroll_runs` or `payslips`; they are validation input, not finalized payroll.

The web app exposes **Payroll Imports** at `/payroll/imports` with upload, history, filters, detail, findings/records tabs, and the exception report download.

---

## 16. Known limitations

- PDF payslip generation, employer-side statutory contributions, and old-regime tax
  planning are not implemented; payroll currently provides structured payslips
  and CSV export, with India new-regime TDS support.
- `/settings` is currently a read-only account and organization overview.
- The demo seed is for local/demo environments only and refuses to run when
  `NODE_ENV=production`.
