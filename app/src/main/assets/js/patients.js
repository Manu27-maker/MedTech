import { newId } from './util.js';

function numberOr(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
}

export function migrateLegacyItems(patient) {
    if (!patient || typeof patient !== 'object') return patient;
    const now = Date.now();
    const migrated = { ...patient };
    const reminders = Array.isArray(patient.reminders) ? patient.reminders.slice() : [];
    const vaccinations = Array.isArray(patient.vaccinations) ? patient.vaccinations.slice() : [];

    if (Array.isArray(patient.customReminders)) {
        for (const item of patient.customReminders) {
            reminders.push({
                ...item,
                id: item.id || newId('rem'),
                createdAt: item.createdAt || now,
                updatedAt: item.updatedAt || now
            });
        }
    }
    if (Array.isArray(patient.customVaccinations)) {
        for (const item of patient.customVaccinations) {
            vaccinations.push({
                ...item,
                id: item.id || newId('vax'),
                createdAt: item.createdAt || now,
                updatedAt: item.updatedAt || now
            });
        }
    }

    migrated.reminders = reminders;
    migrated.vaccinations = vaccinations;
    migrated.schemaVersion = 2;
    migrated.updatedAt = numberOr(patient.updatedAt, now);
    delete migrated.customReminders;
    delete migrated.customVaccinations;
    return migrated;
}

export function mergePatients(local, cloud, options = {}) {
    const localList = Array.isArray(local) ? local : [];
    const cloudList = Array.isArray(cloud) ? cloud : [];
    const cloudIds = new Set(cloudList.map((p) => p && p.patientId).filter(Boolean));
    const merged = new Map();

    for (const patient of localList) {
        if (patient && patient.patientId) merged.set(patient.patientId, patient);
    }

    for (const remote of cloudList) {
        if (!remote || !remote.patientId) continue;
        const current = merged.get(remote.patientId);
        if (!current) {
            merged.set(remote.patientId, remote);
            continue;
        }
        const localAt = numberOr(current.updatedAt, 0);
        const cloudAt = numberOr(remote.updatedAt, 0);
        if (cloudAt > localAt) merged.set(remote.patientId, remote);
        // Local wins ties so an offline edit made in the same millisecond survives.
    }

    if (options.authoritativeDelete) {
        for (const id of Array.from(merged.keys())) {
            if (!cloudIds.has(id)) merged.delete(id);
        }
    }

    return Array.from(merged.values());
}

export function deleteReminder(patient, reminderId) {
    return {
        ...patient,
        reminders: (patient.reminders || []).filter((r) => r.id !== reminderId),
        updatedAt: Date.now()
    };
}

export function deleteVaccination(patient, vaccinationId) {
    return {
        ...patient,
        vaccinations: (patient.vaccinations || []).filter((v) => v.id !== vaccinationId),
        updatedAt: Date.now()
    };
}
