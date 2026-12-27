# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

SentryGuard is a real-time Tesla vehicle monitoring and security alert system built as an Nx monorepo. It tracks Tesla Sentry Mode status and sends instant Telegram notifications when suspicious activity is detected.

**Architecture**:
- NestJS backend API (TypeORM + PostgreSQL + Kafka)
- Next.js 16 public marketing site with App Router (SSR for SEO); the product itself is the mobile app
- Expo / React Native mobile app (iOS, Android, Expo Web)
- Tesla Fleet API integration for vehicle telemetry
- Telegram Bot API **and mobile push (Expo)** for instant notifications
- Active **offensive response** (honk / boombox) on confirmed break-ins
- Apache Kafka for real-time message processing
- Three shared domain libs + two custom Docker infra images (fleet-telemetry, vehicle-command proxy)

> A condensed version of this file lives in [AGENTS.md](AGENTS.md) (loaded by some tools). Keep the two in sync when commands or architecture change.

### Monorepo Layout

| Path | What it is | Stack | Test env |
|------|-----------|-------|----------|
| `apps/api` | Backend API + Kafka consumer | NestJS 11 + TypeORM + PostgreSQL | Jest (node) |
| `apps/webapp` | Public marketing site (no login, no dashboard) | Next.js 16 App Router (SSR) | Jest (jsdom) |
| `apps/mobile` | iOS / Android / Expo Web client | Expo SDK 58 + React Native 0.88 + React Navigation | Jest (node) |
| `libs/beta/domain` | `@sentryguard/beta-domain` — Tesla scopes + error-code enums | Pure TS | Jest |
| `libs/telegram/domain` | `@sentryguard/telegram-domain` — Telegram-linking use-cases used by the mobile app | Pure TS | Jest |
| `libs/vehicles/domain` | `@sentryguard/vehicles-domain` — vehicle rules used by the mobile app (break-in detection settings, quiet locations) | Pure TS | Jest |
| `fleet-telemetry/` | Dockerized Tesla Fleet Telemetry server (TLS ingest → Kafka) | Go + Docker | — |
| `vehicle-command-proxy/` | Dockerized Tesla vehicle-command HTTP proxy (signs commands) | Go + Docker | — |

> **Workspace package resolution is non-obvious**: `tsconfig.base.json` has **no `paths`**. Libs resolve as Nx workspace packages via Yarn workspaces + the TS `customConditions: ["@tesla-guard/source"]` setting, so each lib's `package.json` `exports` points at its `./src/index.ts` (live source, no build step). Note the scope split: root/condition uses `@tesla-guard/*`, published libs use `@sentryguard/*`.

## Common Commands

### Development
```bash
# Start API (development mode with hot-reload)
npx nx serve api

# Start WebApp (development mode)
npx nx dev webapp

# Start Mobile (Expo Metro bundler :8081)
npx nx start mobile
npx nx serve mobile        # Expo Web (:3002)
npx nx run-ios mobile      # build & launch iOS simulator
npx nx run-android mobile  # build & launch Android emulator

# Build for production
npx nx build api
npx nx build webapp
npx nx export mobile       # Metro JS bundle (CI "does it bundle" check)
```

### Testing
```bash
# Run all tests for a project
npx nx test api
npx nx test webapp
npx nx test mobile

# Run tests in watch mode
npx nx test api --watch

# Run tests with coverage
npx nx test api --coverage

# Run a SINGLE test file
npx jest <path/to/file.test.ts> -c apps/<app>/jest.config.js
# e.g. npx jest src/components/home/StoreBadges.test.tsx -c apps/webapp/jest.config.js
```

### Linting & Code Quality
```bash
# Lint specific project
npx nx lint api
npx nx lint webapp
npx nx lint mobile

# Lint everything
npx nx run-many -t lint

# Type checking (mobile uses tsconfig.app.json — see Known Gotchas)
npx nx typecheck api
npx nx typecheck mobile
```

### Kafka Development
```bash
# Start local Kafka + Zookeeper (Docker Compose)
npm run kafka:start

# Send interactive test messages to Kafka
npm run kafka:send

# Stop Kafka stack
npm run kafka:stop
```

### i18n Management
```bash
# Extract i18n strings from API
npx nx extract-i18n api

# Extract i18n strings from WebApp
npx nx extract-i18n webapp
```

### Database Migrations (run from `apps/api`)
```bash
cd apps/api
npm run migration:generate -- <Name>   # diff entities → new file in src/migrations/
npm run migration:run                   # apply pending
npm run migration:revert                # roll back last
npm run migration:show                  # list applied/pending
```
Migrations use `tsconfig.typeorm.json` and the DataSource in `apps/api/src/config/database.config.ts` (runs `src/migrations/*.ts` via the CLI, `dist/migrations/*.js` at runtime).

### Mobile EAS Builds (run from `apps/mobile`)
```bash
yarn eas:build:preview            # signed Android app-bundle, profile "preview" (EAS cloud)
yarn eas:build:preview:local      # same, built locally (--local, no EAS credits)
yarn eas:build:preview:apk        # APK output, profile "preview-apk" (EAS cloud)
yarn eas:build:preview:apk:local  # same APK, built locally (--local)
```
These `source ./.env.local` then call `eas-cli`. The `:local` variants build on your machine (no EAS Build credits). Profiles live in `apps/mobile/eas.json`.

### CI Order (mirror locally before pushing)
```bash
yarn nx run-many -t lint
yarn nx typecheck mobile                    # only mobile is typecheck-gated today
yarn nx run-many -t test --skip-nx-cache
yarn nx run-many -t build --projects=!mobile
yarn nx run-many -t export                  # mobile bundle check
```

## Critical Architecture Patterns

### Rate Limiting Architecture
All rate limiting is **centrally configured** in `apps/api/src/config/throttle.config.ts`. Never use magic numbers for rate limits in controllers or guards.

**Usage in controllers:**
```typescript
import { ThrottleOptions } from '../../config/throttle.config';

@Throttle(ThrottleOptions.authenticatedRead())  // For GET endpoints
@Throttle(ThrottleOptions.authenticatedWrite()) // For POST/PATCH/DELETE
@Throttle(ThrottleOptions.publicSensitive())    // For OAuth/sensitive public endpoints
@Throttle(ThrottleOptions.critical())           // For resource-intensive operations
```

The system uses `CloudflareThrottlerGuard` (`apps/api/src/common/guards/`), registered globally, which resolves the real client IP with precedence `CF-Connecting-IP → X-Forwarded-For[0] → X-Real-IP → req.ip` (`main.ts` sets `trust proxy`). Presets (all 60s TTL): `authenticatedRead` 200, `authenticatedWrite` 100, `critical` 50, `publicSensitive` 40, `default` 100.

