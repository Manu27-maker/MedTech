# MedTech Admin — local web console

A local-only desktop companion for reviewing health camps, patient records,
queue entries, and administrator activity. It talks directly to the same
Firebase project as the Android app; there is no separate backend or password
store.

## Run it

```bash
npm ci
npm run admin:start
```

Open <http://localhost:4173>. The server binds to `127.0.0.1` only, so other
devices on your network cannot reach it. Stop it with `Ctrl+C`.

`admin:start` rebuilds the bundle and then serves it. To rebuild without
starting the server, use `npm run admin:build`; to serve an existing build, use
`npm run admin:serve`.

## Sign in

Use a Firebase Authentication account that has the trusted custom claim
`admin: true`. Email/password works immediately. Continue with Google uses the
browser popup, so the address you open in the browser must be listed under
Firebase Authentication → Settings → Authorized domains. `localhost` is there
by default and this project also allows `127.0.0.1`; any other host or port
combination (for example a LAN IP) has to be added first.

The console checks the claim on every sign-in with a forced token refresh. A
normal account is signed out and told that it does not have admin access.

See [Assigning full admin access](../FIRESTORE_SECURITY.md#assigning-full-admin-access)
for the Admin SDK snippet. After changing a claim, sign out and back in so the
browser gets a fresh token.

## What it can do

- **Camps** — search camps by name, place, ID, or owner; open a camp; review its
  patients and queue; reveal individual sensitive fields on demand.
- **Delete a camp** — permanently removes `camps/{id}/patients`,
  `camps/{id}/queue`, and then `camps/{id}`. It first requires the exact camp
  name, forces a fresh ID token, and writes a best-effort `auditLogs` entry.
- **Personal patients** — administrator read-only list across all accounts,
  loaded explicitly and masked by default.
- **Audit log** — the 100 most recent administrator actions recorded in
  `auditLogs`.

Only the known `patients` and `queue` subcollections are cascaded. Unknown or
future subcollections are not deleted by this console.

## Privacy and security

- PHI is masked by default. Reveal is in-memory and is cleared when you change
  view or reload the page; nothing revealed is written back to Firestore.
- Firestore security rules remain the authorization boundary. The web UI gate
  is not a substitute for rules.
- The page uses a Content Security Policy with no inline scripts or event
  handlers. All Firestore strings are HTML-escaped before rendering.
- The local server serves static files from `admin-web/dist` and rejects path
  traversal. It does not expose the Firebase Admin SDK or a service account.
- Build output in `admin-web/dist` is git-ignored. Rebuild it after pulling
  changes.

## Files

```text
admin-web/src/index.html    screen structure and inline SVG icons
admin-web/src/styles.css    light/dark responsive styling
admin-web/src/app.js        auth, rendering, search, reveal, delete wiring
admin-web/src/data.js       Firestore queries and the delete entry point
admin-web/src/delete.js     testable cascade-delete order and audit behavior
admin-web/src/firebase.js   Firebase web initialization
admin-web/src/helpers.js    masking, search, summaries, validation
tools/build-admin-web.mjs   esbuild bundle and font copy
tools/serve-admin-web.mjs   loopback-only static server
```

Tests live in `tests/js/admin-web.test.mjs` and
`tests/js/admin-web-delete.test.mjs` and run with `npm run test:js`.
