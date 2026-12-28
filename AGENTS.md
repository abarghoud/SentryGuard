<!-- nx configuration start-->
<!-- Leave the start & end comments to automatically receive updates. -->

# General Guidelines for working with Nx

- When running tasks (for example build, lint, test, e2e, etc.), always prefer running the task through `nx` (i.e. `nx run`, `nx run-many`, `nx affected`) instead of using the underlying tooling directly
- You have access to the Nx MCP server and its tools, use them to help the user
- When answering questions about the repository, use the `nx_workspace` tool first to gain an understanding of the workspace architecture where applicable.
- When working in individual projects, use the `nx_project_details` mcp tool to analyze and understand the specific project structure and dependencies
- For questions around nx configuration, best practices or if you're unsure, use the `nx_docs` tool to get relevant, up-to-date docs. Always use this instead of assuming things about nx configuration
- If the user needs help with an Nx configuration or project graph error, use the `nx_workspace` tool to get any errors

# CI Error Guidelines

If the user wants help with fixing an error in their CI pipeline, use the following flow:
- Retrieve the list of current CI Pipeline Executions (CIPEs) using the `nx_cloud_cipe_details` tool
- If there are any errors, use the `nx_cloud_fix_cipe_failure` tool to retrieve the logs for a specific task
- Use the task logs to see what's wrong and help the user fix the problem. Use the appropriate tools if necessary
- Make sure that the problem is fixed by running the task that you passed into the `nx_cloud_fix_cipe_failure` tool

<!-- nx configuration end-->

# SentryGuard

Nx monorepo — Tesla vehicle monitoring with Telegram + mobile-push alerts and an active break-in offensive response.

