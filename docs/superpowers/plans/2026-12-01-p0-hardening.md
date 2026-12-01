# P0 Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make MedTech reliable offline, protect patient identity and records, secure the WebView bridge, add camp history, fix queue/reminder correctness, harden admin access, and exclude health data from backups.

**Architecture:** Keep the WebView UI, but move all code and vendors into bundled assets behind a strict CSP. Replace `addJavascriptInterface` with a JSON `WebMessageListener` bridge. Use Firestore persistent local cache and `onSnapshot` for signed-in offline use, a single-operator offline token counter, WorkManager unique work for reminders, and scoped Firestore rules. Medical policy stays out of P0; the AI plan builds on this bridge.

**Tech Stack:** Kotlin, AndroidX WebKit, WorkManager, Firebase Auth/Firestore JS SDK (bundled), esbuild, Node test runner, JUnit/Robolectric, Firebase Emulator.

**Spec:** `docs/superpowers/specs/2026-11-30-p0-hardening-local-symptom-ai-design.md`

## Global Constraints

- `minSdk = 24`; `compileSdk = 36`; `targetSdk = 36`.
- No remote scripts, fonts, or images. All UI assets come from `app/src/main/assets/`.
- CSP must be `script-src 'self'`; no inline event handlers, no `unsafe-eval`.
- All patient text stays on device. Never log patient names, IDs, notes, or raw Firestore documents.
- `android:allowBackup="false"` and backup/data-extraction rules exclude everything.
- P0 camps are single-operator; the camp creator operates the queue.
- Firestore rules must pass `npm run test:rules`.
- JS tests run with `npm run test:js`; Kotlin unit tests with `./gradlew testDebugUnitTest`.
- Do not rename `applicationId` until a Firebase Android app is registered for the new package; the release task includes that gate.
- Commit after each task with the message shown.

## Review Focus

- Offline add/edit/delete followed by reconnect must not lose or duplicate records.
- A cloud refresh or remote delete while the member hub is open must never switch the current patient or edit the wrong record.
- Queue and reminder actions taken offline must remain unique and must not disappear on reconnect.
- A foreign origin, iframe, or injected script must not be able to call the native bridge.
- Back, rotation, pause, and screen exit with the QR camera open must stop the camera and preserve the current screen.
- Android Auto Backup and device-to-device transfer must not include WebView storage, Firebase auth persistence, or patient data.
- Legacy `customReminders`/`customVaccinations` arrays and malformed Firestore documents must migrate without crashing or losing items.

---

### Task 1: Build/test foundation and shared utilities

**Files:**
- Modify: `gradle/libs.versions.toml`, `app/build.gradle.kts`, `package.json`
- Create: `app/src/main/assets/js/util.js`, `tests/js/util.test.mjs`, `.github/workflows/ci.yml`, `README.md`
- Test: `tests/js/util.test.mjs`

**Interfaces:**
- Consumes: nothing.
- Produces: `escapeHtml(value: unknown): string`, `newId(prefix?: string): string`, `clampInt(value: unknown, min: number, max: number): number`.

- [ ] **Step 1: Write the failing test**

```js
// tests/js/util.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, newId, clampInt } from '../../app/src/main/assets/js/util.js';

test('escapeHtml escapes markup', () => {
  assert.equal(escapeHtml('<script>"x"</script>'), '&lt;script&gt;&quot;x&quot;&lt;/script&gt;');
});
test('newId is unique and prefixed', () => {
  const a = newId('pt');
  const b = newId('pt');
  assert.match(a, /^pt-[a-z0-9-]+$/);
  assert.notEqual(a, b);
});
test('clampInt parses and clamps', () => {
  assert.equal(clampInt('5', 0, 10), 5);
  assert.equal(clampInt('99', 0, 10), 10);
  assert.equal(clampInt('x', 0, 10), 0);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:js -- tests/js/util.test.mjs`
Expected: FAIL with module-not-found or missing `test:js` script.

- [ ] **Step 3: Implement the utilities and scripts**

Add to `package.json`: `"test:js": "node --test tests/js"`, `"build:vendor": "node tools/build-vendor.mjs"`. Add devDependencies `esbuild`, `qrcode`, `html5-qrcode`, `@fontsource/inter`, `@fontsource/outfit` in Task 3, not here.

`util.js` must trim strings before escaping and return `''` for `null`/`undefined`. `newId` uses `crypto.randomUUID()` when available, otherwise `Date.now().toString(36) + Math.random().toString(36).slice(2)`.

Update `app/build.gradle.kts`: `compileSdk = 36`, `targetSdk = 36`, `buildFeatures { buildConfig = true }`, and add `testImplementation("junit:junit:4.13.2")`, `testImplementation("androidx.test:core:1.6.1")`, `testImplementation("org.robolectric:robolectric:4.14.1")`, `testImplementation("androidx.work:work-testing:2.9.0")`, `androidTestImplementation("androidx.test.ext:junit:1.2.1")`, `androidTestImplementation("androidx.test.espresso:espresso-core:3.6.1")`.

Add a CI workflow that runs `npm ci`, `npm run test:js`, `./gradlew lint testDebugUnitTest assembleDebug`, and `npm run test:rules`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run test:js`
Expected: PASS for `util.test.mjs`.

Run: `./gradlew :app:assembleDebug`
Expected: BUILD SUCCESSFUL.

- [ ] **Step 5: Commit**

```bash
git add gradle/libs.versions.toml app/build.gradle.kts package.json package-lock.json app/src/main/assets/js/util.js tests/js/util.test.mjs .github/workflows/ci.yml README.md
git commit -m "chore: add p0 test and build foundation"
```

---

### Task 2a: Move inline CSS and script into bundled assets

**Files:**
- Modify: `app/src/main/assets/medtech.html`
- Create: `app/src/main/assets/css/app.css`, `app/src/main/assets/js/app.js`
- Test: `tests/js/asset-integrity.test.mjs`

**Interfaces:**
- Consumes: `util.js` (not imported yet).
- Produces: `medtech.html` loads `css/app.css` and `js/app.js`; `app.js` remains a classic script and exposes the existing global functions during this task.

- [ ] **Step 1: Write the failing test**

```js
// tests/js/asset-integrity.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../app/src/main/assets/medtech.html', import.meta.url), 'utf8');