### Telemetry Message Flow
1. **Tesla Vehicle** → streams telemetry to the **`fleet-telemetry/`** server (TLS :8443), which decodes Tesla's protobuf and publishes **JSON** to Kafka
2. **Kafka** → topic from `KAFKA_TOPIC` (code/local-dev default `TeslaLogger_V`; self-host/fleet-telemetry use `FleetTelemetry_V` — see Known Gotchas)
3. **KafkaService** (`apps/api/src/app/messaging/kafka/kafka.service.ts`) → consumes batches (concurrency-limited); providers are wired in `app.module.ts`, not a dedicated module
4. **TelemetryMessageHandlerService** (`apps/api/src/app/telemetry/handlers/`) → `JSON.parse`s the payload and validates with **class-validator** via `TelemetryValidationService`, then fans out with `Promise.allSettled`
5. **SentryAlertHandlerService** / **BreakInAlertHandlerService** (`apps/api/src/app/alerts/`) → interpret events (an `Aware` older than 5 min is held back for a summary — see Late Sentry Events below; break-in waits a per-vehicle reaction delay and suppresses false positives via `BreakInEventTrackerService` — see Break-in Detection below)
6. **VehicleAlertNotifierService** (`apps/api/src/app/alerts/common/`) → central fan-out: persists `AlertEvent`s (per-owner mute and quiet-location pause decided by `UserAlertRecorder`), notifies each user over **Telegram + mobile push**, and triggers the offensive response

> ⚠️ The payload is **JSON at the API layer, not Protobuf** — protobuf decoding happens upstream in the fleet-telemetry server. (`@types/google-protobuf` is a leftover dependency.)

**Retry Mechanism**:
- Kafka **connection** retries: `KafkaService.connectWithRetry` via `KAFKA_MAX_RETRIES`, `KAFKA_RETRY_DELAY`, `KAFKA_MAX_RETRY_DELAY`
- **Message processing** retries: `RetryManager` (`apps/api/src/app/shared/retry-manager.service.ts`) with exponential backoff (`KAFKA_MESSAGE_*`); also reused by Telegram for retryable sends
- Failed messages after max retries are logged for investigation

