import { newId } from './util.js';

const MASK = '•••';
const SENSITIVE = ['name', 'patientName', 'doctorNotes', 'phone', 'address'];

export function maskRecord(record) {
    const masked = { ...(record || {}) };
    for (const key of SENSITIVE) {
        if (Object.prototype.hasOwnProperty.call(masked, key) && masked[key] !== undefined && masked[key] !== null) {
            masked[key] = MASK;
        }
    }
    return masked;
}

/** Best-effort audit log; never blocks or breaks the admin action. */
export async function logAdminAction(action, target = {}) {
    const app = typeof window !== 'undefined' ? window.MedTech : null;
    const fns = typeof window !== 'undefined' ? window.firebaseFns : null;
    const db = typeof window !== 'undefined' ? window.firebaseDb : null;
    const user = app && app.currentUser;
    if (!fns || !db || !user) return;
    const entry = {
        actorUid: user.uid,
        action: String(action || 'unknown'),
        targetPath: String(target.targetPath || ''),
        campId: String(target.campId || ''),
        metadata: target.metadata && typeof target.metadata === 'object' ? target.metadata : {},
        timestamp: Date.now()
    };
    try {
        await fns.setDoc(fns.doc(db, 'auditLogs', newId('audit')), entry);
    } catch (err) {
        console.warn('Audit log write failed (best effort):', err);
    }
}
