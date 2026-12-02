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
            getFirestore,
            collection,
            collectionGroup,
            doc,
            setDoc,
            getDoc,
            getDocs,
            deleteDoc,
            writeBatch,
            query,
            where
        } from "../vendor/firebase-bundle.js";

        const firebaseConfig = {
            apiKey: "AIzaSyAVRU8379M3FZatzxiZ-DOdL9-7rF2ccVQ",
            authDomain: "medtech-ebe70.firebaseapp.com",
            projectId: "medtech-ebe70",
            storageBucket: "medtech-ebe70.firebasestorage.app",
            messagingSenderId: "568352743710",
            appId: "1:568352743710:web:c8fb0b520790b60408e90f"
        };

        const firebaseApp = initializeApp(firebaseConfig);
        // The native Google Sign-In bridge supplies an ID token and the app never
        // uses the web SDK's popup/redirect flow. Initializing Auth without a
        // popupRedirectResolver keeps the SDK from loading the gapi iframe script
        // from apis.google.com, which the strict `script-src 'self'` CSP blocks.
        const auth = initializeAuth(firebaseApp, {
            persistence: [
                indexedDBLocalPersistence,
                browserLocalPersistence,
                browserSessionPersistence
            ]
        });
        const db = getFirestore(firebaseApp);

        // Expose to the rest of the app (this file's main script is non-module,
        // so we attach these to window to bridge the two)
        window.firebaseAuth = auth;
        window.firebaseDb = db;
        window.firebaseFns = {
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
            where
        };

        // Fire a custom event once Firebase is ready, so the main script
        // (which loads separately) knows it's safe to use window.firebaseAuth etc.
        window.dispatchEvent(new Event('firebase-ready'));