### Notification Channels (Telegram + Mobile Push)
Notifications are **dual-channel**, fanned out in `VehicleAlertNotifierService.notifyUser()`:
- **Telegram** — `TelegramService` (Telegraf). Mute is enforced here via `TelegramMuteService.checkIsNotificationMuted`. What happens to a failed send (blocked bot, retry through `RetryManager`, or the error handed back to the caller) is decided by `TelegramSendFailurePolicy`; the per-kind labels and priorities are in `telegram-message-kind.config.ts`. Every send goes through `TelegramChatThrottle` in `TelegramMessageSender`: one message per chat per `TELEGRAM_CHAT_MIN_INTERVAL_MS` (1 s, Telegram's per-chat limit), in memory per instance. A message waits at most `TELEGRAM_CHAT_MAX_WAIT_MS` (2 s) for its chat, so a busy chat never holds the 5 notification workers; past that it fails with `TelegramChatThrottledError` (`[TELEGRAM_CHAT_THROTTLED]`) before reaching Telegram, and the notification sweep (alerts) or `RetryManager` (notices) sends it later. Such a deferral is logged at WARN, as `[ALERT_CHANNEL_DEFERRED]` for an alert, so it never counts as an `[ALERT_DELIVERY_FAILED]` error, and the notification queue does not log the job as failed (`AlertChannelDeliveryError.isDeferral`). Break-in alerts are sent with `TelegramMessagePriority.Critical` and wait for their turn as long as the 11 s send budget allows, so Sentry alerts, notices or summaries booked first never push them to the sweep. A 429 holds the chat for its `retry_after` (`[TELEGRAM_RATE_LIMITED]`) and is waited out and retried once if it fits the remaining send budget, otherwise the sweep or `RetryManager` takes over; it never goes through the immediate fresh-connection retry. A send that stalls (`ETIMEDOUT`, `ECONNRESET`, `EPIPE`, request timeout) is retried once on a fresh connection after `TELEGRAM_STALLED_RETRY_DELAY_MS` (1 s), so the retry does not land in the same network blip; it stays inside the same send, so it takes no second chat turn from the throttle. For an alert (the caller keeps the retry), `TelegramSendFailurePolicy` does not log the failure: `AlertChannelDeliveryService` logs it once both channels have settled, at WARN when another channel (Expo) delivered the alert or the chat is only throttled, at ERROR when no channel delivered. A message already waiting for its turn when the 429 arrives checks the hold when it wakes: it takes a new turn after the hold if its remaining wait allows, and is refused without being sent otherwise.
- **Mobile push** — `NotificationsService.sendPushAlert()` → Expo push API (`https://exp.host/--/api/v2/push/send`). Stale tokens (`DeviceNotRegistered`) are deleted automatically; Android routes critical vs normal via channels `sentryguard-critical-alerts-v5` / `sentryguard-alerts`.

Devices register through `NotificationsController` (`POST/DELETE /notifications/push-token`, `GET/POST /notifications/preferences`). Entities: `PushDeviceToken` (per-device flags), `NotificationPreferences` (global `telegram_enabled`).

### Late Sentry Events (one summary per vehicle)
- A vehicle that loses its connection keeps its telemetry and sends it all when it comes back. On 3 Dec 2026 one car sent 8 hours of `Aware` (114, from a 3.5 h Armed/Aware cycle) in 8 s, which became 114 alerts in one Telegram chat. Its messages had no duplicates and `isResend` was `false` on all of them: only the age of `createdAt` (vehicle time) tells a backlog apart.
- `SentryAlertHandlerService` asks `LateSentryBacklog.deferIfLate()` first. An `Aware` whose `createdAt` is more than `SENTRY_ALERT_MAX_EVENT_AGE_SECONDS` (300) old sends no real-time alert: it is stored in `late_sentry_detections` (`LateSentryDetection`, key `vin` + `detected_at`, so a replayed message counts once) through `LateSentryDetectionRepositoryRequirements`, logged `[SENTRY_ALERT_LATE]`. If it cannot be stored, the alert goes out at once (`[SENTRY_LATE_SUMMARY_ERROR]`). A vehicle whose clock runs behind is told apart from a backlog by `SentryAwarePaceTracker` (in memory, per instance): an old `Aware` that arrives as far after the previous one as the vehicle detected them (gap at least half the detected gap, lag changed by at most 30 s) is live, so it alerts at once (`[SENTRY_ALERT_LATE_LIVE]`); a backlog arrives within milliseconds or after a jump in lag. The first `Aware` seen for a vehicle (after a restart, for example) is treated as a backlog. Real-time `Aware` are never grouped (repeated `Aware` may be people around the car), and break-ins never go through this.
- `LateSentrySummaryScheduler` runs every 15 s on every instance. `LateSentryBacklog.claimDueSummaries()` reads the rows no instance holds, picks in TypeScript (`late-sentry-summary.util.ts`) the vehicles that received no late `Aware` for `SENTRY_LATE_SUMMARY_SETTLE_SECONDS` (60) or have one waiting for `SENTRY_LATE_SUMMARY_MAX_WAIT_SECONDS` (600), and claims them: one `UPDATE` gives their rows a `claim_id` and a 5 min `claimed_until`, guarded by "not claimed, or claim expired", so two instances never send the same summary. The repository only uses the TypeORM `find` / `update` API, no raw SQL. Every owner's notice is queued, or none is: the owners and their languages are read first and the queue must have room for all of them (`NotificationQueueService.hasRoomFor`), so a co-owner never gets a summary twice because another one failed. The rows are deleted once the notices have run (a notice failing while it runs is logged, not retried), freed for the next run when the queue has no room, and left to their claim when the owners or their languages cannot be read or the instance crashes, so another run sends them after 5 min. It claims nothing while the notification queue drains for shutdown.
- `LateSentrySummaryNotifier` queues one notice per owner (`VehicleOwnerRepositoryRequirements`) on `NotificationQueueService`: a regular push (`NotificationsService.sendLateSentrySummaryPush`, default sound, skipped when muted) and Telegram (`TelegramService.sendLateSentrySummary`, retried on 429/5xx), e.g. « 112 événements Sentinelle, détectés entre 04:08 et 12:21 (heure de Paris), nous sont parvenus en retard. ». Times are Paris time (users have no time zone), with the day when it is not today. Logged `[SENTRY_LATE_SUMMARY]`. Each owner also gets one `AlertEvent` per summary (`AlertsService.recordAlreadyNotified`: type `sentry`, status `sent` so the sweep never resends it; `recordSuppressed` with the `muted` reason when the owner is muted), so the Alerts tab keeps a trace. A summary is sent at least once: a crash after the notices but before the deletion sends it again.

### Quiet Locations (alerts paused at home, work or a favorite)
- Per user and vehicle, four settings on `Vehicle`: `quiet_at_home`, `quiet_at_work`, `quiet_at_favorites`, `quiet_includes_break_in`, set via `PATCH /vehicles/:vin/quiet-locations` (`app/quiet-locations/`, no `vehicle_cmds` scope needed) and shown in the mobile app only, through `@sentryguard/vehicles-domain`. `QuietPlace` (`alerts/enums/quiet-place.enum.ts`) names the three places everywhere: telemetry field (`quiet-place.config.ts`), setting and stored flag. The rules live in small classes built from their context rather than in loose functions: `QuietLocationPreferences` (one owner's settings: which places, which alerts they pause), `PlaceObservations` (what a telemetry message says about the places), `VehiclePlacePresence` (where the vehicle is, from the stored flags and a message) and `StreamedPlaces` (the fields to stream for a set of owners).
- Tesla's `LocatedAtHome` / `LocatedAtWork` / `LocatedAtFavorite` (boolean, `vehicle_device_data` scope only, the places saved in the car's navigation) are streamed **only for the places an owner of the VIN switched on**. Every push of a telemetry configuration (`SentryModeConfigService`, `BreakInMonitoringConfigService`, `VehicleQuietLocationsConfigService`) goes through `LocationFieldsTelemetryPatcher`, which adds the union of the owners' places and deletes the others (`StreamedPlaces`). It reads the vehicle's current Tesla configuration first and decides from it (`LocationFieldsPatchPlan`), never from a `vehicles` row: nothing is pushed for a vehicle that streams nothing, and the location fields are removed with the last monitoring field. A configuration that cannot be read makes the change fail (only a Tesla answer saying there is none counts as "no configuration"), so a failed read never ends in a push built from nothing or in a deletion. A push whose answer is lost (timeout, network error) is not taken for a refusal: the patcher reads the configuration again and, when Tesla holds what was asked (`LocationFieldsPatchPlan.isAppliedIn`), saves the settings and resets the flags as after a success; when it cannot be read either, the change fails and the flags of the places it was removing are reset, so a value the vehicle may have stopped sending never pauses an alert. Turning Sentry monitoring off goes through the same patcher (it removes `SentryMode` only), so it follows the same rules instead of deciding from the caller's `vehicles` row. Every change a user makes to a vehicle's configuration runs under `VehicleTelemetryConfigLock` (a Postgres advisory lock per VIN, 15 s wait at most; each Tesla request made under it is bounded by `TESLA_TELEMETRY_CONFIG_HTTP_TIMEOUT_MS`, 15 s, so a stalled request never keeps the lock and its database connection; the lock holds one pooled connection for the whole change, so one instance runs at most 4 changes at a time and lets 8 wait without a connection, and answers 503 beyond that, which keeps the pool free for alert processing), and an owner's quiet settings are saved inside that lock, so two owners or two instances never overwrite each other's fields. `SentryModeConfigService` first checks that the vehicle belongs to the caller, like the two other services: for somebody else's VIN it answers 404 before anything is read at Tesla or reset in the stored flags (Tesla answering "no configuration" for a foreign VIN would otherwise be a successful no-op that forgets the owner's flags). The cleanup after a revoked consent or a deleted account (`TelemetryCleanupHandler`) deletes the whole configuration with the partner token, outside that lock. They are emitted on change only, so they are sent with `resend_interval_seconds` (`QUIET_LOCATION_RESEND_INTERVAL_SECONDS`, default 3600, firmware 2024.44.32+).
- `VehicleLocationTracker` (a telemetry event handler, `alerts/quiet-locations/`) stores the last value per VIN and place in `vehicle_location_flags` (`VehicleLocationFlag`, through `VehicleLocationFlagRepositoryRequirements`), with the vehicle time it was observed at. There is no in-memory copy. A write is an insert-or-ignore followed by an update guarded on `observed_at`, so messages processed out of order or on two instances never bring an older value back. A flag older than `QUIET_LOCATION_MAX_AGE_HOURS` (24, counted from the alert's own `createdAt`) is unknown, a flag observed more than `SENTRY_ALERT_MAX_EVENT_AGE_SECONDS` (300) after the alert's own `createdAt` is unknown too (an event replayed from a backlog is never judged by where the car is now, while a car that wakes up on a door-handle pull reports its place a moment after the `Lock` and is still believed), `LocationFieldsTelemetryPatcher` resets the flags of the places that are no longer streamed after each successful push (and every flag when monitoring starts on a vehicle that streamed nothing, since anything stored then dates from an earlier configuration), and **unknown never pauses an alert**. A failure to read or write the flags is logged and the alert goes out. Flags are only kept for a vehicle that has an owner (`VehicleOwnerRepositoryRequirements`, provided by `VehicleOwnerModule`): the tracker ignores the location of a VIN nobody owns (a car that keeps streaming because its Tesla configuration could not be deleted), and `TelemetryCleanupHandler` deletes the flags of a VIN when its last owner revokes their consent or deletes their account, whether or not the Tesla deletion succeeded, and only once the user row is gone (`handleAccountDeleted`), so a message processed during the deletion cannot store them again; a co-owner's flags are kept.
- The consent text and the FAQ of the marketing site say what quiet locations collect: a yes/no indication per place saved in the car's navigation, never a position or an address. That disclosure came with `ConsentService.ACTIVE_VERSION = 'v3'`: `ConsentGuard` answers 403 to a user whose latest consent is older until they accept again in the app, while their alerts keep being processed. A change to what is collected needs a new version and the matching texts (`consent.service.ts`, `apps/api/src/locales`, the two FAQ answers in `apps/webapp/src/locales`, the privacy policy in `apps/webapp/src/core/legal/legal-content.ts` with its date), plus a short summary of what the version changes in the version history (`CONSENT_VERSION_HISTORY`, `app/consent/consent-version-history.config.ts`), which `ConsentVersionChanges` reads. `GET /consent/current` returns the version the user last accepted (`acceptedVersion`) and the app sends it back to `GET /consent/text?acceptedVersion=`, which returns as `changes`, already translated, one entry per novelty (`title` and `description`) for every version since that one; it returns none when the accepted version is unknown or when a version in between has no summary, so nobody is told "nothing else changes" about versions they never saw. The mobile update screen (`ConsentScreen`, shown by `MobileShell` when the latest consent is older) knows nothing about versions: it shows that summary under "Ce qui change", one bullet per novelty, with the full text folded behind "Lire les conditions complètes", and shows the full text directly when the API sends no summary. A user who refuses is not stuck: next to "Accepter et continuer" and "Déconnexion", "Supprimer mon compte" opens the usual `DeleteAccountScreen`. The app reads the consent status again each time it comes back to the foreground (`App.tsx`), so a user whose app was open when a new version shipped sees the update screen instead of 403 errors.
- The rule is `QuietLocationPreferences.pauses()`: Sentry alerts are paused at an enabled place; break-in alerts only when `quiet_includes_break_in` is on; a Panic (the vehicle alarm) is **never** paused, whatever the settings. `UserAlertRecorder` applies it per owner when the alert is recorded: a paused alert is stored through `AlertsService.recordSuppressed` (`suppression_reason = 'quiet_location'`, status `sent`, so it is never queued and the sweep never sends it) and logged `[ALERT_SUPPRESSED]`; the other owners are notified as usual. A Sentry alert for a muted user goes the same way with `suppression_reason = 'muted'` (`AlertSuppressionReason` holds both reasons, and the mute wins when both apply): an alert that is recorded but not sent always carries its reason there. The older `muted` column and the `muted` field of the API are kept in step with it for app versions released before this change. A break-in or a Panic is never suppressed by a mute at this stage: each channel still applies its own mute rule at delivery. `BreakInDetectionGroupResolver` removes the owners whose break-in alert is paused from a counter-measure group when its counter-measures are due (not when the `Lock` arrives, so a location sent in the same burst is taken into account), so their horn and auto-Sentry do not go off either. Late Sentry summaries are not paused.
- The history keeps the 50 latest delivered alerts and the 50 latest paused ones separately (`AlertsService`), so a busy quiet place never pushes delivered alerts out. The mobile app shows a suppressed alert with the badge of its reason ("Muted" or "Quiet location", `AlertSuppression` in `features/alerts/domain/`); an alert paused by a quiet location never counts as unread, a muted one still does.

### Sentry Panic (vehicle alarm)
- `SentryModeState.Panic` is the alarm going off: Sentry Mode sounds the alarm and flashes the headlights when it detects a threat or strong jerky movement (towing, shaking). `SentryAlertHandlerService` dispatches it at once as a critical alert of type `panic` (`AlertEventType.Panic`, migration `1792000000000`; `SENTRY_PANIC_ALERT` and `SENTRY_PANIC_LATENCY` in the logs) with its own texts ("Alarme déclenchée", `TelegramService.sendPanicAlert`). Otherwise it is handled like a break-in: critical push channel, the vehicle's break-in sound, Telegram `Critical` priority, and the break-in mute rules (the push ignores a mute, Telegram applies it). A Panic that arrives late (more than `SENTRY_ALERT_MAX_EVENT_AGE_SECONDS` old and not at the vehicle's live pace, the same rule as an `Aware`, through `LateSentryBacklog.assessLateness`) goes out at once as a regular `warning` instead (`SENTRY_LATE_PANIC_ALERT`): no critical channel, no Do Not Disturb bypass, not pushed to devices set to critical alerts only. It is dated with the vehicle's `createdAt` (`AlertDispatchConfig.detectedAt`), so its texts say how long ago the alarm went off; other alerts are dated when the API records them, so only a delivery delay shows there. A Panic is never held back for the late summary and triggers no counter-measure. The mobile app labels the history by type (`alerts.event.panic.*`): versions released before this change show the raw key for these alerts.

