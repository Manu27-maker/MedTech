# Vendored browser assets

These files are generated from npm packages and committed because they are app
assets served by `WebViewAssetLoader`. The app must not depend on any CDN at
runtime, so do not hand-edit the bundles — rebuild them.

Rebuild everything (bundles + fonts + `@font-face` block in `css/app.css`):

```sh
npm install
npm run build:vendor
```

The script is `tools/build-vendor.mjs` and uses esbuild (`esm`, `browser`,
`es2020`, minified, legal comments preserved at end of file).

## Bundles

| File | Packages | Version | License |
| --- | --- | --- | --- |
| `firebase-bundle.js` | `firebase/app`, `firebase/auth`, `firebase/firestore` | 12.19.0 | Apache-2.0 |
| `qr-bundle.js` | `qrcode` | 1.5.4 | MIT |
| `qr-bundle.js` | `html5-qrcode` | 2.3.8 | Apache-2.0 |

`firebase-bundle.js` re-exports the exact functions used by
`js/firebase-init.js`: `initializeApp`, `initializeAuth`,
`indexedDBLocalPersistence`, `browserLocalPersistence`,
`browserSessionPersistence`, `createUserWithEmailAndPassword`,
`signInWithEmailAndPassword`, `signInWithCredential`, `GoogleAuthProvider`,
`signOut`, `onAuthStateChanged`, `getFirestore`, `collection`,
`collectionGroup`, `doc`, `setDoc`, `getDoc`, `getDocs`, `deleteDoc`,
`writeBatch`, `query`, `where`.

`qr-bundle.js` exports `QRCode` (used as `QRCode.toCanvas(canvas, text, opts)`)
and `Html5Qrcode`.

## Fonts

The `fonts/` directory contains Latin-subset WOFF2 files copied from:

| File | Package | Version | License |
| --- | --- | --- | --- |
| `inter-latin-{400,500,600}-normal.woff2` | `@fontsource/inter` | 5.3.0 | OFL-1.1 |
| `outfit-latin-{400,500,600,700}-normal.woff2` | `@fontsource/outfit` | 5.3.0 | OFL-1.1 |

The matching `@font-face` rules live at the end of `css/app.css` between the
`BEGIN VENDOR FONTS` / `END VENDOR FONTS` markers. `tools/build-vendor.mjs`
regenerates that block, so edit the script (not the block) if the weights or
families change.

## Build tool

`esbuild` 0.28.2 (MIT) is a devDependency only; it is not shipped in the APK.
