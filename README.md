# MedTech — Family & Camp Health Assistant

MedTech is an Android app for family health records and community health camps:
profiles, symptom guidance, vaccination tracking, checkup reminders, camp
queueing, and one-tap emergency dialing.

It is a **WebView hybrid**: Kotlin owns the Android security boundary, while a
static HTML/CSS/ES-module app provides the UI. There is no remote web content and
no server-rendered page.

## Features

- **Family profiles** — name, date of birth or legacy age, optional sex and
  pregnancy status; edit an existing profile from the hub.
- **Infant-aware ages** — profiles with a DOB display months until age two.
- **Symptom checker** — local, rule-based guidance (not a diagnosis).
- **Vaccination tracker** — age-based suggestions plus custom entries.
- **Reminders** — instant notifications and cancellable, recurring WorkManager
  reminders with deep links back to the patient.
- **Health camps** — start/end a camp, keep a read-only history, and manage a
  live queue with unique tokens and audited status transitions.
- **Offline-first data** — Firestore persistent cache plus a visible sync badge
  and offline banner; local changes reconcile when connectivity returns.
- **Emergency dial** — opens the system dialer with a configurable number; the
  app never places a call itself.
- **Admin console** — claim-gated, paginated review of camps and personal
  records, PHI masked by default, typed-name confirmation and fresh ID token
  before deletion, and an append-only, best-effort `auditLogs` trail.
- **Light, dark, or system theme** — one-tap switch on the dashboard and an
  Appearance control in Settings; the choice is saved locally and the Android
  system bars follow the active palette.
- **In-app back navigation** — the Android back gesture and header arrows pop
  the current screen stack; the app closes only from the dashboard.
- **Safe areas and keyboard** — the WebView sits inside the status and
  navigation bars, and its viewport shrinks with the keyboard so form fields and
  the symptom-checker input stay visible.
- **Custom launcher icon** — an adaptive heart-and-pulse mark with raster
  fallbacks for older Android launchers.
- **Hardened WebView** — origin-scoped JSON bridge, no JavaScript interface in
  modern WebViews, CSP with no inline scripts, navigation/asset allowlists, and
  health data excluded from Android backups.

## Tech stack

| Layer | Technology |
|---|---|
| Language | Kotlin |
| UI shell | `ComponentActivity` + `WebView` |
| App UI | Static HTML/CSS/ES modules in `app/src/main/assets` |
| Local cache | `localStorage` + Firestore persistent cache |
| Cloud | Firebase Auth (Google credential exchange) + Cloud Firestore |
| Native bridge | `WebViewCompat.addWebMessageListener` JSON protocol |
| Background work | WorkManager one-time reminders |
| Min / target SDK | 24 / 36 |
| Build | Gradle 9, JDK 21, R8 |

## Architecture

```text
app/src/main/assets/
  medtech.html          UI shell and screens
  css/app.css           styling
  js/app.js             app controller and screen wiring
  js/bridge.js          request/response/event client (10 s timeout)
  js/theme-init.js      pre-paint light/dark preference boot
  js/theme.js           theme preference, controls, native system bars
  js/state.js           members and current patient
  js/patients.js        patient schema, merge, age helpers
  js/reminders.js       reminder schema and recurrence math
  js/sync.js            Firestore watchers and sync status
  js/camps.js           camp lifecycle and history
  js/queue.js           queue tokens and transitions
  js/admin.js           paginated admin queries and camp deletion
  js/audit.js           PHI masking and best-effort audit writes
  js/firebase.js        Firebase app/auth/Firestore facade
  js/ui.js              single delegated action listener
  admin-console.js      admin screens (ES module)

app/src/main/java/com/example/medtech/
  MainActivity.kt       WebView host, permissions, Google sign-in, deep links
  web/WebBridge.kt      origin-scoped JSON bridge + guarded legacy fallback
  web/AppBridgeActions.kt  allowlisted bridge actions
  web/UrlAllowlist.kt   asset/origin allowlist
  notifications/        ReminderScheduler, ReminderWorker, NotificationHelper
```

### Bridge protocol

Requests are JSON strings: `{ "id", "action", "payload" }`.
Responses are `{ "id", "ok", "data", "error" }`; server-initiated events are
`{ "event", "payload" }`.

Only these actions are registered:

- `notification.show`
- `notification.schedule`
- `notification.cancel`
- `auth.google.signIn`
- `auth.google.signOut`
- `dial`
- `permission.notification.request`
- `permission.camera.request`
- `theme.apply`