### Break-in Detection (notification, then per-vehicle counter-measure trigger)
- A break-in is a `CenterDisplay = Lock` event: a door handle pulled while no key is detected. Most of them are the owner whose phone key is detected late (10–60 s).
- A `Lock` received while Sentry Mode is on (`Idle` or `Armed`, reported in the same message or, from `SentryModeStateTrackerService`'s 1 h history, the state at the `Lock`'s vehicle time) is ignored entirely, and checked again when the alert is due in case the messages were processed out of order: no notification, no counter-measure, not counted as a pull. Sentry `Idle` means Sentry is enabled but stood down because a key is near; on 2026-10-16, 59 of the 63 such `Lock`s were the owner (typically checking the door right after parking, before the car arms). Once `Armed`, the screen shows `Sentry` rather than `Lock`, and the Sentry alerts take over.
- **Notification** (every owner of the VIN, every other `Lock`): sent after 5 s (`DEFAULT_BREAK_IN_REACTION_DELAY_SECONDS`, or the shortest reaction delay of a co-owner who enabled a counter-measure, if lower, so it never arrives after the horn), and cancelled if `Accessory`/`On`/`Driving` arrives with a vehicle timestamp at or after the `Lock`. `BREAK_IN_ALERT_CHECK_DELAY_MS` no longer exists.
- **Counter-measures** (offensive response and auto-Sentry) follow two per-`Vehicle` settings, exposed in the mobile app only through `@sentryguard/vehicles-domain`, and shown only when a counter-measure is enabled and the vehicle-commands scope is granted:
  - `break_in_sensitivity` (`BreakInSensitivity { SinglePull, RepeatedPulls }`, default `single_pull`): `repeated_pulls` only fires on the **second** `Lock` within 60 s (vehicle time); owner activity starts a new burst. `CenterDisplay` is emitted on change only, so two pulls are seen only when the screen went back to `Off` in between (about 7 s after a `Lock`, median measured on prod in Oct 2026, p90 14 s): faster pulls count as one.
  - `break_in_reaction_delay_seconds` (3 / 5 / 10 / 20 / 30 / 60, default 5): the counter-measures wait this long and are cancelled by owner activity since the first `Lock` of the burst.
- When a counter-measure actually goes off (horn, fart or `set_sentry_mode`), `CounterMeasureNotifierService` queues a regular-priority notice for the group's users on `NotificationQueueService` (rate limit, shutdown drain, Kafka log context of the break-in), sent over push (`NotificationsService.sendCounterMeasurePush`, default sound) and Telegram (`TelegramService.sendCounterMeasureNotice`, retried on 429/5xx). It is not recorded as an `AlertEvent`.
- Set via `PATCH /vehicles/:vin/break-in-detection` (no `vehicle_cmds` scope needed). `VehicleBreakInDetectionSettingsService` groups the co-owners of a VIN by settings; each group with a counter-measure enabled (`hasCounterMeasures`) gets its own counter-measure verification.
- `BreakInEventTrackerService` keeps per-VIN events in memory for 3 min after they are **received** (so a wrong vehicle clock cannot keep them alive) and compares them in **vehicle** time. `track()` returns `{ isAlreadyTracked: true }` for a `Lock` already seen (same `createdAt`, e.g. a Kafka replay), and the handler then stops. Each `Lock` is evaluated once, when it arrives: a `Lock` processed out of order (only possible when two land in the same Kafka batch during a catch-up) can make a `repeated_pulls` riposte be missed or doubled, which is accepted to keep the tracker simple.
- A failure to read the detection settings is logged and the `Lock` is dropped instead of failing the Kafka message: a retry would re-run every other handler (e.g. a duplicate Sentry alert).
- The intentional delay is excluded from `LatencyGuardService` (`intentionalDelayMs`) and from the `[BREAK_IN_LATENCY]` log. `GRACEFUL_SHUTDOWN_ALERT_FLUSH_TIMEOUT_MS` defaults to 75 s so pending verifications survive the longest delay; Kafka is paused during that flush, so a verification pending at shutdown can no longer be cancelled by owner activity. The container stop timeout must cover the three drains (~2 min): `stop_grace_period: 130s` in `docker-compose.selfhost.yml`; the prod host needs the same.
- Auto-Sentry skips `set_sentry_mode` when `SentryModeStateTrackerService` knows Sentry Mode is already on (last `SentryMode` state other than `Off`, seen within 1 h). States dated more than 5 min ahead of the server clock are ignored.
- The API keeps its own copy of the rules (`alerts/enums/break-in-sensitivity.enum.ts`) because the TypeORM CLI loads entities through ts-node in CommonJS and cannot require the ESM lib (`ERR_REQUIRE_ESM`); `break-in-sensitivity.enum.spec.ts` fails if the two drift.

