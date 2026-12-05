import { validateDeleteName } from './helpers.js';

// The destructive path is split from Firestore so its order and failure
// behavior can be tested without a live project.
export async function runCampDeletion(campId, typedName, ops) {
    const camp = await ops.readCamp(campId);
    if (!camp) throw new Error('This camp no longer exists.');
    if (!validateDeleteName(camp.name, typedName)) {
        throw new Error('Type the camp name exactly to confirm deletion.');
    }

    await ops.refreshToken();
    const patientCount = await ops.deleteSubcollection(campId, 'patients');
    const queueCount = await ops.deleteSubcollection(campId, 'queue');
    await ops.removeCamp(campId);
    try {
        await ops.audit('camp.delete', {
            targetPath: 'camps/' + campId,
            campId,
            metadata: { name: camp.name, patientCount, queueCount }
        });
    } catch (error) {
        // The audit trail is best-effort; the deletion already succeeded.
        if (typeof ops.onAuditError === 'function') ops.onAuditError(error);
    }
    return { camp, patientCount, queueCount };
}