> **Important**: This document describes infrastructure from a **self-hosting perspective** (see `SELF_HOSTING.md` and `docker-compose.selfhost.yml`). The production deployment at [sentryguard.org](https://sentryguard.org) uses managed cloud services (Supabase, Confluent Cloud, Vercel, OCI) with additional security layers (Cloudflare WAF, CrowdSec, zero-trust networking) not described in this repository. Do not assume the production infrastructure mirrors the self-hosting guide.

## Apps & Libs

| Project | Framework | Port | Test runner |
|---------|-----------|------|-------------|
| `apps/api` | NestJS + TypeORM + PostgreSQL | 3001 | Jest (node env) |
| `apps/webapp` | Next.js 16 (App Router, SSR) — public marketing site, no login or dashboard | 3000 | Jest (jsdom env) |
| `apps/mobile` | Expo SDK 58 / React Native 0.88 (iOS, Android, Expo Web) | 8081 / 3002 | Jest (node env) |
| `libs/beta/domain` | `@sentryguard/beta-domain` — Tesla scopes + error codes | — | Jest |
| `libs/telegram/domain` | `@sentryguard/telegram-domain` — Telegram-linking use-cases (mobile) | — | Jest |
| `libs/vehicles/domain` | `@sentryguard/vehicles-domain` — vehicle rules (break-in detection settings, quiet locations, mobile) | — | Jest |

Infra images: `fleet-telemetry/` (Tesla telemetry TLS ingest → Kafka) and `vehicle-command-proxy/` (signs Tesla commands). Lib resolution uses Yarn workspaces + TS `customConditions` (no `paths` in `tsconfig.base.json`).

## Commands

All tasks via `nx`. Use `yarn` (Berry v4) — **not** npm.

```bash
# Dev
npx nx serve api          # NestJS with hot-reload (depends on build)
npx nx dev webapp         # Next.js dev server
npx nx start mobile       # Expo Metro (:8081); also run-ios / run-android / serve (web :3002)

# Build
npx nx build api          # Webpack (not Nest CLI)
npx nx build webapp
npx nx export mobile      # Metro JS bundle (CI bundle check)

# Lint / Typecheck / Test
npx nx lint api
npx nx lint webapp
npx nx typecheck api
npx nx typecheck mobile   # uses tsconfig.app.json (plain tsconfig.json checks nothing)
npx nx run-many -t lint   # all projects
npx nx test api
npx nx test webapp --watch
npx nx test api --coverage
npx jest <file> -c apps/<app>/jest.config.js   # single test file

# CI order: lint → typecheck(mobile) → test → build → export(mobile)
yarn nx run-many -t lint
yarn nx typecheck mobile
yarn nx run-many -t test --skip-nx-cache
yarn nx run-many -t build --projects=!mobile
yarn nx run-many -t export
```

Mobile EAS builds (from `apps/mobile`): `yarn eas:build:preview` / `:preview:apk` (EAS cloud) and the `:local` variants (`yarn eas:build:preview:local`, `yarn eas:build:preview:apk:local`) build on-machine with no EAS credits. Profiles in `apps/mobile/eas.json`.

## Database Migrations

```bash
cd apps/api
npm run migration:generate -- <migration-name>   # generate from entity changes
npm run migration:run                             # apply pending migrations
npm run migration:revert                          # rollback last migration
npm run migration:show                            # list pending/applied
```

Migrations use `tsconfig.typeorm.json` (not the default tsconfig). Migration files live in `apps/api/src/migrations/`.

## Kafka (Local Dev)

```bash
npm run kafka:start   # docker-compose: Zookeeper + Kafka + message producer
npm run kafka:send    # interactive test message sender
npm run kafka:stop
```

Kafka must be running before `npx nx serve api` for telemetry features to work. Topic via `KAFKA_TOPIC`: code/local-dev default is `TeslaLogger_V`; self-host/fleet-telemetry use `FleetTelemetry_V` — match it to the producer.

## Environment Setup

- Copy `apps/api/.env.example` → `apps/api/.env`
- Requires PostgreSQL running (see `DATABASE_*` vars)
- Key secrets: `ENCRYPTION_KEY` (min 32 chars), `JWT_SECRET`, `TESLA_CLIENT_*`, `TELEGRAM_BOT_TOKEN`
- Webapp: `NEXT_PUBLIC_API_URL` (server-side supporters fetch), store URLs, Rollbar token served at **runtime** via `/api/runtime-config`. Mobile: `EXPO_PUBLIC_API_URL` in `apps/mobile/.env.local`. Self-host: `.env.selfhost.example`

## API Source Structure

```
apps/api/src/
├── app/                    # NestJS modules
│   ├── auth/               # Tesla OAuth, JWT sessions, token encryption + refresh cron
│   ├── telemetry/          # Vehicle telemetry processing (+ telemetry-cleanup)
│   ├── telegram/           # Telegram bot integration
│   ├── messaging/kafka/    # Kafka consumer (KafkaService; providers wired in app.module.ts)
│   ├── alerts/             # Alert handlers (sentry / break-in / common fan-out)
│   ├── offensive-response/ # Break-in honk/boombox config & execution
│   ├── notifications/      # Expo mobile push + notification preferences
│   ├── onboarding/         # User onboarding + announcements
│   ├── waitlist/           # Waitlist management
│   ├── consent/            # User consent
│   ├── user/               # User management (+ language)
│   ├── redirect/           # Tesla deep-link bounce page
│   ├── tesla-public-key/   # Serves Tesla Fleet public key
│   └── shared/             # RetryManager
├── entities/               # 14 TypeORM entities (user, vehicle, telegram-config, user-consent,
│                           #   user-session, push-device-token, notification-preferences,
│                           #   alert-event, feature-announcement, user-dismissed-announcement, waitlist,
│                           #   supporter, late-sentry-detection, vehicle-location-flag)
├── config/                 # Centralized configs (throttle, database, pino, oci-logging, cron, lock-keys)
├── common/                 # Exceptions, guards, interceptors, services (distributed-lock), utils (crypto)
└── migrations/
```

## Webapp Source Structure

```
apps/webapp/src/
├── app/           # App Router: public [locale]/ pages (landing, faq, supporters, legal) + /download
├── core/          # i18n, FAQ data, legal content, supporters fetch, runtime config (Rollbar), security (CSP)
├── components/    # React components (Tailwind CSS)
├── locales/       # en/fr common.json
└── middleware.ts  # locale redirect + CSP
```
The web dashboard and web login were removed in December 2026; their old paths redirect to `/download` (`next.config.js`). The browser never calls the API.

## Mobile Source Structure

```
apps/mobile/src/
├── core/          # App.tsx, MobileShell, navigation, api client, theme, design system, i18n
├── features/      # Clean architecture per domain: domain / data / presentation / di.ts
└── screens/       # Presentational screens; logic in use-*.ts hooks
```
Not Expo Router — uses `@react-navigation` (bottom tabs: Dashboard / Alerts / Settings). Tesla OAuth via `expo-web-browser` + deep link `sentryguard://callback`; JWT in `expo-secure-store`. Push via `expo-notifications`; tapping an alert push opens the Tesla sentry camera view of the alerting vehicle, from the `EXPO_PUBLIC_TESLA_CAMERA_DEEP_LINK_TEMPLATE` template (kept out of the repo, empty = disabled). API URL = build-time `EXPO_PUBLIC_API_URL`. On large screens (iPad, tablets, foldables) every screen's scroll content spreads `readableContent` (`core/design/metrics.ts`), a centred column capped at 672 pt; new screens must do the same. Screens never test the device: `SplitPanes` (two panes or one column) and `useListDetail()` (the selected item: select in two panes, otherwise push or nothing) follow one rule, `useTwoPaneLayout()`: on both sides of the fold of a half-open iPhone Duo (`useVerticalFold()`, local module `modules/fold-division/` + `expo-hinge`), otherwise from 768 pt wide (iPad, flat Duo held sideways) as two equal halves. Used by Dashboard list | detail, Alerts list | selected alert, Supporters introduction | donors, Settings list | About, or Telegram / account deletion once tapped. A horizontal fold is ignored on purpose, and other screens run across a half-open fold. Phones stay in portrait (`orientation: "portrait"`), tablets rotate: iPad through its plist key, Android 16+ by ignoring the lock on 600 dp+ screens, older Android tablets through `useLargeScreenRotation()` (`expo-screen-orientation`, Android-only hook and autolinking, unlocks when the window's smallest side is 600 or more). Dialogs use `CenteredDialog` (`core/ui/`), which scrolls when taller than the screen.

