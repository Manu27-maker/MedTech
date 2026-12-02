import { auth, db, firebaseFns } from './firebase.js';

window.firebaseAuth = auth;
window.firebaseDb = db;
window.firebaseFns = firebaseFns;

window.dispatchEvent(new Event('firebase-ready'));
