// Classic (deferred) script loaded after the app.js module. Everything shared
// with app.js comes from the single `window.MedTech` namespace; nothing here
// declares globals that app.js depends on.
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
    const { collection, getDocs } = window.firebaseFns;

    getDocs(collection(window.firebaseDb, 'camps'))
        .then((snapshot) => {
            app.adminCamps = snapshot.docs.map((campDoc) => ({
                ...campDoc.data(),
                id: campDoc.id
            }));
            app.adminCamps.sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
            status.innerText = `${app.adminCamps.length} camp(s) found.`;
            renderAdminCamps();
        })
        .catch((error) => {
            console.warn('Admin camp lookup failed:', error.code || error);
            status.innerText = error.code === 'permission-denied'
                ? 'Access denied. Confirm the admin claim is assigned and Firestore rules are deployed.'
                : 'Could not load camps. Check connectivity and try again.';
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

    list.innerHTML = filtered.map((camp) => {
        const index = app.adminCamps.indexOf(camp);
        const owner = camp.createdByEmail || camp.createdBy || 'Unknown owner';
        const location = camp.location || 'No location recorded';
        return `
            <div class="list-item" style="align-items:flex-start; gap:12px;">
                <div style="min-width:0; flex:1;">
                    <h4 style="color:white; margin-bottom:5px;">${app.escapeHtml(camp.name || 'Unnamed camp')}</h4>
                    <div style="font-size:12px; color:var(--text-secondary);">${app.escapeHtml(location)}</div>
                    <div style="font-size:11px; color:var(--text-secondary); margin-top:5px;">ID: ${app.escapeHtml(camp.id)}</div>
                    <div style="font-size:11px; color:var(--text-secondary);">Owner: ${app.escapeHtml(owner)}</div>
                    <div style="font-size:11px; color:var(--text-secondary);">${app.escapeHtml(camp.patientCount || 0)} patient(s) · ${app.escapeHtml(camp.date || 'Date unknown')}</div>
                </div>
                <button class="btn-primary" style="width:auto; margin:0; padding:9px 12px;" data-action="open-admin-camp" data-index="${index}">Inspect</button>
            </div>
        `;
    }).join('');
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

        const patientHtml = patientSnapshot.docs.map((recordDoc) => {
            const record = recordDoc.data();
            const name = record.name || record.patientName || record.patientId || recordDoc.id;
            const summary = `${name}${record.age != null ? ` · ${record.age} years` : ''} · ${recordDoc.id}`;
            return `<details class="list-item" style="display:block;"><summary style="cursor:pointer;">${app.escapeHtml(summary)}</summary><pre style="white-space:pre-wrap; overflow-wrap:anywhere; font-size:11px; color:var(--text-secondary); margin-top:12px;">${app.escapeHtml(JSON.stringify(record, null, 2))}</pre></details>`;
        }).join('');
        document.getElementById('adminCampPatients').innerHTML = patientHtml ||
            '<p style="font-size:13px; color:var(--text-secondary);">No patient records.</p>';

        const queueHtml = queueSnapshot.docs.map((recordDoc) => {
            const record = recordDoc.data();
            const summary = `Token ${record.tokenNumber || '?'} · ${record.patientName || record.patientId || recordDoc.id} · ${record.status || 'unknown'}`;
            return `<details class="list-item" style="display:block;"><summary style="cursor:pointer;">${app.escapeHtml(summary)}</summary><pre style="white-space:pre-wrap; overflow-wrap:anywhere; font-size:11px; color:var(--text-secondary); margin-top:12px;">${app.escapeHtml(JSON.stringify(record, null, 2))}</pre></details>`;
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
    const { collectionGroup, getDocs } = window.firebaseFns;

    getDocs(collectionGroup(window.firebaseDb, 'patients'))
        .then((snapshot) => {
            app.adminPersonalPatients = snapshot.docs
                .map((recordDoc) => {
                    const path = recordDoc.ref.path.split('/');
                    if (path.length !== 4 || path[0] !== 'users' || path[2] !== 'patients') return null;
                    return {
                        uid: path[1],
                        id: recordDoc.id,
                        data: recordDoc.data()
                    };
                })
                .filter(Boolean);
            status.innerText = `${app.adminPersonalPatients.length} personal patient record(s) loaded.`;
            renderAdminPersonalPatients();
        })
        .catch((error) => {
            console.warn('Admin personal-record lookup failed:', error.code || error);
            status.innerText = error.code === 'permission-denied'
                ? 'Access denied. Confirm the admin claim is assigned and Firestore rules are deployed.'
                : 'Could not load personal records. Check connectivity and try again.';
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
        const name = record.data.name || record.data.patientName || record.id;
        return `<details class="list-item" style="display:block;"><summary style="cursor:pointer;">${app.escapeHtml(name)} · Account ${app.escapeHtml(record.uid)} · ${app.escapeHtml(record.id)}</summary><pre style="white-space:pre-wrap; overflow-wrap:anywhere; font-size:11px; color:var(--text-secondary); margin-top:12px;">${app.escapeHtml(JSON.stringify(record.data, null, 2))}</pre></details>`;
    }).join('');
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

function deleteSelectedAdminCamp() {
    if (!requireAdminConsoleAccess() || !app.selectedAdminCamp) return;
    const camp = app.selectedAdminCamp;
    const campName = camp.name || 'Unnamed camp';
    if (!confirm(`Permanently delete "${campName}" (${camp.id}), including every patient and queue record? This cannot be undone.`)) return;

    document.getElementById('adminCampDetailStatus').innerText = 'Deleting patient records, queue records, then the camp…';
    const { collection, doc, deleteDoc } = window.firebaseFns;
    deleteAdminCampSubcollection(camp.id, 'patients')
        .then(() => deleteAdminCampSubcollection(camp.id, 'queue'))
        .then(() => deleteDoc(doc(collection(window.firebaseDb, 'camps'), camp.id)))
        .then(() => {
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
            document.getElementById('adminCampStatus').innerText = 'Camp and its patient/queue records were deleted.';
            app.showScreen('admin-console');
            renderAdminCamps();
        })
        .catch((error) => {
            console.warn('Admin camp deletion failed:', error.code || error);
            document.getElementById('adminCampDetailStatus').innerText =
                'Deletion stopped before completion. The camp may still exist; refresh and retry after resolving the issue.';
        });
}

// Register this file's actions with the shared registry (see js/ui.js).
// app.js installs the single delegated listener; admin actions live here.
window.MedTech.registerActions({
    'open-admin-console': () => openAdminConsole(),
    'load-admin-camps': () => loadAdminCamps(),
    'render-admin-camps': () => renderAdminCamps(),
    'load-admin-personal-patients': () => loadAdminPersonalPatients(),
    'render-admin-personal-patients': () => renderAdminPersonalPatients(),
    'open-admin-camp': (dataset) => openAdminCamp(Number(dataset.index)),
    'delete-selected-admin-camp': () => deleteSelectedAdminCamp(),
});
