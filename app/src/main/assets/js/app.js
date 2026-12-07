    import { escapeHtml, newId, clampInt, stripUndefined } from './util.js';
    import { installActionDelegation, registerActions } from './ui.js';
    import { QRCode, Html5Qrcode } from '../vendor/qr-bundle.js';
import { bridge, isBridgeTransportAvailable } from './bridge.js';
import { setMembers, getMembers, setCurrentPatientId, getCurrentPatientId, getCurrentMember } from './state.js';
import { mergePatients, migrateLegacyItems, deleteReminder, deleteVaccination, patientSchema, ageInMonths } from './patients.js';
import { reminderSchema, vaccinationSchema, nextOccurrence } from './reminders.js';
import { syncStatusFor, renderSyncBadge, watchPatients, watchCamp } from './sync.js';
import { startCamp, endCamp, loadCampHistory, openCamp, validateActiveCamp } from './camps.js';
import { enqueuePatient, deleteQueueEntry, transition, watchQueue } from './queue.js';

    // --- State ---
    setMembers((JSON.parse(localStorage.getItem('medtech_members')) || []).map(migrateLegacyItems));
let members = getMembers();
    let activeCamp = JSON.parse(localStorage.getItem('active_camp')) || null;
let editingPatientId = null;
    let html5QrScanner = null;
    let isSignupMode = false;
    let currentUser = null;
    let userRole = 'volunteer'; // 'volunteer' or 'doctor'
    let isAdminUser = false;
    let adminCamps = [];
    let selectedAdminCamp = null;
    let adminPersonalPatients = [];
    let firebaseReady = false;
let patientsUnsubscribe = null;
let queueUnsubscribe = null;
let campUnsubscribe = null;

function stopWatcher(name) {
    if (name === 'patients' && patientsUnsubscribe) { patientsUnsubscribe(); patientsUnsubscribe = null; }
    if (name === 'queue' && queueUnsubscribe) { queueUnsubscribe(); queueUnsubscribe = null; }
    if (name === 'camp' && campUnsubscribe) { campUnsubscribe(); campUnsubscribe = null; }
}
    setCurrentPatientId(null);
    let currentListMode = 'checkup'; // 'checkup' or 'vax'

    // --- DISCLAIMER ---
    function checkDisclaimer() {
        if (!localStorage.getItem('disclaimerAccepted')) {
            document.getElementById('disclaimerModal').style.display = 'flex';
        }
    }
    document.getElementById('disclaimerAcceptBtn').addEventListener('click', () => {
        localStorage.setItem('disclaimerAccepted', 'true');
        document.getElementById('disclaimerModal').style.display = 'none';
    });

    // --- NOTIFICATIONS (via the origin-scoped bridge — WorkManager backed) ---
    // ✅ FIX: Removed browser Notification API + setTimeout.
    // These now call the Kotlin bridge so reminders survive app close.
    function isBridgeAvailable() {
        return isBridgeTransportAvailable();
}

function sendInstantNotification(title, body) {
        if (isBridgeAvailable()) {
            bridge.call('notification.show', { title, body }).catch((err) => {
                console.warn('Native notification failed:', err);
            });
        } else {
            console.warn('Native bridge not available (running outside app). Would show:', title, body);
        }
}

async function scheduleNotification(title, body, delayMinutes, options = {}) {
    if (!delayMinutes || delayMinutes <= 0) throw new Error('A future reminder time is required.');
    if (!isBridgeAvailable()) {
        console.warn('Native bridge not available (running outside app). Would schedule:', title, body, delayMinutes);
        return null;
    }
    const permission = await bridge.call('permission.notification.request', {});
    if (!permission || !permission.granted) {
        throw new Error('Notifications are disabled. Enable them in Settings to receive reminders.');
    }
    const id = options.id || newId('rem');
    const triggerAtMillis = options.triggerAtMillis || (Date.now() + delayMinutes * 60_000);
    const response = await bridge.call('notification.schedule', {
        id,
        patientId: options.patientId || '',
        title,
        body,
        triggerAtMillis,
        recurrence: options.recurrence || 'none'
    });
    return response && response.workId ? response.workId : id;
}

function cancelNotification(id) {
    if (!id || !isBridgeAvailable()) return Promise.resolve();
    return bridge.call('notification.cancel', { id }).catch((err) => {
        console.warn('Native reminder cancellation failed:', err);
    });
}

// Re-register future reminders after a restart. Recurring reminders advance to
// the next occurrence when their stored due time is already past.
function reconcileReminders() {
    if (!isBridgeAvailable()) return;
    for (const patient of members) {
        for (const reminder of patient.reminders || []) {
            if (!reminder.id || reminder.status === 'deleted') continue;
            let triggerAt = Number(reminder.dueAt || 0);
            if (reminder.recurrence && reminder.recurrence !== 'none') {
                if (!triggerAt || triggerAt <= Date.now()) {
                    const from = triggerAt || Date.now();
                    const date = new Date(from);
                    triggerAt = nextOccurrence(reminder.recurrence, from, date.getUTCHours(), date.getUTCMinutes());
                }
            }
            if (!triggerAt || triggerAt <= Date.now()) continue;
            bridge.call('notification.schedule', {
                id: reminder.id,
                patientId: patient.patientId,
                title: reminder.title,
                body: reminder.frequency || 'Health reminder',
                triggerAtMillis: triggerAt,
                recurrence: reminder.recurrence || 'none'
            }).catch((err) => console.warn('Could not reconcile reminder:', err));
        }
    }
}

// --- EMERGENCY NUMBER (configurable, defaults to 108) ---
    function getEmergencyNumber() {
        return localStorage.getItem('emergency_number') || '108';
    }

    function openSettings() {
        document.getElementById('emNumber').value = getEmergencyNumber();
        showScreen('settings');
    }

    function saveEmergencyNumber() {
        const num = document.getElementById('emNumber').value.trim();
        if (!num) return alert("Please enter a valid number");
        localStorage.setItem('emergency_number', num);
        alert("Emergency number updated!");
        showScreen('dashboard');
    }

    function updateEmergencyScreen() {
        const num = getEmergencyNumber();
        document.getElementById('emergencyCallBtn').innerText = 'Call ' + num;
    }

    // --- EMERGENCY CALL ---
    function callEmergency() {
    const number = getEmergencyNumber();
    if (isBridgeAvailable()) {
        bridge.call('dial', { number }).then((result) => {
            if (!result || result.ok === false) openTelFallback(number);
        }).catch((err) => {
            console.warn('Native dialer unavailable, falling back to tel:', err);
            openTelFallback(number);
        });
    } else {
        // Browser preview: no native bridge, so keep the visible tel: fallback.
        openTelFallback(number);
    }
}

function openTelFallback(number) {
    try {
        window.location.href = 'tel:' + number;
    } catch(e) {
        try {
            window.open('tel:' + number, '_system');
        } catch(e2) {
            alert('Please call ' + number + ' for emergency assistance.');
        }
    }
}

