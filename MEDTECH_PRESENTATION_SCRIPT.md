# MedTech — Presentation Script

**Estimated delivery:** 3–4 minutes  
**Format:** Spoken narration; not a slide deck

## Opening

Hello, everyone. Today I’m introducing MedTech, an Android health-record and community health-camp prototype. Its goal is to bring a few practical workflows together: keeping basic family health profiles, organizing camp patients, managing a consultation queue, and setting simple health reminders.

## What users can do

A user can create an account with email and password or sign in with Google. New accounts have ordinary volunteer access. Doctor and administrator privileges are controlled through trusted Firebase account claims rather than a role that users can select for themselves.

From the My Family area, users can add profiles with a person’s name, age, and relationship. Each profile receives a patient ID and QR code. A staff member can scan that QR code with the phone camera to open the associated profile. Profile information is cached on the device and can sync to Firestore when Firebase is available.

The app also includes check-up and vaccination sections. Users can see simple age-based suggestions, add their own reminders or vaccination records, and optionally schedule a one-time Android notification. The emergency screen uses a configurable phone number, defaulting to 108 in the current build. Pressing its button opens the phone dialer so the user can confirm the call.

For health camps, a user can create a camp, register patients, and place them in a consultation queue. Queue entries move through waiting, in-consultation, and completed states. A doctor-claim account sees controls for calling the next patient and marking a consultation complete. Camp analytics summarize patient totals, age groups, recorded check-ups and vaccinations, and queue status.

An account with a trusted admin claim can use the Admin Console to search camps, inspect camp patient and queue records, review personal patient records, and delete a camp together with its known patient and queue entries. This is intentionally sensitive access; the console’s deletion behavior does not recursively remove unknown or future subcollections.

## How it is built

MedTech uses a hybrid architecture. The Android application is a Kotlin shell, while the main interface is a bundled HTML and JavaScript app shown in a WebView. A JavaScript bridge connects selected web actions to Android capabilities. For example, native Android handles the Google account picker, camera permission, notifications, and opening the phone dialer.

Firebase Authentication manages user sessions, and Cloud Firestore stores cloud records. The Firestore rules in the project apply owner-based access to personal records and creator-based access to camp data. A trusted admin claim provides a broad exception. Android WorkManager schedules delayed notifications so they can survive the app closing.

## Security and current status

The WebView is configured to keep its JavaScript bridge within the packaged app origin, send external web links outside that view, restrict camera access, and block cleartext traffic. The app also escapes data when displaying it in HTML. Because health information is sensitive, device-local app data should still be treated as private.

The local Firestore rules have passed seven emulator tests covering normal users, camp creators, admins, and denied access. Those tests run locally and do not touch production data. They do not, by themselves, prove that rules are deployed or that real-user sign-in and production reads and writes are all configured correctly.

## Closing

One final clarification: although the interface calls it a Symptom Checker, it currently uses local keyword-based responses. It is not connected to an AI model, a clinician, or a diagnostic service. MedTech is a prototype for organizing basic health workflows, not a replacement for professional care.

Thank you.