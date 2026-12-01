# Firestore security model

## Access policy

- `users/{uid}/patients/{patientId}` is readable and writable only by the authenticated user whose UID is `uid`.
- A camp document and its `patients` and `queue` subcollections are accessible only to the UID in the camp document's immutable `createdBy` field.
- Camp listing is disabled for ordinary users, and the app no longer offers joining another creator's camp.
- Client writes to `users/{uid}/profile/*` are denied. A profile field written by a client is not a trusted role assignment.
- All other Firestore paths are denied by default **except** to an account with the trusted `admin: true` Firebase Auth custom claim.

This is the **creator-only policy for ordinary users**, with a full-database administrator exception. An admin claim bypasses the owner checks and grants read/write access to current and future Firestore paths. Assign it only to a highly trusted administrator account. Old camp records remain owned by their existing `createdBy` UID; records with a missing or mismatched owner remain inaccessible to ordinary accounts until reviewed and migrated by an authorized administrator.

## Admin console

A verified `admin: true` claim reveals the in-app Admin Console. It can search/list camps, inspect a camp's patient and queue documents, and explicitly load/search personal patient records across accounts. All displayed Firestore data is HTML-escaped.

The camp detail screen includes a permanent-delete action with a confirmation prompt. It deletes the camp's known `patients` and `queue` documents in batches of 400, then deletes the camp document; it does not recursively delete unknown/future subcollections. If deletion fails partway through, the camp root is retained when possible so the admin can review the error and retry. Add any future camp subcollections to the deletion procedure and test before using it on production data.

## Doctor UI privileges

The app treats a Firebase Auth custom claim named `doctor: true` as the source for the Doctor UI. Signup cannot set this claim. Assign it only from a trusted server or an administrator-only environment using the Firebase Admin SDK. Preserve other claims when updating:

```js
const auth = getAuth();
const user = await auth.getUser(uid);
await auth.setCustomUserClaims(uid, { ...user.customClaims, doctor: true });
```

A doctor claim controls the Doctor UI only; it does **not** bypass creator-only Firestore data rules. Do not place Admin SDK credentials in the Android app or this repository.

## Assigning full admin access

Find the intended account's UID in Firebase Console → Authentication → Users, then assign `admin: true` from a trusted Admin SDK environment. Preserve other claims when updating:

```js
const auth = getAuth();
const user = await auth.getUser(uid);
await auth.setCustomUserClaims(uid, { ...user.customClaims, admin: true });
```

Never let the app client set this claim. After assignment, the user must sign in again or refresh their ID token. A token with `admin: true` can read, write, or delete **every current and future Firestore document**. This is broad access to health data; assign it only to the account owner or another explicitly trusted administrator. The in-app console currently exposes only the camp and patient/queue data paths listed above.

## Deploying rules

`firebase.json` points Firebase CLI at `firestore.rules`. The local rule file does not change the deployed Firebase project until an administrator deploys it. Review and test the rules against the intended Firebase project before deployment, then run:

```sh
firebase deploy --only firestore:rules --project medtech-ebe70
```

Do not deploy until you have confirmed that creator-only access is acceptable for existing camp users and identified the intended admin account. Deployment immediately changes access to live data: other ordinary accounts will no longer be able to read another creator's camp records, while an account with `admin: true` can read and write all documents.

## Validation checklist

Use the Firebase Emulator Suite or the Firebase Rules Playground with authenticated test users to verify:

1. An unauthenticated client cannot read or write any patient, profile, camp, or queue document.
2. A user can read/write only their own `users/{uid}/patients` documents.
3. A camp creator can read/update their camp and its patient/queue subcollections.
4. A different authenticated user without the admin claim cannot access another creator's camp or its subcollections, even if they know the camp ID.
5. A client cannot create or change a profile role or change a camp's `createdBy` owner.
6. An authenticated test user with the trusted `admin: true` claim can read/write documents across users, camps, and otherwise unmatched collections.
7. Admin camp deletion removes patients and queue records before deleting the camp, including a retry after a partial deletion failure.
8. Unmatched collection paths remain denied to non-admin users.
