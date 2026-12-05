# MedTech — App Summary

**Reviewed:** December 3, 2026
**App identity:** MedTech / “MedTech AI”
**Android application ID:** `com.example.medtech`

## What the app is

MedTech is an Android health-record and community health-camp app. It combines a
Kotlin Android shell with a bundled HTML/JavaScript interface displayed in a
WebView. Firebase Authentication and Cloud Firestore provide account and
cloud-data services; native code supplies Google sign-in handoff, camera and
notification permissions, reminders, and the phone dialer.

The app is offline-first: Firestore’s persistent cache keeps patient and camp
data available without a connection, and a sync badge/offline banner makes the
current state visible.

## User-facing features

### Accounts and roles

- Sign up and sign in with email and password.
- Sign in with Google through the Android account picker; the returned Google ID
  token is exchanged for a Firebase Authentication session used by the WebView.
- Sign out of Firebase and the native Google session.
- New accounts are ordinary volunteers by default. A user cannot grant
  themselves elevated access in the app.
- A trusted Firebase Auth `doctor: true` custom claim enables doctor-only queue
  controls in the interface. A trusted `admin: true` claim reveals the Admin
  Console.
- A local-only web Admin Console (`npm run admin:start`,
  `http://localhost:4173`) uses the same account and `admin: true` claim for camp
  review, patient/queue inspection, cascade camp deletion, and audit review on a
  desktop browser.

### Family and patient profiles

- Add a profile with name, relationship, and either a date of birth or a legacy
  age. Sex and pregnancy status are optional; pregnancy status is shown only for
  female profiles.
- Edit or delete profiles from the “My Family” dashboard. Edits persist even
  when an older local profile has no creation timestamp; cloud writes omit
  undefined fields instead of failing.
- Display months, rather than years, for infants under two.
- Give each profile a generated patient ID and QR code; scan a patient QR code
  with the Android camera to open the corresponding profile.
- Store profile data in WebView local storage and sync it to Firestore when
  Firebase is available. Personal records are scoped to the signed-in account;
  while a user has an active camp, patient records are stored under that
  creator’s camp instead.
- Keep vaccination entries and check-up reminders with the associated patient
  profile.

### Health records and reminders

- Show suggested check-up reminders based on broad age groups, plus custom
  reminders with a title, date, and recurrence.
- Show simple suggested vaccination items based on age group, plus custom
  vaccination records with a status or due-date note.
- Schedule one-time or recurring (daily, weekly, monthly) Android reminders with
  WorkManager. Reminders persist across app restarts, can be cancelled, and
  reconcile with stored patient data at startup. Tapping a notification opens
  the associated patient profile.
- Notifications require notification permission on supported Android versions.
- Configure the emergency phone number; the default is **108**. The emergency
  button opens the phone dialer with that number, so the user confirms the call.

### Health-camp workflow

- Create a camp with a name and optional location; the app records a date and
  creator UID.
- Keep a camp active while registering and managing its patients; ending the
  session marks the camp complete, clears the active selection, and keeps it in
  a read-only history.
- Browse past camps, reopen an ended camp to continue adding patients, or open
  an active camp from another session. History pages are sorted locally so it
  works without a separately deployed composite index.
- Use a consultation queue for camp patients, with unique token ordering and
  `waiting`, `in-consultation`, `completed`, and `no-show` states. The
  doctor-claim UI can call the next patient, mark a consultation done, or record
  a no-show.
- View camp analytics calculated from patient and queue records: patient total,
  age distribution, vaccination/check-up counts, and queue-status totals.
- Ordinary accounts follow a **creator-only** camp policy. Camp browsing/joining
  across accounts is intentionally not part of the current app flow.

### Administrator tools

When Firebase verifies an `admin: true` custom claim, the app shows an Admin
Console that can:

- Browse camps and personal patient records in pages of 20 with “load more”.
- Search and review camps, including owner and camp details.
- Inspect a camp’s patient and queue records.
- Load and search users’ personal patient records for administrative review.
- Mask names, notes, phone numbers, and addresses by default, revealing them
  only on demand.
- Permanently delete a camp and its known `patients` and `queue` documents after
  a typed-name confirmation and a fresh ID token.
- Record best-effort `auditLogs` entries for review, deletion, and list actions.
  Audit logging is not transactional; an offline or denied audit write does not
  block the administrator action and is reported as best-effort.

The console’s delete routine handles those known subcollections; it is not a
general recursive deletion of unknown or future subcollections.

### Offline and sync behavior

- Firestore uses persistent local cache with multi-tab coordination.
- A sync indicator shows `synced`, `syncing`, or `offline` based on snapshots,
  pending writes, and cache metadata.
- Local changes are merged into cloud updates by stable patient/item IDs, so a
  cloud refresh does not duplicate or resurrect deleted records.

### Appearance and accessibility

