import { logAdminAction } from './audit.js';

const PAGE_SIZE = 20;

function fb() {
    return {
        fns: window.firebaseFns,
        db: window.firebaseDb
    };
}

export async function loadCampsPage(cursor = null) {
    const { fns, db } = fb();
    const constraints = [fns.orderBy('createdAt', 'desc'), fns.limit(PAGE_SIZE)];
    if (cursor) constraints.splice(1, 0, fns.startAfter(Number(cursor)));
    const snapshot = await fns.getDocs(fns.query(fns.collection(db, 'camps'), ...constraints));
    const camps = snapshot.docs.map((docSnap) => ({ ...docSnap.data(), id: docSnap.id }));
    const nextCursor = snapshot.size === PAGE_SIZE && camps.length
        ? String(camps[camps.length - 1].createdAt || '')
        : null;
    return { camps, nextCursor };
}

export async function loadPersonalPatientsPage(cursor = null) {
    const { fns, db } = fb();
    const constraints = [fns.orderBy('updatedAt', 'desc'), fns.limit(PAGE_SIZE)];
    if (cursor) constraints.splice(1, 0, fns.startAfter(Number(cursor)));
    const snapshot = await fns.getDocs(fns.query(fns.collectionGroup(db, 'patients'), ...constraints));
    const records = snapshot.docs
        .map((docSnap) => {
            const path = docSnap.ref.path.split('/');
            if (path.length !== 4 || path[0] !== 'users' || path[2] !== 'patients') return null;
            return { uid: path[1], id: docSnap.id, data: docSnap.data() };
        })
        .filter(Boolean);
    const nextCursor = snapshot.size === PAGE_SIZE && records.length
        ? String(records[records.length - 1].data.updatedAt || '')
        : null;
    await logAdminAction('personal_patients.list', {
        targetPath: 'collectionGroup/patients',
        metadata: { count: records.length }
    });
    return { records, nextCursor };
}

async function deleteSubcollection(campId, collectionName) {
    const { fns, db } = fb();
    const snapshot = await fns.getDocs(fns.collection(db, 'camps', campId, collectionName));
    const docs = snapshot.docs;
    for (let offset = 0; offset < docs.length; offset += 400) {
        const batch = fns.writeBatch(db);
        docs.slice(offset, offset + 400).forEach((docSnap) => batch.delete(docSnap.ref));
        await batch.commit();
    }
}

export async function deleteCamp(campId, typedName) {
    const app = window.MedTech;
    const { fns, db } = fb();
    const campRef = fns.doc(db, 'camps', campId);
    const snap = await fns.getDoc(campRef);
    if (!snap.exists()) throw new Error('Camp no longer exists.');
    const camp = snap.data();
    if (String(typedName || '').trim() !== String(camp.name || '').trim()) {
        throw new Error('Type the camp name exactly to confirm deletion.');
    }
    if (app && app.currentUser && app.currentUser.getIdToken) {
        await app.currentUser.getIdToken(true);
    }
    await deleteSubcollection(campId, 'patients');
    await deleteSubcollection(campId, 'queue');
    await fns.deleteDoc(campRef);
    await logAdminAction('camp.delete', {
        targetPath: 'camps/' + campId,
        campId,
        metadata: { name: camp.name, patientCount: camp.patientCount || 0 }
    });
}
