const fs = require('node:fs');
const path = require('node:path');
const { before, beforeEach, after, test } = require('node:test');
const {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails
} = require('@firebase/rules-unit-testing');
const {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  query,
  where
} = require('firebase/firestore');

const projectId = 'demo-medtech';
const rules = fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8');
let testEnv;

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId,
    firestore: { rules }
  });
});

after(async () => {
  if (testEnv) await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await seedData();
});

async function seedData() {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, 'users', 'alice', 'patients', 'family-a'), {
        patientId: 'family-a', name: 'Alice Family Record'
      }),
      setDoc(doc(db, 'users', 'bob', 'patients', 'family-b'), {
        patientId: 'family-b', name: 'Bob Family Record'
      }),
      setDoc(doc(db, 'users', 'alice', 'profile', 'main'), {
        role: 'volunteer'
      }),
      setDoc(doc(db, 'camps', 'camp-alice'), {
        id: 'camp-alice', createdBy: 'alice', name: 'Alice Camp'
      }),
      setDoc(doc(db, 'camps', 'camp-bob'), {
        id: 'camp-bob', createdBy: 'bob', name: 'Bob Camp'
      }),
      setDoc(doc(db, 'camps', 'camp-alice', 'patients', 'patient-a'), {
        patientId: 'patient-a', campId: 'camp-alice', name: 'Camp Patient'
      }),
      setDoc(doc(db, 'camps', 'camp-alice', 'queue', 'patient-a'), {
        patientId: 'patient-a', patientName: 'Camp Patient', tokenNumber: 1, status: 'waiting'
      }),
      setDoc(doc(db, 'camps', 'camp-bob', 'patients', 'patient-b'), {
        patientId: 'patient-b', campId: 'camp-bob', name: 'Private Patient'
      }),
      setDoc(doc(db, 'privateData', 'record-a'), { value: 'unmatched path' })
    ]);
  });
}

test('unauthenticated clients cannot read or write protected data', async () => {
  const db = testEnv.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(db, 'users', 'alice', 'patients', 'family-a')));
  await assertFails(getDoc(doc(db, 'camps', 'camp-alice')));
  await assertFails(getDoc(doc(db, 'camps', 'camp-alice', 'patients', 'patient-a')));
  await assertFails(setDoc(doc(db, 'users', 'alice', 'patients', 'new-patient'), {
    patientId: 'new-patient'
  }));
});

test('users can manage only personal patient documents under their own UID', async () => {
  const aliceDb = testEnv.authenticatedContext('alice').firestore();
  await assertSucceeds(getDoc(doc(aliceDb, 'users', 'alice', 'patients', 'family-a')));
  await assertSucceeds(setDoc(doc(aliceDb, 'users', 'alice', 'patients', 'family-new'), {
    patientId: 'family-new', name: 'New Personal Record'
  }));
  await assertSucceeds(deleteDoc(doc(aliceDb, 'users', 'alice', 'patients', 'family-new')));
  await assertFails(getDoc(doc(aliceDb, 'users', 'bob', 'patients', 'family-b')));
  await assertFails(setDoc(doc(aliceDb, 'users', 'alice', 'patients', 'wrong-id'), {
    patientId: 'different-id'
  }));
});

test('patient records accept demographics but reject unknown and overlong fields', async () => {
    const aliceDb = testEnv.authenticatedContext('alice').firestore();
    await assertSucceeds(setDoc(doc(aliceDb, 'users', 'alice', 'patients', 'family-dob'), {
        patientId: 'family-dob', name: 'Asha', dob: '2025-01-15', sex: 'female',
        pregnancyStatus: 'not-applicable', age: 0, schemaVersion: 3, updatedAt: Date.now()
    }));
    await assertSucceeds(setDoc(doc(aliceDb, 'users', 'alice', 'patients', 'family-dob'), {
        patientId: 'family-dob', name: 'Asha', dob: '2025-01-15', sex: 'female', age: 1,
        schemaVersion: 3, updatedAt: Date.now()
    }));
    await assertFails(setDoc(doc(aliceDb, 'users', 'alice', 'patients', 'family-unknown'), {
        patientId: 'family-unknown', name: 'Asha', admin: true
    }));
    await assertFails(setDoc(doc(aliceDb, 'users', 'alice', 'patients', 'family-long'), {
        patientId: 'family-long', name: 'x'.repeat(121)
    }));
    await assertFails(setDoc(doc(aliceDb, 'users', 'alice', 'patients', 'family-dob'), {
        patientId: 'family-dob', name: 'Asha', dob: '2025-01-15', sex: 'female', age: 1,
        schemaVersion: 3, updatedAt: Date.now(), extra: 'nope'
    }));
});

test('camp creators can access their camp but cannot list all camps or change ownership', async () => {
  const aliceDb = testEnv.authenticatedContext('alice').firestore();
  await assertSucceeds(getDoc(doc(aliceDb, 'camps', 'camp-alice')));
  await assertSucceeds(setDoc(doc(aliceDb, 'camps', 'camp-new'), {
    id: 'camp-new', createdBy: 'alice', name: 'New Camp'
  }));
  await assertFails(getDoc(doc(aliceDb, 'camps', 'camp-bob')));
  await assertSucceeds(getDocs(query(collection(aliceDb, 'camps'), where('createdBy', '==', 'alice'))));
    await assertFails(getDocs(collection(aliceDb, 'camps')));
  await assertFails(updateDoc(doc(aliceDb, 'camps', 'camp-alice'), {
    createdBy: 'bob'
  }));
  await assertFails(setDoc(doc(aliceDb, 'camps', 'camp-spoofed'), {
    id: 'camp-spoofed', createdBy: 'bob'
  }));
});

