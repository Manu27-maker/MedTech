# MedTech — App Summary

**Reviewed:** October 6, 2026  
**App identity:** MedTech / “MedTech AI”  
**Android application ID:** `com.example.medtech`

## What the app is

MedTech is an Android health-record and community health-camp prototype. It combines a Kotlin Android shell with a bundled HTML/JavaScript interface displayed in a WebView. Firebase Authentication and Cloud Firestore provide account and cloud-data services; Android native code supplies Google sign-in handoff, camera permission handling, notifications, and the phone dialer.

## User-facing features

### Accounts and roles

- Sign up and sign in with email and password.
- Sign in with Google through the Android account picker; the returned Google ID token is exchanged for a Firebase Authentication session used by the WebView.
- Sign out of Firebase and the native Google session.
- New accounts are ordinary volunteers by default. A user cannot choose or grant themselves elevated access in the app.
- A trusted Firebase Auth `doctor: true` custom claim enables doctor-only queue controls in the interface. A trusted `admin: true` claim reveals the Admin Console.

### Family and patient profiles

- Add a profile with a name, age, and relationship.
- View and delete profiles from the “My Family” dashboard.
- Give each profile a generated patient ID and QR code; scan a patient QR code with the Android camera to open the corresponding profile.
- Store profile data in WebView local storage and sync it to Firestore when Firebase is available. Personal records are scoped to the signed-in account; while a user has an active camp, patient records are stored under that creator’s camp instead.
- Keep vaccination entries and check-up reminders with the associated patient profile.

### Health records and reminders

- Show suggested check-up reminders based on broad age groups, plus custom reminders with a title and frequency.
- Show simple suggested vaccination items based on age group, plus custom vaccination records with a status or due-date note.
- Optionally schedule a one-time Android notification a chosen number of minutes from the current time. Notifications use Android WorkManager and require notification permission on supported Android versions.
- Configure the emergency phone number; the default is **108**. The emergency button opens the phone dialer with that number, so the user confirms the call.

### Health-camp workflow

- Create a camp with a name and optional location; the app records a date and creator UID.
- Keep a camp active while registering and managing its patients; ending the session clears the active camp selection but does not delete the saved records.
- Use a consultation queue for camp patients, with token ordering and `waiting`, `in-consultation`, and `completed` states. The doctor-claim UI can show controls to call the next patient and mark a consultation done.
- View camp analytics calculated from patient and queue records: patient total, age distribution, vaccination/check-up counts, and queue-status totals.
- Ordinary accounts follow a **creator-only** camp policy. Camp browsing/joining across accounts is intentionally not part of the current app flow.

### Administrator tools

When Firebase verifies an `admin: true` custom claim, the app shows an Admin Console that can:

- Search and review camps, including owner and camp details.
- Inspect a camp’s patient and queue records.
- Load and search users’ personal patient records for administrative review.
- Permanently delete a camp and its known `patients` and `queue` documents after confirmation.

The console’s delete routine handles those known subcollections; it is not a general recursive deletion of unknown or future subcollections. Although the Firestore rules grant a trusted admin claim broad database access, the console currently exposes only the review and deletion operations described above.

### Symptom checker

The screen is named “Symptom Checker” and provides general responses for a set of recognized symptom keywords, including fever, cough, headache, stomach symptoms, dizziness, chest pain, and breathing difficulty. It includes urgent wording for some combinations and reminds users that it is not a diagnosis.

**Important:** this is local keyword/rule-based response logic—not a connected AI model, a clinician, or a medical diagnostic service. The responses should not replace professional medical advice or emergency care.

## Security and backend model

- Firebase Auth identifies the signed-in account; Firebase custom claims, not user-editable profile fields, are used for doctor/admin UI privileges.
- The local Firestore rules restrict personal patient records to their owner and camp/queue records to the camp creator. Ordinary users cannot list all camps, and unmatched paths are denied. A trusted `admin: true` claim bypasses those rules and grants broad Firestore access.
- The WebView is set up to load packaged app assets, send external web links outside the bridge-enabled view, restrict camera permission to the app origin, block cleartext/mixed content, and HTML-escape data displayed in templates.
- Health data is also kept in WebView local storage. Treat the device and its local app data as sensitive.

## Current validation and setup status

- The Firestore Security Rules test suite passed **7/7 tests** against the local Firestore Emulator using the demo project ID `demo-medtech`. Those tests cover unauthenticated access, personal ownership, camp ownership, queue/profile restrictions, admin claims, and default-deny behavior. They do not access or modify production records.
- The earlier read-only live probes showed that Firebase endpoints responded and an unauthenticated Firestore request was denied as expected; they did not verify a real signed-in session or end-to-end production reads/writes.
- The repository’s local `firestore.rules` file is **not automatically deployed**. Production behavior depends on deploying the intended rules to the correct Firebase project and configuring Firebase Authentication, Google sign-in, and any required custom claims correctly.
- The Admin Console does not itself assign claims. An authorized administrator must assign `admin: true` from a trusted server/Admin SDK environment; the account must refresh its token or sign in again. Never put Admin SDK credentials in the Android app or repository.

## Key limitations to keep in mind

- The symptom checker is not an AI service and its built-in health suggestions have not been established here as clinically validated guidance.
- Optional notifications are one-time delays in minutes, not a complete calendar-based or recurring appointment system.
- The app is a prototype workflow, not a substitute for a clinical record system, medical professional, or verified emergency service.
- Passing emulator tests validates the checked local rules scenarios only; it does not prove the deployed Firebase project, real-user sign-in, Google OAuth configuration, or all production data flows are working.