// --- Init ---
    // --- FIREBASE AUTH ---
    let hasResolvedAuthOnce = false;
    function initFirebaseAuth() {
        // `firebase-ready` and the "SDK already loaded" check below can both
        // run; only wire the auth listener once.
        if (firebaseReady) return;
        firebaseReady = true;
        window.firebaseFns.onAuthStateChanged(window.firebaseAuth, (user) => {
            const cachedUid = localStorage.getItem('medtech_members_uid');
            if (!user || cachedUid !== user.uid) {
                setMembers([]);
    members.length = 0;
                setCurrentPatientId(null);
                localStorage.removeItem('medtech_members');
            }
            if (activeCamp && (!user || activeCamp.createdBy !== user.uid)) {
                activeCamp = null;
                localStorage.removeItem('active_camp');
            }
            currentUser = user;
            userRole = 'volunteer';
            isAdminUser = false;
            adminCamps = [];
            adminPersonalPatients = [];
            selectedAdminCamp = null;
            const adminButton = document.getElementById('adminConsoleBtn');
            if (adminButton) adminButton.style.display = 'none';

            if (user) {
                localStorage.setItem('medtech_members_uid', user.uid);
                loadPatientsFromCloud();
                validateStoredCamp();
                loadUserClaims(user.uid, (claims) => {
                    userRole = claims.doctor ? 'doctor' : 'volunteer';
                    isAdminUser = claims.admin;
                    if (adminButton) adminButton.style.display = isAdminUser ? 'inline-flex' : 'none';
                });
            } else {
                localStorage.removeItem('medtech_members_uid');
            }

            if (!hasResolvedAuthOnce) {
                // First callback: tell window.onload it's safe to proceed past splash
                hasResolvedAuthOnce = true;
                window.dispatchEvent(new Event('firebase-auth-resolved'));
            }

            // Route after every callback, including the first one if the splash
            // timeout already fired before Firebase resolved the signed-in user.
            if (user) {
                showScreen('dashboard');
            } else {
                setMembers([]);
    members.length = 0;
                saveMembers();
                showScreen('auth-screen');
            }
        });
    }
    window.addEventListener('firebase-ready', initFirebaseAuth);
    // firebase-init.js is declared earlier in the document, so its module graph
    // can finish (and dispatch `firebase-ready`) before this module is
    // evaluated. Wire auth up immediately when the bridge is already present.
    if (window.firebaseFns && window.firebaseAuth) initFirebaseAuth();

    function toggleAuthMode() {
        isSignupMode = !isSignupMode;
        document.getElementById('authSubtitle').innerText = isSignupMode ? 'Create an account' : 'Sign in to continue';
        document.getElementById('authSubmitBtn').innerText = isSignupMode ? 'Sign Up' : 'Sign In';
        document.getElementById('authToggleBtn').innerText = isSignupMode ? 'Already have an account? Sign In' : "Don't have an account? Sign Up";
        document.getElementById('authRoleGroup').style.display = isSignupMode ? 'block' : 'none';
        document.getElementById('authError').style.display = 'none';
    }

    function showAuthError(message) {
        const el = document.getElementById('authError');
        el.innerText = message;
        el.style.display = 'block';
    }

    function handleAuthSubmit() {
        if (!firebaseReady) {
            showAuthError("Still connecting, please wait a moment and try again.");
            return;
        }
        const email = document.getElementById('authEmail').value.trim();
        const password = document.getElementById('authPassword').value;

        if (!email || !password) {
            showAuthError("Please enter both email and password.");
            return;
        }
        if (password.length < 6) {
            showAuthError("Password must be at least 6 characters.");
            return;
        }

        const { createUserWithEmailAndPassword, signInWithEmailAndPassword } = window.firebaseFns;
        const authAction = isSignupMode
            ? createUserWithEmailAndPassword(window.firebaseAuth, email, password)
            : signInWithEmailAndPassword(window.firebaseAuth, email, password);

        authAction
            .then(() => {
                document.getElementById('authEmail').value = "";
                document.getElementById('authPassword').value = "";
                // onAuthStateChanged listener above will handle navigation
            })
            .catch((error) => {
                showAuthError(friendlyAuthError(error.code));
            });
    }

    // --- USER ROLES ---
    function loadUserClaims(uid, callback) {
        if (!firebaseReady || !currentUser || currentUser.uid !== uid) {
            callback({ doctor: false, admin: false });
            return;
        }
        currentUser.getIdTokenResult()
            .then((tokenResult) => {
                if (currentUser && currentUser.uid === uid) {
                    callback({
                        doctor: tokenResult.claims.doctor === true,
                        admin: tokenResult.claims.admin === true
                    });
                }
            })
            .catch(() => {
                if (currentUser && currentUser.uid === uid) callback({ doctor: false, admin: false });
            });
    }

    function friendlyAuthError(code) {
        switch (code) {
            case 'auth/email-already-in-use': return "An account already exists with this email.";
            case 'auth/invalid-email': return "Please enter a valid email address.";
            case 'auth/weak-password': return "Password is too weak (minimum 6 characters).";
            case 'auth/user-not-found':
            case 'auth/wrong-password':
            case 'auth/invalid-credential': return "Incorrect email or password.";
            default: return "Something went wrong. Please try again.";
        }
    }

    function handleLogout() {
        if (!confirm("Sign out of MedTech?")) return;
        if (firebaseReady) {
            window.firebaseFns.signOut(window.firebaseAuth);
        }
        // Also clear the native Google session, otherwise the account picker
        // silently re-selects the same account next time without asking.
        if (isBridgeAvailable()) {
            bridge.call('auth.google.signOut').catch((err) => {
        console.warn('Native Google sign-out failed:', err);
    });
        }
    }

    // --- GOOGLE SIGN-IN (native, via the bridge) ---
    let googleSignInInProgress = false;
    function handleGoogleSignIn() {
        if (googleSignInInProgress) {
            return; // ignore duplicate taps/calls while one is already running
        }
        if (!firebaseReady) {
            showAuthError("Still connecting, please wait a moment and try again.");
            return;
        }
        if (!isBridgeAvailable()) {
            showAuthError("Google Sign-In isn't available outside the Android app.");
            return;
        }
        googleSignInInProgress = true;
        bridge.call('auth.google.signIn').catch((err) => {
        googleSignInInProgress = false;
        console.warn('Native Google sign-in failed:', err);
        showAuthError('Google sign-in failed. Please try again.');
    });
        // MainActivity.kt returns an ID token; the Firebase JS SDK must exchange
        // it so this WebView's Auth and Firestore share the same user session.
    }

    function completeGoogleSignIn(idToken) {
        const { signInWithCredential, GoogleAuthProvider } = window.firebaseFns;
        const credential = GoogleAuthProvider.credential(idToken);
        signInWithCredential(window.firebaseAuth, credential)
            .then(() => {
                googleSignInInProgress = false;
                document.getElementById('authError').style.display = 'none';
                // onAuthStateChanged handles navigation after Firebase accepts the credential.
            })
            .catch((error) => {
                googleSignInInProgress = false;
                console.warn('Firebase Google sign-in failed:', error.code);
                if (error.code === 'auth/operation-not-allowed') {
                    showAuthError("Google Sign-In isn't enabled for this Firebase project.");
                } else if (error.code === 'auth/network-request-failed') {
                    showAuthError("Couldn't connect to Firebase. Check your internet connection and try again.");
                } else {
                    showAuthError("Google sign-in failed. Please try again.");
                }
            });
    }

    // Native Kotlin returns the Google ID token or a user-visible error here.
    bridge.on('auth.google.error', (payload) => {
    googleSignInInProgress = false;
    showAuthError((payload && payload.message) || 'Google sign-in failed. Please try again.');
});
bridge.on('auth.google.idToken', (payload) => {
    if (payload && payload.idToken) completeGoogleSignIn(payload.idToken);
});
bridge.on('app.pause', () => {
    if (typeof stopQrScanner === 'function') stopQrScanner();
});

window.onload = () => {
        checkDisclaimer();
        renderCampBanner();
        document.getElementById('progressBar').style.width = "100%";

        let authStateKnown = false;

        function proceedPastSplash() {
            if (authStateKnown) return; // avoid running twice
            authStateKnown = true;
            document.getElementById('splash').classList.remove('active');
            if (currentUser) {
                if (members.length > 0) renderDashboard();
                showScreen('dashboard');
            } else {
                showScreen('auth-screen');
            }
        }

        // Wait for Firebase to confirm login state, but don't hang forever
        // if Firebase is slow to load (e.g. poor connectivity at a camp).
        window.addEventListener('firebase-auth-resolved', proceedPastSplash, { once: true });
        setTimeout(proceedPastSplash, 3000); // fallback: proceed anyway after 3s
    };

    // --- SCREEN NAVIGATION ---
    // Screens are real views, not browser history entries. Keep an in-app stack so
    // Android's system back button returns to the previous screen instead of
    // closing the whole app.
    const ROOT_SCREENS = new Set(['splash', 'auth-screen', 'dashboard']);
    let screenHistory = [];
    let currentScreenId = document.querySelector('.screen.active')?.id || 'splash';

    function showScreen(id, options = {}) {
        const target = document.getElementById(id);
        if (!target) {
            console.warn('Unknown screen:', id);
            return false;
        }
        const previous = currentScreenId;
        if (id !== previous) {
            if (options.fromHistory) {
                // The stack was already popped by navigateBack(); do not record it again.
            } else if (ROOT_SCREENS.has(id)) {
                // Returning to a root screen always starts a fresh navigation trail.
                screenHistory = [];
            } else if (screenHistory.lastIndexOf(id) !== -1) {
                // Navigating forward to an older screen (e.g. Save -> list) trims the
                // screens that were opened on top of it.
                screenHistory.length = screenHistory.lastIndexOf(id);
            } else if (previous === 'dashboard' || (previous && !ROOT_SCREENS.has(previous))) {
                screenHistory.push(previous);
            }
        }
        // Close the outgoing screen with a short dip so navigation never snaps.
        const outgoing = document.querySelector('.screen.active');
        if (outgoing && outgoing !== target) {
            outgoing.classList.remove('active');
            outgoing.classList.remove('is-leaving');
            outgoing.classList.add('is-leaving');
            const leaving = outgoing;
            setTimeout(() => leaving.classList.remove('is-leaving'), 200);
        }
        document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
        target.classList.add('active');
        currentScreenId = id;
        return true;
    }

    // Shows an inline spinner on a button that started a request, then restores
    // its label. Buttons that use this keep their original markup in `label`.
    function setButtonBusy(button, busy, label) {
        if (!button) return;
        if (busy) {
            button.dataset.idleLabel = button.textContent;
            button.textContent = label;
            button.classList.add('is-busy');
            button.setAttribute('aria-busy', 'true');
            button.disabled = true;
            return;
        }
        button.classList.remove('is-busy');
        button.removeAttribute('aria-busy');
        button.textContent = button.dataset.idleLabel || label || '';
        button.disabled = false;
        button.classList.add('is-done');
        setTimeout(() => button.classList.remove('is-done'), 320);
    }

    function navigateBack() {
        const current = currentScreenId;
        if (!current || ROOT_SCREENS.has(current)) return false;
        if (current === 'scan-qr') stopQrScanner();
        const previous = screenHistory.pop();
        showScreen(previous || 'dashboard', { fromHistory: true });
        return true;
    }

    // Invoked from MainActivity when Android's system back gesture is used.
    window.MedTechBack = () => navigateBack();

    function saveMembers() {
        localStorage.setItem('medtech_members', JSON.stringify(members));
        if (currentUser) {
            localStorage.setItem('medtech_members_uid', currentUser.uid);
        } else {
            localStorage.removeItem('medtech_members_uid');
        }
        // Keep cloud copy in sync for whichever patient is currently open
        // (covers edits to custom reminders/vaccinations, not just add/delete)
        const currentMember = getCurrentMember();
if (currentMember) {
            savePatientToCloud(currentMember);
        }
    }

    // --- FIRESTORE SYNC: PATIENTS ---
    // Patients in a camp are private to its creator under camps/{campId}/patients.
    // Without an active camp, they stay private under users/{uid}/patients.
    function patientCollectionRef() {
        const { collection } = window.firebaseFns;
        if (activeCamp) {
            return collection(window.firebaseDb, 'camps', activeCamp.id, 'patients');
        }
        return collection(window.firebaseDb, 'users', currentUser.uid, 'patients');
    }

    function savePatientToCloud(member) {
        if (!firebaseReady || !currentUser) return; // offline/local-only fallback
        const { doc, setDoc } = window.firebaseFns;
        const ref = doc(patientCollectionRef(), member.patientId);
        setDoc(ref, stripUndefined(member)).catch((err) => {
            console.warn('Failed to sync patient to cloud:', err);
        });
    }

    function deletePatientFromCloud(patientId) {
        if (!firebaseReady || !currentUser) return;
        const { doc, deleteDoc } = window.firebaseFns;
        const ref = doc(patientCollectionRef(), patientId);
        deleteDoc(ref).catch((err) => {
            console.warn('Failed to delete patient from cloud:', err);
        });
    }

    // Loads either the creator's active camp patients or their own personal list.
    function loadPatientsFromCloud() {
    if (!firebaseReady || !currentUser) return;
    stopWatcher('patients');
    const uid = currentUser.uid;
    const campId = activeCamp ? activeCamp.id : null;
    patientsUnsubscribe = watchPatients(uid, campId, (cloudMembers, snapshot, error) => {
        if (error) {
            console.warn('Failed to watch patients:', error);
            renderSyncBadge('error');
            return;
        }
        if (!cloudMembers || !snapshot) return;
        const fromCache = !!(snapshot.metadata && snapshot.metadata.fromCache);
        renderSyncBadge(syncStatusFor(snapshot));
        if (fromCache && cloudMembers.length === 0) return;
        const merged = mergePatients(members, cloudMembers, {
            authoritativeDelete: !fromCache,
            fromCache
        });
        setMembers(merged);
        members = getMembers();
        saveMembers();
        renderDashboard();
    });
}

