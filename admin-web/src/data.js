import { auth, db, firebaseFns } from './firebase.js';
import { parsePatientPath } from './helpers.js';
import { runCampDeletion } from './delete.js';

const CAMP_LIMIT = 200;
const PERSONAL_LIMIT = 200;
const AUDIT_LIMIT = 100;

function requireUser() {
    const user = auth.currentUser;
    if (!user) throw new Error('Sign in again to continue.');
    return user;
}

export async function listCamps() {
    const { collection, getDocs, limit, orderBy, query } = firebaseFns;
    const snapshot = await getDocs(query(
        collection(db, 'camps'),
        orderBy('createdAt', 'desc'),
        limit(CAMP_LIMIT)
    ));
    return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
}

export async function loadCampRecords(campId) {
    const { collection, getDocs } = firebaseFns;
    const [patients, queue] = await Promise.all([
        getDocs(collection(db, 'camps', campId, 'patients')),
        getDocs(collection(db, 'camps', campId, 'queue'))
    ]);
    return {
        patients: patients.docs.map((item) => ({ id: item.id, ...item.data() })),
        queue: queue.docs.map((item) => ({ id: item.id, ...item.data() }))
    };
}

// Reads under users/{uid}/patients are only granted to the record owner or an
// admin, so an unscoped collection-group query is denied. Discover the owners
// first, then query each owner's patients subcollection.
function forEachOwner(snapshot, visit) {
    snapshot.forEach((item) => {
        visit(item.id, item.data() || {});
    });
}

export async function listPersonalPatients() {
    const { collection, getDocs } = firebaseFns;
    const owners = await getDocs(collection(db, 'users'));
    const ids = [];
    forEachOwner(owners, (uid) => {
        if (uid) ids.push(uid);
    });
    const results = await Promise.all(ids.map(async (uid) => {
        try {
            const snapshot = await getDocs(collection(db, 'users', uid, 'patients'));
            const records = [];
            forEachOwner(snapshot, (id, data) => {
                const owner = parsePatientPath('users/' + uid + '/patients/' + id);
                records.push(owner ? { id, uid, ...data } : null);
            });
            return records;
        } catch (error) {
            if (String(error && error.code).includes('permission-denied')) return [];
            throw error;
        }
    }));
    return results
        .flat()
        .filter(Boolean)
        .slice(0, PERSONAL_LIMIT)
        .sort((left, right) => Number(right.updatedAt || right.createdAt || 0) - Number(left.updatedAt || left.createdAt || 0));
}

async function deleteSubcollection(campId, collectionName) {
    const { collection, getDocs, writeBatch } = firebaseFns;
    const snapshot = await getDocs(collection(db, 'camps', campId, collectionName));
    const docs = snapshot.docs;
    for (let offset = 0; offset < docs.length; offset += 400) {
        const batch = writeBatch(db);
        docs.slice(offset, offset + 400).forEach((item) => batch.delete(item.ref));
        await batch.commit();
    }
    return docs.length;
}

export async function logAudit(action, target = {}) {
    const user = requireUser();
    const { collection, doc, setDoc } = firebaseFns;
    const entry = {
        actorUid: user.uid,
        action: String(action || 'unknown'),
        targetPath: String(target.targetPath || ''),
        campId: String(target.campId || ''),
        metadata: target.metadata && typeof target.metadata === 'object' ? target.metadata : {},
        timestamp: Date.now()
    };
    await setDoc(doc(collection(db, 'auditLogs')), entry);
}

export async function deleteCamp(campId, typedName) {
    const user = requireUser();
    const { deleteDoc, doc, getDoc } = firebaseFns;
    return runCampDeletion(campId, typedName, {
        readCamp: async (id) => {
            const snapshot = await getDoc(doc(db, 'camps', id));
            return snapshot.exists() ? snapshot.data() : null;
        },
        refreshToken: () => user.getIdToken(true),
        deleteSubcollection,
        removeCamp: (id) => deleteDoc(doc(db, 'camps', id)),
        audit: logAudit,
        onAuditError: (error) => console.warn('Audit log write failed (best effort):', error)
    });
}

export async function listAuditLogs() {
    const { collection, getDocs, limit, orderBy, query } = firebaseFns;
    const snapshot = await getDocs(query(
        collection(db, 'auditLogs'),
        orderBy('timestamp', 'desc'),
        limit(AUDIT_LIMIT)
    ));
    return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
}
