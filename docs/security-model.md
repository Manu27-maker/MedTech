# MedTech security model

This document describes the trust boundaries in the Android/WebView build. It
complements the README and the Firestore rules.

## Trust boundaries

1. **Native shell** — `MainActivity`, the bridge, WorkManager, and Android
   permissions are trusted code. Health data never leaves the device through a
   native API except Firestore writes initiated by the page.
2. **Bundled page** — HTML/CSS/JS is loaded only from
   `https://appassets.androidplatform.net/assets/` through `WebViewAssetLoader`.
   No remote script, frame, or stylesheet is allowed.
3. **Firebase** — Auth and Firestore are the only network origins in the CSP;
   authorization is enforced by `firestore.rules`, not by the UI.

## WebView controls

- JavaScript is enabled because the app is a hybrid, but `addJavascriptInterface`
  is used only when `WebViewFeature.WEB_MESSAGE_LISTENER` is unavailable.
- Modern bridge registration is origin-scoped via
  `WebViewCompat.addWebMessageListener`; the handler additionally rejects
  non-main-frame and foreign-origin messages.
- The legacy fallback re-checks that the current page URL is on the asset origin.
- `shouldOverrideUrlLoading` blocks navigation away from the asset origin.
- External subresources are blocked by `shouldInterceptRequest` and the
  `UrlAllowlist`.
- CSP: `default-src 'self'; script-src 'self'; frame-src 'none'`; inline
  scripts are not used.
- The asset loader exposes only `assets/` (not app-private files).

## Bridge allowlist

The only native actions exposed are notification show/schedule/cancel, Google
sign-in/out, emergency dialer launch, notification permission, and camera
permission. `dial` uses `ACTION_DIAL` and never `ACTION_CALL`.
Requests are JSON with a maximum request size enforced by the bridge.

## Data protection

- `android:allowBackup="false"`; full-backup and data-extraction rules exclude
  every domain, so health data is not copied by Android backup.
- Cleartext HTTP is disabled for release builds.
- Local data is stored in `localStorage` and the Firestore persistent cache.
  Device encryption and app sandboxing are the current at-rest controls; an
  encrypted database is on the roadmap.
- Patient records are private to the owning UID; camp records are private to the
  camp creator. Admin reads are explicit and read-only.
- Deletion requires a fresh ID token in the admin flow and is recorded in the
  best-effort `auditLogs` collection. Audit logs are append-only to clients.

## Admin model

- Admin status comes from the Firebase Auth custom claim `admin`, never from a
  client-writable profile field.
- Admin camp reads, camp patient/queue reads, personal-patient reads, and
  collection-group patient reads are allowed. Writes to patient fields by an
  admin are denied; personal records remain owner-writable.
- PHI is masked in the UI and revealed on demand. Masking is a UI control, not an
  authorization control.
- `auditLogs` writes are best-effort: an offline/denied write is logged to the
  console and does not block the destructive action.

## Known limitations

- Audit logging is not transactional with deletion.
- No certificate pinning; Firebase SDK defaults apply.
- The WebView provider is maintained by the device/Play Store, not bundled.
- Legacy WebViews without `WEB_MESSAGE_LISTENER` use the guarded interface
  fallback and have a narrower security margin.
