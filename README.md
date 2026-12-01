# MedTech

Offline-first Android app for community health camps: a Kotlin `WebView` shell
(`app/src/main/java/com/example/medtech/MainActivity.kt`) that hosts a bundled
HTML/JS UI (`app/src/main/assets/medtech.html`) backed by Firebase Auth and
Firestore.

## Requirements

- Node.js 24 (npm 11)
- JDK 21
- Android SDK with platform 36 (compile/target), min SDK 24

## Repository layout

| Path | Purpose |
| --- | --- |
| `app/src/main/assets/` | Bundled web UI (`medtech.html`, `admin-console.js`, `js/`) |
| `app/src/main/assets/js/` | Shared ES modules used by tests and the web UI (`util.js`) |
| `app/src/test/java/` | JVM unit tests (JUnit 4 + Robolectric) |
| `app/src/androidTest/java/` | Instrumented tests |
| `tests/js/` | Node test-runner tests for the web UI modules |
| `tests/firestore.rules.test.cjs` | Firestore security-rules tests (emulator) |
| `.github/workflows/ci.yml` | CI: JS tests, rules tests, Android lint/build |

## Commands

Install JS tooling once:

```powershell
npm ci
```

Run the JavaScript unit tests (`tests/js/**/*.test.mjs`):

```powershell
npm run test:js
```

Run the Firestore security-rules tests (starts the Firestore emulator):

```powershell
npm run test:rules
```

Build and test the Android app:

```powershell
.\gradlew.bat :app:assembleDebug
.\gradlew.bat :app:testDebugUnitTest
.\gradlew.bat :app:lint
```

`./gradlew` (no `.bat`) is used on macOS/Linux and in CI.

## Shared web utilities

`app/src/main/assets/js/util.js` is an ES module exporting:

- `escapeHtml(value)` — escapes `& < > " '`, trims strings, returns `''` for
  `null`/`undefined`.
- `newId(prefix = 'id')` — collision-resistant id such as `pt-1f0c...`.
- `clampInt(value, min, max)` — parses an integer and clamps it; non-numeric
  input yields `min`.

Because it is a module, load it from a `<script type="module">` block (or bundle
it) rather than as a classic script.

## CI

`.github/workflows/ci.yml` runs three jobs on every push and pull request:

1. `npm ci` + `npm run test:js`
2. `npm ci` + `npm run test:rules` (Firestore emulator on JDK 21)
3. `./gradlew lint testDebugUnitTest assembleDebug` on JDK 21 with the Android SDK