// --- FIRESTORE SYNC: CREATOR-ONLY CAMPS ---
    function saveCampToCloud(camp) {
        if (!firebaseReady || !currentUser) return Promise.resolve(false);
        const { doc, setDoc, collection } = window.firebaseFns;
        const ref = doc(collection(window.firebaseDb, 'camps'), camp.id);
        return setDoc(ref, camp).then(() => true).catch((err) => {
            console.warn('Failed to sync camp to cloud:', err);
            return false;
        });
    }

    // --- DOCTOR CONSULTATION QUEUE ---
    // Queue entries live in the creator-only camp collection.
    function queueCollectionRef() {
        const { collection } = window.firebaseFns;
        return collection(window.firebaseDb, 'camps', activeCamp.id, 'queue');
    }

    let queueEntries = []; // cache of last-loaded queue, for button lookups by index

    function loadQueue(callback) {
    if (!firebaseReady || !currentUser || !activeCamp) {
        callback([]);
        return;
    }
    stopWatcher('queue');
    queueUnsubscribe = watchQueue(activeCamp.id, (entries, snapshot, error) => {
        if (error) {
            console.warn('Failed to watch queue:', error);
            renderSyncBadge('error');
            return;
        }
        if (!entries) return;
        renderSyncBadge(syncStatusFor(snapshot));
        callback(entries);
    });
}

function openQueueScreen() {
    if (!activeCamp) {
        alert("Start your own camp session first to use the consultation queue.");
        return;
    }
    if (activeCamp.readOnly) {
        alert('This past camp is read-only.');
        return;
    }
    showScreen('queue-screen');
}

    function queueActions(entry, idx) {
    if (userRole !== 'doctor') return '';
    const buttons = [];
    if (entry.status === 'waiting') {
        buttons.push(`<button class="btn-primary" style="margin:0; padding:8px 14px; font-size:13px; width:auto;" data-action="call-next-patient" data-index="${idx}">Call</button>`);
        buttons.push(`<button class="btn-secondary" style="margin:0; padding:8px 12px; font-size:13px; width:auto;" data-action="mark-patient-no-show" data-index="${idx}">No-show</button>`);
    } else if (entry.status === 'in-consultation') {
        buttons.push(`<button class="btn-primary" style="margin:0; padding:8px 14px; font-size:13px; width:auto; background:var(--success);" data-action="mark-patient-done" data-index="${idx}">Done</button>`);
        buttons.push(`<button class="btn-secondary" style="margin:0; padding:8px 12px; font-size:13px; width:auto;" data-action="mark-patient-no-show" data-index="${idx}">No-show</button>`);
    } else if (entry.status === 'no-show') {
        buttons.push(`<button class="btn-secondary" style="margin:0; padding:8px 12px; font-size:13px; width:auto;" data-action="recall-patient" data-index="${idx}">Recall</button>`);
    }
    return buttons.join(' ');
}

function renderQueueList(entries) {
    const list = document.getElementById('queueList');
    if (entries.length === 0) {
        list.innerHTML = `<p style="text-align:center; color:var(--text-secondary); margin-top:30px;">No patients in the queue yet.</p>`;
        return;
    }
    const statusLabel = { waiting: 'Waiting', 'in-consultation': 'In Consultation', completed: 'Completed', 'no-show': 'No-show' };
    const statusColor = { waiting: 'var(--text-secondary)', 'in-consultation': 'var(--accent-secondary)', completed: 'var(--success)', 'no-show': 'var(--danger)' };
    list.innerHTML = "";
    entries.forEach((entry, idx) => {
        list.innerHTML += `
        <div class="list-item queue-card">
 <div class="queue-head">
 <div>
 <div class="queue-token">Token ${escapeHtml(entry.tokenNumber)}</div>
 <h4>${escapeHtml(entry.patientName)}</h4>
 </div>
 <span class="status-pill" style="color:${Object.prototype.hasOwnProperty.call(statusColor, entry.status) ? statusColor[entry.status] : 'var(--text-secondary)'};">${escapeHtml(statusLabel[entry.status] || entry.status || 'Unknown')}</span>
 </div>
 <div class="queue-actions">${queueActions(entry, idx)}</div>
 </div>
        `;
    });
}

function renderQueueScreen() {
    const list = document.getElementById('queueList');
    list.innerHTML = `<p style="text-align:center; color:var(--text-secondary); margin-top:30px;">Loading queue...</p>`;
    loadQueue((entries) => {
        queueEntries = entries;
        renderQueueList(entries);
    });
}

function updateQueueEntry(patientId, updates) {
    if (!firebaseReady || !currentUser || !activeCamp) return;
    const { doc, setDoc } = window.firebaseFns;
    const ref = doc(queueCollectionRef(), patientId);
    setDoc(ref, updates, { merge: true }).catch((err) => {
        console.warn('Failed to update queue entry:', err);
    });
}

function applyQueueTransition(idx, nextStatus, extra = {}) {
    const entry = queueEntries[idx];
    if (!entry) return;
    let updated;
    try {
        updated = transition(entry, nextStatus);
    } catch (err) {
        alert('That queue change is not allowed.');
        return;
    }
    Object.assign(entry, updated, extra);
    updateQueueEntry(entry.patientId, {
        status: entry.status,
        statusHistory: entry.statusHistory,
        updatedAt: entry.updatedAt,
        ...extra
    });
    renderQueueScreenFromCache();
}

function callNextPatient(idx) {
    applyQueueTransition(idx, 'in-consultation', { calledAt: Date.now() });
}

function markPatientDone(idx) {
    applyQueueTransition(idx, 'completed', { completedAt: Date.now() });
}

function markPatientNoShow(idx) {
    applyQueueTransition(idx, 'no-show');
}

function recallPatient(idx) {
    applyQueueTransition(idx, 'waiting');
}

function renderQueueScreenFromCache() {
    renderQueueList(queueEntries);
}

// --- CAMP ANALYTICS ---
    // Computed client-side from data already in Firestore (patients + queue) —
    // no new writes, no stored "analytics" documents to keep in sync.
    function openAnalyticsScreen() {
        if (!activeCamp) {
            alert("Start your own camp session first to view analytics.");
            return;
        }
        showScreen('analytics-screen');
        renderAnalytics();
    }

    function statCard(label, value, color) {
 const allowedColors = ['var(--text-primary)', 'var(--text-secondary)', 'var(--accent-primary)', 'var(--accent-secondary)', 'var(--success)'];
 const safeColor = allowedColors.includes(color) ? color : 'var(--accent-primary)';
 return `
 <div class="stat-card">
 <span class="stat-label">${escapeHtml(label)}</span>
 <span class="stat-value" style="color:${safeColor};">${escapeHtml(value)}</span>
 </div>
 `;
}

