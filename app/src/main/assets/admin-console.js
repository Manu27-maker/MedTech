// Classic (deferred) script loaded after the app.js module. Everything shared
// with app.js comes from the single `window.MedTech` namespace; nothing here
// declares globals that app.js depends on.
import { loadCampsPage, loadPersonalPatientsPage, deleteCamp } from './js/admin.js';
import { maskRecord, logAdminAction } from './js/audit.js';

const app = window.MedTech;

function requireAdminConsoleAccess() {
    if (!app.currentUser || !app.isAdminUser) {
        alert('Administrator access is required.');
        return false;
    }
    return true;
}

function openAdminConsole() {
    if (!requireAdminConsoleAccess()) return;
    app.showScreen('admin-console');
    loadAdminCamps();
}

function loadAdminCamps() {
    if (!requireAdminConsoleAccess()) return;
    const status = document.getElementById('adminCampStatus');
    status.innerText = 'Loading camps…';
    app.adminCampCursor = null;
    app.adminCamps = [];
    setConsoleBusy(document.querySelector('[data-action="load-admin-camps"]'), true, 'Loading camps…');
    loadCampsPage().then((page) => {
        app.adminCamps = page.camps;
        app.adminCampCursor = page.nextCursor;
        status.innerText = `${app.adminCamps.length} camp(s) loaded (best-effort page 1).`;
        renderAdminCamps();
    }).catch((error) => {
        console.warn('Admin camp lookup failed:', error.code || error);
        status.innerText = error.code === 'permission-denied'
            ? 'Access denied. Confirm the admin claim is assigned and Firestore rules are deployed.'
            : 'Could not load camps. Check connectivity and try again.';
    }).finally(() => {
        setConsoleBusy(document.querySelector('[data-action="load-admin-camps"]'), false);
    });
}

function loadMoreAdminCamps() {
    if (!requireAdminConsoleAccess() || !app.adminCampCursor) return;
    const status = document.getElementById('adminCampStatus');
    status.innerText = 'Loading more camps…';
    loadCampsPage(app.adminCampCursor).then((page) => {
        const known = new Set(app.adminCamps.map((camp) => camp.id));
        app.adminCamps.push(...page.camps.filter((camp) => !known.has(camp.id)));
        app.adminCampCursor = page.nextCursor;
        status.innerText = `${app.adminCamps.length} camp(s) loaded (best-effort).`;
        renderAdminCamps();
    }).catch((error) => {
        status.innerText = 'Could not load more camps. ' + (error.message || '');
    });
}

function renderAdminCamps() {
    const list = document.getElementById('adminCampsList');
    if (!list) return;
    const queryText = (document.getElementById('adminCampSearch').value || '').trim().toLowerCase();
    const filtered = app.adminCamps.filter((camp) => {
        const searchable = [camp.name, camp.location, camp.id, camp.createdBy, camp.createdByEmail]
            .map((value) => String(value || '').toLowerCase()).join(' ');
        return searchable.includes(queryText);
    });

    if (filtered.length === 0) {
        list.innerHTML = '<p style="text-align:center; color:var(--text-secondary); margin:18px 0;">No matching camps.</p>';
        return;
    }

    const more = app.adminCampCursor
        ? '<button class="btn-primary" data-action="load-more-admin-camps">Load more camps</button>'
        : '';
    list.innerHTML = filtered.map((camp) => {
        const index = app.adminCamps.indexOf(camp);
        const owner = camp.createdByEmail || camp.createdBy || 'Unknown owner';
        const location = camp.location || 'No location recorded';
        return `
            <div class="list-item" style="align-items:flex-start; gap:12px;">
                <div style="min-width:0; flex:1;">
                    <h4 style="margin-bottom:5px;">${app.escapeHtml(camp.name || 'Unnamed camp')}</h4>
                    <div style="font-size:12px; color:var(--text-secondary);">${app.escapeHtml(location)}</div>
                    <div style="font-size:11px; color:var(--text-secondary); margin-top:5px;">ID: ${app.escapeHtml(camp.id)}</div>
                    <div style="font-size:11px; color:var(--text-secondary);">Owner: ${app.escapeHtml(owner)}</div>
                    <div style="font-size:11px; color:var(--text-secondary);">${app.escapeHtml(camp.patientCount || 0)} patient(s) · ${app.escapeHtml(camp.date || 'Date unknown')}</div>
                </div>
                <button class="btn-primary" style="width:auto; margin:0; padding:9px 12px;" data-action="open-admin-camp" data-index="${index}">Inspect</button>
            </div>
        `;
    }).join('') + more;
}

