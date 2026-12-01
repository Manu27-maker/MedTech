        import { initializeApp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js";
        import {
            getAuth,
            createUserWithEmailAndPassword,
            signInWithEmailAndPassword,
            signInWithCredential,
            GoogleAuthProvider,
            signOut,
            onAuthStateChanged
        } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";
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
        } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";

        const firebaseConfig = {
            apiKey: "AIzaSyAVRU8379M3FZatzxiZ-DOdL9-7rF2ccVQ",
            authDomain: "medtech-ebe70.firebaseapp.com",
            projectId: "medtech-ebe70",
            storageBucket: "medtech-ebe70.firebasestorage.app",
            messagingSenderId: "568352743710",
            appId: "1:568352743710:web:c8fb0b520790b60408e90f"
        };

        const firebaseApp = initializeApp(firebaseConfig);
        const auth = getAuth(firebaseApp);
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
