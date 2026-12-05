import { newId } from './util.js';

export function endCampPatch(now = Date.now()) {
    return { status: 'ended', endedAt: now, updatedAt: now };
}

export function sortCampHistory(camps) {
    return (Array.isArray(camps) ? camps.slice() : []).sort((a, b) => {
        const at = Number(a.createdAt || a.startedAt || 0);
        const bt = Number(b.createdAt || b.startedAt || 0);
        return bt - at;
    });
}

function firebase() {
    const fns = typeof window !== 'undefined' ? window.firebaseFns : null;
    const db = typeof window !== 'undefined' ? window.firebaseDb : null;
    return fns && db ? { fns, db } : null;
}

function medtech() {
    return typeof window !== 'undefined' ? window.MedTech : null;
}

export function newCampId(now = Date.now()) {
    return 'CAMP-' + now + '-' + newId('x').slice(-4).toUpperCase();
}

export async function startCamp({ name, location } = {}) {
    const app = medtech();
    const user = app && app.currentUser;
    if (!user) throw new Error('Sign in before starting a camp.');
    const now = Date.now();
    const camp = {
        id: newCampId(now),
        name: String(name || '').trim(),
        location: String(location || '').trim() || 'Not specified',
        date: new Date(now).toLocaleDateString(),
        startedAt: now,
        endedAt: null,
        status: 'active',
        createdBy: user.uid,
        createdByEmail: user.email || null,
        lastToken: 0,
        patientCount: 0,
        createdAt: now,
        updatedAt: now
    };
    if (!camp.name) throw new Error('Please enter a camp name.');
    const fb = firebase();
    if (fb) {
        await fb.fns.setDoc(fb.fns.doc(fb.db, 'camps', camp.id), camp);
    }
    if (app) {
        app.activeCamp = camp;
        localStorage.setItem('active_camp', JSON.stringify(camp));
    }
    return camp;
}

export async function endCamp() {
    const app = medtech();
    const camp = app && app.activeCamp;
    if (!camp) return;
    const patch = endCampPatch();
    const fb = firebase();
    if (fb) {
        await fb.fns.setDoc(fb.fns.doc(fb.db, 'camps', camp.id), patch, { merge: true });
    }
    if (app) {
        app.activeCamp = { ...camp, ...patch };
        localStorage.removeItem('active_camp');
    }
}

export async function loadCampHistory({ limit: pageSize = 20, after = null } = {}) {
    const app = medtech();
    const fb = firebase();
    if (!app || !app.currentUser || !fb) return [];
    const { collection, getDocs, query, where } = fb.fns;
    // Query only the owner's camps. Sorting and paging happen locally so the
    // screen does not depend on a composite index that may not be deployed yet.
    const snapshot = await getDocs(query(
        collection(fb.db, 'camps'),
        where('createdBy', '==', app.currentUser.uid)
    ));
    const camps = [];
    snapshot.forEach((docSnap) => camps.push({ id: docSnap.id, ...docSnap.data() }));
    const sorted = sortCampHistory(camps);
    const start = after && after.id
        ? Math.max(0, sorted.findIndex((camp) => camp.id === after.id) + 1)
        : 0;
    return sorted.slice(start, start + pageSize);
}

export async function openCamp(campId, { readOnly = false } = {}) {
    const app = medtech();
    const fb = firebase();
    if (!app || !fb || !campId) return null;
    const snap = await fb.fns.getDoc(fb.fns.doc(fb.db, 'camps', campId));
    if (!snap.exists()) return null;
    const data = snap.data();
    const camp = { id: snap.id, ...data, readOnly: readOnly || data.status === 'ended' };
    app.activeCamp = camp;
    localStorage.setItem('active_camp', JSON.stringify(camp));
    return camp;
}

export async function validateActiveCamp(camp) {
    if (!camp || !camp.id) return null;
    const fb = firebase();
    if (!fb) return camp;
    try {
        const snap = await fb.fns.getDoc(fb.fns.doc(fb.db, 'camps', camp.id));
        if (!snap.exists()) return null;
        const fresh = { id: snap.id, ...snap.data() };
        if (fresh.status === 'ended') return null;
        return { ...camp, ...fresh };
    } catch (err) {
        // Offline: keep the locally stored camp instead of discarding it.
        console.warn('Could not validate active camp:', err);
        return camp;
    }
}