### Offensive Response (break-in counter-measures)
- Enum `OffensiveResponse { DISABLED, HONK, FART }` (`apps/api/src/app/alerts/enums/offensive-response.enum.ts`), stored per-vehicle in `Vehicle.break_in_offensive_response`.
- Configured via `PATCH /offensive-response/:vin` (requires Tesla `vehicle_cmds` scope) or a Telegram button.
- On a confirmed break-in within a latency threshold, `AlertsOffensiveResponseService` → `TeslaVehicleCommandService` (`apps/api/src/app/telemetry/services/tesla-vehicle-command.service.ts`) POSTs `honk_horn` / `remote_boombox` to `TESLA_API_BASE_URL` (the **vehicle-command proxy**) using the user's decrypted access token.
- The three axios clients that talk to `TESLA_API_BASE_URL` (`tesla-oauth.service.ts`, `telemetry-config.service.ts`, `tesla-vehicle-command.service.ts`) all build their `https.Agent` through `createTeslaProxyHttpsAgent()`. That hop carries decrypted Tesla tokens, so its TLS certificate is **verified and pinned** — never reintroduce an inline `rejectUnauthorized: false` there.

### Authentication & Token Management
- **OAuth 2.0 flow** with Tesla for user authentication (scopes `openid vehicle_device_data vehicle_cmds offline_access user_data`; CSRF via a signed `state` JWT)
- **The callback (`GET /callback/auth`) only serves the mobile app**: it reads the app's redirect URI from the signed state (`AuthService.findMobileRedirectUri()`: HS256, expiration ignored, production allowlist `sentryguard://callback`) and returns there with `#token=<jwt>` or `?error=<LoginCallbackError>` (Tesla's own `error` is forwarded URL-encoded). A state without a mobile redirect URI sends the browser to `${WEBAPP_URL}/download` without exchanging the code. There is no cookie or web session exchange any more
- **JWT tokens** for API authentication (managed by Passport.js), but **sessions are tracked server-side**: `UserSessionService` stores a SHA-256 hash of each JWT (`UserSession` entity), enforces **max 5 sessions/user**, and supports revocation
- **Tesla access tokens** are stored ENCRYPTED in the database (using `ENCRYPTION_KEY`)
- Token encryption/decryption is handled in **`apps/api/src/common/utils/crypto.util.ts`** (AES-256-GCM, key derived via `scryptSync`, random 12-byte IV, `iv:tag:cipher` hex; legacy two-part `iv:cipher` AES-256-CBC values are still decrypted as a fallback) — *not* in an `auth/services/token-encryption.service.ts` (that file does not exist)
- **Refresh on a cron**: `TeslaTokenRefreshSchedulerService` (`@Cron`, default 02:00 daily) → `TeslaTokenRefreshService` (row-locked)
- **Distributed lock**: cron jobs are guarded by `DistributedLockService` (Postgres `pg_try_advisory_xact_lock`) so only one instance runs each job (keys in `config/scheduler-lock-key.config.ts`)

### Database Entity Relationships

There are **14 entities** in `apps/api/src/entities/`, centered on `User`:
```
User (1) ──< (N) Vehicle, UserConsent, UserSession, PushDeviceToken, AlertEvent
User (1) ──< (1) TelegramConfig, NotificationPreferences
FeatureAnnouncement (N) >──< (N) User   (via UserDismissedAnnouncement)
Waitlist, Supporter (standalone)
LateSentryDetection (standalone, one row per late Aware until its summary is sent, with the claim of the run sending it)
VehicleLocationFlag (standalone, last LocatedAt* value per VIN and place, for quiet locations)
```

Key entities:
- `user.entity.ts` - User profile + encrypted Tesla tokens
- `vehicle.entity.ts` - Vehicle details + telemetry config + `break_in_offensive_response` + break-in detection settings + quiet location settings
- `telegram-config.entity.ts` - Telegram chat IDs + link tokens + mute status
- `user-consent.entity.ts` - User consent tracking
- `user-session.entity.ts` - Hashed JWT sessions (max 5/user)
- `push-device-token.entity.ts` - Expo push tokens + per-device flags
- `notification-preferences.entity.ts` - Global `telegram_enabled` per user
- `alert-event.entity.ts` - Persisted alert history (type/severity enums, `suppression_reason` for alerts recorded but not sent: muted user or quiet location)
- `feature-announcement.entity.ts` / `user-dismissed-announcement.entity.ts` - In-app announcements
- `waitlist.entity.ts` - Pre-launch waitlist
- `late-sentry-detection.entity.ts` - Late `Aware` waiting for their per-vehicle summary
- `vehicle-location-flag.entity.ts` - Last-known home / work / favorite flag per VIN (quiet locations)

