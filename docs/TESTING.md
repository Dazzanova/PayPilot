# Testing strategy

PayPilot uses multiple test layers because they catch different failure modes. A test should stay at the lowest layer that can prove the behavior; use database or browser-level tests where behavior depends on real infrastructure or user interaction.

## Test layers and current coverage

| Layer | What it proves | Current coverage |
|---|---|---|
| Unit / domain | Pure calculations and transformations work for normal, edge, and invalid inputs. Fast; no network or database. | API domain helpers such as CSV parsing/export, geofencing, and other business rules. Web formatter and date/time behavior in `apps/web/src/lib/utils.test.ts`. |
| Schema / contract | Requests are accepted/rejected correctly and API-facing shapes enforce validation rules. | API Zod schema tests and related serialization/contract checks. |
| Component / UI behavior | A user can complete an interaction and sees the right state, errors, and accessible controls. | Web tests in jsdom using Vitest and Testing Library. Current coverage includes employee account invitation outcomes. |
| Integration | Components work together against real infrastructure, including transaction behavior, role boundaries, tenant isolation, and PostgreSQL RLS. | PostgreSQL-gated API integration tests for areas including auth/onboarding, employees, attendance, leave, payroll, dashboard, and imports. These are skipped during the default test command. |
| End-to-end (E2E) | A complete critical workflow works in a real browser against a running application and its dependencies. | Not currently implemented. Add a small number of E2E workflows after the app has a repeatable isolated test environment; prioritize sign-in/onboarding, employee invitation, and payroll review. |

**Regression testing is a purpose, not another layer.** When a defect is fixed, add a test at the layer that reproduces the cause. For example, a date calculation bug belongs in a unit test; a missing invitation result belongs in a component or API test depending on its source.

## Local commands

Run these from the repository root:

```bash
# Prisma schema consistency (does not connect to the database)
npm run prisma:validate

# Application TypeScript checks
npm run typecheck

# Typecheck API test files
npm run typecheck:tests --workspace=apps/api

# API unit/schema tests (PostgreSQL integration suites are skipped) and web behavior tests
npm test

# Production builds
npm run build
```

The web test runner is Vitest. Run only web tests with `npm run test --workspace=apps/web`; Vitest accepts filters, for example `npm run test --workspace=apps/web -- src/lib/utils.test.ts`.

## PostgreSQL integration tests: safety and setup

The integration suites require a **disposable PostgreSQL database** with the project schema/migrations and the expected application database roles. Configure `DATABASE_URL` and `DIRECT_URL` to point only to that database before running:

```bash
npm run test:integration
```

That command sets `RUN_DB_INTEGRATION=1` and runs the full API test command, including the database-gated suites. Some suites create and remove fixed test fixtures and modify database state. Do not point these variables at production, staging, a shared development database, or any database containing data you need to keep. The command does not create an isolated database automatically. The default `npm test` leaves these suites skipped.

## CI coverage

The GitHub Actions workflow currently validates the Prisma schema, generates the Prisma client, typechecks application and API test code, runs `npm test`, and builds both applications. It does not run database integration tests: CI does not currently provision a disposable PostgreSQL instance with the required roles and migrations. Add that job only once the test database lifecycle is explicit and isolated; it must never rely on repository secrets pointing at a shared database.

## Adding tests

- Cover both expected behavior and meaningful boundaries (empty input, invalid values, permission denial, timezone edges, and state transitions where applicable).
- Prefer assertions on public behavior over implementation details.
- Keep tests deterministic: avoid real time, external services, and shared database state unless the layer requires them.
- For a regression, make the new test fail against the old behavior before considering the defect fixed.
- Keep integration fixtures uniquely scoped and reliably cleaned up; use a disposable database for any suite that mutates state.