## Key Architecture Patterns

- **Telemetry flow**: fleet-telemetry server → Kafka (**JSON**, not protobuf at the API) → `TelemetryMessageHandlerService` (class-validator) → sentry/break-in handlers → `VehicleAlertNotifierService` fan-out.
- **Dual-channel notifications**: Telegram (`TelegramService`, mute enforced) **and** Expo mobile push (`NotificationsService` → exp.host). Devices via `NotificationsController`. Telegram sends are paced per chat (`TelegramChatThrottle`: 1 message/s, wait at most 2 s, then the sweep or `RetryManager` retries; break-in alerts wait their turn for the whole 11 s budget; a 429 holds the chat for `retry_after`, is waited out within the budget and skips the fresh-connection retry).
- **Sentry Panic**: the vehicle alarm (`SentryModeState.Panic`) alerts at once as a critical `panic` alert with its own "alarm triggered" texts, handled like a break-in otherwise (critical push, break-in sound, Telegram priority, break-in mute rules), never grouped, no counter-measure. A late Panic (backlog, not a lagging clock) goes out as a regular warning dated with the vehicle time. Mobile labels it via `alerts.event.panic.*`.
- **Quiet locations**: per user and vehicle (`PATCH /vehicles/:vin/quiet-locations`, mobile app only), alerts are paused while the car is at Home, Work or a Favorite of its navigation. `LocatedAtHome/Work/Favorite` are streamed only for the places an owner enabled (`LocationFieldsTelemetryPatcher`, with `resend_interval_seconds`; it decides from the vehicle's current Tesla configuration, fails when that cannot be read, reads it again when the answer to a push is lost instead of taking that for a refusal, and runs under a per-VIN lock that allows 4 changes at a time per instance, 8 waiting, 503 beyond), stored per VIN and place in `vehicle_location_flags` (`VehicleLocationTracker`; older than 24 h or reset = unknown, and unknown never pauses; only for a VIN that has an owner, and deleted by `TelemetryCleanupHandler` once the last owner's account is deleted). Turning Sentry monitoring on or off, like changing the quiet locations, checks that the vehicle belongs to the caller (404 otherwise). The consent text (`ConsentService.ACTIVE_VERSION = 'v3'`, users re-accept in the app) the site's FAQ and its privacy policy (`core/legal/legal-content.ts`) disclose the yes/no indication per place. Each version's summary lives in `CONSENT_VERSION_HISTORY` (`consent-version-history.config.ts`), read by `ConsentVersionChanges`; `GET /consent/text?acceptedVersion=` serves as `changes` one entry per novelty (`title`, `description`) since the version the user last accepted (`acceptedVersion` of `GET /consent/current`), or none when a version in between has no summary; the mobile update screen shows it first, folds the full text, offers account deletion to a user who refuses, and re-reads the consent status when the app returns to the foreground. `UserAlertRecorder` records an alert that is not sent with its `suppression_reason` (`quiet_location`, or `muted` for a Sentry alert of a muted user) and never queues it; Sentry always, break-in only with `quiet_includes_break_in`, which also removes that owner from the counter-measures (`BreakInDetectionGroupResolver`); a Panic (vehicle alarm) is never paused.
- **Late Sentry events**: an `Aware` whose `createdAt` is over 5 min old (`SENTRY_ALERT_MAX_EVENT_AGE_SECONDS`) sends no alert; it goes to `late_sentry_detections` and `LateSentrySummaryScheduler` claims (5 min lease) and sends one summary per vehicle (push + Telegram, Paris time, one `sent` `AlertEvent` per owner for the history) once the vehicle has been quiet for 60 s, deleting the rows only after the notices ran. An old `Aware` arriving at the vehicle's live pace (`SentryAwarePaceTracker`) is a lagging clock, not a backlog, and alerts at once. Real-time `Aware` and break-ins are never grouped.
- **Break-in detection**: every `CenterDisplay = Lock` notifies the owners after 5 s unless owner activity (`Accessory`/`On`/`Driving`) shows up; a `Lock` received while Sentry Mode is on (`Idle`/`Armed`) is ignored. The offensive response and auto-Sentry follow per-vehicle settings: a reaction delay (3–60 s, default 5) and, with `repeated_pulls` sensitivity, only the second `Lock` within 60 s. Settings via `PATCH /vehicles/:vin/break-in-detection`, exposed in the mobile app only.
- **Offensive response**: on a confirmed break-in, `AlertsOffensiveResponseService` → `TeslaVehicleCommandService` sends `honk_horn`/`remote_boombox` through the vehicle-command proxy (`TESLA_API_BASE_URL`), gated on the `vehicle_cmds` scope.
- **Rate limiting**: All throttle values centralized in `apps/api/src/config/throttle.config.ts`. Use named `ThrottleOptions` methods — never hardcode numbers.
- **Token storage**: Tesla OAuth tokens stored **encrypted** in `apps/api/src/common/utils/crypto.util.ts` (AES-256-GCM; legacy AES-256-CBC tokens transparently migrated on next refresh via fallback `decrypt`). *(There is no `token-encryption.service.ts`.)*
- **Login**: Tesla OAuth for the mobile app only. `GET /callback/auth` reads the app redirect URI from the signed state and returns `#token=` or `?error=<LoginCallbackError>`; a state without one goes to `${WEBAPP_URL}/download` without exchanging the code.
- **Auth sessions**: server-side JWT sessions (`UserSessionService`, SHA-256 hash, max 5/user); token refresh on a cron with a Postgres advisory `DistributedLockService`.
- **Clean architecture (mobile)**: `features/<domain>/{domain,data,presentation,di.ts}` + TanStack Query + a hand-rolled `ApiClient`. `@sentryguard/telegram-domain` and `@sentryguard/vehicles-domain` are used by the mobile app.
- **Cloudflare**: `CloudflareThrottlerGuard` extracts real IPs from `CF-Connecting-IP` in production (X-Forwarded-For and X-Real-IP are ignored in production to prevent spoofing). In development all standard proxy headers are considered.
- **i18n**: web + API use i18next, mobile uses react-i18next. Extract with `npx nx extract-i18n api` / `npx nx extract-i18n webapp`.