function renderAnalytics() {
        const content = document.getElementById('analyticsContent');
        content.innerHTML = `<p style="text-align:center; color:var(--text-secondary); margin-top:30px;">Crunching numbers...</p>`;

        // Pull fresh patient + queue data for this creator-owned camp.
        const { getDocs } = window.firebaseFns;

        Promise.all([
            getDocs(patientCollectionRefForCamp(activeCamp.id)),
            getDocs(queueCollectionRef())
        ]).then(([patientSnap, queueSnap]) => {
            const patients = [];
            patientSnap.forEach((d) => patients.push(d.data()));
            const queue = [];
            queueSnap.forEach((d) => queue.push(d.data()));

            renderAnalyticsContent(patients, queue);
        }).catch((err) => {
            console.warn('Failed to load analytics data:', err);
            content.innerHTML = `<p style="text-align:center; color:var(--danger); margin-top:30px;">Couldn't load analytics. Check your connection.</p>`;
        });
    }

    // Needed because patientCollectionRef() depends on the *current* activeCamp,
    // which is already the case here, but kept explicit for clarity/reuse.
    function patientCollectionRefForCamp(campId) {
        const { collection } = window.firebaseFns;
        return collection(window.firebaseDb, 'camps', campId, 'patients');
    }

    function renderAnalyticsContent(patients, queue) {
        const content = document.getElementById('analyticsContent');

        // Age groups
        let children = 0, adults = 0, seniors = 0;
        patients.forEach((p) => {
            const age = parseInt(p.age);
            if (age < 18) children++;
            else if (age < 60) adults++;
            else seniors++;
        });

        // Queue status breakdown
        let waiting = 0, inConsultation = 0, completed = 0;
        queue.forEach((q) => {
            if (q.status === 'waiting') waiting++;
            else if (q.status === 'in-consultation') inConsultation++;
            else if (q.status === 'completed') completed++;
        });

        // Vaccination / checkup totals across all patients in this camp
        let totalVax = 0, totalCheckups = 0;
        patients.forEach((p) => {
            totalVax += (p.vaccinations || []).length;
            totalCheckups += (p.reminders || []).length;
        });

        content.innerHTML = `
            <h3 class="section-title" style="margin-top:0;">Overview</h3>
            ${statCard('Total Patients', patients.length)}
            ${statCard('Vaccinations Logged', totalVax)}
            ${statCard('Checkups Logged', totalCheckups)}

            <h3 class="section-title">Age distribution</h3>
            ${statCard('Children (under 18)', children)}
            ${statCard('Adults (18–59)', adults)}
            ${statCard('Seniors (60+)', seniors)}

            <h3 class="section-title">Consultation queue</h3>
            ${statCard('Waiting', waiting, 'var(--text-secondary)')}
            ${statCard('In Consultation', inConsultation, 'var(--accent-secondary)')}
            ${statCard('Completed', completed, 'var(--success)')}
        `;
    }

    // --- PATIENT ID GENERATION ---
    function generatePatientId() {
        return newId('PT').toUpperCase();
    }

    // --- CAMP SESSION ---
    let campStartInFlight = false;
    let campHistoryCamps = [];
    let campHistoryCursor = null;
    let campHistoryLoading = false;

    function saveActiveCamp() {
        localStorage.setItem('active_camp', JSON.stringify(activeCamp));
        renderCampBanner();
        return activeCamp ? saveCampToCloud(activeCamp) : Promise.resolve(true);
    }

    function renderCampBanner() {
        const bannerOn = document.getElementById('campBanner');
        const bannerOff = document.getElementById('noCampBanner');
        if (activeCamp) {
            bannerOn.style.display = 'block';
            bannerOff.style.display = 'none';
            document.getElementById('campBannerName').innerText = activeCamp.name + ' • ' + (activeCamp.patientCount || 0) + ' registered' + (activeCamp.readOnly ? ' • Read only' : '');
        } else {
            bannerOn.style.display = 'none';
            bannerOff.style.display = 'block';
        }
    }

    // Reconcile the locally stored active camp with Firestore on sign-in so a
    // camp ended on another device cannot keep accepting patients here.
    async function validateStoredCamp() {
        if (!activeCamp) return null;
        try {
            const fresh = await validateActiveCamp(activeCamp);
            if (!fresh) {
                activeCamp = null;
                localStorage.removeItem('active_camp');
                renderCampBanner();
                return null;
            }
            activeCamp = { ...activeCamp, ...fresh };
            localStorage.setItem('active_camp', JSON.stringify(activeCamp));
            renderCampBanner();
            return activeCamp;
        } catch (err) {
            // Offline or transient failure: keep the local camp usable.
            console.warn('Could not validate stored camp:', err);
            return activeCamp;
        }
    }

    function watchActiveCamp() {
        stopWatcher('camp');
        if (!activeCamp) return;
        campUnsubscribe = watchCamp(activeCamp.id, (camp, snapshot, error) => {
            if (error) {
                console.warn('Failed to watch active camp:', error);
                renderSyncBadge('error');
                return;
            }
            if (!camp) return;
            activeCamp = { ...activeCamp, ...camp };
            if (camp.status === 'ended') activeCamp.readOnly = true;
            localStorage.setItem('active_camp', JSON.stringify(activeCamp));
            renderCampBanner();
            if (snapshot) renderSyncBadge(syncStatusFor(snapshot));
        });
    }

    // Warm the camp's patients and queue caches so the first registration works
    // offline, and keep the active camp metadata in sync while it is open.
    function prepareCampForOffline() {
        if (!activeCamp || !firebaseReady || !currentUser) return;
        watchActiveCamp();
        loadPatientsFromCloud();
        loadQueue(() => {});
    }

    async function startCampSession() {
        if (campStartInFlight) return;
        const name = document.getElementById('campName').value.trim();
        const location = document.getElementById('campLocation').value.trim();
        if (!name) return alert("Please enter a camp name.");

        const previousCamp = activeCamp;
        const button = document.querySelector('[data-action="start-camp-session"]');
        const label = button ? button.textContent : '';
        campStartInFlight = true;
        setButtonBusy(button, true, 'Starting...');
        try {
            await startCamp({ name, location });
            document.getElementById('campName').value = "";
            document.getElementById('campLocation').value = "";
            try {
                prepareCampForOffline(); // prefetch camp, patients, and queue for offline use
            } catch (err) {
                // A cache warm-up failure must never trap the user on this screen.
                console.warn('Camp offline preparation failed:', err);
            }
            renderCampBanner();
            showCampSessionView();
            showScreen('dashboard');
        } catch (err) {
            console.warn('Failed to start camp:', err);
            activeCamp = previousCamp;
            if (previousCamp) {
                localStorage.setItem('active_camp', JSON.stringify(previousCamp));
            } else {
                localStorage.removeItem('active_camp');
            }
            renderCampBanner();
            showCampSessionView();
            alert("Couldn't save the camp. Check your connection and try again.");
        } finally {
            campStartInFlight = false;
            setButtonBusy(button, false, label);
        }
    }

    async function endCampSession() {
        if (!activeCamp) return;
        if (!confirm("End your private camp session? Its records remain saved and visible only to your account.")) return;

        const button = document.querySelector('[data-action="end-camp-session"]');
        const label = button ? button.textContent : '';
        setButtonBusy(button, true, 'Ending...');
        try {
            await endCamp();
            activeCamp = null;
            localStorage.removeItem('active_camp');
            stopWatcher('camp');
            loadPatientsFromCloud(); // reverts to the user's personal patient list
            renderCampBanner();
            showCampSessionView();
            showScreen('dashboard');
        } catch (err) {
            console.warn('Failed to end camp:', err);
            alert("Couldn't end the camp. Check your connection and try again.");
        } finally {
            setButtonBusy(button, false, label);
        }
    }

    async function openCampHistoryScreen() {
        showScreen('camp-history');
        campHistoryCamps = [];
        campHistoryCursor = null;
        await renderCampHistory(true);
    }

    function renderCampHistoryCards() {
        const list = document.getElementById('campHistoryList');
        if (!list) return;
        if (!campHistoryCamps.length) {
            list.innerHTML = '<div class="hub-card" style="text-align:left;"><p style="margin:0;color:var(--text-secondary);">No past camps yet. Start a camp session to keep a record of the patients you see.</p></div>';
            return;
        }
        list.innerHTML = campHistoryCamps.map((camp) => {
            const ended = camp.status === 'ended';
            const date = camp.date || (camp.createdAt ? new Date(camp.createdAt).toLocaleDateString() : '');
            const count = Number(camp.patientCount || 0);
            return '<div class="hub-card" style="text-align:left;">' +
                '<div class="camp-eyebrow" style="color:var(--accent-primary);font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;margin-bottom:4px;">' + (ended ? 'Ended' : 'Active') + '</div>' +
                '<div style="font-family:var(--font-display);font-size:19px;font-weight:700;color:var(--text-primary);">' + escapeHtml(camp.name || 'Untitled camp') + '</div>' +
                '<p style="margin:5px 0 0;color:var(--text-secondary);font-size:13px;">' + escapeHtml(camp.location || 'Not specified') + '</p>' +
                '<p style="margin:6px 0 14px;color:var(--text-tertiary);font-size:12px;">' + escapeHtml(date) + ' • ' + count + ' patients</p>' +
                '<button class="btn-secondary" data-action="' + (ended ? 'reopen-camp' : 'open-past-camp') + '" data-camp-id="' + escapeHtml(camp.id) + '">' + (ended ? 'Reopen camp' : 'Open camp') + '</button>' +
                '</div>';
        }).join('');
    }

    async function renderCampHistory(reset = true) {
        if (campHistoryLoading) return;
        const list = document.getElementById('campHistoryList');
        const more = document.getElementById('campHistoryMore');
        if (!list) return;
        if (reset) {
            campHistoryCamps = [];
            campHistoryCursor = null;
            list.innerHTML = '<p class="form-hint">Loading past camps...</p>';
            if (more) more.style.display = 'none';
        }
        campHistoryLoading = true;
        if (more) more.disabled = true;
        try {
            const page = await loadCampHistory({ after: reset ? null : campHistoryCursor });
            const known = new Set(campHistoryCamps.map((camp) => camp.id));
            for (const camp of page) {
                if (!known.has(camp.id)) {
                    campHistoryCamps.push(camp);
                    known.add(camp.id);
                }
            }
            if (page.length) campHistoryCursor = page[page.length - 1];
            renderCampHistoryCards();
            if (more) more.style.display = page.length === 20 ? 'inline-flex' : 'none';
        } catch (err) {
            console.warn('Failed to load camp history:', err);
            if (reset) {
                list.innerHTML = '<p class="form-hint">Could not load past camps. Check your connection and try again.</p>';
            }
        } finally {
            campHistoryLoading = false;
            if (more) more.disabled = false;
        }
    }

    async function openPastCamp(campId) {
        if (!campId) return;
        try {
            const camp = await openCamp(campId);
            if (!camp) {
                alert('This camp is no longer available.');
                return;
            }
            prepareCampForOffline();
            renderCampBanner();
            showCampSessionView();
            showScreen('dashboard');
        } catch (err) {
            console.warn('Failed to open camp:', err);
            alert('Could not open this camp. Check your connection and try again.');
        }
    }

    async function reopenCamp(campId) {
        if (!campId) return;
        const fns = window.firebaseFns;
        const db = window.firebaseDb;
        if (!fns || !db) {
            alert('Could not reopen this camp. Check your connection and try again.');
            return;
        }
        try {
            await fns.setDoc(fns.doc(db, 'camps', campId), {
                status: 'active',
                endedAt: null,
                updatedAt: Date.now()
            }, { merge: true });
            const camp = await openCamp(campId, { readOnly: false });
            if (!camp) {
                alert('This camp is no longer available.');
                return;
            }
            prepareCampForOffline();
            renderCampBanner();
            showCampSessionView();
            showScreen('dashboard');
        } catch (err) {
            console.warn('Failed to reopen camp:', err);
            alert('Could not reopen this camp. Check your connection and try again.');
        }
    }

    async function showCampSessionView() {
        const activeView = document.getElementById('campActiveView');
        const formView = document.getElementById('campFormView');
        if (activeCamp) {
            activeView.style.display = 'block';
            formView.style.display = 'none';
            document.getElementById('viewCampName').innerText = activeCamp.name;
            document.getElementById('viewCampLocation').innerText = activeCamp.location;
            document.getElementById('viewCampDate').innerText = activeCamp.date;
            document.getElementById('viewCampCount').innerText = (activeCamp.patientCount || 0) + ' patients';
        } else {
            activeView.style.display = 'none';
            formView.style.display = 'block';
        }
    }

    // --- QR SCANNING (find patient by scanned Patient ID) ---
    function startQrScanner() {
        if (typeof Html5Qrcode === 'undefined') {
            alert("Scanner unavailable.");
            showScreen('dashboard');
            return;
        }
        html5QrScanner = new Html5Qrcode("qr-reader");
        html5QrScanner.start(
            { facingMode: "environment" },
            { fps: 10, qrbox: 220 },
            (decodedText) => {
                onQrScanned(decodedText);
            },
            (errorMessage) => { /* ignore per-frame scan misses */ }
        ).catch((err) => {
            alert("Could not start camera: " + err);
            showScreen('dashboard');
        });
    }

    function stopQrScanner() {
        if (html5QrScanner) {
            html5QrScanner.stop().catch(() => {});
            html5QrScanner = null;
        }
    }

    function onQrScanned(patientId) {
        const idx = members.findIndex(m => m.patientId === patientId);
        stopQrScanner();
        if (idx === -1) {
            alert("No patient found for this QR code.");
            showScreen('dashboard');
            return;
        }
        openMember(patientId);
    }

    // --- Dashboard Logic ---
    function renderDashboard() {
 const list = document.getElementById('membersList');
 const summary = document.getElementById('dashboardSummary');
 const countLabel = document.getElementById('memberCountLabel');
 if (summary) {
 summary.innerText = members.length === 0
 ? 'No profiles yet'
 : members.length + (members.length === 1 ? ' profile' : ' profiles');
 }
 if (countLabel) {
 countLabel.innerText = members.length === 0 ? 'Add your first' : members.length + ' total';
 }
 list.innerHTML = "";

 if (members.length === 0) {
 list.innerHTML = `
 <div class="empty-state">
 <div class="empty-icon"><svg class="icon icon-lg" aria-hidden="true"><use href="#i-users"></use></svg></div>
 <h3>No family profiles yet</h3>
 <p>Add someone you care for to track vaccinations, check-ups, and camp visits.</p>
 <button class="btn-primary" data-action="show-screen" data-screen="add-member">Add a profile</button>
 </div>
 `;
 return;
 }

 members.forEach((m) => {
 const name = String(m.name || 'Unnamed');
 const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join('') || '+';
 const relation = m.relation ? escapeHtml(m.relation) : 'Family member';
 list.innerHTML += `
 <button type="button" class="member-card" data-action="open-member" data-patient-id="${m.patientId}">
 <div class="member-avatar" aria-hidden="true">${escapeHtml(initials)}</div>
 <div class="member-info">
 <h3>${escapeHtml(name)}</h3>
 <div class="member-meta"><span>${relation}</span><span class="dot"></span><span>${escapeHtml(ageLabel(m))} old</span></div>
 </div>
 <span class="member-age">${escapeHtml(ageLabel(m))}</span>
 <span class="member-chevron"><svg class="icon icon-sm" aria-hidden="true"><use href="#i-chevron"></use></svg></span>
 </button>
 `;
 });
}

