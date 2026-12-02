import { newId } from './util.js';

export function reminderSchema(reminder = {}) {
    const now = Date.now();
    return {
        ...reminder,
        id: reminder.id || newId('rem'),
        title: String(reminder.title || '').trim(),
        frequency: reminder.frequency || reminder.freq || '',
        notifyMinutes: Number(reminder.notifyMinutes || reminder.notifyMins || 0) || 0,
        createdAt: reminder.createdAt || now,
        updatedAt: reminder.updatedAt || now
    };
}

export function vaccinationSchema(vaccination = {}) {
    const now = Date.now();
    return {
        ...vaccination,
        id: vaccination.id || newId('vax'),
        title: String(vaccination.title || '').trim(),
        status: vaccination.status || '',
        createdAt: vaccination.createdAt || now,
        updatedAt: vaccination.updatedAt || now
    };
}
