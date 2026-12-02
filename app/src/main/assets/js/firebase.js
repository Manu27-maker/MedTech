import { initializeApp } from "../vendor/firebase-bundle.js";
import {
    initializeAuth,
    indexedDBLocalPersistence,
    browserLocalPersistence,
    browserSessionPersistence,
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    signInWithCredential,
    GoogleAuthProvider,
    signOut,
    onAuthStateChanged
} from "../vendor/firebase-bundle.js";
import {
    initializeFirestore,
    persistentLocalCache,
    persistentMultipleTabManager,
    collection,
    collectionGroup,
    doc,
    setDoc,
    getDoc,
    getDocs,
    deleteDoc,
    writeBatch,
    query,
    where,
    onSnapshot,
    orderBy,
    limit,
    startAfter
} from "../vendor/firebase-bundle.js";

const firebaseConfig = {
    apiKey: "AIzaSyAVRU8379M3FZatzxiZ-DOdL9-7rF2ccVQ",
    authDomain: "medtech-ebe70.firebaseapp.com",
    projectId: "medtech-ebe70",
    storageBucket: "medtech-ebe70.firebasestorage.app",
    messagingSenderId: "568352743710",
    appId: "1:568352743710:web:c8fb0b520790b60408e90f"
};

export const firebaseApp = initializeApp(firebaseConfig);

// The native Google Sign-In bridge supplies an ID token and the app never
// uses the web SDK's popup/redirect flow. Initializing Auth without a
// popupRedirectResolver keeps the SDK from loading the gapi iframe script
// from apis.google.com, which the strict script-src 'self' CSP blocks.
export const auth = initializeAuth(firebaseApp, {
    persistence: [
        indexedDBLocalPersistence,
        browserLocalPersistence,
        browserSessionPersistence
    ]
});

// Persistent cache keeps patient data available across app restarts while
// offline. Multi-tab coordination is harmless in a single WebView.
export const db = initializeFirestore(firebaseApp, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});

export const firebaseFns = {
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    signInWithCredential,
    GoogleAuthProvider,
    signOut,
    onAuthStateChanged,
    collection,
    collectionGroup,
    doc,
    setDoc,
    getDoc,
    getDocs,
    deleteDoc,
    writeBatch,
    query,
    where,
    onSnapshot,
    orderBy,
    limit,
    startAfter
};
