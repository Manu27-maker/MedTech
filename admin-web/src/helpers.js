const MASK = '•••';
const SENSITIVE = ['name', 'patientName', 'notes', 'doctorNotes', 'phone', 'address'];

export function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function maskRecord(record) {
    const masked = { ...(record || {}) };
    for (const key of SENSITIVE) {
        if (Object.prototype.hasOwnProperty.call(masked, key) && masked[key] !== undefined && masked[key] !== null) {
            masked[key] = MASK;
        }
    }
    return masked;
}

export function parsePatientPath(path) {
    const parts = String(path || '').split('/');
    if (parts.length !== 4 || parts[0] !== 'users' || parts[2] !== 'patients' || !parts[1] || !parts[3]) return null;
    return { uid: parts[1], id: parts[3] };
}

export function matchesCamp(camp, query) {
    const needle = String(query || '').trim().toLowerCase();
    if (!needle) return true;
    return [camp && camp.name, camp && camp.location, camp && camp.id, camp && camp.createdBy]
        .some((value) => String(value || '').toLowerCase().includes(needle));
}

export function summarizeCamps(camps) {
    const rows = Array.isArray(camps) ? camps : [];
    return rows.reduce((summary, camp) => {
        summary.total += 1;
        if (camp && camp.status === 'ended') summary.ended += 1;
        else summary.active += 1;
        summary.patients += Math.max(0, Number(camp && camp.patientCount) || 0);
        return summary;
    }, { total: 0, active: 0, ended: 0, patients: 0 });
}

export function validateDeleteName(campName, typedName) {
    const expected = String(campName || '').trim();
    return Boolean(expected) && String(typedName || '').trim() === expected;
}

export function formatDate(value) {
    if (!value) return '—';
    const date = new Date(Number(value));
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}
