import { auth, signInEmail, signInGoogle, signOutAdmin, watchAuth } from './firebase.js';
import { deleteCamp, listAuditLogs, listCamps, listPersonalPatients, loadCampRecords, logAudit } from './data.js';
import { escapeHtml, formatDate, maskRecord, matchesCamp, summarizeCamps, validateDeleteName } from './helpers.js';
import { revealThemeFrom } from './theme-transition.js';

const THEME_KEY = 'medtech-admin-theme';
const $ = (id) => document.getElementById(id);
const state = {
    user: null,
    camps: [],
    selected: null,
    records: { patients: [], queue: [] },
    personal: [],
    audits: [],
    revealed: new Set(),
    campQuery: '',
    personalQuery: '',
    loadingCamps: false,
    loadingPersonal: false,
    loadingAudits: false,
    personalLoaded: false,
    auditsLoaded: false,
    deleteInFlight: false
};

function setText(id, value) {
    const node = $(id);
    if (node) node.textContent = String(value);
}

function setStatus(id, message, tone = '') {
    const node = $(id);
    if (!node) return;
    node.textContent = String(message || '');
    node.classList.toggle('is-error', tone === 'error');
    node.classList.toggle('is-success', tone === 'success');
}

function friendlyError(error) {
    const code = String((error && error.code) || '');
    if (code.includes('permission-denied')) return 'Firestore denied this request. Confirm the admin claim and that the current security rules are deployed.';
    if (code.includes('unauthenticated')) return 'Your session expired. Sign in again.';
    if (code.includes('unavailable')) return 'Firestore is unreachable. Check your connection and try again.';
    if (code.includes('failed-precondition')) return 'Firestore needs an index for this query. Check the browser console for the create-index link.';
    if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) return 'The email or password is incorrect.';
    if (code.includes('too-many-requests')) return 'Too many attempts. Wait a moment and try again.';
    if (code.includes('popup-closed-by-user')) return 'Google sign-in was closed before it finished.';
    if (code.includes('popup-blocked')) return 'The browser blocked the Google sign-in window. Allow popups and try again.';
    if (code.includes('unauthorized-domain')) {
        const origin = globalThis.location ? globalThis.location.origin : 'this address';
        return `${origin} is not an authorized domain for Google sign-in. Add it under Authentication > Settings > Authorized domains, or sign in with email and password.`;
    }
    if (code.includes('operation-not-allowed')) return 'This sign-in method is not enabled in Firebase Authentication.';
    if (code.includes('internal-error')) return 'Google sign-in could not start. Reload the page, allow popups, or use email and password.';
    return (error && error.message) || 'Something went wrong. Try again.';
}

function setAuthMessage(message, tone = 'error') {
    const node = $('authMessage');
    if (!node) return;
    node.textContent = String(message || '');
    node.classList.toggle('is-info', tone === 'info');
}

function showView(id, show) {
    const node = $(id);
    if (!node) return;
    const shouldShow = Boolean(show);
    node.classList.remove('is-leaving');
    node.classList.toggle('is-entering', shouldShow);
    node.hidden = !shouldShow;
}

function showAuth() {
    showView('appView', false);
    showView('authView', true);
}

function showApp() {
    showView('authView', false);
    showView('appView', true);
}

function pulseButton(button) {
    if (!button || !button.classList) return;
    button.classList.remove('is-done');
    void button.offsetWidth;
    button.classList.add('is-done');
    setTimeout(() => button.classList.remove('is-done'), 320);
}

function setBusy(button, busy, label) {
    if (!button) return;
    if (busy) {
        button.dataset.idleHtml = button.innerHTML;
        button.textContent = label;
        button.classList.remove('is-done');
        button.classList.add('is-busy');
        button.setAttribute('aria-busy', 'true');
        button.disabled = true;
    } else {
        if (button.dataset.idleHtml) button.innerHTML = button.dataset.idleHtml;
        button.classList.remove('is-busy');
        button.removeAttribute('aria-busy');
        button.disabled = false;
        pulseButton(button);
    }
}