## Test Patterns

- AAA pattern (Arrange-Act-Assert) with nested `describe` blocks
- Top-level: `describe('The ClassName class')` / `describe('The functionName() function')`
- Method level: `describe('The methodName() method')`
- Scenarios: `describe('When <scenario>', ...)` (capital W)
- Assertions: `it('should <expected behavior>', ...)` (lowercase)
- Mock with `jest-mock-extended`: `mock<ServiceInterface>()`
- Use `toStrictEqual` for complex objects
- No comments inside tests
- Arrow functions for test callbacks
- One expectation per test (a few tightly related OK)
- Never test private/protected methods directly

## Code Style

- **No comments, ever** — not in source, tests, native modules, config or scripts, no JSDoc, no exception; context goes in names, tests, commits or the PR. Only machine directives a tool needs (`eslint-disable-next-line`, `@ts-expect-error`) are allowed, without explanation
- **File naming**: kebab-case with suffix (`.service.ts`, `.controller.ts`, `.entity.ts`, `.enum.ts`, `.error.ts`, `.types.ts`, `.requirements.ts`, `.test.ts`); PascalCase for React components
- **Named exports preferred** (except Next.js pages)
- **One class, enum or error per file** — a class file exports only its class; enums in `.enum.ts`, errors in `.error.ts`, shared interfaces in `.types.ts`; only `.types.ts`, `.util.ts` and `.config.ts` files export several items. Do not add exports to older files that break this
- **Explicit access modifiers** on all class members
- **Strict TypeScript**: no `any`, prefer `unknown`; prefer enums over union types; interfaces over type aliases for objects
- **Boolean prefixes**: `is`, `has`, `should`
- **Callback prefixes**: `on` (e.g., `onClick`, not `setClickHasHappened`)
- **Acronyms**: only first letter capitalized (`parseUrl` not `parseURL`)
- **Environments**: full names (`development` not `dev`)
- **Async/await** over raw Promises
- **Composition over inheritance** — use DI, not extends
- **Methods max 10 lines** — extract into private methods
- **Classes max 200 lines, one responsibility** — when a change (a bug fix included) would exceed that or add a second responsibility (retries, transport, persistence, formatting), put it in its own injected class in the same change; a class already over the limit must not grow
- **React**: ternary `{cond ? <X/> : null}` not `&&`; components are presentational only

