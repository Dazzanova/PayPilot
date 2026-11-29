# PayPilot presentation runbook

This runbook prepares the local PayPilot stack for a repeatable presentation. The demo pack is development-only and does not change product behavior.

## 1. Start-up checklist

From the repository root:

```bash
cp .env.example .env              # first run only; keep local secrets out of git
npm install
npm run infra:up
npm run db:migrate
npm run setup:keycloak-admin
npm run seed:demo
mkdir -p .secrets
chmod 700 .secrets
printf '%s' "$(openssl rand -hex 32)" > .secrets/paypilot_metrics_token
chmod 640 .secrets/paypilot_metrics_token
# Linux: set HOST_GID in .env to: stat -c '%g' .secrets/paypilot_metrics_token
# macOS: use: stat -f '%g' .secrets/paypilot_metrics_token
docker compose up -d prometheus grafana
```

Start the host applications in separate terminals:

```bash
npm run dev:api
npm run dev:web
```

Then run the preflight:

```bash
npm run demo:check
```

Do not present until every check is `PASS`. The check is intentionally useful with services stopped: it reports the exact failed dependency and the command to start or repair it.

## 2. Demo credentials

All three users use the value of `KEYCLOAK_DEV_USER_PASSWORD` in `.env`:

| Persona | Email | Highlights |
|---|---|---|
| HR | `admin@paypilot.local` | Dashboard, directory, departments, leave, payroll |
| Manager | `manager@paypilot.local` | Team attendance and manager leave approval |
| Employee | `employee@paypilot.local` | Self-service attendance, leave, payslips |

The employee record `jordan.blake@paypilot.local` is deliberately unlinked. It is the safe candidate for the live invite flow. Rerun `npm run seed:demo` to restore that state after an invite.

## 3. Keeping Grafana panels populated

Start authenticated read traffic in another terminal before opening Grafana:

```bash
npm run demo:traffic
npm run demo:traffic -- --duration=600
```

The script obtains tokens using the dev-only `paypilot-demo` client and cycles through dashboard, employee, leave, payroll, payslip, holiday, and attendance reads for all three personas. It reports request counts and refreshes tokens when they expire.

There are two dashboard families:

- **PayPilot API Overview:** the recommended presentation dashboard. `demo:traffic` populates request rate, route volume, latency, status, in-flight, CPU, memory, and event-loop panels.
- **PayPilot Business Activity:** write-side counters. Read-only traffic intentionally does not invent business events, so punch/leave/import panels can legitimately show zero on a fresh run. To demonstrate these panels, perform a real attendance punch or leave workflow in the app, or use the existing integration/demo workflow; never fabricate production records just to fill a chart.

If a panel says `No data`, check in this order:

1. Prometheus `http://localhost:9090/targets` shows `paypilot-api` as **UP**.
2. `npm run demo:check` passes the API metrics and Prometheus checks.
3. The dashboard time range includes the traffic (use **Last 15 minutes**).
4. Grafana is using the provisioned `paypilot-prometheus` datasource.
5. Restart Prometheus/Grafana after changing provisioning files: `docker compose restart prometheus grafana`.

The API Overview panels should not be empty after `demo:traffic` has made requests. A business panel remaining at zero is expected unless its corresponding write operation occurred.

## 4. Suggested ten-minute flow

1. **HR dashboard** — explain the operational overview and role-aware navigation.
2. **Employee Directory** — search the seeded workforce and open the invite action.
3. **Live invite** — invite `jordan.blake@paypilot.local`; show the unlinked-to-linked transition. If the invite service returns `503`, run `npm run setup:keycloak-admin`, restart the API, and reseed if needed.
4. **Leave approvals** — switch to Manager, approve the seeded pending request, then show HR's two-tier workflow.
5. **Payroll and payslips** — show the previous paid run and the current calculated run. Avoid voiding or paying the seeded run during the presentation.
6. **Manager view** — show team attendance and pending approvals.
7. **Employee self-service** — show attendance, leave history, and the issued payslip.
8. **Grafana and Prometheus** — run `demo:traffic`, open **PayPilot API Overview**, then show the `paypilot-api` target and recent request rate.

The `/settings` page is read-only for this presentation. The three protected settings pages are intentionally left untouched; do not use them as part of the demo.

## 5. Recovery recipes

### Empty dashboard or missing data

```bash
npm run seed:demo
npm run demo:check
```

Refresh the web page and sign in again if the browser has an old token. The seed is idempotent: running it twice does not duplicate employees, attendance records, leave requests, holidays, payroll runs, or payslips.

### Invite returns `503`

```bash
npm run setup:keycloak-admin
# restart the API process
npm run demo:check
```

Confirm `.env` contains `KEYCLOAK_ADMIN_CLIENT_ID=paypilot-admin` and the matching `KEYCLOAK_ADMIN_CLIENT_SECRET`.

### Metrics unauthorized / Prometheus target down

```bash
ls -l .secrets/paypilot_metrics_token
# restart the API after rotating or creating the token
docker compose restart prometheus
npm run demo:check
```

The API must listen on `HOST=0.0.0.0` so Docker can reach it through `host.docker.internal`. On Linux, `HOST_GID` must match the token file's group. See [OBSERVABILITY.md](OBSERVABILITY.md) for permission and firewall details.

### Grafana is healthy but has no data

Check Prometheus first. Grafana cannot display samples that Prometheus did not scrape. Confirm the target is up, select **Last 15 minutes**, and run `npm run demo:traffic` for at least 30 seconds.

### Reset the invite candidate

```bash
npm run seed:demo
```

This unlinks the candidate by design. It does not reset or delete other application data.

## 6. Stop the demo

```bash
docker compose down
```

Use `docker compose down -v` only when intentionally discarding local PostgreSQL, Keycloak, Prometheus, and Grafana volumes. It is not part of normal presentation recovery.
