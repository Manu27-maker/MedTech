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

export async function listPersonalPatients() {
    const { collectionGroup, getDocs, limit, query } = firebaseFns;
    const snapshot = await getDocs(query(collectionGroup(db, 'patients'), limit(PERSONAL_LIMIT)));
    return snapshot.docs
        .map((item) => {
            const owner = parsePatientPath(item.ref.path);
            return owner ? { id: item.id, uid: owner.uid, ...item.data() } : null;
        })
        .filter(Boolean)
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