`notification.schedule` accepts
`{ id, patientId, title, body, triggerAtMillis, recurrence }`, where recurrence
is `none | daily | weekly | monthly`. `notification.cancel` accepts `{ id }`.
Notification taps emit `notification.open` with `{ patientId, reminderId }`.

The bridge rejects non-main-frame messages and messages whose source origin is
not the bundled app origin. On WebViews without
`WEB_MESSAGE_LISTENER`, a guarded `@JavascriptInterface` fallback is used and
still checks the app origin.

## Setup

### Prerequisites

- Android Studio (latest stable)
- Android SDK 36, build tools matching the project
- JDK 21
- Node.js 24 for JavaScript and Firestore-rules tests
- A device/emulator on Android 7.0 (API 24) or newer

### Run

```bash
git clone https://github.com/Manu27-maker/MedTech.git
cd MedTech
./gradlew :app:assembleDebug
```

On Windows use `gradlew.bat`.

The checked-in `google-services.json` is required by the Google Services
Gradle plugin. If you fork the project, use the package-rename steps below with
your own Firebase Android app.

### Local admin web console

The Android app keeps its claim-gated Admin Console. For a larger desktop view,
run the local-only web console:

```bash
npm run admin:start
```

Open <http://localhost:4173>. It binds to loopback only and uses the same
Firebase project and `admin: true` claim. See
[admin-web/README.md](admin-web/README.md) for sign-in, deletion, and privacy
details.

## Build and test

```bash
npm ci
npm run test:js          # Node test runner: bridge, patients, sync, camps, queue, admin
npm run test:rules       # Firestore emulator + @firebase/rules-unit-testing
./gradlew lint testDebugUnitTest
./gradlew :app:assembleRelease
```

The JS and rules suites are also configured in CI, together with Android lint,
unit tests, a debug build, and a minified release build.

## Release signing

Release builds enable R8, resource shrinking, and keep rules for
`@JavascriptInterface`, `WebBridge`, and `ReminderWorker`.

To sign a release:

1. Create a keystore.
2. Copy `keystore.properties.example` to `keystore.properties`.
3. Fill in `storeFile`, `storePassword`, `keyAlias`, and `keyPassword`.
4. Build: `./gradlew :app:assembleRelease`.

`keystore.properties` and keystore files are git-ignored. If the properties file
is absent, release builds fall back to the debug key **for local verification
only**; never publish that APK.

## Package rename gate

Do **not** change `applicationId`/namespace until a Firebase Android app exists
for the new package. Changing the package without a matching
`google-services.json` breaks Firebase initialization at runtime.

Exact order:

1. Register a new Android app in the Firebase console with the final package
   name.
2. Download its `google-services.json` and place it at `app/google-services.json`.
3. Update `namespace` and `defaultConfig.applicationId` in
   `app/build.gradle.kts`.
4. Move `MainActivity.kt` and the other sources from
   `com/example/medtech/...` to the new package directory and update the
   package declarations/imports.
5. Update `android:name` references (the activity is currently `.MainActivity`,
   which follows the namespace automatically).
6. Run `npm run test:js`, `npm run test:rules`,
   `./gradlew lint testDebugUnitTest`, and `./gradlew :app:assembleRelease`.
7. Install the release APK and verify Google sign-in and a Firestore read/write
   before distributing.

Keep the old Firebase Android app until users have migrated; Firebase Auth
accounts are shared by project, not by package.

## Security and privacy notes

See [docs/security-model.md](docs/security-model.md) for the full trust model.

- Health data is excluded from Android Auto Backup and data-extraction rules.
- Cleartext HTTP is disabled in the release manifest.
- Firestore rules scope personal records to their owner and camp records to the
  camp creator. Admin access is explicit and read-only for patient data;
  `auditLogs` is append-only.
- Admin PHI is masked by default in the UI and revealed only on demand.
- Audit logging is best-effort: an offline or denied write does not block the
  admin action, and the UI labels it accordingly.
- The symptom checker is general information, not medical advice or diagnosis.

## Medical disclaimer

MedTech's symptom checker provides general health information using simple local
rules. It is **not a substitute for professional medical advice, diagnosis, or
treatment**. In an emergency, use the Emergency Call feature or contact local
emergency services.

## Roadmap

- [ ] Encrypted local database for offline PHI
- [ ] Data export/import (JSON backup)
- [ ] Doctor scheduling and appointment booking
- [ ] Medicine inventory tracking
- [ ] Multi-language support