test('creator can list only their camps', async () => {
    const aliceDb = testEnv.authenticatedContext('alice').firestore();
    await assertSucceeds(getDocs(query(collection(aliceDb, 'camps'), where('createdBy', '==', 'alice'))));
    await assertFails(getDocs(collection(aliceDb, 'camps')));
});

test('camp creators can manage their own patient and queue records only', async () => {
  const aliceDb = testEnv.authenticatedContext('alice').firestore();
  await assertSucceeds(getDoc(doc(aliceDb, 'camps', 'camp-alice', 'patients', 'patient-a')));
  await assertSucceeds(setDoc(doc(aliceDb, 'camps', 'camp-alice', 'patients', 'patient-new'), {
    patientId: 'patient-new', campId: 'camp-alice', name: 'New Camp Patient'
  }));
  await assertSucceeds(updateDoc(doc(aliceDb, 'camps', 'camp-alice', 'queue', 'patient-a'), {
    status: 'in-consultation'
  }));
  await assertFails(getDoc(doc(aliceDb, 'camps', 'camp-bob', 'patients', 'patient-b')));
  await assertFails(setDoc(doc(aliceDb, 'camps', 'camp-alice', 'patients', 'wrong-camp'), {
    patientId: 'wrong-camp', campId: 'camp-bob'
  }));
  await assertFails(updateDoc(doc(aliceDb, 'camps', 'camp-alice', 'queue', 'patient-a'), {
    patientName: 'Changed Identity'
  }));
});

test('queue transitions are enforced by rules', async () => {
    const aliceDb = testEnv.authenticatedContext('alice').firestore();
    await assertSucceeds(updateDoc(doc(aliceDb, 'camps', 'camp-alice', 'queue', 'patient-a'), {
        status: 'no-show'
    }));
    await assertFails(updateDoc(doc(aliceDb, 'camps', 'camp-alice', 'queue', 'patient-a'), {
        status: 'completed'
    }));
    await assertSucceeds(updateDoc(doc(aliceDb, 'camps', 'camp-alice', 'queue', 'patient-a'), {
        status: 'waiting'
    }));
});

test('profile documents are readable by their owner but never client-writable', async () => {
  const aliceDb = testEnv.authenticatedContext('alice').firestore();
  const bobDb = testEnv.authenticatedContext('bob').firestore();
  await assertSucceeds(getDoc(doc(aliceDb, 'users', 'alice', 'profile', 'main')));
  await assertFails(getDoc(doc(bobDb, 'users', 'alice', 'profile', 'main')));
  await assertFails(setDoc(doc(aliceDb, 'users', 'alice', 'profile', 'main'), {
    role: 'doctor'
  }));
});

test('admin can read camps and personal records but not write arbitrary fields', async () => {
    const adminDb = testEnv.authenticatedContext('admin-user', { admin: true }).firestore();
    await assertSucceeds(getDocs(collection(adminDb, 'camps')));
    await assertSucceeds(getDoc(doc(adminDb, 'camps', 'camp-bob')));
    await assertSucceeds(getDoc(doc(adminDb, 'camps', 'camp-bob', 'patients', 'patient-b')));
    await assertSucceeds(getDoc(doc(adminDb, 'camps', 'camp-bob', 'queue', 'patient-b')));
    await assertSucceeds(getDocs(collectionGroup(adminDb, 'patients')));
    await assertSucceeds(getDocs(collection(adminDb, 'users')));
    await assertSucceeds(getDocs(collection(adminDb, 'users', 'bob', 'patients')));
    await assertFails(setDoc(doc(adminDb, 'users', 'bob', 'patients', 'admin-fix'), {
        patientId: 'admin-fix', name: 'Admin correction'
    }));
    await assertFails(setDoc(doc(adminDb, 'privateData', 'admin-created'), {
        value: 'admin cannot access unmatched paths'
    }));
});

test('audit logs are append-only and admin-readable', async () => {
    const adminDb = testEnv.authenticatedContext('admin-user', { admin: true }).firestore();
    await assertSucceeds(setDoc(doc(adminDb, 'auditLogs', 'log-1'), {
        actorUid: 'admin-user',
        action: 'camp.delete',
        targetPath: 'camps/camp-bob',
        campId: 'camp-bob',
        metadata: {},
        timestamp: Date.now()
    }));
    await assertSucceeds(getDoc(doc(adminDb, 'auditLogs', 'log-1')));
    await assertFails(updateDoc(doc(adminDb, 'auditLogs', 'log-1'), { action: 'tampered' }));
    await assertFails(deleteDoc(doc(adminDb, 'auditLogs', 'log-1')));
    const aliceDb = testEnv.authenticatedContext('alice').firestore();
    await assertFails(getDoc(doc(aliceDb, 'auditLogs', 'log-1')));
    await assertFails(setDoc(doc(aliceDb, 'auditLogs', 'forged'), {
        actorUid: 'alice', action: 'forged', targetPath: '', campId: '', metadata: {}, timestamp: Date.now()
    }));
});

test('unmatched paths stay denied to ordinary authenticated users', async () => {
  const aliceDb = testEnv.authenticatedContext('alice').firestore();
  await assertFails(getDoc(doc(aliceDb, 'privateData', 'record-a')));
  await assertFails(setDoc(doc(aliceDb, 'privateData', 'new-record'), { value: 'no' }));
});