function ageLabel(patient) {
    const months = ageInMonths(patient);
    if (months !== null && months < 24) return months + ' mo';
    const age = months !== null ? Math.floor(months / 12) : Number(patient.age);
    return (Number.isFinite(age) ? age : 0) + 'y';
}

// ✅ FIX: basic input validation (name not empty, age in sane range)
function updatePregnancyVisibility() {
const sexField = document.getElementById('mSex');
const group = document.getElementById('pregnancyGroup');
const statusField = document.getElementById('mPregnancyStatus');
if (!sexField || !group) return;
const isFemale = sexField.value === 'female';
group.style.display = isFemale ? 'block' : 'none';
if (!isFemale && statusField) statusField.value = '';
}

function addMember(e) {
    if (activeCamp && activeCamp.readOnly) {
        alert('This past camp is read-only. Reopen it before adding patients.');
        return;
    }
        e.preventDefault();

        const name = document.getElementById('mName').value.trim();
const ageVal = document.getElementById('mAge').value;
const age = parseInt(ageVal);
const relation = document.getElementById('mRelation').value.trim();
const dob = document.getElementById('mDob').value.trim();
const sex = document.getElementById('mSex').value;
const pregnancyStatus = document.getElementById('mPregnancyStatus').value;

if (!name) return alert("Please enter a name.");
if (!dob && (isNaN(age) || age < 0 || age > 120)) {
return alert("Please enter a date of birth or a valid age (0–120).");
}
if (!relation) return alert("Please enter a relation.");

const newMember = patientSchema({
patientId: editingPatientId || generatePatientId(),
name: name,
age: isNaN(age) ? 0 : age,
dob,
sex,
pregnancyStatus,
relation: relation,
campId: activeCamp ? activeCamp.id : null,
addedBy: currentUser ? currentUser.email : null,
reminders: [],
vaccinations: []
});

    const wasEditing = Boolean(editingPatientId);
    if (wasEditing) {
    const existing = members.find((patient) => patient.patientId === editingPatientId) || {};
    const updated = patientSchema({
    ...existing,
    ...newMember,
    reminders: existing.reminders || [],
    vaccinations: existing.vaccinations || [],
    createdAt: existing.createdAt,
    updatedAt: Date.now()
    });
    updateCurrentMember(updated);
    savePatientToCloud(updated);
    editingPatientId = null;
    } else {
    members.push(newMember);
    saveMembers();
    savePatientToCloud(newMember);
    }
    if (activeCamp && !wasEditing) {
    activeCamp.patientCount = (activeCamp.patientCount || 0) + 1;
    saveActiveCamp();
    enqueuePatient(newMember).catch((err) => console.warn('Failed to enqueue patient:', err));
    }
        document.getElementById('mName').value = "";
        document.getElementById('mAge').value = "";
        document.getElementById('mRelation').value = "";
    document.getElementById('mDob').value = "";
    document.getElementById('mSex').value = "";
    document.getElementById('mPregnancyStatus').value = "";
    updatePregnancyVisibility();
        renderDashboard();
        showScreen('dashboard');
    }

    function showEditMember(patientId) {
    if (activeCamp && activeCamp.readOnly) {
        alert('This past camp is read-only. Reopen it before editing patients.');
        return;
    }
    const m = members.find((p) => p.patientId === patientId);
    if (!m) return;
    editingPatientId = m.patientId;
    document.getElementById('mName').value = m.name || '';
    document.getElementById('mAge').value = m.dob ? '' : (m.age || '');
    document.getElementById('mDob').value = m.dob || '';
    document.getElementById('mSex').value = m.sex || '';
    document.getElementById('mPregnancyStatus').value = m.pregnancyStatus || '';
    document.getElementById('mRelation').value = m.relation || '';
    updatePregnancyVisibility();
    showScreen('add-member', true);
}

function openMember(patientId) {
    const m = members.find((p) => p.patientId === patientId);
    if (!m) {
        setCurrentPatientId(null);
        alert('That patient is no longer available.');
        showScreen('dashboard');
        renderDashboard();
        return;
    }
    setCurrentPatientId(m.patientId);
    document.getElementById('hubTitle').innerText = m.name;
    document.getElementById('hubPatientId').innerText = m.patientId;
    renderPatientQr(m.patientId);
    showScreen('member-hub');
}

function updateCurrentMember(updated) {
    const idx = members.findIndex((p) => p.patientId === updated.patientId);
    if (idx === -1) return;
    members[idx] = updated;
    saveMembers();
}

function renderPatientQr(patientId) {
        const qrContainer = document.getElementById('hubQrCode');
        qrContainer.innerHTML = "";

        if (typeof QRCode === 'undefined' || typeof QRCode.toCanvas !== 'function') {
            renderQrUnavailable(qrContainer);
            return;
        }

        // Create a fresh canvas for every render: a failed toCanvas() call must
        // not leave a dead canvas that later patients would reuse.
        const canvas = document.createElement('canvas');
        canvas.id = 'hubQrCanvas';
        canvas.width = 140;
        canvas.height = 140;
        canvas.setAttribute('aria-label', 'Patient QR code');
        qrContainer.appendChild(canvas);

        QRCode.toCanvas(canvas, patientId, {
            width: 140,
            margin: 1,
            color: { dark: "#0f172a", light: "#f8fafc" }
        }).catch((err) => {
            console.warn('Failed to render patient QR code:', err);
            if (!canvas.isConnected) return; // a newer render already replaced it
            qrContainer.innerHTML = "";
            renderQrUnavailable(qrContainer);
        });
    }

    function renderQrUnavailable(container) {
        const fallback = document.createElement('span');
        fallback.id = 'hubQrFallback';
        fallback.style.color = 'var(--text-secondary)';
        fallback.style.fontSize = '12px';
        fallback.innerText = 'QR unavailable';
        container.appendChild(fallback);
    }

    function deleteMember() {
    const m = getCurrentMember();
    if (!m) return;
    if (!confirm("Are you sure you want to delete this profile?")) return;
    const deletedPatientId = m.patientId;
    const remaining = members.filter((p) => p.patientId !== deletedPatientId);
    setMembers(remaining);
    members = getMembers();
    setCurrentPatientId(null);
    saveMembers();
    if (deletedPatientId) {
        deletePatientFromCloud(deletedPatientId);
        deleteQueueEntry(deletedPatientId).catch((err) => console.warn('Failed to remove queue entry:', err));
    }
    renderDashboard();
    showScreen('dashboard');
}

// --- CHECKUPS ---
    function showCheckups() {
    currentListMode = 'checkup';
    const m = getCurrentMember();
    if (!m) {
        setCurrentPatientId(null);
        showScreen('dashboard');
        alert('That patient is no longer available.');
        return;
    }
    const age = parseInt(m.age);
    document.getElementById('listTitle').innerText = "Health Checkups";
    document.getElementById('addReminderBtn').style.display = 'flex';

    const list = document.getElementById('listContent');
    list.innerHTML = "";

    if (m.reminders && m.reminders.length > 0) {
        list.innerHTML += '<h4 class="section-title" style="margin-top:0;">My Reminders</h4>';
        m.reminders.forEach((r) => {
            list.innerHTML += `
            <div class="list-item custom">
                <div>
                    <h4>${escapeHtml(r.title)}</h4>
                    <span style="font-size:13px; color:var(--text-secondary);">${escapeHtml(r.frequency || r.freq || '')}</span>
                </div>
                <button class="delete-btn" data-action="delete-custom-reminder" data-item-id="${escapeHtml(r.id)}">🗑️</button>
            </div>
            `;
        });
    }

    list.innerHTML += '<h4 class="section-title">Suggested</h4>';

    let autoChecks = [];
    if (age < 12) autoChecks = [{t:"Growth Check", f:"6 Months"}, {t:"Dental", f:"Yearly"}];
    else if (age < 40) autoChecks = [{t:"Full Physical", f:"2 Years"}, {t:"Eye Exam", f:"2 Years"}];
    else autoChecks = [{t:"Blood Pressure", f:"Monthly"}, {t:"Diabetes Screen", f:"Yearly"}, {t:"Heart Check", f:"Yearly"}];

    autoChecks.forEach(c => {
        list.innerHTML += `
        <div class="list-item">
            <div>
                <h4>${escapeHtml(c.t)}</h4>
                <span style="font-size:13px; color:var(--text-secondary);">${escapeHtml(c.f)}</span>
            </div>
        </div>
        `;
    });

    showScreen('list-view');
}

function showAddReminderForm() {
        document.getElementById('rTitle').value = "";
        document.getElementById('rFreq').value = "";
        document.getElementById('rNotifyMins').value = "";
        showScreen('add-reminder');
    }

    function saveCustomReminder() {
    const title = document.getElementById('rTitle').value.trim();
    const freq = document.getElementById('rFreq').value.trim();
    const mins = clampInt(document.getElementById('rNotifyMins').value, 0, Number.MAX_SAFE_INTEGER);

    if (!title) return alert("Please enter a title");

    const m = getCurrentMember();
    if (!m) return;
    const reminder = reminderSchema({
        title,
        frequency: freq,
        dueAt: mins > 0 ? Date.now() + mins * 60_000 : 0,
        recurrence: 'none'
    });
    m.reminders = [...(m.reminders || []), reminder];
    m.updatedAt = Date.now();
    updateCurrentMember(m);

    if (mins > 0) {
        scheduleNotification(
            '🩺 Health Reminder',
            title + ' — ' + (freq || 'Check-up due'),
            mins,
            { id: reminder.id, patientId: m.patientId }
        ).then((workId) => {
            if (workId) {
                reminder.notificationWorkId = workId;
                updateCurrentMember(m);
            }
            alert(`Reminder set! You'll be notified in ${mins} minute(s).`);
            showCheckups();
        }).catch((err) => {
            alert(err.message || 'Could not schedule the notification.');
            showCheckups();
        });
    } else {
        showCheckups();
    }
}

function deleteCustomReminder(itemId) {
    if (!confirm("Delete this reminder?")) return;
    const m = getCurrentMember();
    if (!m) return;
    const reminder = (m.reminders || []).find((r) => r.id === itemId);
    if (reminder) cancelNotification(reminder.id);
    updateCurrentMember(deleteReminder(m, itemId));
    showCheckups();
}