## Commit Convention

Conventional Commits: `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`

## Gotchas

- Kafka topic differs: local-dev `TeslaLogger_V` vs self-host `FleetTelemetry_V` — set via `KAFKA_TOPIC`.
- Mobile typecheck targets `tsconfig.app.json`; only mobile is typecheck-gated in CI.
- `TESLA_API_BASE_URL` is required (no compiled-in default) and the vehicle-command hop is TLS-pinned via `TESLA_PROXY_CA_CERT_BASE64` (required everywhere, no permissive fallback), with optional `TESLA_PROXY_TLS_SERVERNAME`. All three axios clients build their agent through `createTeslaProxyHttpsAgent()`.
- Vitest is installed but unused — everything runs Jest.
- The signed Android build sets `TMPDIR` to `runner.temp`: on `ubuntu-26.04` `/tmp` is a ~7.8 GB RAM disk and `eas build --local` fills it ("Disk quota exceeded", actions/runner-images#14777).
- iOS CI builds run Xcode 27.1 on GitHub's `xcode-27` preview runner image (`runs-on: xcode-27`, `xcode-version: '27.1'`): only an Xcode 27.1 build fills the iPhone Duo's inner display, and `macos-latest` stops at Xcode 26.6 (October 2026). Move back to `macos-latest` once it ships Xcode 27.1 or later; Expo SDK 58 needs 26.4+.
- Mobile Nx targets (`start`, `serve`, `run-ios`, `run-android`, `export`, `prebuild`) are `nx:run-commands` calling `npx expo`: the `@nx/expo` 22.x executors do not work with Expo SDK 58. `metro.config.js` does not use `withNxMetro` (it breaks Expo 58's Babel config lookup). Node 22.13+ is required.
- Self-host via `docker-compose.selfhost.yml` (see SELF_HOSTING.md); `docker-compose.yml` is local Kafka only.