### Marketing Site (Next.js App Router)
- **The webapp is a public marketing site only.** The web dashboard and the web login were removed in December 2026: users sign in, configure and manage SentryGuard in the mobile app. Do not add authenticated pages or browser calls to the API here
- **Server-Side Rendering** for SEO: localized pages under `src/app/[locale]/` (landing, faq, supporters, legal), plus `/download` (redirects to the App Store / Google Play by user agent, else to the landing's `#mobile-app` section). The former dashboard paths (`/dashboard/*`, `/onboarding`, `/consent`, `/callback`, `/revoked`, `/scopes-fix`, `/waitlist`) redirect to `/download` (`next.config.js`)
- Locale redirect and CSP are set in **`apps/webapp/src/middleware.ts`** (`locale-proxy.ts`, `core/security/csp.ts`), keyed on a `locale` cookie / `accept-language`. The CSP `connect-src` allows no API origin: the browser never calls the API
- The supporters data is fetched **server-side** from the API (`core/buymeacoffee/buymeacoffee.service.ts`, `NEXT_PUBLIC_API_URL`). The only client-side runtime config is the Rollbar client token (`/api/runtime-config`)
- i18n via `react-i18next` (locales `en`/`fr` in `src/locales/<lng>/common.json`); SSR dictionary lookup in `src/core/i18n/server-i18n.tsx`. FAQ keys are referenced from `core/faq/faq-data.ts`, so `npx nx extract-i18n webapp` would drop them (`keepRemoved: false`): check its diff before keeping it
- Tailwind CSS for styling

### Clean Architecture on the Mobile App
`apps/mobile` organizes feature code like this:
```
features/<domain>/
├── domain/          # entities, use-cases, *.requirements.ts interfaces
├── data/            # *.api-repository.ts (real) + *.mock-repository.ts (demo/offline)
├── presentation/    # React Query hooks (queries/), containers/views, screen hooks
└── di.ts            # manual DI: instantiate repository → use-cases → create hook
```
- **Data layer**: a single hand-rolled `ApiClient` (`core/api/api-client.ts`) wraps `fetch`, attaches `Authorization: Bearer`, parses `ApiError`/`ScopeError`, and auto-refreshes once on `401` (`POST /auth/refresh-session`)
- **State**: TanStack React Query v5 is the only server-state layer; query keys are per-feature; mutations invalidate their own key
- **Demo mode**: a `'demo-token'` swaps real repositories for mock ones (`Dynamic*Repository` in each `di.ts`)
- `libs/telegram/domain` (`@sentryguard/telegram-domain`) holds the Telegram-linking use-cases the mobile app applies
- `libs/vehicles/domain` (`@sentryguard/vehicles-domain`) holds vehicle rules the mobile app applies (break-in sensitivity, reaction delays, defaults, quiet-location mapping and break-in extension lock)

### Mobile App Architecture (Expo / React Native)
- **Not Expo Router.** Entry `index.js` → `src/core/App.tsx`. Nav tree: `MobileShell.tsx` (gates on session/consent/onboarding) → `MainScreen.tsx` (bottom tabs: Dashboard / Alerts / Settings)
- Source layout mirrors the web Clean Architecture (`core/`, `features/<domain>/`, `screens/`); screens are presentational, logic lives in `use-*.ts` hooks
- **Login**: backend Tesla OAuth opened via `expo-web-browser` (iOS) / `Linking` (Android); callback caught by deep link `sentryguard://callback`; token → **expo-secure-store** (`sentryguard.jwt`)
- **API URL** is **build-time** `EXPO_PUBLIC_API_URL` (inlined by Metro) with an optional user override saved in SecureStore
- **Push**: `expo-notifications`; token registered to `POST /notifications/push-token`, cleared on logout. Android critical alerts use a custom native module (`apps/mobile/modules/dnd-access/`, Kotlin) for Do-Not-Disturb bypass
- **Tapping an alert push** opens the Tesla app on the alerting vehicle's sentry camera view (`core/tesla-camera-link.ts`), falling back to `tesla://` then the web redirect. The deep link is **never hardcoded** — it is undocumented by Tesla and this repo is public, so it lives only in `EXPO_PUBLIC_TESLA_CAMERA_DEEP_LINK_TEMPLATE`; leaving it empty disables the feature
- **UI**: Apple-style design system in `core/design/` + "liquid glass" components (`expo-glass-effect` with `expo-blur` fallback); theming via `core/theme.tsx`. Config split: static `app.json` + dynamic `app.config.js`
- **Large screens** (iPad, Android tablets and foldables, iPhone Duo inner display): every screen's scroll content spreads `readableContent` (`core/design/metrics.ts`), a centred column capped at 672 pt that leaves phones untouched. New screens must do the same. **Two panes**: screens never test the device. `SplitPanes` (`core/ui/`) shows `first` and `second` side by side, or `single` (default `first`) in one column, and `useListDetail()` (`core/design/use-list-detail.ts`) holds the selected item: `open(id, openAlone)` selects it in two panes and otherwise runs `openAlone` (push a screen, or nothing). Both follow one rule, `useTwoPaneLayout()` (`two-pane-layout.ts`): on both sides of the fold of a half-open iPhone Duo, otherwise from 768 pt wide (`useIsWideLayout()`: iPad in both orientations, a flat Duo held sideways) two equal halves with a divider, and one column below. The Dashboard (vehicle list | `VehicleDetailView`), Alerts (alert list | the selected alert in `AlertDetailView`), Supporters (a still introduction in `CenteredPane` | the donor list) and Settings (settings list | `AboutSentryGuardView` by default, replaced by Telegram or account deletion when their row is tapped, reset to About when leaving the tab) use them; a new list/detail screen should too. A view shown in a pane detects it is inside the tabs (`BottomTabBarHeightContext`, `useTabPaneInsets()`) and then shows its own title (`PaneHeader`, with a Done button back to About in Settings) and clears the tab bar. The iPhone Duo only resizes the app to its inner display when it is built with Xcode 27.1 (iOS 27.1 SDK); an older build keeps an iPhone-sized window there, which is why the iOS CI jobs run Xcode 27.1 (see Known Gotchas)
- **Orientation**: phones stay in portrait, tablets and open foldables rotate. `app.json` keeps `orientation: "portrait"`: on iOS that limits iPhones to portrait while `UISupportedInterfaceOrientations~ipad` keeps every orientation for the iPad (the iPhone Duo's inner display rotates too), and on Android it becomes `android:screenOrientation="portrait"`, which Android 16+ already ignores on screens of 600 dp or more (target SDK 36). For older Android tablets, `useLargeScreenRotation()` (called in `App.tsx`) unlocks the orientation through `expo-screen-orientation` when the window's smallest side is at least 600 (`resolveOrientationPolicy()`, `core/design/orientation-policy.ts`) and locks portrait again below it, so a foldable follows when it opens or closes; an Android 15 tablet held sideways still starts in portrait and turns about a second later, once the JavaScript runs. The hook is Android-only (`use-large-screen-rotation.android.ts`; the plain `.ts` file is a no-op) and `expo-screen-orientation` is excluded from iOS autolinking (`expo.autolinking.ios.exclude` in `apps/mobile/package.json`), because on iOS it would replace the root view controller and take over the orientation mask the plist already gets right. Dialogs use `CenteredDialog` (`core/ui/`), whose content scrolls when it is taller than the screen; a new dialog should too
- **iPhone Duo fold**: a local Expo module (`apps/mobile/modules/fold-division/`, Swift, iOS only) reads the fold through iOS 27.1's `UIView.reservedRegions(kind: .division)`, called through the Objective-C runtime so it still compiles under Xcode 26; where that API is missing it reports no fold. `useVerticalFold()` (`core/design/vertical-fold.tsx`, read once for the whole app by `VerticalFoldProvider` in `App.tsx`) returns the **vertical** fold only while the hinge is half open like a book (`expo-hinge` status `partiallyOpen`; the fold region's own active flag lags behind posture changes): lying flat, the Duo is laid out like a tablet and content flows across the fold, and a horizontal fold (held upright) is always ignored. Only `two-pane-layout.ts` uses that fold: the other screens (pushed Telegram and account deletion, auth, onboarding) are plain scroll views whose content runs across a half-open fold

## Environment Configuration

### API (.env)
Critical environment variables:
- **Database**: `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_USER`, `DATABASE_PASSWORD`, `DATABASE_NAME`
- **Security**: `ENCRYPTION_KEY` (min 32 chars), `JWT_SECRET`, `JWT_OAUTH_STATE_SECRET`
- **Tesla**: `TESLA_CLIENT_ID`, `TESLA_CLIENT_SECRET`, `TESLA_FLEET_TELEMETRY_SERVER_HOSTNAME`, `TESLA_API_BASE_URL` (vehicle-command proxy, required)
- **Vehicle-command TLS pinning**: `TESLA_PROXY_CA_CERT_BASE64` (required, no fallback — the API will not boot without it), optional `TESLA_PROXY_TLS_SERVERNAME` — see `apps/api/src/common/utils/tesla-proxy-agent.util.ts`
- **Telegram**: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_MODE`, `TELEGRAM_WEBHOOK_BASE`
- **Kafka**: `KAFKA_BROKERS`, `KAFKA_TOPIC` (code default `TeslaLogger_V`; self-host uses `FleetTelemetry_V`)
- **Rate Limiting**: See `apps/api/.env.example` for all `THROTTLE_*` variables
- **Late Sentry summary / Telegram pacing**: `SENTRY_ALERT_MAX_EVENT_AGE_SECONDS`, `SENTRY_LATE_SUMMARY_SETTLE_SECONDS`, `SENTRY_LATE_SUMMARY_MAX_WAIT_SECONDS`, `TELEGRAM_CHAT_MIN_INTERVAL_MS`, `TELEGRAM_CHAT_MAX_WAIT_MS`, `TELEGRAM_STALLED_RETRY_DELAY_MS` (see Late Sentry Events and Notification Channels)
- **Quiet locations**: `QUIET_LOCATION_MAX_AGE_HOURS` (default 24), `QUIET_LOCATION_RESEND_INTERVAL_SECONDS` (default 3600, keep it well below the max age) (see Quiet Locations)

### WebApp (.env)
- Vars: `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_API_URL` (server-side supporters fetch), `NEXT_PUBLIC_APP_STORE_URL`, `NEXT_PUBLIC_GOOGLE_PLAY_URL`, `NEXT_PUBLIC_ROLLBAR_CLIENT_TOKEN` (served at runtime by `/api/runtime-config`), `ROLLBAR_SERVER_TOKEN`, `NEXT_PUBLIC_CRISP_WEBSITE_ID`
- `next.config.js` uses `output: 'standalone'` (Docker) and disables ESLint during build

### Mobile (.env.local)
- `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_VIRTUAL_KEY_PAIRING_URL`, optional `EXPO_PUBLIC_DEMO_*` (all inlined by Metro — never put real secrets here)
- `EXPO_PUBLIC_TESLA_CAMERA_DEEP_LINK_TEMPLATE` — `tesla://…{vin}…` template opened when an alert push is tapped. Undocumented by Tesla, so it is kept out of the repo: set it in the gitignored `.env.local` and in the build environment, never in source, tests or `.env.example`. Empty disables the feature. Being `EXPO_PUBLIC_*` it is inlined by Metro, so changing it needs a new build

### Self-Hosting
- `docker-compose.selfhost.yml` + `.env.selfhost.example` (fail-fast `${VAR:?}` syntax). Full guide in [SELF_HOSTING.md](SELF_HOSTING.md)
- `docker-compose.yml` is **local-dev Kafka only** (Zookeeper + Kafka + message simulator), no app containers

## Testing Practices

### Test Structure & Style
- **Structure**: Follow AAA pattern (Arrange-Act-Assert) with nested `describe` blocks
  - Top-level: `describe('The ClassName class')` or `describe('The functionName() function')`
  - Method level: `describe('The methodName() method')`
  - Scenarios: `describe('When <scenario>', ...)` (capital W)
  - Assertions: `it('should <expected behavior>', ...)` (lowercase s)
- **No comments inside tests** - tests should be self-explanatory
- **Use arrow functions** instead of function declarations
- **One expectation per test** (allow a few tightly related expectations)
- **Never test private/protected methods directly** - always use public methods

### Test Organization
```typescript
describe('The UserService class', () => {
  // Shared fake data at suite scope
  const fakeUserId = 'user-123';

  describe('The createUser() method', () => {
    describe('When user data is valid', () => {
      let result: User;
      let mockRepository: MockProxy<UserRepository>;

      beforeEach(async () => {
        mockRepository = mock<UserRepository>();
        mockRepository.save.mockResolvedValue(expectedUser);
        const service = new UserService(mockRepository);

        result = await service.createUser(validUserData);
      });

      it('should return the created user', () => {
        expect(result).toEqual(expectedUser);
      });
    });

    describe('When user data is invalid', () => {
      const expectedError = 'Invalid user data';
      let act: () => Promise<void>;

      beforeEach(() => {
        act = async () => await service.createUser(invalidData);
      });

      it('should throw validation error', async () => {
        await expect(act()).rejects.toThrow(expectedError);
      });
    });
  });
});
```

### Mocking Patterns
```typescript
// Interface/class mocks (preferred)
import { mock } from 'jest-mock-extended';
const mockService = mock<ServiceInterface>();
mockService.method.mockReturnValue(value);
mockService.method.mockResolvedValue(asyncValue);
mockService.method.mockRejectedValue(new Error('error'));

// Error messages as variables for consistency
const expectedError = 'Operation failed';
mockService.method.mockRejectedValue(new Error(expectedError));
// Later in test:
await expect(act()).rejects.toThrow(expectedError);
```

### Backend Testing
- **Mock external dependencies**: Database (TypeORM), Tesla API, Telegram Bot, Kafka
- Use `jest-mock-extended` for interfaces/classes
- Use `toStrictEqual` for complex object comparisons
- Always run tests after creating/editing: `npx jest '{test-file}' -c '{package-root}/jest.config.js'`

### Frontend Testing
- Use `@testing-library/react` and `@testing-library/react-hooks`
- Use semantic queries (`getByRole`) or `data-testid` when precise
- Create render factories to avoid prop duplication
- Test i18next strings as authored (keep variables in i18next format)

## Security Considerations

- **NEVER commit** `.env` files or secrets to git
- All Tesla tokens must be encrypted before database storage
- Rate limiting is mandatory on all public endpoints
- Use `CloudflareThrottlerGuard` to respect Cloudflare proxy headers
- Follow OWASP guidelines (SQL injection, XSS, etc.)

## Code Style & Best Practices

### File Naming
- **Lowercase with hyphens** for non-React files: `user-service.ts`, `auth-guard.ts`
- **PascalCase for React components**: `UserProfile.tsx`, `LanguageSwitcher.tsx`
- **File type suffixes** (before extension): `.controller.ts`, `.service.ts`, `.enum.ts`, `.error.ts`, `.types.ts`, `.requirements.ts`, `.test.ts`
- Files must be sufficiently explicit to understand their role without looking at folder structure

### Naming Conventions
- **Variables/Constants**: `camelCase` with explicit names (no abbreviations)
  - Booleans: prefix with `has`, `is`, or `should` (e.g., `isAuthenticated`, `hasPermission`)
  - Full words preferred: `exception` not `exc`, `keyboardEvent` not `evt`
- **Functions**: `camelCase` starting with a verb (e.g., `getUserData()`, `updateProfile()`)
  - `useMemo` named as variables, not functions
- **Classes**: `PascalCase` with specific responsibility (avoid generic terms like Service, Handler, Manager)
- **Interfaces**: Alphabetically sorted attributes
  - Service contracts suffixed with `Requirements`
- **Enums**: `PascalCase` for both name and keys (e.g., `enum UserType { Individual, Professional }`)
- **Callbacks**: Prefix with `on` (e.g., `onCountDownEnd`, not `setCountDownHasEnded`)
- **Acronyms**: Only first letter capitalized (e.g., `parseUrl()` not `parseURL()`, `getAwsClient()` not `getAWSClient()`)
- **Environments**: Use full names (`development` not `dev`, `production` not `prod`)

### TypeScript & Typing
- **Strict mode enabled** - always specify types when not inferrable
- **Avoid `any`** - prefer `unknown` if type is truly unknown
- **Exhaustive types** - if method returns `X | null`, type must indicate `X | null`
- **Prefer enums over union types**: `enum Status { Success, Error }` over `type Status = 'success' | 'error'`
- **Use interfaces** for object structures
- **Generics** for abstract type-independent code
- **Explicit access modifiers** on all class members (`public`, `private`, `protected`)

### Code Organization
- **No comments, ever** - not in source, tests, native modules (Swift, Kotlin), config files or scripts: no line comments, no block comments, no JSDoc, and no exception for complex decisions. Code must explain itself through names; context that names cannot carry goes in a test, the commit message or the PR description
  - The only marks allowed are machine directives a tool needs to work (`eslint-disable-next-line`, `@ts-expect-error`, generated-file markers), and they never carry an explanation
- **Import order**:
  1. External packages (node_modules)
  2. Internal libraries
  3. Local project files
- **Named exports preferred** over default exports (except Next.js pages)
- **One class, enum or error per file** - a file that holds a class exports that class and nothing else. An enum goes in its own `.enum.ts`, an error class in its own `.error.ts`, and interfaces used by more than one file in a `.types.ts`. Only `.types.ts`, `.util.ts` and `.config.ts` files may export several related items. A type used by a single file stays in that file, unexported
  - Older files that break this rule are not a model: do not add another export to them
- **Async/await** over direct Promise manipulation
- **Ternary for React conditionals**: `{condition ? <Component /> : null}` not `{condition && <Component />}`

### Clean Code Principles
- **Methods max 10 lines** - extract logic into private methods
- **Classes max 200 lines, one responsibility** - short methods are not enough: a class that orchestrates must not also carry the retries, the HTTP transport, the persistence or the formatting. When a change (a bug fix included) would push a class past 200 lines or give it a second reason to change, the new behaviour goes in its own class, injected into the first, in the same change. A class already over the limit must not grow
- **One level of abstraction** per method - don't mix high-level and low-level operations
- **No side effects** - methods do exactly what their name says
- **No parameter mutation** - return new values explicitly
- **Context-specific classes** - pass context to constructor, not to every method
- **Composition over inheritance** - use dependency injection instead of extending classes
- **Law of Demeter** - avoid chaining like `this.user.workspace.getSomething()`; use `this.user.getWorkspaceSomething()`
- **Value Object Pattern** - use `readonly` properties, return new objects instead of mutating

### React Best Practices
- **Components are dumb** - no business logic, only presentation
- Use `useMemo` for computed values (not functions)
- Use `useCallback` for callbacks passed to child components
- **Avoid optional chaining** in components - use default values/factories instead
- Each variable/function should be a hook (`useEffect`, `useMemo`, `useState`, etc.)

### Commit Messages
Follow [Conventional Commits](https://www.conventionalcommits.org/):
- `feat:` for new features
- `fix:` for bug fixes
- `docs:` for documentation
- `refactor:` for refactoring
- `test:` for tests
- `chore:` for maintenance

## Cloudflare Integration

The project is designed to work behind Cloudflare:
- SSL/TLS in "Full (strict)" mode
- DDoS protection enabled
- Real client IPs extracted from `CF-Connecting-IP` header
- Static assets cached at edge

## Kafka Message Schema

By the time messages reach the API consumer they are **JSON** (the fleet-telemetry server decodes Tesla's protobuf upstream). `TelemetryMessageHandlerService.parseMessage` does `JSON.parse`, then `TelemetryValidationService` validates with **class-validator**. Key fields:
- `vin` - Vehicle Identification Number
- `data` - Telemetry payload containing Sentry Mode / break-in state
- The legacy `@types/google-protobuf` dependency is **not** used at this layer

## Nx Configuration

This is an Nx monorepo. Key points:
- Always run tasks through Nx: `npx nx <target> <project>` (and `nx run-many`, `nx affected`)
- Use `nx affected` for CI optimization
- Project configurations in `apps/*/project.json` (the webapp uses inferred Next.js targets — no `project.json`)
- Use Nx MCP tools when available for workspace analysis (`nx_workspace`, `nx_project_details`, `nx_docs`)
- Module boundaries are enforced via `@nx/enforce-module-boundaries` in `eslint.config.mjs` (currently one permissive `*` constraint — no scope/type partitioning yet)
- **Vitest tooling is installed but unused** — every project actually runs Jest (`@swc/jest`)

## CI/CD (`.github/workflows/`)

- **`ci.yml`** (push to `main` + PRs): lint → `typecheck mobile` → test (`--skip-nx-cache`) → build (all but mobile) → `export` mobile bundle
- **`docker.yml`** (push to `main` + manual): multi-arch (amd64/arm64) build & push of `api`, `webapp`, `fleet-telemetry`, `vehicle-command` images to GHCR
- **`mobile-build.yml`**: PR builds run `eas build --local` (no EAS credits) — Android `assembleDebug` + iOS simulator build, secret-free for fork PRs; manual signed builds submit to Play Internal Sharing / TestFlight when `EXPO_TOKEN` is present

## Known Gotchas

- **Mobile typecheck** must target `tsconfig.app.json` (`npx nx typecheck mobile` does this); the plain `tsconfig.json` checks nothing
- **Kafka topic name is inconsistent**: API code default + local scripts use `TeslaLogger_V`, while fleet-telemetry + self-host default to `FleetTelemetry_V`. Always configurable via `KAFKA_TOPIC` — match it to the producer
- **`TESLA_API_BASE_URL` has no compiled-in default** — it is required and the API refuses to boot without it. The self-host compose service is named `vehicle-command` and sets it explicitly
- Only **mobile** is currently typecheck-gated in CI; api/webapp typecheck is not yet enforced
- **The signed Android build sets `TMPDIR` to `runner.temp`** (`mobile-build.yml`): on `ubuntu-26.04`, which `ubuntu-latest` is moving to, `/tmp` is a RAM-backed tmpfs with a ~7.8 GB quota ([actions/runner-images#14777](https://github.com/actions/runner-images/issues/14777)), and `eas build --local` keeps its whole working copy there (repo, a second `node_modules`, Gradle outputs for 4 ABIs), so it failed with "Disk quota exceeded". `runner.temp` is on the root disk, as `/tmp` was on 24.04
- **iOS CI builds run Xcode 27.1 on GitHub's `xcode-27` runner image** (`mobile-build.yml`, `runs-on: xcode-27`, `xcode-version: '27.1'`): only an Xcode 27.1 build fills the iPhone Duo's inner display, and `macos-latest` stops at Xcode 26.6 (October 2026). That image is a GitHub preview on macOS 27 and may queue; move back to `macos-latest` once it ships Xcode 27.1 or later. Expo SDK 58 needs Xcode 26.4+. Building locally with Xcode 27 works: `npx expo prebuild` generates the UIScene life cycle (`SceneDelegate.swift`) that iOS 27 SDK builds need to launch on iOS 27
- **Mobile Nx targets call the Expo CLI directly** (`nx:run-commands` with `npx expo …` in `apps/mobile/project.json`): the `@nx/expo` 22.x executors fork `@expo/cli/build/bin/cli`, which no longer exists in Expo SDK 58. For the same reason `metro.config.js` does not use `withNxMetro`: it forces Metro's `projectRoot` to the monorepo root, and Expo 58 then resolves the app's Babel config against the wrong folder. Expo's own monorepo support resolves the `@sentryguard/*` workspace libs
- **Node 22.13+** is required (Expo SDK 58 / React Native 0.87+); CI uses Node 22

## Additional Documentation

- See [KAFKA-README.md](KAFKA-README.md) for Kafka setup
- See [SELF_HOSTING.md](SELF_HOSTING.md) for the full Docker self-host guide
- See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidelines
- See [SECURITY.md](SECURITY.md) for security policies
- See [apps/mobile/README.md](apps/mobile/README.md) for mobile-specific docs