// --- VACCINATIONS ---
    function showVaccination() {
    currentListMode = 'vax';
    const m = getCurrentMember();
    if (!m) {
        setCurrentPatientId(null);
        showScreen('dashboard');
        alert('That patient is no longer available.');
        return;
    }
    const age = parseInt(m.age);

    const list = document.getElementById('vaxContent');
    list.innerHTML = "";

    if (m.vaccinations && m.vaccinations.length > 0) {
        list.innerHTML += '<h4 class="section-title" style="margin-top:0;">My Vaccinations</h4>';
        m.vaccinations.forEach((v) => {
            list.innerHTML += `
            <div class="list-item custom">
                <div>
                    <h4>${escapeHtml(v.title)}</h4>
                    <span style="font-size:13px; color:var(--text-secondary);">${escapeHtml(v.status)}</span>
                </div>
                <button class="delete-btn" data-action="delete-custom-vax" data-item-id="${escapeHtml(v.id)}">🗑️</button>
            </div>
            `;
        });
    }

    list.innerHTML += '<h4 class="section-title">Suggested</h4>';

    let vax = [];
    if (age < 18) vax = [{t:"Flu Shot", s:"Yearly"}, {t:"Tetanus", s:"Due"}];
    else vax = [{t:"COVID Booster", s:"Check Status"}, {t:"Flu Shot", s:"Yearly"}];

    vax.forEach(v => {
        list.innerHTML += `
        <div class="list-item">
            <div>
                <h4>${escapeHtml(v.t)}</h4>
                <span class="status-pill">${escapeHtml(v.s)}</span>
            </div>
        </div>
        `;
    });

    showScreen('vax-view');
}

function showAddVaxForm() {
        document.getElementById('vTitle').value = "";
        document.getElementById('vStatus').value = "";
        document.getElementById('vNotifyMins').value = "";
        showScreen('add-vax');
    }

    function saveCustomVax() {
    const title = document.getElementById('vTitle').value.trim();
    const status = document.getElementById('vStatus').value.trim();
    const mins = clampInt(document.getElementById('vNotifyMins').value, 0, Number.MAX_SAFE_INTEGER);

    if (!title) return alert("Please enter a vaccine name");

    const m = getCurrentMember();
    if (!m) return;
    const vaccination = vaccinationSchema({ title, status });
    m.vaccinations = [...(m.vaccinations || []), vaccination];
    m.updatedAt = Date.now();
    updateCurrentMember(m);

    if (mins > 0) {
        scheduleNotification(
            '💉 Vaccination Reminder',
            title + ' — ' + (status || 'Due'),
            mins,
            { id: 'vax-' + vaccination.id, patientId: m.patientId }
        ).then(() => {
            alert(`Reminder set! You'll be notified in ${mins} minute(s).`);
            showVaccination();
        }).catch((err) => {
            alert(err.message || 'Could not schedule the notification.');
            showVaccination();
        });
    } else {
        showVaccination();
    }
}

// --- Symptom Checker Chat ---
    function startAIChat() {
    const m = getCurrentMember();
    if (!m) return;
    const chat = document.getElementById('chatHistory');
    chat.innerHTML = `<div class="message msg-bot">Hi! I am ready to discuss health concerns for <strong>${escapeHtml(m.name)}</strong>. Remember, this is general guidance only — not a medical diagnosis.</div>`;
    showScreen('ai-chat');
}

function handleEnter(e) { if(e.key === 'Enter') sendMessage(); }