test('html has no inline style block', () => {
  assert.equal(/<style[\s>]/i.test(html), false);
});
test('html has no inline script body', () => {
  assert.equal(/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/i.test(html), false);
});
test('html links bundled css and js', () => {
  assert.match(html, /href="css\/app\.css"/);
  assert.match(html, /src="js\/app\.js"/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:js -- tests/js/asset-integrity.test.mjs`
Expected: FAIL because the HTML still has inline `<style>` and `<script>`.

- [ ] **Step 3: Extract the CSS and script**

Move the entire `<style>` body to `css/app.css`. Move the final inline `<script>` body to `js/app.js`. Add `<link rel="stylesheet" href="css/app.css">` in `<head>` and `<script src="js/app.js"></script>` before `</body>`. Keep the Firebase module script and vendor `<script>` tags in place for now.

Do not change behavior. Keep function names global for this task.

- [ ] **Step 4: Run test and smoke test**

Run: `npm run test:js -- tests/js/asset-integrity.test.mjs`
Expected: PASS.

Open the app in an emulator and verify splash → auth → dashboard still works.

- [ ] **Step 5: Commit**

```bash
git add app/src/main/assets/medtech.html app/src/main/assets/css/app.css app/src/main/assets/js/app.js tests/js/asset-integrity.test.mjs
git commit -m "refactor: move inline ui assets to bundled files"
```

---

### Task 2b: Replace inline handlers and tighten CSP

**Files:**
- Modify: `app/src/main/assets/medtech.html`, `app/src/main/assets/js/app.js`
- Create: `app/src/main/assets/js/ui.js`
- Test: `tests/js/ui-actions.test.mjs`, `tests/js/asset-integrity.test.mjs`

**Interfaces:**
- Consumes: `util.js`.
- Produces: `ui.js` exports `dispatchAction(action: string, dataset: DOMStringMap, event: Event): void` and registers one delegated click/submit/input listener. `app.js` becomes `type="module"` and imports `util.js`.

- [ ] **Step 1: Write the failing tests**

```js
// tests/js/ui-actions.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseActionDataset } from '../../app/src/main/assets/js/ui.js';

test('parses action and data attributes', () => {
  assert.deepEqual(
    parseActionDataset({ action: 'open-member', patientId: 'pt-1' }),
    { action: 'open-member', patientId: 'pt-1' }
  );
});
```

Add to `asset-integrity.test.mjs`:

```js
test('html has no inline event handlers', () => {
  assert.equal(/\son[a-z]+\s*=/i.test(html), false);
});
test('csp blocks inline and remote scripts', () => {
  assert.match(html, /script-src 'self'/);
  assert.equal(/unsafe-inline/.test(html), false);
  assert.equal(/unsafe-eval/.test(html), false);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run test:js -- tests/js/ui-actions.test.mjs tests/js/asset-integrity.test.mjs`
Expected: FAIL with missing export and inline-handler/CSP assertions.

- [ ] **Step 3: Replace handlers with data-action delegation**

In `medtech.html`, replace every `onclick="fn(...)"` with `data-action="fn"` plus data attributes for arguments. Replace `oninput` with `data-input-action`, `onkeypress` with `data-key-action`, and `onsubmit` with `data-submit-action`. Add the CSP meta tag in `<head>`:

```html
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebasestorage.app; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none';">
```

`ui.js` dispatches by action name to a registry in `app.js`. Convert `app.js` to `<script type="module" src="js/app.js"></script>` and import `escapeHtml`, `newId`, `clampInt` from `./util.js`. Remove the duplicate `escapeHtml` from `app.js`. Expose only the action registry on `window` if needed during migration; do not reintroduce inline handlers.

- [ ] **Step 4: Run tests and smoke test**

Run: `npm run test:js`
Expected: PASS.

Manually exercise auth, dashboard, add member, camp, queue, reminders, QR, and admin screens.

- [ ] **Step 5: Commit**

```bash
git add app/src/main/assets/medtech.html app/src/main/assets/js/app.js app/src/main/assets/js/ui.js tests/js/ui-actions.test.mjs tests/js/asset-integrity.test.mjs
git commit -m "refactor: use delegated ui actions and strict csp"
```

---

### Task 3: Bundle Firebase, QR libraries, and fonts

**Files:**
- Create: `tools/build-vendor.mjs`, `app/src/main/assets/vendor/firebase-bundle.js`, `app/src/main/assets/vendor/qr-bundle.js`, `app/src/main/assets/fonts/*`, `app/src/main/assets/vendor/VENDOR.md`
- Modify: `app/src/main/assets/medtech.html`, `app/src/main/assets/css/app.css`, `app/src/main/assets/js/app.js`, `package.json`
- Test: `tests/js/no-remote-assets.test.mjs`

**Interfaces:**
- Consumes: `app.js`.
- Produces: `firebase-bundle.js` exports the same Firebase functions currently used; `qr-bundle.js` exports `QRCode` and `Html5Qrcode`; `renderPatientQr` uses `QRCode.toCanvas(canvas, text, options)`.

- [ ] **Step 1: Write the failing test**

```js
// tests/js/no-remote-assets.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const assetRoot = new URL('../../app/src/main/assets/', import.meta.url);
const files = ['medtech.html', 'js/app.js', 'js/ui.js', 'css/app.css'];

test('no remote scripts, styles, or fonts', () => {
  for (const file of files) {
    const text = readFileSync(new URL(file, assetRoot), 'utf8');
    assert.equal(/(src|href)=["']https?:\/\//i.test(text), false, file);
    assert.equal(/@import\s+url\(["']?https?:/i.test(text), false, file);
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:js -- tests/js/no-remote-assets.test.mjs`
Expected: FAIL because `medtech.html` still references Google Fonts, cdnjs, and gstatic.

- [ ] **Step 3: Build local bundles**

Add devDependencies `esbuild`, `qrcode`, `html5-qrcode`, `@fontsource/inter`, `@fontsource/outfit`. Implement `tools/build-vendor.mjs` with esbuild:

- Bundle `firebase/app`, `firebase/auth`, `firebase/firestore` into `vendor/firebase-bundle.js`, format `esm`, platform `browser`, target `es2020`.
- Bundle `qrcode` and `html5-qrcode` into `vendor/qr-bundle.js`, exposing `QRCode` and `Html5Qrcode`.
- Copy the required WOFF2 files from `@fontsource/*` into `assets/fonts/` and write `@font-face` rules in `app.css`.

Update `medtech.html` to remove Google Fonts, cdnjs, and gstatic tags. Update the module script to import from `./vendor/firebase-bundle.js`. Update `app.js` to import `QRCode`/`Html5Qrcode` from `./vendor/qr-bundle.js` and change QR rendering from `new QRCode(container, opts)` to `QRCode.toCanvas(canvas, patientId, opts)`.

Write `VENDOR.md` with package names, versions, license, and the `npm run build:vendor` command.

- [ ] **Step 4: Run test and offline smoke test**

Run: `npm run build:vendor && npm run test:js`
Expected: PASS.

Put the device in airplane mode, launch the app after one signed-in run, and verify the UI, QR display, and auth screen load without network.

- [ ] **Step 5: Commit**

```bash
git add tools/build-vendor.mjs app/src/main/assets/vendor app/src/main/assets/fonts app/src/main/assets/medtech.html app/src/main/assets/css/app.css app/src/main/assets/js/app.js package.json package-lock.json tests/js/no-remote-assets.test.mjs
git commit -m "feat: bundle firebase qr and fonts for offline use"
```

---

### Task 4: JSON WebMessageListener bridge

**Files:**
- Create: `app/src/main/java/com/example/medtech/web/WebBridge.kt`, `app/src/main/java/com/example/medtech/web/AppBridgeActions.kt`, `app/src/main/assets/js/bridge.js`
- Modify: `app/src/main/java/com/example/medtech/MainActivity.kt`, `app/src/main/assets/js/app.js`
- Test: `app/src/test/java/com/example/medtech/web/WebBridgeTest.kt`, `tests/js/bridge.test.mjs`

**Interfaces:**
- Consumes: `MainActivity` notification/auth/dial methods.
- Produces:
  - Kotlin: `class WebBridge(webView: WebView, allowedOrigin: String = "https://appassets.androidplatform.net")` with `fun register()`, `fun emit(event: String, payload: JSONObject)`, `fun addAction(name: String, action: suspend (JSONObject) -> JSONObject)`.
  - JS: `call(action: string, payload?: object, timeoutMs?: number): Promise<object>`, `on(event: string, handler: (payload: object) => void): () => void`.
  - Protocol: request `{id, action, payload}`; response `{id, ok, data, error}`; event `{event, payload}`.

- [ ] **Step 1: Write the failing tests**

```kotlin
// app/src/test/java/com/example/medtech/web/WebBridgeTest.kt
class WebBridgeTest {
    @Test fun rejectsForeignOrigin() {
        assertFalse(WebBridge.isAllowedOrigin("https://evil.example", true))
        assertFalse(WebBridge.isAllowedOrigin("https://appassets.androidplatform.net", false))
    }
    @Test fun acceptsAppOriginMainFrame() {
        assertTrue(WebBridge.isAllowedOrigin("https://appassets.androidplatform.net", true))
    }
    @Test fun parsesRequest() {
        val request = WebBridge.parseRequest("""{"id":"1","action":"notification.show","payload":{"title":"x"}}""")
        assertEquals("notification.show", request.action)
    }
}
```

```js
// tests/js/bridge.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBridge } from '../../app/src/main/assets/js/bridge.js';

test('call resolves matching response', async () => {
  const bridge = createBridge({ send: (raw) => {
    const request = JSON.parse(raw);
    queueMicrotask(() => bridge.receive({ id: request.id, ok: true, data: { ok: true } }));
  }});
  assert.deepEqual(await bridge.call('ping'), { ok: true });
});
test('call rejects on timeout', async () => {
  const bridge = createBridge({ send: () => {} });
  await assert.rejects(bridge.call('ping', {}, 5), /timeout/);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `./gradlew testDebugUnitTest --tests '*WebBridgeTest'` and `npm run test:js -- tests/js/bridge.test.mjs`
Expected: FAIL with missing classes/modules.

- [ ] **Step 3: Implement the bridge**

`WebBridge.kt`: register `WebViewCompat.addWebMessageListener` with the app origin; reject `!isMainFrame` and foreign origins; parse JSON; dispatch actions on a background coroutine; reply on the main thread; `emit` posts `WebMessageCompat` to the app origin. If `WebViewFeature.isFeatureSupported(WEB_MESSAGE_LISTENER)` is false, register a guarded `@JavascriptInterface` fallback that checks `webView.url` starts with the app origin.

`AppBridgeActions.kt`: register `notification.show`, `notification.schedule`, `notification.cancel`, `auth.google.signIn`, `auth.google.signOut`, `dial`, `permission.notification.request`, `permission.camera.request`.

`bridge.js`: implement the request/response map, 10-second default timeout, event subscriptions, and a `createBridge(transport)` factory. The real transport uses `window.MedTechBridge.postMessage` when available, else `window.MedTechLegacy.postMessage`.

Migrate `app.js` calls from `AndroidBridge.showNotification`/etc. to `call('notification.show', ...)` and `on('auth.google.idToken', ...)`.

- [ ] **Step 4: Run tests and smoke test**

Run: `./gradlew testDebugUnitTest --tests '*WebBridgeTest'`, `npm run test:js`, and manually exercise a notification, Google sign-in, and emergency dial.

Expected: all PASS; bridge works only from the app origin.

- [ ] **Step 5: Commit**

```bash
git add app/src/main/java/com/example/medtech/web app/src/main/java/com/example/medtech/MainActivity.kt app/src/main/assets/js/bridge.js app/src/main/assets/js/app.js app/src/test/java/com/example/medtech/web/WebBridgeTest.kt tests/js/bridge.test.mjs
git commit -m "feat: replace js interface with origin-scoped bridge"
```

---

### Task 5: WebView security, lifecycle, and edge-to-edge

**Files:**
- Create: `app/src/main/java/com/example/medtech/web/UrlAllowlist.kt`, `app/src/test/java/com/example/medtech/web/UrlAllowlistTest.kt`
- Modify: `app/src/main/java/com/example/medtech/MainActivity.kt`, `app/src/main/res/values/themes.xml`, `app/src/main/AndroidManifest.xml`, `app/src/main/assets/medtech.html`
- Test: `app/src/test/java/com/example/medtech/web/UrlAllowlistTest.kt`, `tests/js/asset-integrity.test.mjs`

**Interfaces:**
- Consumes: `WebBridge`.
- Produces: `UrlAllowlist.isAllowed(url: String): Boolean` and `UrlAllowlist.isAppAsset(url: String): Boolean`.

- [ ] **Step 1: Write the failing tests**

```kotlin
class UrlAllowlistTest {
    @Test fun allowsAppAssets() { assertTrue(UrlAllowlist.isAppAsset("https://appassets.androidplatform.net/assets/medtech.html")) }
    @Test fun allowsFirebaseHosts() { assertTrue(UrlAllowlist.isAllowed("https://firestore.googleapis.com/v1/projects/x")) }
    @Test fun blocksArbitraryHosts() { assertFalse(UrlAllowlist.isAllowed("https://evil.example/x")) }
    @Test fun blocksUserInfo() { assertFalse(UrlAllowlist.isAppAsset("https://user@appassets.androidplatform.net/assets/x")) }
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `./gradlew testDebugUnitTest --tests '*UrlAllowlistTest'`
Expected: FAIL with missing class.

- [ ] **Step 3: Implement**

Allow only `appassets.androidplatform.net` for app content and these hosts for Firebase traffic: `firestore.googleapis.com`, `identitytoolkit.googleapis.com`, `securetoken.googleapis.com`, `www.googleapis.com`, `firebaseinstallations.googleapis.com`. Reject user-info, cleartext, and all other hosts.

In `shouldInterceptRequest`, serve app assets through `WebViewAssetLoader`; for non-allowed hosts return an empty `403` `WebResourceResponse`. In `shouldOverrideUrlLoading`, open `tel:` with `ACTION_DIAL`, open allowed `http(s)` external links in the browser, and block everything else.

Add `onReceivedError` and `onRenderProcessGone` handling that reloads or shows a native error dialog. In `onPause` call `webView.onPause()` and emit `app.pause`; in `onResume` call `webView.onResume()` and emit `app.resume`; in `onDestroy` call `webView.destroy()`. `app.js` stops the QR scanner on `app.pause`.

Set `android:windowSoftInputMode="adjustResize"`, a dark status/navigation bar, and edge-to-edge insets. Update `themes.xml` so the window background matches `#0f172a`.

- [ ] **Step 4: Run tests and smoke test**

Run: `./gradlew testDebugUnitTest`, `npm run test:js`.
Expected: PASS.

Rotate the device, background/foreground the app, and open/leave the QR screen. Camera must stop and state must survive.

- [ ] **Step 5: Commit**

```bash
git add app/src/main/java/com/example/medtech/web/UrlAllowlist.kt app/src/test/java/com/example/medtech/web/UrlAllowlistTest.kt app/src/main/java/com/example/medtech/MainActivity.kt app/src/main/res/values/themes.xml app/src/main/AndroidManifest.xml app/src/main/assets/medtech.html
git commit -m "feat: harden webview networking and lifecycle"
```

---

### Task 6: Disable health-data backups and add manifest guard

**Files:**
- Modify: `app/src/main/AndroidManifest.xml`, `app/src/main/res/xml/backup_rules.xml`, `app/src/main/res/xml/data_extraction_rules.xml`
- Test: `app/src/test/java/com/example/medtech/ManifestPolicyTest.kt`

**Interfaces:**
- Consumes: nothing.
- Produces: a merged manifest with `allowBackup=false` and explicit exclude-all rules.

- [ ] **Step 1: Write the failing test**

```kotlin
class ManifestPolicyTest {
    @Test fun backupIsDisabled() {
        val manifest = javaClass.classLoader!!.getResource("AndroidManifest.xml")!!.readText()
        assertTrue(manifest.contains("android:allowBackup=\"false\""))
    }
}
```

If the test resource is not available, read `app/src/main/AndroidManifest.xml` from the project root in the test and assert the same string.

- [ ] **Step 2: Run test to verify it fails**

Run: `./gradlew testDebugUnitTest --tests '*ManifestPolicyTest'`
Expected: FAIL because `allowBackup` is true.

- [ ] **Step 3: Implement**

Set `android:allowBackup="false"`, remove `android:fullBackupContent` and `android:dataExtractionRules` references or keep them with explicit exclude-all rules. Write both XML files with `<exclude domain="root" path="."/>`, `<exclude domain="file" path="."/>`, `<exclude domain="database" path="."/>`, `<exclude domain="sharedpref" path="."/>`, and `<exclude domain="external" path="."/>` under `cloud-backup` and `device-transfer`.

- [ ] **Step 4: Run test and inspect merged manifest**

Run: `./gradlew testDebugUnitTest --tests '*ManifestPolicyTest'`
Run: `./gradlew :app:processDebugMainManifest`
Expected: PASS; merged manifest shows `allowBackup="false"`.

- [ ] **Step 5: Commit**

```bash
git add app/src/main/AndroidManifest.xml app/src/main/res/xml/backup_rules.xml app/src/main/res/xml/data_extraction_rules.xml app/src/test/java/com/example/medtech/ManifestPolicyTest.kt
git commit -m "fix: exclude health data from android backups"
```

---

### Task 7: Patient identity and stable item IDs

**Files:**
- Create: `app/src/main/assets/js/state.js`, `app/src/main/assets/js/patients.js`
- Modify: `app/src/main/assets/js/app.js`, `app/src/main/assets/medtech.html`, `app/src/main/assets/js/reminders.js` (created here)
- Test: `tests/js/patients.test.mjs`, `tests/js/reminders.test.mjs`

**Interfaces:**
- Consumes: `util.js`.
- Produces:
  - `state.js`: `getState()`, `setCurrentPatientId(id)`, `getCurrentPatientId()`, `setMembers(list)`, `getMembers()`, `getCurrentMember()`.
  - `patients.js`: `mergePatients(local, cloud): Patient[]`, `deleteReminder(patient, reminderId): Patient`, `deleteVaccination(patient, vaccinationId): Patient`, `migrateLegacyItems(patient): Patient`.
  - `reminders.js`: `reminderSchema(reminder): Reminder`, `vaccinationSchema(vax): Vaccination`.

- [ ] **Step 1: Write the failing tests**

```js
// tests/js/patients.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mergePatients, deleteReminder, migrateLegacyItems } from '../../app/src/main/assets/js/patients.js';

test('merge keeps local patient when it is newer', () => {
  const local = [{ patientId: 'p1', name: 'Local', updatedAt: 20 }];
  const cloud = [{ patientId: 'p1', name: 'Cloud', updatedAt: 10 }];
  assert.equal(mergePatients(local, cloud)[0].name, 'Local');
});
test('merge removes patients deleted in cloud', () => {
  const local = [{ patientId: 'p1', name: 'Local', updatedAt: 20 }];
  const cloud = [];
  assert.deepEqual(mergePatients(local, cloud, { authoritativeDelete: true }), []);
});
test('deleteReminder uses id not index', () => {
  const patient = { reminders: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }] };
  assert.deepEqual(deleteReminder(patient, 'a').reminders.map((r) => r.id), ['b']);
});
test('legacy arrays gain stable ids', () => {
  const migrated = migrateLegacyItems({ customReminders: [{ title: 'A' }], customVaccinations: [{ title: 'V' }] });
  assert.ok(migrated.reminders[0].id);
  assert.ok(migrated.vaccinations[0].id);
  assert.equal(migrated.customReminders, undefined);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run test:js -- tests/js/patients.test.mjs`
Expected: FAIL with missing module.

- [ ] **Step 3: Implement**

Replace `members`/`currentMemberIndex` state with `state.js`. `openMember(patientId)` sets the ID and resolves the member by ID. Every dashboard/queue/QR handler passes `data-patient-id`. `getCurrentMember()` returns `null` if not found; callers close the hub and show a toast.

`mergePatients` merges by `patientId`, uses `updatedAt` (number) with local winning ties, and honors `authoritativeDelete` only when the cloud snapshot is not from cache. `migrateLegacyItems` moves `customReminders`/`customVaccinations` into `reminders`/`vaccinations`, assigns `id`/`createdAt`/`updatedAt`, and sets `schemaVersion: 2`.

Update reminders/vaccinations rendering and deletion to use `data-item-id` and the new helpers. Remove all `splice(index, 1)` and `members[currentMemberIndex]` usages.

- [ ] **Step 4: Run tests and smoke test**

Run: `npm run test:js`
Expected: PASS.

Add two patients, open the second, delete the first in another client, refresh, and verify the hub does not switch identity. Delete a reminder by tapping its own trash button.

- [ ] **Step 5: Commit**

```bash
git add app/src/main/assets/js/state.js app/src/main/assets/js/patients.js app/src/main/assets/js/reminders.js app/src/main/assets/js/app.js app/src/main/assets/medtech.html tests/js/patients.test.mjs tests/js/reminders.test.mjs
git commit -m "fix: track patients and record items by stable id"
```

---

### Task 8: Offline Firestore cache, snapshots, and sync status

**Files:**
- Create: `app/src/main/assets/js/firebase.js`, `app/src/main/assets/js/sync.js`
- Modify: `app/src/main/assets/js/app.js`, `app/src/main/assets/js/patients.js`, `app/src/main/assets/js/camps.js` (created in Task 9), `medtech.html`, `css/app.css`
- Test: `tests/js/sync.test.mjs`

**Interfaces:**
- Consumes: `state.js`, `patients.js`.
- Produces:
  - `firebase.js`: initializes the app with `initializeFirestore(app, { localCache: persistentLocalCache() })` and exports the same `firebaseFns`.
  - `sync.js`: `syncStatusFor(snapshot): 'synced'|'syncing'|'offline'|'error'`, `renderSyncBadge(status)`, `watchPatients(uid, campId, onChange): unsubscribe`, `watchQueue(campId, onChange): unsubscribe`.
  - `patients.js`: `mergePatients(local, cloud, options)` gains `{ authoritativeDelete, fromCache }`.

- [ ] **Step 1: Write the failing tests**

```js
// tests/js/sync.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { syncStatusFor } from '../../app/src/main/assets/js/sync.js';

test('pending writes are syncing', () => {
  assert.equal(syncStatusFor({ metadata: { fromCache: false, hasPendingWrites: true } }), 'syncing');
});
test('cache without pending writes is offline', () => {
  assert.equal(syncStatusFor({ metadata: { fromCache: false, hasPendingWrites: false } }), 'synced');
});
test('cached read is offline', () => {
  assert.equal(syncStatusFor({ metadata: { fromCache: true, hasPendingWrites: false } }), 'offline');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:js -- tests/js/sync.test.mjs`
Expected: FAIL with missing module.

- [ ] **Step 3: Implement**

Use `initializeFirestore` with `persistentLocalCache()` and enable auth persistence. Replace one-shot `getDocs` loads for patients, camp, and queue with `onSnapshot` watchers. Keep the watcher unsubscribe functions in state and call them when the user/camp changes or the screen closes.

Never replace local state with an empty snapshot when `fromCache` is true. Merge with `mergePatients`. Drive a sync badge in the header (`Saved locally`, `Syncing`, `Synced`, `Needs attention`) from `syncStatusFor`. Add an offline banner when `navigator.onLine === false`.

Add a “Prepare camp for offline” prefetch when a camp starts: read camp doc, patients, and queue once, then keep the watchers active.

- [ ] **Step 4: Run tests and manual offline test**

Run: `npm run test:js`
Expected: PASS.

Sign in, enable airplane mode, add a patient, edit a reminder, kill and reopen the app, verify local data appears, then reconnect and verify sync completes without duplicates.

- [ ] **Step 5: Commit**

```bash
git add app/src/main/assets/js/firebase.js app/src/main/assets/js/sync.js app/src/main/assets/js/app.js app/src/main/assets/js/patients.js app/src/main/assets/medtech.html app/src/main/assets/css/app.css tests/js/sync.test.mjs
git commit -m "feat: add offline firestore cache and sync status"
```

---

### Task 9: Camp lifecycle, history, and scoped list rule

**Files:**
- Create: `app/src/main/assets/js/camps.js`, `firestore.indexes.json`
- Modify: `app/src/main/assets/js/app.js`, `app/src/main/assets/medtech.html`, `app/src/main/assets/css/app.css`, `firestore.rules`, `firebase.json`
- Test: `tests/js/camps.test.mjs`, `tests/firestore.rules.test.cjs`

**Interfaces:**
- Consumes: `state.js`, `firebase.js`, `sync.js`.
- Produces:
  - `camps.js`: `startCamp({ name, location }): Promise<Camp>`, `endCamp(): Promise<void>`, `loadCampHistory(): Promise<Camp[]>`, `openCamp(campId, { readOnly }): Promise<void>`, `validateActiveCamp(camp): Promise<Camp|null>`.
  - Camp shape: `{ id, name, location, date, startedAt, endedAt, status, createdBy, createdByEmail, lastToken, patientCount, createdAt, updatedAt }`.

- [ ] **Step 1: Write the failing tests**

```js
// tests/js/camps.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { endCampPatch, sortCampHistory } from '../../app/src/main/assets/js/camps.js';

test('endCampPatch sets status and endedAt', () => {
  const patch = endCampPatch(1000);
  assert.equal(patch.status, 'ended');
  assert.equal(patch.endedAt, 1000);
  assert.ok(patch.updatedAt);
});
test('history sorts newest first', () => {
  const camps = [{ id: 'a', createdAt: 1 }, { id: 'b', createdAt: 2 }];
  assert.equal(sortCampHistory(camps)[0].id, 'b');
});
```

Add rules tests:

```js
test('creator can list only their camps', async () => {
  const aliceDb = testEnv.authenticatedContext('alice').firestore();
  await assertSucceeds(getDocs(query(collection(aliceDb, 'camps'), where('createdBy', '==', 'alice'))));
  await assertFails(getDocs(collection(aliceDb, 'camps')));
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run test:js -- tests/js/camps.test.mjs` and `npm run test:rules`
Expected: FAIL with missing exports and the camp list rule.

- [ ] **Step 3: Implement**

Add `status`, `startedAt`, `endedAt`, `updatedAt`, and `lastToken` to camp creation. `endCamp` writes `endCampPatch(Date.now())`; it does not delete. Add a Past Camps screen that queries `where('createdBy','==',uid).orderBy('createdAt','desc').limit(20)`, with “Load more.” Opening a past camp shows read-only patients/queue/analytics and a “Reopen” action that warns if another camp is active.

Rules: `allow list: if signedIn() && resource.data.createdBy == request.auth.uid;`. Add `firestore.indexes.json` with `camps`: `createdBy ASC, createdAt DESC`, and register it in `firebase.json`.

On app start, validate the stored active camp with a `getDoc`; clear it if missing or `status === 'ended'`.

- [ ] **Step 4: Run tests and manual history test**

Run: `npm run test:js`, `npm run test:rules`.
Expected: PASS.

Start a camp, add patients, end it, open Past Camps, reopen it, and verify records are intact.

- [ ] **Step 5: Commit**

```bash
git add app/src/main/assets/js/camps.js app/src/main/assets/js/app.js app/src/main/assets/medtech.html app/src/main/assets/css/app.css firestore.rules firestore.indexes.json firebase.json tests/js/camps.test.mjs tests/firestore.rules.test.cjs
git commit -m "feat: add camp lifecycle and history"
```

---

### Task 10: Queue integrity, offline tokens, and live updates

**Files:**
- Create: `app/src/main/assets/js/queue.js`
- Modify: `app/src/main/assets/js/app.js`, `app/src/main/assets/js/camps.js`, `app/src/main/assets/medtech.html`, `firestore.rules`
- Test: `tests/js/queue.test.mjs`, `tests/firestore.rules.test.cjs`

**Interfaces:**
- Consumes: `state.js`, `firebase.js`, `sync.js`.
- Produces:
  - `queue.js`: `nextToken(cloudLast, localLast): number`, `allocateToken(camp): Promise<number>`, `enqueuePatient(patient): Promise<QueueEntry>`, `transition(entry, nextStatus): QueueEntry`, `watchQueue(campId, onChange): unsubscribe`.
  - Statuses: `waiting`, `in-consultation`, `completed`, `no-show`.

- [ ] **Step 1: Write the failing tests**

```js
// tests/js/queue.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { nextToken, transition } from '../../app/src/main/assets/js/queue.js';

test('nextToken uses the greater of cloud and local', () => {
  assert.equal(nextToken(4, 2), 5);
  assert.equal(nextToken(2, 7), 8);
});
test('waiting can complete as no-show', () => {
  assert.equal(transition({ status: 'waiting' }, 'no-show').status, 'no-show');
});
test('completed cannot return to waiting', () => {
  assert.throws(() => transition({ status: 'completed' }, 'waiting'), /invalid transition/);
});
```

Add rules tests for invalid transitions and identity-field changes.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run test:js -- tests/js/queue.test.mjs` and `npm run test:rules`
Expected: FAIL with missing exports and missing transition rules.

- [ ] **Step 3: Implement**

Online: run a Firestore transaction on the camp doc: read `lastToken`, set `lastToken = max(cloudLast, localLast) + 1`, create the queue doc. Offline: increment a local counter stored in state and write the queue doc with that token; on reconnect, run the transaction to reconcile `lastToken`.

Queue doc ID remains `patientId`. Delete the queue entry when the patient is deleted. Add `statusHistory`, `updatedAt`, `doctorNotes`, and actions Call/Done/No-show/Recall. Use `onSnapshot` for the queue list and show a live/offline indicator.

Rules: allow statuses `waiting`, `in-consultation`, `completed`, `no-show`; enforce allowed transitions; prevent changes to `patientId`, `patientName`, `tokenNumber`.

- [ ] **Step 4: Run tests and manual queue test**

Run: `npm run test:js`, `npm run test:rules`.
Expected: PASS.

Add three patients offline, verify tokens 1/2/3, reconnect, add a fourth, verify token 4. Delete a patient and verify the queue entry disappears.

- [ ] **Step 5: Commit**

```bash
git add app/src/main/assets/js/queue.js app/src/main/assets/js/app.js app/src/main/assets/js/camps.js app/src/main/assets/medtech.html firestore.rules tests/js/queue.test.mjs tests/firestore.rules.test.cjs
git commit -m "fix: make queue tokens unique and queue state live"
```

---

### Task 11: Reminder scheduling, cancellation, recurrence, and deep links

**Files:**
- Create: `app/src/main/java/com/example/medtech/notifications/ReminderScheduler.kt`, `ReminderWorker.kt`, `NotificationHelper.kt`
- Modify: `app/src/main/java/com/example/medtech/MainActivity.kt`, `app/src/main/java/com/example/medtech/web/AppBridgeActions.kt`, `app/src/main/assets/js/reminders.js`, `app/src/main/assets/js/app.js`
- Test: `app/src/test/java/com/example/medtech/notifications/ReminderSchedulerTest.kt`, `tests/js/reminders.test.mjs`

**Interfaces:**
- Consumes: `WebBridge`, `state.js`.
- Produces:
  - `data class ReminderSpec(id, patientId, title, body, triggerAtMillis, recurrence)`; recurrence `none|daily|weekly|monthly`.
  - `ReminderScheduler.schedule(spec)`, `cancel(id)`, `reconcile(specs)`.
  - `nextOccurrence(recurrence: string, fromMillis: number, hour: number, minute: number): number` in JS for tests.
  - Bridge actions: `notification.schedule` takes `{id, patientId, title, body, triggerAtMillis, recurrence}`, `notification.cancel` takes `{id}`.

- [ ] **Step 1: Write the failing tests**

```kotlin
class ReminderSchedulerTest {
    @Test fun schedulesUniqueWork() {
        val spec = ReminderSpec("r1", "p1", "Title", "Body", 1000L, "none")
        assertEquals("reminder-r1", ReminderScheduler.workName(spec.id))
    }
}
```

```js
// tests/js/reminders.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { nextOccurrence } from '../../app/src/main/assets/js/reminders.js';

test('daily recurrence advances one day', () => {
  const from = new Date('2026-01-01T08:00:00Z').getTime();
  const next = nextOccurrence('daily', from, 8, 0);
  assert.equal(new Date(next).getUTCDate(), 2);
});
test('none returns zero', () => {
  assert.equal(nextOccurrence('none', Date.now(), 8, 0), 0);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `./gradlew testDebugUnitTest --tests '*ReminderSchedulerTest'` and `npm run test:js -- tests/js/reminders.test.mjs`
Expected: FAIL with missing classes/exports.

- [ ] **Step 3: Implement**

`ReminderScheduler` uses `WorkManager.enqueueUniqueWork("reminder-${id}", REPLACE, request)` with `OneTimeWorkRequestBuilder<ReminderWorker>().setInitialDelay(delay, MILLISECONDS)`. The worker shows a notification and, for a recurring reminder, schedules the next occurrence from the stored rule. `cancel(id)` calls `cancelUniqueWork`. Store the mapping in `SharedPreferences` for `reconcile`.

`NotificationHelper` creates a `Reminders` channel, uses a stable notification ID derived from the reminder ID, and sets a `PendingIntent` to `MainActivity` with `patientId` and `reminderId` extras. `MainActivity` forwards those extras to JS as `notification.open` after the page loads.

`reminders.js` adds `id`, `dueAt`, `recurrence`, `status`, `notificationWorkId`, `updatedAt`; deletion calls `call('notification.cancel', {id})`; on app start, `reconcile` schedules future reminders and cancels orphans. Request notification permission only from the “Notify me” flow; if denied, show “Open Settings” and do not claim success.

- [ ] **Step 4: Run tests and manual notification test**

Run: `./gradlew testDebugUnitTest`, `npm run test:js`.
Expected: PASS.

Schedule a reminder for 1 minute, close the app, verify the notification, tap it, verify the patient opens. Delete a reminder before it fires and verify no notification.

- [ ] **Step 5: Commit**

```bash
git add app/src/main/java/com/example/medtech/notifications app/src/main/java/com/example/medtech/MainActivity.kt app/src/main/java/com/example/medtech/web/AppBridgeActions.kt app/src/main/assets/js/reminders.js app/src/main/assets/js/app.js app/src/test/java/com/example/medtech/notifications/ReminderSchedulerTest.kt tests/js/reminders.test.mjs
git commit -m "feat: schedule cancellable recurring reminders with deep links"
```

---

### Task 12: Admin scoping, audit, pagination, and PHI masking

**Files:**
- Create: `app/src/main/assets/js/admin.js`, `app/src/main/assets/js/audit.js`
- Modify: `app/src/main/assets/js/app.js`, `app/src/main/assets/medtech.html`, `firestore.rules`, `admin-console.js` (remove or re-export)
- Test: `tests/js/admin.test.mjs`, `tests/firestore.rules.test.cjs`

**Interfaces:**
- Consumes: `state.js`, `firebase.js`, `patients.js`.
- Produces:
  - `audit.js`: `logAdminAction(action: string, target: object): Promise<void>`, `maskRecord(record): Record`.
  - `admin.js`: `loadCampsPage(cursor?: string): Promise<{ camps, nextCursor }>`, `loadPersonalPatientsPage(cursor?: string)`, `deleteCamp(campId, typedName): Promise<void>`.
  - Audit shape: `{ actorUid, action, targetPath, campId, metadata, timestamp }`.

- [ ] **Step 1: Write the failing tests**

```js
// tests/js/admin.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { maskRecord } from '../../app/src/main/assets/js/audit.js';

test('maskRecord hides patient name and notes', () => {
  const masked = maskRecord({ name: 'Asha', doctorNotes: 'private', age: 30 });
  assert.equal(masked.name, '•••');
  assert.equal(masked.doctorNotes, '•••');
  assert.equal(masked.age, 30);
});
```

Add rules tests: admin can read camps/patients; admin cannot write arbitrary patient fields; audit create succeeds for admin, update/delete fail; ordinary user cannot read audit.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run test:js -- tests/js/admin.test.mjs` and `npm run test:rules`
Expected: FAIL with missing module and broad admin rule.

- [ ] **Step 3: Implement**

Replace the wildcard admin rule with explicit read paths and a delete path. Add `auditLogs`:

```text
match /auditLogs/{logId} {
  allow create: if isAdmin() && request.resource.data.actorUid == request.auth.uid;
  allow read: if isAdmin();
  allow update, delete: if false;
}
```

Add pagination (`limit(20)`, `startAfter`) and a “Load more” button. Mask name, notes, phone, and address by default; reveal on tap. Require typing the camp name and a fresh ID token (`getIdToken(true)`) before deletion. Log every personal-record load and camp deletion to `auditLogs`. Label the log “best-effort” in the admin UI.

- [ ] **Step 4: Run tests and manual admin test**

Run: `npm run test:js`, `npm run test:rules`.
Expected: PASS.

Log in as admin, load camps, inspect a camp, reveal/mask PHI, delete a test camp with the typed name, and verify the audit entry.

- [ ] **Step 5: Commit**

```bash
git add app/src/main/assets/js/admin.js app/src/main/assets/js/audit.js app/src/main/assets/js/app.js app/src/main/assets/medtech.html firestore.rules admin-console.js tests/js/admin.test.mjs tests/firestore.rules.test.cjs
git commit -m "feat: scope admin access and add best-effort audit"
```

---

### Task 13: Patient demographics and profile form

**Files:**
- Modify: `app/src/main/assets/medtech.html`, `app/src/main/assets/js/patients.js`, `app/src/main/assets/js/app.js`, `firestore.rules`
- Test: `tests/js/patients.test.mjs`, `tests/firestore.rules.test.cjs`

**Interfaces:**
- Consumes: `patients.js`.
- Produces: `patientSchema(input): Patient` with `dob`, `sex`, `pregnancyStatus`, `age`, `schemaVersion`; `ageInMonths(patient, now): number|null`.

- [ ] **Step 1: Write the failing tests**

```js
test('patientSchema keeps dob and optional sex', () => {
  const patient = patientSchema({ name: 'Asha', dob: '2025-01-15', sex: 'female' });
  assert.equal(patient.dob, '2025-01-15');
  assert.equal(patient.sex, 'female');
});
test('ageInMonths handles infants', () => {
  assert.equal(ageInMonths({ dob: '2025-01-01' }, new Date('2025-04-01').getTime()), 3);
});
```

Add rules tests: create/update with `dob`/`sex` succeeds; unknown field fails; overlong string fails.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run test:js -- tests/js/patients.test.mjs` and `npm run test:rules`
Expected: FAIL with missing schema and rules whitelist.

- [ ] **Step 3: Implement**

Add DOB (date input), sex (optional select), and pregnancy status (optional, only shown when relevant) to the Add/Edit Profile form. Keep age for legacy records; if DOB is present, compute age. For infants, show age in months on the hub and in the symptom screen. Update `firestore.rules` with a `hasOnly` whitelist for patient fields and string size limits.

- [ ] **Step 4: Run tests and manual profile test**

Run: `npm run test:js`, `npm run test:rules`.
Expected: PASS.

Add an infant with DOB, verify months display; add an adult with sex; edit both.

- [ ] **Step 5: Commit**

```bash
git add app/src/main/assets/medtech.html app/src/main/assets/js/patients.js app/src/main/assets/js/app.js firestore.rules tests/js/patients.test.mjs tests/firestore.rules.test.cjs
git commit -m "feat: add dob sex and infant-age demographics"
```

---

### Task 14: Release hardening and package rename gate

**Files:**
- Create: `app/proguard-rules.pro`, `keystore.properties.example`
- Modify: `app/build.gradle.kts`, `app/src/main/AndroidManifest.xml`, `README.md`, `.github/workflows/ci.yml`
- Test: release build and lint.

**Interfaces:**
- Consumes: all prior tasks.
- Produces: a minified release build with keep rules for `@JavascriptInterface`, `WebMessageListener`, and `ReminderWorker`; signing config read from `keystore.properties`; CI release job.

- [ ] **Step 1: Write the failing check**

Run: `./gradlew :app:assembleRelease`
Expected: current build has `isMinifyEnabled = false`, so the check fails only the new assertion. Add a Gradle test/assertion or inspect `app/build.gradle.kts` for `isMinifyEnabled = true` and `proguardFiles`.

- [ ] **Step 2: Run check to verify it fails**

Run: `./gradlew :app:assembleRelease`
Expected: BUILD SUCCESSFUL but minify disabled; the release checklist fails.

- [ ] **Step 3: Implement release hardening**

Set `isMinifyEnabled = true`, `isShrinkResources = true`, and `proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")`. Add keep rules:

```proguard
-keepclassmembers class * { @android.webkit.JavascriptInterface <methods>; }
-keep class com.example.medtech.notifications.ReminderWorker { *; }
-keep class com.example.medtech.web.WebBridge { *; }
```

Add a signing config that reads `keystore.properties` if present; otherwise fall back to debug signing for local release builds. Add `versionCode`/`versionName`.

Package rename gate: do not change `applicationId` until a Firebase Android app for the new package is registered and a matching `google-services.json` is present. Document the exact steps in `README.md`: register app → download JSON → change `namespace`/`applicationId` → move `MainActivity.kt` to the new package → update `google-services.json` → run tests.

- [ ] **Step 4: Verify**

Run: `./gradlew lint testDebugUnitTest :app:assembleRelease`
Run: `npm run test:js`, `npm run test:rules`
Expected: all PASS; release APK is minified and installs.

- [ ] **Step 5: Commit**

```bash
git add app/proguard-rules.pro keystore.properties.example app/build.gradle.kts app/src/main/AndroidManifest.xml README.md .github/workflows/ci.yml
git commit -m "chore: harden release build and document package rename"
```

---

## Self-Review

- **Spec coverage:** P0 sections 8.1–8.8 and 8.10 map to Tasks 4–13; backup/privacy to Task 6; build/release to Task 14; offline to Task 8; admin to Task 12; AI is in the separate plan.
- **Step scan:** Each task ends in a test or a build check; no “handle edge cases” steps.
- **Type consistency:** `mergePatients(local, cloud, options)`, `nextToken(cloudLast, localLast)`, `ReminderSpec`, `WebBridge.call/emit` are defined in the tasks that produce them and reused by name.
- **Review focus:** Each line has a task test: offline (Task 8), identity (Task 7), queue/reminder (Tasks 10–11), bridge origin (Task 4), lifecycle (Task 5), backup (Task 6), legacy data (Tasks 7/13).
- **Proportion:** The plan stays at signatures, test assertions, and exact commands; it does not transcribe implementations.
