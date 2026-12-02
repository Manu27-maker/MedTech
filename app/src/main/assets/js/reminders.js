import { newId } from './util.js';

export function reminderSchema(reminder = {}) {
    const now = Date.now();
    return {
        ...reminder,
        id: reminder.id || newId('rem'),
        title: String(reminder.title || '').trim(),
        frequency: reminder.frequency || reminder.freq || '',
        notifyMinutes: Number(reminder.notifyMinutes || reminder.notifyMins || 0) || 0,
        dueAt: Number(reminder.dueAt || 0) || 0,
        recurrence: reminder.recurrence || 'none',
        status: reminder.status || 'active',
        notificationWorkId: reminder.notificationWorkId || null,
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

/**
 * Next occurrence at the given UTC hour/minute. Returns 0 for one-shot
 * reminders. Recurrence values: none|daily|weekly|monthly.
 */
export function nextOccurrence(recurrence, fromMillis, hour, minute) {
    if (recurrence === 'none') return 0;
    const from = new Date(Number(fromMillis) || 0);
    const next = new Date(from.getTime());
    next.setUTCHours(Number(hour) || 0, Number(minute) || 0, 0, 0);
    if (next.getTime() <= from.getTime()) {
        if (recurrence === 'daily') next.setUTCDate(next.getUTCDate() + 1);
        else if (recurrence === 'weekly') next.setUTCDate(next.getUTCDate() + 7);
        else if (recurrence === 'monthly') next.setUTCMonth(next.getUTCMonth() + 1);
        else return 0;
    }
    return next.getTime();
}