// Keep focused form fields above the on-screen keyboard. The native shell
// shrinks the WebView when the IME opens; this also nudges scroll containers
// once that resize has settled.
document.addEventListener('focusin', (event) => {
    const field = event.target;
    if (!(field instanceof HTMLElement) || !field.matches('input, textarea, select')) return;
    setTimeout(() => {
        if (document.activeElement !== field) return;
        if (field.closest('#ai-chat')) {
            const history = document.getElementById('chatHistory');
            if (history) history.scrollTop = history.scrollHeight;
            return;
        }
        field.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
    }, 320);
});

    function sendMessage() {
        const input = document.getElementById('userMsg');
        const txt = input.value.trim().toLowerCase();
        if(!txt) return;

        const chat = document.getElementById('chatHistory');
        chat.innerHTML += `<div class="message msg-user">${escapeHtml(input.value)}</div>`;
        input.value = "";
        chat.scrollTop = chat.scrollHeight;

        setTimeout(() => {
            let reply = "I recommend monitoring this symptom. If it persists or worsens, please consult a doctor for proper evaluation.";

            const symptoms = {
                fever: txt.includes('fever') || txt.includes('temperature'),
                headache: txt.includes('headache') || txt.includes('head pain') || txt.includes('migraine'),
                cough: txt.includes('cough'),
                coldFlu: txt.includes('cold') || txt.includes('runny nose') || txt.includes('sneezing'),
                soreThroat: txt.includes('sore throat') || txt.includes('throat pain'),
                stomach: txt.includes('stomach') || txt.includes('abdominal'),
                nausea: txt.includes('vomit') || txt.includes('nausea'),
                diarrhea: txt.includes('diarrhea') || txt.includes('loose motion'),
                bodyPain: txt.includes('body pain') || txt.includes('body ache') || txt.includes('muscle pain'),
                weakness: txt.includes('weakness') || txt.includes('fatigue') || txt.includes('tired'),
                dizziness: txt.includes('dizzy') || txt.includes('dizziness'),
                chestPain: txt.includes('chest pain'),
                breathingProblem: txt.includes('shortness of breath') || txt.includes('breathing problem') || txt.includes('breathless')
            };

            const symptomCount = Object.values(symptoms).filter(Boolean).length;

            if(symptomCount >= 2) {
                let detectedSymptoms = [];
                if(symptoms.fever) detectedSymptoms.push('fever');
                if(symptoms.headache) detectedSymptoms.push('headache');
                if(symptoms.cough) detectedSymptoms.push('cough');
                if(symptoms.coldFlu) detectedSymptoms.push('cold/runny nose');
                if(symptoms.soreThroat) detectedSymptoms.push('sore throat');
                if(symptoms.stomach) detectedSymptoms.push('stomach pain');
                if(symptoms.nausea) detectedSymptoms.push('nausea/vomiting');
                if(symptoms.diarrhea) detectedSymptoms.push('diarrhea');
                if(symptoms.bodyPain) detectedSymptoms.push('body pain');
                if(symptoms.weakness) detectedSymptoms.push('weakness');
                if(symptoms.dizziness) detectedSymptoms.push('dizziness');
                if(symptoms.chestPain) detectedSymptoms.push('chest pain');
                if(symptoms.breathingProblem) detectedSymptoms.push('breathing difficulty');

                if(symptoms.fever && symptoms.headache && symptoms.bodyPain) {
                    reply = `You're experiencing ${detectedSymptoms.join(', ')}. This combination suggests a <strong>viral infection like flu or dengue</strong>. Rest well, stay hydrated, take paracetamol for fever. Monitor for: high fever >103°F, severe weakness, or bleeding signs. If these occur, visit a doctor immediately.`;
                }
                else if(symptoms.fever && symptoms.cough && symptoms.soreThroat) {
                    reply = `You have ${detectedSymptoms.join(', ')}. This indicates a <strong>respiratory infection (cold/flu)</strong>. Rest, drink warm fluids, gargle with saltwater, use steam inhalation. If fever persists beyond 3 days or breathing becomes difficult, consult a doctor.`;
                }
                else if(symptoms.stomach && symptoms.nausea && symptoms.diarrhea) {
                    reply = `You're experiencing ${detectedSymptoms.join(', ')}. This suggests <strong>gastroenteritis (stomach infection)</strong>. Stay hydrated with ORS, eat bland foods (rice, banana), avoid dairy and spicy food. If symptoms persist beyond 2 days or you see blood, seek medical care immediately.`;
                }
                else if(symptoms.headache && symptoms.nausea && symptoms.dizziness) {
                    reply = `You have ${detectedSymptoms.join(', ')}. This could be <strong>migraine or inner ear problem</strong>. Rest in a dark room, stay hydrated, avoid screens. If accompanied by vision changes or severe vomiting, visit a doctor urgently.`;
                }
                else if(symptoms.chestPain && symptoms.breathingProblem) {
                    reply = `⚠️ URGENT: You have ${detectedSymptoms.join(', ')}. This could indicate a <strong>heart or lung emergency</strong>. Please call emergency services (108) immediately or go to the nearest hospital ER. Do not delay!`;
                }
                else if(symptoms.fever && symptoms.soreThroat && symptoms.bodyPain) {
                    reply = `You're experiencing ${detectedSymptoms.join(', ')}. This suggests <strong>viral pharyngitis or tonsillitis</strong>. Gargle with warm saltwater, rest, stay hydrated, take paracetamol. If white patches appear on throat or swallowing becomes very difficult, see a doctor.`;
                }
                else if(symptoms.dizziness && symptoms.weakness && symptoms.nausea) {
                    reply = `You have ${detectedSymptoms.join(', ')}. This could indicate <strong>dehydration, low blood pressure, or low blood sugar</strong>. Drink water/ORS slowly, eat something light (banana, biscuits), rest lying down. If symptoms worsen or you feel faint, seek medical help.`;
                }
                else if(symptoms.cough && symptoms.breathingProblem) {
                    reply = `You're experiencing ${detectedSymptoms.join(', ')}. This could be <strong>asthma, bronchitis, or severe respiratory infection</strong>. Sit upright, use inhaler if prescribed. If breathing worsens, lips turn blue, or you can't speak full sentences, call emergency services (108) immediately!`;
                }
                else {
                    reply = `I see you're experiencing multiple symptoms: ${detectedSymptoms.join(', ')}. This combination requires attention. <strong>General advice:</strong> Rest well, stay hydrated, monitor your temperature. If symptoms worsen, persist beyond 2-3 days, or you feel very unwell, please consult a doctor for proper diagnosis and treatment.`;
                }
            }

            else {

            if(txt.includes('hi') || txt.includes('hello') || txt.includes('hey')) {
                reply = "Hello! I'm MedTech, your health companion. I'm here to help you understand symptoms and provide guidance. How can I assist you today?";
            }
            else if(txt.includes('thank') || txt.includes('thanks') || txt.includes('thx')) {
                reply = "You're welcome! I'm happy to help. Remember, I'm here anytime you need health guidance. Stay healthy and take care! 😊";
            }
            else if(txt.includes('why') || txt.includes('reason') || txt.includes('cause') || txt.includes('what causes')) {
                if(txt.includes('headache')) {
                    reply = "Headaches can be caused by: Dehydration (most common), stress and tension, lack of sleep, eye strain from screens, skipping meals (low blood sugar), caffeine withdrawal, poor posture, sinus congestion, or hormonal changes. Rarely, it could indicate serious conditions like high blood pressure or neurological issues.";
                }
                else if(txt.includes('fever')) {
                    reply = "Fever is caused by: Viral infections (cold, flu), bacterial infections, inflammatory conditions, heat exhaustion, certain medications, or vaccinations. Fever is your body's defense mechanism to fight infections by raising temperature to kill pathogens.";
                }
                else if(txt.includes('stomach') || txt.includes('abdominal')) {
                    reply = "Stomach pain can be caused by: Indigestion, gas and bloating, food poisoning, gastritis, acid reflux, constipation, menstrual cramps, stress/anxiety, ulcers, or infections. Location and type of pain help determine the cause.";
                }
                else if(txt.includes('cough')) {
                    reply = "Cough is caused by: Viral infections (common cold, flu), allergies, asthma, acid reflux (GERD), post-nasal drip, smoking, air pollution, or respiratory infections like bronchitis. Persistent cough may indicate chronic conditions.";
                }
                else if(txt.includes('back pain')) {
                    reply = "Back pain is caused by: Poor posture, muscle strain from lifting, prolonged sitting, weak core muscles, degenerative disc disease, herniated disc, arthritis, or sleeping on poor mattress. Most back pain is mechanical and improves with rest.";
                }
                else if(txt.includes('dizziness') || txt.includes('dizzy')) {
                    reply = "Dizziness is caused by: Dehydration, low blood pressure, low blood sugar, inner ear problems (vertigo), anemia, anxiety, medications, sudden position changes, or heart conditions. It's important to identify the pattern.";
                }
                else if(txt.includes('weakness') || txt.includes('fatigue')) {
                    reply = "Weakness/fatigue is caused by: Anemia (iron deficiency), vitamin D or B12 deficiency, dehydration, poor sleep quality, thyroid problems, diabetes, depression, chronic stress, or infections. Diet and lifestyle play major roles.";
                }
                else if(txt.includes('nausea') || txt.includes('vomit')) {
                    reply = "Nausea/vomiting is caused by: Food poisoning, viral gastroenteritis (stomach flu), motion sickness, pregnancy (morning sickness), medications, migraines, acid reflux, or anxiety. It's the body's way of protecting itself.";
                }
                else if(txt.includes('rash') || txt.includes('itching')) {
                    reply = "Skin rash/itching is caused by: Allergic reactions, contact with irritants (soaps, detergents), eczema, fungal infections, heat rash, insect bites, dry skin, stress, or viral infections. Identifying triggers helps prevention.";
                }
                else if(txt.includes('insomnia') || txt.includes('sleep')) {
                    reply = "Insomnia is caused by: Stress and anxiety, irregular sleep schedule, too much screen time before bed, caffeine/alcohol consumption, uncomfortable sleep environment, medications, or underlying conditions like depression or sleep apnea.";
                }
                else if(txt.includes('chest pain')) {
                    reply = "Chest pain can be caused by: Heart issues (angina, heart attack - URGENT), acid reflux, muscle strain, anxiety/panic attacks, costochondritis (rib inflammation), or lung problems. Chest pain always requires careful evaluation!";
                }
                else if(txt.includes('joint pain')) {
                    reply = "Joint pain is caused by: Arthritis (osteoarthritis or rheumatoid), overuse or injury, gout (uric acid buildup), infections, autoimmune conditions, or wear and tear with aging. Inflammation is often the common factor.";
                }
                else if(txt.includes('acidity') || txt.includes('heartburn')) {
                    reply = "Acidity/heartburn is caused by: Spicy or oily foods, overeating, lying down after meals, caffeine, alcohol, smoking, stress, obesity, or hiatal hernia. Stomach acid flows back into the esophagus causing burning sensation.";
                }
                else if(txt.includes('constipation')) {
                    reply = "Constipation is caused by: Low fiber diet, insufficient water intake, lack of physical activity, ignoring urge to go, certain medications, stress, or conditions like IBS. Regular habits and diet are key to prevention.";
                }
                else if(txt.includes('diarrhea')) {
                    reply = "Diarrhea is caused by: Viral or bacterial infections, food poisoning, food intolerances (lactose, gluten), medications (antibiotics), stress, or conditions like IBS or Crohn's disease. It's the body's way of eliminating irritants.";
                }
                else {
                    reply = "To explain the cause, I need to know which symptom you're asking about. For example, you can ask: 'Why do I get headaches?' or 'What causes fever?' or 'Reason for stomach pain?' I can explain causes for most common symptoms!";
                }
            }
            else if(txt.includes('fever') || txt.includes('temperature')) {
                reply = "For fever: Rest and stay hydrated with water and electrolyte drinks. Take paracetamol if needed. If temperature exceeds 102°F (39°C) for more than 2 days, shows signs of dehydration, or is accompanied by severe headache/stiff neck, please visit a doctor immediately.";
            }
            else if(txt.includes('migraine')) {
                reply = "Migraines can be debilitating. Rest in a dark, quiet room. Apply a cold compress to your forehead. Avoid screens and bright lights. If you experience vision changes, numbness, or difficulty speaking, seek immediate medical attention.";
            }
            else if(txt.includes('headache') || txt.includes('head pain')) {
                reply = "Headaches are often caused by dehydration, stress, eye strain, or lack of sleep. Try drinking 2 glasses of water, resting in a dim room for 30 minutes, and applying a cool compress. If you experience sudden severe headache, vision problems, or neck stiffness, go to a hospital immediately.";
            }
            else if(txt.includes('vomit') || txt.includes('nausea')) {
                reply = "For nausea and vomiting: Sip clear fluids slowly (water, electrolyte solution). Avoid solid foods initially. Try ginger tea or peppermint. If vomiting persists for 24+ hours, shows blood, or you can't keep fluids down, seek medical care to prevent dehydration.";
            }
            else if(txt.includes('diarrhea') || txt.includes('loose motion')) {
                reply = "For diarrhea: Stay hydrated with ORS (oral rehydration solution) or coconut water. Eat bland foods like rice, bananas, toast. Avoid dairy and spicy foods. If diarrhea lasts more than 3 days, contains blood, or causes severe dehydration, consult a doctor.";
            }
            else if(txt.includes('constipation')) {
                reply = "For constipation: Increase fiber intake (fruits, vegetables, whole grains), drink 8-10 glasses of water daily, and exercise regularly. Warm water in the morning can help. If no bowel movement for more than 3 days or you experience severe pain, see a doctor.";
            }
            else if(txt.includes('stomach') || txt.includes('abdominal')) {
                reply = "Stomach discomfort can have many causes. Avoid spicy and oily foods. Try ginger tea or plain toast. Rest after meals. If pain is sharp (especially right lower side), persistent, accompanied by fever, vomiting blood, or black stools, go to a hospital immediately.";
            }
            else if(txt.includes('acidity') || txt.includes('heartburn') || txt.includes('acid reflux')) {
                reply = "For acidity: Avoid spicy, oily, and citrus foods. Don't lie down immediately after eating. Try cold milk or antacids. Eat smaller meals. If heartburn occurs frequently (more than twice a week), consult a doctor as it may indicate GERD.";
            }
            else if(txt.includes('cold') || txt.includes('runny nose') || txt.includes('sneezing')) {
                reply = "For common cold: Rest well, drink warm fluids (herbal tea, soup), use steam inhalation, and maintain good hygiene. It typically resolves in 7-10 days. If symptoms persist beyond 10 days or worsen with high fever and difficulty breathing, consult a doctor.";
            }
            else if(txt.includes('cough')) {
                reply = "For cough: Stay hydrated, try honey with warm water (not for infants under 1 year), use steam inhalation, and warm saltwater gargles. Avoid cold drinks and ice cream. If cough persists beyond 3 weeks, produces blood, or causes breathing difficulty, see a doctor immediately.";
            }
            else if(txt.includes('sore throat') || txt.includes('throat pain')) {
                reply = "For sore throat: Gargle with warm saltwater 3-4 times daily, drink warm liquids (herbal tea with honey), avoid cold items and smoking. Rest your voice. If difficulty swallowing, fever above 101°F, or white patches appear, consult a doctor.";
            }
            else if(txt.includes('shortness of breath') || txt.includes('breathing problem') || txt.includes('breathless')) {
                reply = "Breathing difficulty is serious! Sit upright, try to stay calm, and breathe slowly. Open windows for fresh air. If you have chest pain, blue lips/fingernails, severe wheezing, or cannot speak in full sentences, call emergency services (108) immediately!";
            }
            else if(txt.includes('asthma')) {
                reply = "For asthma symptoms: Use your inhaler as prescribed. Sit upright, breathe slowly. Avoid triggers (dust, smoke, allergens). If symptoms don't improve with inhaler, lips turn blue, or you struggle to speak, seek emergency medical care immediately.";
            }
            else if(txt.includes('chest pain')) {
                reply = "Chest pain requires immediate attention! If it's crushing/squeezing pain, radiates to arm/jaw, comes with sweating, nausea, or shortness of breath, call emergency services (108) NOW. This could be a heart attack. Don't delay!";
            }
            else if(txt.includes('back pain') || txt.includes('backache')) {
                reply = "For back pain: Apply warm compress for 15-20 minutes. Do gentle stretches. Maintain good posture. Avoid heavy lifting. Sleep on a firm mattress. If pain radiates down legs, causes numbness, or follows an injury, consult a doctor.";
            }
            else if(txt.includes('joint pain') || txt.includes('arthritis')) {
                reply = "For joint pain: Apply warm or cold compress (whichever feels better). Rest the joint but do gentle movements. Maintain healthy weight. If joints are swollen, red, warm to touch, or cause severe limitation, see a doctor for proper evaluation.";
            }
            else if(txt.includes('muscle pain') || txt.includes('body pain') || txt.includes('body ache')) {
                reply = "For muscle pain: Rest and avoid strenuous activity. Apply warm compress or take a warm bath. Gentle stretching helps. Stay hydrated. Usually resolves in 2-3 days. If pain is severe, affects daily activities, or persists beyond a week, consult a doctor.";
            }
            else if(txt.includes('toothache') || txt.includes('tooth pain') || txt.includes('dental pain')) {
                reply = "For toothache: Rinse mouth with warm saltwater. Avoid very hot/cold foods. Take pain relief if needed. Apply cold compress outside the cheek. See a dentist promptly, especially if there's swelling, fever, or difficulty swallowing.";
            }
            else if(txt.includes('weakness') || txt.includes('fatigue') || txt.includes('tired')) {
                reply = "Weakness can be caused by anemia, dehydration, poor sleep, or nutritional deficiencies. Ensure 7-8 hours of sleep, eat balanced meals with iron-rich foods (spinach, dates), drink adequate water. If weakness persists with pale skin, rapid heartbeat, or breathlessness, check with a doctor.";
            }
            else if(txt.includes('dizzy') || txt.includes('dizziness') || txt.includes('vertigo')) {
                reply = "For dizziness: Sit or lie down immediately to prevent falling. Drink water slowly. Avoid sudden movements. Close your eyes and breathe deeply. If accompanied by chest pain, severe headache, double vision, or difficulty speaking, seek emergency care immediately.";
            }
            else if(txt.includes('faint') || txt.includes('fainting') || txt.includes('unconscious')) {
                reply = "Fainting is serious! If someone faints: lay them flat, elevate legs, loosen tight clothing, and call for help. If you feel faint: sit down immediately, lower your head between knees. Seek medical attention especially if it's the first time or happens repeatedly.";
            }
            else if(txt.includes('rash') || txt.includes('itching') || txt.includes('skin irritation')) {
                reply = "For rash/itching: Keep the area clean and dry. Avoid scratching. Apply calamine lotion or aloe vera gel. Wear loose cotton clothing. Avoid known allergens. If rash spreads rapidly, forms blisters, or is accompanied by fever/breathing difficulty, see a doctor urgently.";
            }
            else if(txt.includes('burn') || txt.includes('burnt')) {
                reply = "For minor burns: Immediately cool the area under running water for 10-15 minutes. Don't apply ice, butter, or ointments. Cover loosely with clean cloth. For severe burns (large area, charred skin, or involves face/joints), seek emergency medical care immediately.";
            }
            else if(txt.includes('wound') || txt.includes('cut') || txt.includes('bleeding')) {
                reply = "For wounds: Clean with water, apply pressure with clean cloth to stop bleeding. Once stopped, clean with antiseptic and cover with sterile bandage. For deep cuts, heavy bleeding that won't stop, or signs of infection (redness, swelling, pus), seek medical care.";
            }
            else if(txt.includes('allergy') || txt.includes('allergic')) {
                reply = "For allergic reactions: Identify and avoid the trigger. Take antihistamines if prescribed. For mild reactions (sneezing, itchy eyes), rest and avoid exposure. If you experience difficulty breathing, swelling of face/throat, or rapid heartbeat, call emergency services (108) immediately!";
            }
            else if(txt.includes('eye pain') || txt.includes('eye irritation')) {
                reply = "For eye irritation: Don't rub your eyes. Rinse with clean water or saline solution. Rest your eyes, avoid screens. Use artificial tears if available. If pain is severe, vision changes, or you see halos around lights, visit an eye doctor immediately.";
            }
            else if(txt.includes('ear pain') || txt.includes('earache')) {
                reply = "For ear pain: Apply warm compress outside the ear. Don't insert anything into the ear canal. Take pain relief if needed. If accompanied by fever, discharge from ear, hearing loss, or severe pain, consult a doctor as it may be an infection.";
            }
            else if(txt.includes('stress') || txt.includes('anxiety') || txt.includes('anxious')) {
                reply = "For stress/anxiety: Practice deep breathing (inhale 4 counts, hold 4, exhale 4). Take short walks, stay hydrated, get adequate sleep. Talk to someone you trust. If anxiety interferes with daily life, causes panic attacks, or persists, consider speaking with a mental health professional.";
            }
            else if(txt.includes('insomnia') || txt.includes('sleep') || txt.includes('can\'t sleep')) {
                reply = "For sleep issues: Maintain a regular sleep schedule. Avoid screens 1 hour before bed. Keep bedroom dark and cool. Avoid caffeine after 3 PM. Try relaxation techniques. If insomnia persists beyond 2 weeks and affects daily functioning, consult a doctor.";
            }
            else if(txt.includes('period pain') || txt.includes('menstrual') || txt.includes('cramps')) {
                reply = "For menstrual cramps: Apply heating pad to lower abdomen. Take warm baths. Gentle exercise can help. Stay hydrated. Pain relief medication can be taken if needed. If pain is severe, interferes with daily activities, or is accompanied by heavy bleeding, consult a gynecologist.";
            }
            else if(txt.includes('dehydration') || txt.includes('dehydrated')) {
                reply = "For dehydration: Drink water slowly and steadily. ORS (oral rehydration solution) or coconut water is excellent. Avoid caffeine and alcohol. Rest in a cool place. If experiencing extreme thirst, dark urine, dizziness, or rapid heartbeat, seek medical attention.";
            }
            else if(txt.includes('pain') && !txt.includes('no pain')) {
                reply = "Pain can indicate various conditions. Can you tell me more specifically where the pain is located? (e.g., head, stomach, chest, back, joints). This will help me provide more targeted advice.";
            }
            else if(txt.includes('emergency') || txt.includes('urgent') || txt.includes('severe')) {
                reply = "This sounds urgent! If this is a medical emergency with symptoms like chest pain, difficulty breathing, severe bleeding, loss of consciousness, or suspected stroke/heart attack, please call emergency services (108) immediately or visit the nearest hospital ER.";
            }

            } // End single symptom block

            chat.innerHTML += `<div class="message msg-bot">${reply}</div>`;
            chat.scrollTop = chat.scrollHeight;
        }, 800);
    }

    // --- COMPOSITE SCREEN ACTIONS ---
    // These used to be several calls inside one inline `onclick`; they stay
    // together so the order of side effects is unchanged.
    function openScanQrScreen() {
        showScreen('scan-qr');
        startQrScanner();
    }

    function closeScanQrScreen() {
        stopQrScanner();
        showScreen('dashboard');
    }

    function openCampSessionScreen() {
        showCampSessionView();
        showScreen('camp-session');
    }

    function openEmergency() {
        updateEmergencyScreen();
        showScreen('emergency');
    }

    // --- UI ACTION REGISTRY ---
    // Every element in medtech.html declares `data-action` (or
    // data-input/key/submit-action) instead of an inline handler. ui.js owns the
    // delegated listeners; this map owns the behaviour.
    export const actionHandlers = {
        // auth
        'handle-auth-submit': () => handleAuthSubmit(),
        'handle-google-sign-in': () => handleGoogleSignIn(),
        'toggle-auth-mode': () => toggleAuthMode(),
        'handle-logout': () => handleLogout(),
        // navigation
        'show-screen': ({ screen }) => showScreen(screen),
        'navigate-back': () => navigateBack(),
        'open-queue-screen': () => openQueueScreen(),
        'open-analytics-screen': () => openAnalyticsScreen(),
        'open-scan-qr': () => openScanQrScreen(),
        'close-scan-qr': () => closeScanQrScreen(),
        'open-settings': () => openSettings(),
        'open-camp-session': () => openCampSessionScreen(),
        'open-emergency': () => openEmergency(),
        // camp session
        'start-camp-session': () => startCampSession(),
        'end-camp-session': () => endCampSession(),
        // queue + analytics
        'render-queue-screen': () => renderQueueScreen(),
        'call-next-patient': ({ index }) => callNextPatient(Number(index)),
        'mark-patient-done': ({ index }) => markPatientDone(Number(index)),
    'mark-patient-no-show': ({ index }) => markPatientNoShow(Number(index)),
    'recall-patient': ({ index }) => recallPatient(Number(index)),
        'render-analytics': () => renderAnalytics(),
    // camp history
    'open-camp-history': () => openCampHistoryScreen(),
    'load-more-camps': () => renderCampHistory(false),
    'open-past-camp': ({ campId }) => openPastCamp(campId),
    'reopen-camp': ({ campId }) => reopenCamp(campId),
        // members
        'add-member': (dataset, event) => addMember(event),
        'open-member': ({ patientId }) => openMember(patientId),
        'delete-member': () => deleteMember(),
    'edit-member': () => showEditMember(getCurrentPatientId()),
 'handle-sex-change': () => updatePregnancyVisibility(),
        'save-emergency-number': () => saveEmergencyNumber(),
        'call-emergency': () => callEmergency(),
        // checkups
        'show-checkups': () => showCheckups(),
        'show-add-reminder-form': () => showAddReminderForm(),
        'save-custom-reminder': () => saveCustomReminder(),
        'delete-custom-reminder': ({ itemId }) => deleteCustomReminder(itemId),
        // vaccinations
        'show-vaccination': () => showVaccination(),
        'show-add-vax-form': () => showAddVaxForm(),
        'save-custom-vax': () => saveCustomVax(),
        'delete-custom-vax': ({ itemId }) => deleteCustomVax(itemId),
        // symptom checker
        'start-ai-chat': () => startAIChat(),
        'send-message': () => sendMessage(),
        'handle-enter': (dataset, event) => handleEnter(event),
    };

    registerActions(actionHandlers);
    installActionDelegation();

    // --- SHARED NAMESPACE ---
    // The only global this module creates. `admin-console.js` is a classic
    // (deferred) script, so it cannot see module-scoped bindings; everything it
    // genuinely needs is reachable here. Mutable state is exposed as accessor
    // properties so reads and writes stay on this module's live variables.
    const MedTech = {};
    Object.defineProperties(MedTech, {
        currentUser: { enumerable: true, get: () => currentUser },
        isAdminUser: { enumerable: true, get: () => isAdminUser },
        adminCamps: {
            enumerable: true,
            get: () => adminCamps,
            set: (value) => { adminCamps = value; },
        },
        selectedAdminCamp: {
            enumerable: true,
            get: () => selectedAdminCamp,
            set: (value) => { selectedAdminCamp = value; },
        },
        adminPersonalPatients: {
            enumerable: true,
            get: () => adminPersonalPatients,
            set: (value) => { adminPersonalPatients = value; },
        },
        activeCamp: {
            enumerable: true,
            get: () => activeCamp,
            set: (value) => { activeCamp = value; },
        },
        members: {
            enumerable: true,
            get: () => members,
            set: (value) => { setMembers(value); members = getMembers(); },
        },
        currentPatientId: {
            enumerable: true,
            get: () => getCurrentPatientId(),
            set: (value) => { setCurrentPatientId(value); },
        },
    });
    Object.assign(MedTech, {
        escapeHtml,
        showScreen,
        renderCampBanner,
        renderDashboard,
        registerActions,
    });
    window.MedTech = MedTech;

// --- CONNECTIVITY / SYNC BADGE ---
function renderConnectivity() {
    const banner = document.getElementById('offlineBanner');
    if (banner) banner.style.display = navigator.onLine ? 'none' : 'block';
    if (!navigator.onLine) renderSyncBadge('offline');
}
window.addEventListener('online', renderConnectivity);
window.addEventListener('offline', renderConnectivity);
renderConnectivity();

if (isBridgeAvailable()) {
    bridge.on('notification.open', (payload) => {
        if (payload && payload.patientId) openMember(payload.patientId);
    });
    // Re-register future reminders once the first render has settled.
    setTimeout(reconcileReminders, 1500);
}