- A dashboard button and a Settings appearance control switch between **Light**,
  **Dark**, and **System**. The choice persists across launches; System follows
  the phone setting and updates live.
- Android status and navigation bars switch their background and icon contrast
  with the active palette.
- Controls use a minimum 44×44 touch target, visible focus rings, semantic
  button labels, and reduced-motion fallbacks.
- A custom adaptive launcher icon uses the same heart-and-pulse mark as the app,
  with rounded and legacy-density fallbacks.
- System back and header back controls pop an in-app screen stack; the activity
  finishes only when the dashboard is the current screen.
- The WebView is laid out inside the status and navigation bars, and the native
  shell applies keyboard insets so inputs stay visible when the IME opens.

### Symptom checker

The screen is named “Symptom Checker” and provides general responses for a set of
recognized symptom keywords, including fever, cough, headache, stomach symptoms,
dizziness, chest pain, and breathing difficulty. It includes urgent wording for
some combinations and reminds users that it is not a diagnosis.

**Important:** this is local keyword/rule-based response logic—not a connected AI
model, a clinician, or a medical diagnostic service. The responses should not
replace professional medical advice or emergency care.

## Security and backend model

- Firebase Auth identifies the signed-in account; Firebase custom claims, not
  user-editable profile fields, are used for doctor/admin privileges.
- Firestore rules restrict personal patient records to their owner and
  camp/queue records to the camp creator. Ordinary users cannot list all camps.
  Admins have explicit, read-only access to patient data; unmatched paths are
  denied. `auditLogs` is append-only to clients.
- The WebView loads only packaged assets from
  `https://appassets.androidplatform.net`; remote scripts, frames, and
  stylesheets are blocked. Navigation and subresources are allowlisted.
- In modern WebViews, native communication uses an origin-scoped JSON
  `WebMessageListener` with an allowlisted action set. The old unguarded
  `addJavascriptInterface` bridge is gone; a guarded origin-checking fallback is
  used only when `WEB_MESSAGE_LISTENER` is unavailable.
- The emergency action uses `ACTION_DIAL`, never `ACTION_CALL`. The app cannot
  place a call without user confirmation.
- `android:allowBackup="false"` and full-backup/data-extraction rules exclude
  every domain, so Android backup does not copy health data. Cleartext HTTP is
  disabled in release builds.
- Health data is also kept in WebView local storage and the Firestore cache.
  Treat the device and its local app data as sensitive; an encrypted local
  database is not yet implemented.
- See `docs/security-model.md` for the full trust model and known limitations.

## Build and release status

- Release builds enable R8 minification, resource shrinking, and keep rules for
  the JavaScript interface, WebView bridge, and `ReminderWorker`.
- Signing is read from `keystore.properties` when present. If absent, local
  release builds fall back to the debug key for verification only and must not
  be distributed.
- CI runs JS tests, Firestore rules tests, Android lint, unit tests, a debug
  build, and a minified release build that is uploaded as an artifact.
- The package name remains `com.example.medtech` until a matching Firebase
  Android app is registered and its `google-services.json` is checked in. The
  README documents the exact rename order.

## Current validation status

- JavaScript unit suite: **77/77 passing** (`npm run test:js`), including the
  local web Admin Console helpers and cascade-deletion order.
- Firestore Security Rules suite: **11/11 passing** against the local emulator
  with demo project ID `demo-medtech` (`npm run test:rules`).
- Android: `lint testDebugUnitTest :app:assembleRelease` **BUILD SUCCESSFUL** on
  JDK 21, with a minified release APK produced.
- Rules tests cover unauthenticated access, personal ownership, camp ownership,
  queue/profile restrictions, admin read scope, admin write denial, append-only
  audit logs, demographics validation, and default-deny behavior. They do not
  access or modify production records.
- The local `firestore.rules` file is **not automatically deployed**. Production
  behavior depends on deploying the intended rules to the correct Firebase
  project and configuring Authentication, Google sign-in, and custom claims.
- The Admin Console does not assign claims. An authorized administrator must
  assign `admin: true` (and/or `doctor: true`) from a trusted server/Admin SDK
  environment; the account must refresh its token or sign in again. Never put
  Admin SDK credentials in the Android app or repository.

## Key limitations to keep in mind

- The symptom checker is not an AI service and its built-in health suggestions
  have not been established here as clinically validated guidance.
- Reminders support one-time and daily/weekly/monthly recurrence, but are not a
  full calendar or appointment-booking system.
- The app is a prototype workflow, not a substitute for a clinical record
  system, medical professional, or verified emergency service.
- Passing emulator tests validates the checked local rules scenarios only; it
  does not prove the deployed Firebase project, real-user sign-in, Google OAuth
  configuration, or all production data flows are working.
- Release APKs built without `keystore.properties` are debug-signed and suitable
  only for local verification.
