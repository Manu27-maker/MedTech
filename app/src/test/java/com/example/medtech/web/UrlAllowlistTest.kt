package com.example.medtech.web

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class UrlAllowlistTest {
    @Test fun allowsAppAssets() {
        assertTrue(UrlAllowlist.isAppAsset("https://appassets.androidplatform.net/assets/medtech.html"))
        assertTrue(UrlAllowlist.isAllowed("https://appassets.androidplatform.net/assets/js/app.js"))
    }

    @Test fun allowsFirebaseHosts() {
        assertTrue(UrlAllowlist.isAllowed("https://firestore.googleapis.com/v1/projects/x"))
        assertTrue(UrlAllowlist.isAllowed("https://identitytoolkit.googleapis.com/v1/accounts"))
        assertTrue(UrlAllowlist.isAllowed("https://securetoken.googleapis.com/v1/token"))
    }

    @Test fun blocksArbitraryHosts() {
        assertFalse(UrlAllowlist.isAllowed("https://evil.example/x"))
        assertFalse(UrlAllowlist.isAllowed("http://firestore.googleapis.com/v1/projects/x"))
        assertFalse(UrlAllowlist.isAppAsset("https://evil.example/assets/x"))
    }

    @Test fun blocksUserInfo() {
        assertFalse(UrlAllowlist.isAppAsset("https://user@appassets.androidplatform.net/assets/x"))
        assertFalse(UrlAllowlist.isAllowed("https://user@firestore.googleapis.com/v1/x"))
    }
}