function skeleton(rows = 4) {
    return '<div class="skeleton">' + Array.from({ length: rows }, () => '<div class="skeleton-row"></div>').join('') + '</div>';
}

function emptyState(title, body, icon = 'i-camp') {
    return '<div class="empty-state"><span class="empty-icon"><svg class="icon"><use href="#' + icon + '"></use></svg></span><strong>' + escapeHtml(title) + '</strong><p>' + escapeHtml(body) + '</p></div>';
}

function statusBadge(status) {
    const normalized = String(status || 'active').toLowerCase().replace(/[^a-z-]/g, '') || 'active';
    const label = normalized === 'in-consultation' ? 'In consultation' : normalized.replace(/-/g, ' ');
    return '<span class="status-badge status-' + normalized + '">' + escapeHtml(label) + '</span>';
}

function formatWhen(value) {
    const date = new Date(Number(value));
    if (Number.isNaN(date.getTime())) return 'Unknown time';
    return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function patientMeta(record) {
    return [
        record.age !== undefined && record.age !== null ? 'Age ' + record.age : '',
        record.sex || '',
        record.dob ? 'DOB ' + record.dob : ''
    ].filter(Boolean).join(' • ');
}

function writeTheme(theme) {
    const resolved = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = resolved;
    try { localStorage.setItem(THEME_KEY, resolved); } catch (error) { /* local storage can be unavailable */ }
    const button = $('themeButton');
    if (!button) return;
    const use = button.querySelector('use');
    if (use) use.setAttribute('href', resolved === 'dark' ? '#i-sun' : '#i-moon');
    button.setAttribute('aria-label', resolved === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
}

// Applies a theme. `origin` (the control that asked for it) is where the new
// palette spreads from; without it the switch happens immediately.
function applyTheme(theme, origin = null) {
    if (origin) {
        revealThemeFrom({ origin, swap: () => writeTheme(theme) });
        return;
    }
    writeTheme(theme);
}

function initialTheme() {
    try {
        const saved = localStorage.getItem(THEME_KEY);
        if (saved === 'dark' || saved === 'light') return saved;
    } catch (error) { /* ignore */ }
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

let toastTimer = null;
let toastCloseTimer = null;
function showToast(message, isError = false) {
    const node = $('toast');
    if (!node) return;
    clearTimeout(toastTimer);
    clearTimeout(toastCloseTimer);
    node.classList.remove('is-closing');
    node.textContent = String(message);
    node.classList.toggle('is-error', Boolean(isError));
    node.hidden = false;
    toastTimer = setTimeout(() => {
        node.classList.add('is-closing');
        toastCloseTimer = setTimeout(() => {
            node.hidden = true;
            node.classList.remove('is-closing');
        }, 180);
    }, 4200);
}

function renderCampMetrics() {
    const summary = summarizeCamps(state.camps);
    setText('metricCamps', summary.total);
    setText('metricActive', summary.active);
    setText('metricPatients', summary.patients);
    setText('metricEnded', summary.ended);
    setText('heroCampCount', summary.total);
}

function renderCampList() {
    if (!state.camps.length) {
        $('campList').innerHTML = emptyState('No camps have been created', 'Create a camp in the MedTech app and refresh this page.', 'i-camp');
        setText('campCount', '0 camps');
        return;
    }
    const filtered = state.camps.filter((camp) => matchesCamp(camp, state.campQuery));
    setText('campCount', filtered.length === state.camps.length
        ? state.camps.length + ' camps loaded'
        : filtered.length + ' of ' + state.camps.length + ' camps match');
    if (!filtered.length) {
        $('campList').innerHTML = emptyState('No matching camps', 'Try a different camp name, place, ID, or owner.', 'i-search');
        return;
    }
    $('campList').innerHTML = filtered.map((camp) => {
        const status = camp.status === 'ended' ? 'ended' : 'active';
        const patients = Math.max(0, Number(camp.patientCount) || 0);
        return '<button class="camp-row" type="button" data-camp-id="' + escapeHtml(camp.id) + '">'
            + '<span class="camp-name"><strong>' + escapeHtml(camp.name || 'Untitled camp') + '</strong><span>' + escapeHtml(camp.id) + '</span></span>'
            + '<span class="camp-cell camp-date"><strong>' + escapeHtml(formatDate(camp.createdAt || camp.startedAt)) + '</strong><small>' + escapeHtml(camp.location || 'Not specified') + '</small></span>'
            + '<span class="camp-cell camp-owner"><strong>' + escapeHtml(camp.createdByEmail || camp.createdBy || 'Unknown owner') + '</strong><small>Created by</small></span>'
            + '<span class="camp-status-cell">' + statusBadge(status) + '</span>'
            + '<span class="camp-number"><strong>' + patients + '</strong><span>patients</span></span>'
            + '<span class="camp-chevron"><svg class="icon"><use href="#i-chevron-down"></use></svg></span>'
            + '</button>';
    }).join('');
}

async function refreshCamps() {
    if (state.loadingCamps) return;
    state.loadingCamps = true;
    const button = $('refreshCamps');
    if (button) {
        button.disabled = true;
        button.classList.add('is-busy');
        button.setAttribute('aria-busy', 'true');
    }
    setStatus('campStatus', 'Refreshing camps…');
    $('campList').innerHTML = skeleton(5);
    try {
        state.camps = await listCamps();
        renderCampMetrics();
        renderCampList();
        const capNote = state.camps.length >= 200 ? ' Showing the newest 200; search filters locally.' : ' Search filters locally.';
        setStatus('campStatus', state.camps.length + ' camps loaded.' + capNote, 'success');
        if (state.selected) {
            const fresh = state.camps.find((camp) => camp.id === state.selected.id);
            if (fresh) {
                state.selected = fresh;
                renderDetailHead();
            }
        }
    } catch (error) {
        $('campList').innerHTML = emptyState('Could not load camps', friendlyError(error), 'i-alert');
        setStatus('campStatus', friendlyError(error), 'error');
        setText('campCount', 'Load failed');
    } finally {
        state.loadingCamps = false;
        if (button) {
            button.disabled = false;
            button.classList.remove('is-busy');
            button.removeAttribute('aria-busy');
        }
    }
}

function renderDetailHead() {
    const camp = state.selected;
    if (!camp) return;
    setText('detailName', camp.name || 'Untitled camp');
    setText('detailMeta', [camp.location || 'Not specified', 'Created ' + formatDate(camp.createdAt || camp.startedAt), camp.createdByEmail || camp.createdBy || 'Unknown owner'].join(' • '));
    const badge = $('detailStatus');
    if (badge) {
        badge.textContent = camp.status === 'ended' ? 'Ended' : 'Active';
        badge.className = 'status-badge ' + (camp.status === 'ended' ? 'status-ended' : 'status-active');
    }
    setText('detailPatientsCount', state.records.patients.length);
    setText('detailQueueCount', state.records.queue.length);
    setText('detailLastToken', Math.max(0, Number(camp.lastToken) || 0));
    setText('deleteCampNameHint', camp.name || 'the camp name');
    const input = $('deleteCampName');
    if (input) input.placeholder = camp.name || 'Camp name';
    const recordsLoaded = state.records.patients.length || state.records.queue.length;
    setText('deleteCampSummary', recordsLoaded
        ? 'This permanently deletes ' + state.records.patients.length + ' patient record(s) and ' + state.records.queue.length + ' queue record(s), then the camp itself.'
        : 'This permanently removes the camp and all of its patient and queue records.');
    updateDeleteButton();
}

function updateDeleteButton() {
    const button = $('deleteCampButton');
    const input = $('deleteCampName');
    if (!button || !input || !state.selected) return;
    button.disabled = state.deleteInFlight || !validateDeleteName(state.selected.name, input.value);
}

function renderPatientRecord(record) {
    const key = 'patient:' + record.id;
    const revealed = state.revealed.has(key);
    const masked = maskRecord(record);
    const name = revealed ? record.name : masked.name;
    const phone = revealed ? record.phone : masked.phone;
    const notes = revealed ? (record.notes || record.doctorNotes) : (masked.notes || masked.doctorNotes);
    return '<article class="record">'
        + '<div class="record-main"><strong>' + escapeHtml(name || 'Unnamed patient') + '</strong><span>' + escapeHtml(patientMeta(record) || 'No age or sex recorded') + '</span></div>'
        + '<div class="record-field"><strong>Phone</strong><span>' + escapeHtml(phone || 'Not recorded') + '</span></div>'
        + '<div class="record-field"><strong>Notes</strong><span>' + escapeHtml(notes || 'No notes') + '</span></div>'
        + '<button class="reveal-btn" type="button" data-reveal-key="' + escapeHtml(key) + '">' + (revealed ? 'Hide' : 'Reveal') + '</button>'
        + '</article>';
}

function renderQueueRecord(record) {
    const key = 'queue:' + record.id;
    const revealed = state.revealed.has(key);
    const masked = maskRecord(record);
    const name = revealed ? record.patientName : masked.patientName;
    const status = String(record.status || 'waiting');
    return '<article class="record">'
        + '<div class="record-main"><strong>' + escapeHtml(name || 'Unknown patient') + '</strong><span>Token #' + escapeHtml(record.tokenNumber || '—') + '</span></div>'
        + '<div class="record-field"><strong>Token</strong><span>' + escapeHtml(record.tokenNumber || '—') + '</span></div>'
        + '<div class="record-field"><strong>Status</strong><span>' + statusBadge(status) + '</span></div>'
        + '<button class="reveal-btn" type="button" data-reveal-key="' + escapeHtml(key) + '">' + (revealed ? 'Hide' : 'Reveal') + '</button>'
        + '</article>';
}

function renderDetailRecords() {
    const camp = state.selected;
    if (!camp) return;
    $('detailPatients').innerHTML = state.records.patients.length
        ? state.records.patients.map(renderPatientRecord).join('')
        : emptyState('No patients registered', 'Registrations made in the app will appear here after refreshing.', 'i-users');
    $('detailQueue').innerHTML = state.records.queue.length
        ? state.records.queue.slice().sort((left, right) => Number(left.tokenNumber || 0) - Number(right.tokenNumber || 0)).map(renderQueueRecord).join('')
        : emptyState('No one in the queue', 'Queue entries created for this camp will appear here.', 'i-users');
    setText('detailPatientsCount', state.records.patients.length);
    setText('detailQueueCount', state.records.queue.length);
    renderDetailHead();
}

async function openCamp(campId) {
    const camp = state.camps.find((item) => item.id === campId);
    if (!camp) return;
    state.selected = camp;
    state.records = { patients: [], queue: [] };
    state.revealed.clear();
    showView('campsView', false);
    showView('personalView', false);
    showView('auditView', false);
    showView('campDetailView', true);
    document.querySelectorAll('.nav-item').forEach((item) => item.classList.toggle('is-active', item.dataset.view === 'camps'));
    setText('pageEyebrow', 'Camp operations');
    setText('pageTitle', 'Camp review');
    $('deleteCampName').value = '';
    $('deleteCampName').placeholder = camp.name || 'Camp name';
    setStatus('deleteCampMessage', '');
    setStatus('detailStatusLine', 'Loading patient and queue records…');
    $('detailPatients').innerHTML = skeleton(3);
    $('detailQueue').innerHTML = skeleton(2);
    renderDetailHead();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    try {
        const records = await loadCampRecords(camp.id);
        if (state.selected !== camp) return;
        state.records = records;
        renderDetailRecords();
        setStatus('detailStatusLine', records.patients.length + ' patient record(s) and ' + records.queue.length + ' queue record(s) loaded.', 'success');
    } catch (error) {
        if (state.selected !== camp) return;
        $('detailPatients').innerHTML = emptyState('Could not load records', friendlyError(error), 'i-alert');
        $('detailQueue').innerHTML = '';
        setStatus('detailStatusLine', friendlyError(error), 'error');
    }
}

function switchView(view) {
    state.selected = null;
    state.revealed.clear();
    const pages = { camps: ['Workspace', 'Camps'], personal: ['Records', 'Personal patients'], audit: ['Accountability', 'Audit log'] };
    const copy = pages[view] || pages.camps;
    setText('pageEyebrow', copy[0]);
    setText('pageTitle', copy[1]);
    showView('campsView', view === 'camps');
    showView('campDetailView', false);
    showView('personalView', view === 'personal');
    showView('auditView', view === 'audit');
    document.querySelectorAll('.nav-item').forEach((item) => item.classList.toggle('is-active', item.dataset.view === view));
    if (view === 'camps') {
        renderCampMetrics();
        renderCampList();
    }
    if (view === 'personal' && !state.personalLoaded) loadPersonal();
    if (view === 'audit' && !state.auditsLoaded) loadAudit();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderPersonalList() {
    const query = state.personalQuery.trim().toLowerCase();
    const filtered = state.personal.filter((record) => !query || [record.name, record.id, record.uid, record.phone].some((value) => String(value || '').toLowerCase().includes(query)));
    setText('personalCount', state.personalLoaded ? filtered.length + ' of ' + state.personal.length + ' records' : 'Not loaded yet');
    if (!state.personalLoaded) {
        $('personalList').innerHTML = emptyState('Records not loaded', 'Reload to fetch personal patient records across all accounts.', 'i-users');
        return;
    }
    if (!filtered.length) {
        $('personalList').innerHTML = emptyState('No matching records', 'Try a different patient name, record ID, or account UID.', 'i-search');
        return;
    }
    $('personalList').innerHTML = filtered.map((record) => {
        const key = 'personal:' + record.uid + ':' + record.id;
        const revealed = state.revealed.has(key);
        const masked = maskRecord(record);
        const name = revealed ? record.name : masked.name;
        const phone = revealed ? record.phone : masked.phone;
        return '<article class="record">'
            + '<div class="record-main"><strong>' + escapeHtml(name || 'Unnamed patient') + '</strong><span>' + escapeHtml([patientMeta(record), record.uid].filter(Boolean).join(' • ') || record.id) + '</span></div>'
            + '<div class="record-field"><strong>Account</strong><span>' + escapeHtml(record.uid) + '</span></div>'
            + '<div class="record-field"><strong>Phone</strong><span>' + escapeHtml(phone || 'Not recorded') + '</span></div>'
            + '<button class="reveal-btn" type="button" data-reveal-key="' + escapeHtml(key) + '">' + (revealed ? 'Hide' : 'Reveal') + '</button>'
            + '</article>';
    }).join('');
}

async function loadPersonal() {
    if (state.loadingPersonal) return;
    state.loadingPersonal = true;
    const button = $('loadPersonal');
    setBusy(button, true, 'Loading…');
    setStatus('personalStatus', 'Loading personal records…');
    $('personalList').innerHTML = skeleton(4);
    try {
        state.personal = await listPersonalPatients();
        state.personalLoaded = true;
        renderPersonalList();
        setStatus('personalStatus', state.personal.length + ' records loaded.', 'success');
        try {
            await logAudit('personal_patients.list', {
                targetPath: 'collectionGroup/patients',
                metadata: { count: state.personal.length }
            });
        } catch (error) {
            console.warn('Audit log write failed (best effort):', error);
        }
    } catch (error) {
        $('personalList').innerHTML = emptyState('Could not load records', friendlyError(error), 'i-alert');
        setStatus('personalStatus', friendlyError(error), 'error');
        setText('personalCount', 'Load failed');
    } finally {
        state.loadingPersonal = false;
        setBusy(button, false, '');
    }
}

function auditLabel(entry) {
    if (entry.action === 'camp.delete') return 'Camp deleted';
    if (entry.action === 'personal_patients.list') return 'Personal records viewed';
    return String(entry.action || 'Admin action').replace(/[._]/g, ' ');
}

function renderAuditList() {
    setText('auditCount', state.auditsLoaded ? state.audits.length + ' recent entries' : 'Not loaded yet');
    if (!state.auditsLoaded) {
        $('auditList').innerHTML = emptyState('Activity not loaded', 'Reload to fetch the most recent administrator actions.', 'i-audit');
        return;
    }
    if (!state.audits.length) {
        $('auditList').innerHTML = emptyState('No audit entries yet', 'Deletions and administrative list actions will appear here.', 'i-audit');
        return;
    }
    $('auditList').innerHTML = state.audits.map((entry) => {
        const detail = entry.action === 'camp.delete'
            ? (entry.metadata && entry.metadata.name ? 'Camp: ' + entry.metadata.name + ' • ' + (entry.metadata.patientCount || 0) + ' patients deleted' : entry.targetPath || 'Camp deleted')
            : (entry.targetPath || 'No target recorded');
        return '<article class="audit-item">'
            + '<span class="audit-icon"><svg class="icon"><use href="#i-audit"></use></svg></span>'
            + '<div class="audit-main"><strong>' + escapeHtml(auditLabel(entry)) + '</strong><span>' + escapeHtml(detail) + ' • ' + escapeHtml(entry.actorUid || 'unknown admin') + '</span></div>'
            + '<span class="audit-time">' + escapeHtml(formatWhen(entry.timestamp)) + '</span>'
            + '</article>';
    }).join('');
}

async function loadAudit() {
    if (state.loadingAudits) return;
    state.loadingAudits = true;
    const button = $('refreshAudit');
    setBusy(button, true, 'Loading…');
    setStatus('auditStatus', 'Loading audit log…');
    $('auditList').innerHTML = skeleton(4);
    try {
        state.audits = await listAuditLogs();
        state.auditsLoaded = true;
        renderAuditList();
        setStatus('auditStatus', state.audits.length + ' recent entries loaded.', 'success');
    } catch (error) {
        $('auditList').innerHTML = emptyState('Could not load audit log', friendlyError(error), 'i-alert');
        setStatus('auditStatus', friendlyError(error), 'error');
        setText('auditCount', 'Load failed');
    } finally {
        state.loadingAudits = false;
        setBusy(button, false, '');
    }
}

async function confirmDeleteCamp() {
    const camp = state.selected;
    const input = $('deleteCampName');
    if (!camp || !input || state.deleteInFlight || !validateDeleteName(camp.name, input.value)) return;
    if (!window.confirm('Permanently delete "' + camp.name + '" and all of its patient and queue records? This cannot be undone.')) return;
    state.deleteInFlight = true;
    const button = $('deleteCampButton');
    const idleHtml = button.innerHTML;
    button.disabled = true;
    button.textContent = 'Deleting camp…';
    setStatus('deleteCampMessage', 'Deleting patient and queue records…');
    try {
        const result = await deleteCamp(camp.id, input.value);
        state.camps = state.camps.filter((item) => item.id !== camp.id);
        state.selected = null;
        state.records = { patients: [], queue: [] };
        state.revealed.clear();
        switchView('camps');
        renderCampMetrics();
        renderCampList();
        showToast('Deleted "' + result.camp.name + '" and ' + result.patientCount + ' patient record(s).');
    } catch (error) {
        setStatus('deleteCampMessage', friendlyError(error), 'error');
    } finally {
        state.deleteInFlight = false;
        button.innerHTML = idleHtml;
        updateDeleteButton();
    }
}

function bindEvents() {
    $('loginForm').addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = $('loginButton');
        if (button.disabled) return;
        const email = $('loginEmail').value.trim();
        const password = $('loginPassword').value;
        if (!email || !password) {
            setAuthMessage('Enter both your email and password.');
            return;
        }
        setBusy(button, true, 'Signing in…');
        setAuthMessage('');
        try {
            await signInEmail(email, password);
        } catch (error) {
            setAuthMessage(friendlyError(error));
        } finally {
            setBusy(button, false, '');
        }
    });
    $('googleButton').addEventListener('click', async () => {
        const button = $('googleButton');
        setBusy(button, true, 'Opening Google…');
        setAuthMessage('');
        try {
            await signInGoogle();
        } catch (error) {
            setAuthMessage(friendlyError(error));
        } finally {
            setBusy(button, false, '');
        }
    });
    $('signOutButton').addEventListener('click', async () => {
        await signOutAdmin();
        state.user = null;
        state.camps = [];
        state.personal = [];
        state.audits = [];
        state.personalLoaded = false;
        state.auditsLoaded = false;
        showAuth();
        setAuthMessage('Signed out.', 'info');
    });
    $('themeButton').addEventListener('click', () => {
        applyTheme(
            document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark',
            $('themeButton')
        );
    });
    $('refreshCamps').addEventListener('click', refreshCamps);
    $('campSearch').addEventListener('input', (event) => {
        state.campQuery = event.target.value;
        renderCampList();
    });
    $('detailBack').addEventListener('click', () => switchView('camps'));
    $('deleteCampName').addEventListener('input', () => {
        setStatus('deleteCampMessage', '');
        updateDeleteButton();
    });
    $('deleteCampButton').addEventListener('click', confirmDeleteCamp);
    $('loadPersonal').addEventListener('click', loadPersonal);
    $('personalSearch').addEventListener('input', (event) => {
        state.personalQuery = event.target.value;
        renderPersonalList();
    });
    $('refreshAudit').addEventListener('click', loadAudit);
    document.querySelectorAll('.nav-item').forEach((item) => {
        item.addEventListener('click', () => switchView(item.dataset.view));
    });
    document.addEventListener('click', (event) => {
        const reveal = event.target.closest('[data-reveal-key]');
        if (reveal) {
            const key = reveal.dataset.revealKey;
            if (state.revealed.has(key)) state.revealed.delete(key);
            else state.revealed.add(key);
            if (key.startsWith('personal:')) renderPersonalList();
            else if (key.startsWith('queue:')) renderDetailRecords();
            else renderDetailRecords();
            return;
        }
        const row = event.target.closest('[data-camp-id]');
        if (row) openCamp(row.dataset.campId);
    });
}

function watchSession() {
    watchAuth(async (user) => {
        if (!user) {
            state.user = null;
            showAuth();
            return;
        }
        setAuthMessage('Checking administrator access…', 'info');
        try {
            const token = await user.getIdTokenResult(true);
            if (token.claims.admin !== true) {
                await signOutAdmin();
                setAuthMessage('This account does not have the admin claim. Ask the project owner to assign admin: true.');
                showAuth();
                return;
            }
            state.user = user;
            setText('userEmail', user.email || user.uid);
            const initial = String(user.email || user.uid || 'A').trim().charAt(0).toUpperCase();
            setText('userInitials', initial);
            setAuthMessage('');
            showApp();
            switchView('camps');
            await refreshCamps();
        } catch (error) {
            setAuthMessage(friendlyError(error));
            showAuth();
        }
    });
}

function init() {
    applyTheme(initialTheme());
    bindEvents();
    showAuth();
    watchSession();
}

init();