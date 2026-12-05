import { initializeApp } from 'firebase/app';
import {
    browserLocalPersistence,
    getAuth,
    GoogleAuthProvider,
    onAuthStateChanged,
    setPersistence,
    signInWithEmailAndPassword,
    signInWithPopup,
    signOut
} from 'firebase/auth';
import {
    collection,
    collectionGroup,
    deleteDoc,
    doc,
    getDoc,
    getDocs,
    getFirestore,
    limit,
    orderBy,
    query,
    setDoc,
    writeBatch
} from 'firebase/firestore';

const firebaseConfig = {
    apiKey: 'AIzaSyAVRU8379M3FZatzxiZ-DOdL9-7rF2ccVQ',
    authDomain: 'medtech-ebe70.firebaseapp.com',
    projectId: 'medtech-ebe70',
    storageBucket: 'medtech-ebe70.firebasestorage.app',
    messagingSenderId: '568352743710',
    appId: '1:568352743710:web:c8fb0b520790b60408e90f'
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);

// Local-only admin console: keep the admin session in this browser only.
export const authReady = setPersistence(auth, browserLocalPersistence);

export const firebaseFns = {
    collection,
    collectionGroup,
    deleteDoc,
    doc,
    getDoc,
    getDocs,
    limit,
    orderBy,
    query,
    setDoc,
    writeBatch
};

export function watchAuth(callback) {
    return onAuthStateChanged(auth, callback);
}

export async function signInEmail(email, password) {
    await authReady;
    return signInWithEmailAndPassword(auth, email, password);
}

export async function signInGoogle() {
    await authReady;
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    return signInWithPopup(auth, provider);
}

export function signOutAdmin() {
    return signOut(auth);
}