function openAdminCamp(index) {
    if (!requireAdminConsoleAccess()) return;
    const camp = app.adminCamps[index];
    if (!camp) return;
    app.selectedAdminCamp = camp;
    document.getElementById('adminCampTitle').innerText = camp.name || 'Unnamed camp';
    document.getElementById('adminCampMeta').innerHTML = `
        <div>ID: ${app.escapeHtml(camp.id)}</div>
        <div>Owner UID: ${app.escapeHtml(camp.createdBy || 'Missing')}</div>
        <div>Owner email: ${app.escapeHtml(camp.createdByEmail || 'Not recorded')}</div>
        <div>Location: ${app.escapeHtml(camp.location || 'Not recorded')}</div>
        <div>Created: ${app.escapeHtml(camp.createdAt ? new Date(Number(camp.createdAt)).toLocaleString() : 'Not recorded')}</div>
    `;
    document.getElementById('adminCampDetailStatus').innerText = 'Loading patient and queue records…';
    document.getElementById('adminCampPatients').innerHTML = '';
    document.getElementById('adminCampQueue').innerHTML = '';
    app.showScreen('admin-camp-detail');

    const { collection, getDocs } = window.firebaseFns;
    Promise.all([
        getDocs(collection(window.firebaseDb, 'camps', camp.id, 'patients')),
        getDocs(collection(window.firebaseDb, 'camps', camp.id, 'queue'))
    ]).then(([patientSnapshot, queueSnapshot]) => {
        if (!app.selectedAdminCamp || app.selectedAdminCamp.id !== camp.id) return;
        document.getElementById('adminCampDetailStatus').innerText =
            `${patientSnapshot.size} patient record(s), ${queueSnapshot.size} queue record(s).`;

        app.adminCampRecords = app.adminCampRecords || {};
    app.adminCampRecords[camp.id] = {
        patients: patientSnapshot.docs.map((d) => ({ id: d.id, data: d.data() })),
        queue: queueSnapshot.docs.map((d) => ({ id: d.id, data: d.data() }))
    };
    const patientHtml = patientSnapshot.docs.map((recordDoc) => {
        const record = maskRecord(recordDoc.data());
        const name = record.name || record.patientName || record.patientId || recordDoc.id;
        const summary = `${name}${record.age != null ? ` · ${record.age} years` : ''} · ${recordDoc.id}`;
        const preId = `admin-patient-${camp.id}-${recordDoc.id}`;
        return `<details class="list-item" style="display:block;"><summary style="cursor:pointer;">${app.escapeHtml(summary)}</summary><pre id="${app.escapeHtml(preId)}" style="white-space:pre-wrap; overflow-wrap:anywhere; font-size:11px; color:var(--text-secondary); margin-top:12px;">${app.escapeHtml(JSON.stringify(record, null, 2))}</pre><button class="btn-primary" data-action="reveal-admin-record" data-camp="${app.escapeHtml(camp.id)}" data-collection="patients" data-record="${app.escapeHtml(recordDoc.id)}">Reveal sensitive fields</button></details>`;
    }).join('');
    document.getElementById('adminCampPatients').innerHTML = patientHtml ||
        '<p style="font-size:13px; color:var(--text-secondary);">No patient records.</p>';

    const queueHtml = queueSnapshot.docs.map((recordDoc) => {
        const record = maskRecord(recordDoc.data());
        const summary = `Token ${record.tokenNumber || '?'} · ${record.patientName || record.patientId || recordDoc.id} · ${record.status || 'unknown'}`;
        const preId = `admin-queue-${camp.id}-${recordDoc.id}`;
        return `<details class="list-item" style="display:block;"><summary style="cursor:pointer;">${app.escapeHtml(summary)}</summary><pre id="${app.escapeHtml(preId)}" style="white-space:pre-wrap; overflow-wrap:anywhere; font-size:11px; color:var(--text-secondary); margin-top:12px;">${app.escapeHtml(JSON.stringify(record, null, 2))}</pre><button class="btn-primary" data-action="reveal-admin-record" data-camp="${app.escapeHtml(camp.id)}" data-collection="queue" data-record="${app.escapeHtml(recordDoc.id)}">Reveal sensitive fields</button></details>`;
    }).join('');
    document.getElementById('adminCampQueue').innerHTML = queueHtml ||
        '<p style="font-size:13px; color:var(--text-secondary);">No queue records.</p>';
    }).catch((error) => {
        console.warn('Admin camp inspection failed:', error.code || error);
        document.getElementById('adminCampDetailStatus').innerText =
            error.code === 'permission-denied'
                ? 'Access denied. Confirm the admin claim is assigned and Firestore rules are deployed.'
                : 'Could not load camp records. Check connectivity and try again.';
    });
}

