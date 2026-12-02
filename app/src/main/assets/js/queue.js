import { watchQueue as watchQueueSnapshot } from './sync.js';

export const QUEUE_STATUSES = ['waiting', 'in-consultation', 'completed', 'no-show'];

const ALLOWED = {
    waiting: ['in-consultation', 'no-show'],
    'in-consultation': ['completed', 'no-show'],
    completed: [],
    'no-show': ['waiting']
};

const TOKEN_KEY = 'medtech_queue_tokens';

function tokenMap() {
    try {
        return JSON.parse(localStorage.getItem(TOKEN_KEY)) || {};
    } catch {
        return {};
    }
}

function localToken(campId) {
    return Number(tokenMap()[campId] || 0) || 0;
}

function saveLocalToken(campId, token) {
    const map = tokenMap();
    map[campId] = Math.max(Number(map[campId] || 0), token);
    localStorage.setItem(TOKEN_KEY, JSON.stringify(map));
}

export function nextToken(cloudLast, localLast) {
    return Math.max(Number(cloudLast) || 0, Number(localLast) || 0) + 1;
}

export function transition(entry, nextStatus) {
    const from = entry && entry.status ? entry.status : 'waiting';
    if (!QUEUE_STATUSES.includes(nextStatus) || !(ALLOWED[from] || []).includes(nextStatus)) {
        throw new Error(`invalid transition: ${from} -> ${nextStatus}`);
    }
    const now = Date.now();
    return {
        ...entry,
        status: nextStatus,
        updatedAt: now,
        statusHistory: [...(entry.statusHistory || []), { status: nextStatus, at: now }]
    };
}

function firebase() {
    const fns = typeof window !== 'undefined' ? window.firebaseFns : null;
    const db = typeof window !== 'undefined' ? window.firebaseDb : null;
    return fns && db ? { fns, db } : null;
}

function activeCamp() {
    return typeof window !== 'undefined' && window.MedTech ? window.MedTech.activeCamp : null;
}

export async function allocateToken(camp) {
    const target = camp || activeCamp();
    if (!target || !target.id) throw new Error('No active camp.');
    const localLast = localToken(target.id);
    const fb = firebase();
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (fb && !offline) {
        try {
            const ref = fb.fns.doc(fb.db, 'camps', target.id);
            const token = await fb.fns.runTransaction(fb.db, async (tx) => {
                const snap = await tx.get(ref);
                const cloudLast = snap.exists() ? Number(snap.data().lastToken || 0) : 0;
                const next = nextToken(cloudLast, localLast);
                tx.set(ref, { lastToken: next, updatedAt: Date.now() }, { merge: true });
                return next;
            });
            saveLocalToken(target.id, token);
            if (target) target.lastToken = token;
            return token;
        } catch (err) {
            console.warn('Token transaction failed; allocating locally:', err);
        }
    }
    const token = nextToken(0, localLast);
    saveLocalToken(target.id, token);
    if (target) target.lastToken = token;
    return token;
}

export async function enqueuePatient(patient) {
    const camp = activeCamp();
    if (!camp || !patient) throw new Error('No active camp.');
    const token = await allocateToken(camp);
    const now = Date.now();
    const entry = {
        patientId: patient.patientId,
        patientName: patient.name,
        tokenNumber: token,
        status: 'waiting',
        checkedInAt: now,
        calledAt: null,
        completedAt: null,
        doctorNotes: '',
        updatedAt: now,
        statusHistory: [{ status: 'waiting', at: now }]
    };
    const fb = firebase();
    if (fb) {
        await fb.fns.setDoc(fb.fns.doc(fb.db, 'camps', camp.id, 'queue', patient.patientId), entry);
    }
    return entry;
}

export function watchQueue(campId, onChange) {
    return watchQueueSnapshot(campId, onChange);
}

export async function deleteQueueEntry(patientId) {
    const camp = activeCamp();
    const fb = firebase();
    if (!camp || !patientId || !fb) return;
    await fb.fns.deleteDoc(fb.fns.doc(fb.db, 'camps', camp.id, 'queue', patientId));
}
