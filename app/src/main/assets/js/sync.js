export function syncStatusFor(snapshot) {
    const metadata = (snapshot && snapshot.metadata) || {};
    if (metadata.hasPendingWrites) return 'syncing';
    if (metadata.fromCache) return 'offline';
    return 'synced';
}

export function renderSyncBadge(status) {
    const labels = {
        synced: 'Synced',
        syncing: 'Syncing',
        offline: 'Saved locally',
        error: 'Needs attention'
    };
    const el = typeof document !== 'undefined' ? document.getElementById('syncBadge') : null;
    if (el) {
        el.textContent = labels[status] || labels.offline;
        el.dataset.status = status;
    }
    return labels[status] || labels.offline;
}

function firestore() {
    return typeof window !== 'undefined' ? window.firebaseDb : null;
}

function fns() {
    return typeof window !== 'undefined' ? window.firebaseFns : null;
}

export function watchPatients(uid, campId, onChange) {
    const db = firestore();
    const f = fns();
    if (!db || !f || !f.onSnapshot) return () => {};
    const { collection, onSnapshot } = f;
    const ref = campId
        ? collection(db, 'camps', campId, 'patients')
        : collection(db, 'users', uid, 'patients');
    return onSnapshot(
        ref,
        (snapshot) => {
            const patients = [];
            snapshot.forEach((docSnap) => patients.push(docSnap.data()));
            onChange(patients, snapshot);
        },
        (error) => onChange(null, null, error)
    );
}

export function watchCamp(campId, onChange) {
    const db = firestore();
    const f = fns();
    if (!db || !f || !f.onSnapshot || !campId) return () => {};
    const { doc, onSnapshot } = f;
    return onSnapshot(
        doc(db, 'camps', campId),
        (snapshot) => onChange(snapshot.exists() ? snapshot.data() : null, snapshot),
        (error) => onChange(null, null, error)
    );
}

export function watchQueue(campId, onChange) {
    const db = firestore();
    const f = fns();
    if (!db || !f || !f.onSnapshot || !campId) return () => {};
    const { collection, onSnapshot } = f;
    const ref = collection(db, 'camps', campId, 'queue');
    return onSnapshot(
        ref,
        (snapshot) => {
            const entries = [];
            snapshot.forEach((docSnap) => entries.push(docSnap.data()));
            entries.sort((a, b) => (a.tokenNumber || 0) - (b.tokenNumber || 0));
            onChange(entries, snapshot);
        },
        (error) => onChange(null, null, error)
    );
}