function loadAdminPersonalPatients() {
    if (!requireAdminConsoleAccess()) return;
    const status = document.getElementById('adminPatientStatus');
    status.innerText = 'Loading personal patient records…';
    app.adminPatientCursor = null;
    app.adminPersonalPatients = [];
    const button = document.querySelector('[data-action="load-admin-personal-patients"]');
    setConsoleBusy(button, true, 'Loading records…');
    loadPersonalPatientsPage().then((page) => {
        app.adminPersonalPatients = page.records;
        app.adminPatientCursor = page.nextCursor;
        status.innerText = `${app.adminPersonalPatients.length} personal patient record(s) loaded (best-effort).`;
        renderAdminPersonalPatients();
    }).catch((error) => {
        console.warn('Admin personal-record lookup failed:', error.code || error);
        status.innerText = error.code === 'permission-denied'
            ? 'Access denied. Confirm the admin claim is assigned and Firestore rules are deployed.'
            : 'Could not load personal records. Check connectivity and try again.';
    }).finally(() => {
        setConsoleBusy(document.querySelector('[data-action="load-admin-personal-patients"]'), false);
    });
}

function loadMoreAdminPersonalPatients() {
    if (!requireAdminConsoleAccess() || !app.adminPatientCursor) return;
    loadPersonalPatientsPage(app.adminPatientCursor).then((page) => {
        const known = new Set(app.adminPersonalPatients.map((record) => `${record.uid}/${record.id}`));
        app.adminPersonalPatients.push(...page.records.filter((record) => !known.has(`${record.uid}/${record.id}`)));
        app.adminPatientCursor = page.nextCursor;
        document.getElementById('adminPatientStatus').innerText =
            `${app.adminPersonalPatients.length} personal patient record(s) loaded (best-effort).`;
        renderAdminPersonalPatients();
    }).catch((error) => {
        document.getElementById('adminPatientStatus').innerText = 'Could not load more records. ' + (error.message || '');
    });
}

function renderAdminPersonalPatients() {
    const list = document.getElementById('adminPersonalPatientsList');
    if (!list) return;
    const queryText = (document.getElementById('adminPatientSearch').value || '').trim().toLowerCase();
    const filtered = app.adminPersonalPatients.filter((record) =>
        `${record.uid} ${record.id} ${JSON.stringify(record.data)}`.toLowerCase().includes(queryText)
    );

    if (filtered.length === 0) {
        list.innerHTML = app.adminPersonalPatients.length
            ? '<p style="text-align:center; color:var(--text-secondary); margin:18px 0;">No matching personal records.</p>'
            : '';
        return;
    }

    list.innerHTML = filtered.map((record) => {
        const masked = maskRecord(record.data);
        const index = app.adminPersonalPatients.indexOf(record);
        const name = masked.name || record.id;
        return `<details class="list-item" style="display:block;"><summary style="cursor:pointer;">${app.escapeHtml(name)} · Account ${app.escapeHtml(record.uid)} · ${app.escapeHtml(record.id)}</summary><pre id="admin-personal-${index}" style="white-space:pre-wrap; overflow-wrap:anywhere; font-size:11px; color:var(--text-secondary); margin-top:12px;">${app.escapeHtml(JSON.stringify(masked, null, 2))}</pre><button class="btn-primary" data-action="reveal-admin-personal-record" data-index="${index}">Reveal sensitive fields</button></details>`;
    }).join('');
    const more = app.adminPatientCursor
        ? '<button class="btn-primary" data-action="load-more-admin-personal-patients">Load more records</button>'
        : '';
    list.innerHTML = list.innerHTML + more;
}

// Inline spinner while a console request runs; the label is restored afterwards.
function setConsoleBusy(button, busy, label) {
    if (!button) return;
    if (busy) {
        button.dataset.idleLabel = button.textContent;
        button.textContent = label || 'Working…';
        button.classList.add('is-busy');
        button.setAttribute('aria-busy', 'true');
        button.disabled = true;
        return;
    }
    button.classList.remove('is-busy');
    button.removeAttribute('aria-busy');
    button.textContent = button.dataset.idleLabel || button.textContent;
    button.disabled = false;
    button.classList.add('is-done');
    setTimeout(() => button.classList.remove('is-done'), 320);
}

function deleteAdminCampSubcollection(campId, collectionName) {
    const { collection, getDocs, writeBatch } = window.firebaseFns;
    return getDocs(collection(window.firebaseDb, 'camps', campId, collectionName)).then((snapshot) => {
        const documents = snapshot.docs;
        let offset = 0;

        function deleteNextBatch() {
            if (offset >= documents.length) return Promise.resolve();
            const batch = writeBatch(window.firebaseDb);
            documents.slice(offset, offset + 400).forEach((recordDoc) => batch.delete(recordDoc.ref));
            offset += 400;
            return batch.commit().then(deleteNextBatch);
        }

        return deleteNextBatch();
    });
}

function revealAdminRecord(dataset) {
    const campId = dataset.camp;
    const collectionName = dataset.collection;
    const recordId = dataset.record;
    const entry = app.adminCampRecords
        && app.adminCampRecords[campId]
        && app.adminCampRecords[campId][collectionName]
        && app.adminCampRecords[campId][collectionName].find((item) => item.id === recordId);
    if (!entry) return;
    const pre = document.getElementById(`admin-${collectionName === 'patients' ? 'patient' : 'queue'}-${campId}-${recordId}`);
    if (pre) pre.innerText = JSON.stringify(entry.data, null, 2);
}

function revealAdminPersonalRecord(index) {
    const record = app.adminPersonalPatients[index];
    if (!record) return;
    const pre = document.getElementById(`admin-personal-${index}`);
    if (pre) pre.innerText = JSON.stringify(record.data, null, 2);
}

function deleteSelectedAdminCamp() {
    if (!requireAdminConsoleAccess() || !app.selectedAdminCamp) return;
    const camp = app.selectedAdminCamp;
    const campName = camp.name || 'Unnamed camp';
    const typed = (document.getElementById('adminCampDeleteName').value || '').trim();
    if (typed !== campName) {
        alert('Type the camp name exactly to confirm deletion.');
        return;
    }
    if (!confirm(`Permanently delete "${campName}" (${camp.id}), including every patient and queue record? This cannot be undone.`)) return;

    const button = document.querySelector('[data-action="delete-selected-admin-camp"]');
    setConsoleBusy(button, true, 'Deleting camp and records…');
    document.getElementById('adminCampDetailStatus').innerText = 'Refreshing credentials, then deleting patient records, queue records, and the camp…';
    deleteCamp(camp.id, typed).then(() => {
        if (app.activeCamp && app.activeCamp.id === camp.id) {
            app.activeCamp = null;
            app.members = [];
            app.currentPatientId = null;
            localStorage.removeItem('active_camp');
            localStorage.setItem('medtech_members', '[]');
            app.renderCampBanner();
            app.renderDashboard();
        }
        app.adminCamps = app.adminCamps.filter((item) => item.id !== camp.id);
        app.selectedAdminCamp = null;
        document.getElementById('adminCampStatus').innerText = 'Camp and its patient/queue records were deleted. Audit entry written (best effort).';
        app.showScreen('admin-console');
        renderAdminCamps();
    }).catch((error) => {
        console.warn('Admin camp deletion failed:', error.code || error);
        document.getElementById('adminCampDetailStatus').innerText =
            error.message || 'Deletion stopped before completion. The camp may still exist; refresh and retry.';
    }).finally(() => {
        setConsoleBusy(button, false);
    });
}

// Register this file's actions with the shared registry (see js/ui.js).
// app.js installs the single delegated listener; admin actions live here.
window.MedTech.registerActions({
    'open-admin-console': () => openAdminConsole(),
    'load-admin-camps': () => loadAdminCamps(),
    'load-more-admin-camps': () => loadMoreAdminCamps(),
    'load-more-admin-personal-patients': () => loadMoreAdminPersonalPatients(),
    'reveal-admin-record': (dataset) => revealAdminRecord(dataset),
    'reveal-admin-personal-record': (dataset) => revealAdminPersonalRecord(Number(dataset.index)),
    'render-admin-camps': () => renderAdminCamps(),
    'load-admin-personal-patients': () => loadAdminPersonalPatients(),
    'render-admin-personal-patients': () => renderAdminPersonalPatients(),
    'open-admin-camp': (dataset) => openAdminCamp(Number(dataset.index)),
    'delete-selected-admin-camp': () => deleteSelectedAdminCamp(),
});
