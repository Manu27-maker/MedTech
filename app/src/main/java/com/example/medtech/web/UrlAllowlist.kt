package com.example.medtech.web

import java.net.URI

/** Allowlist for URLs the WebView may load or fetch from. */
object UrlAllowlist {
    private const val APP_HOST = "appassets.androidplatform.net"

    private val FIREBASE_HOSTS = setOf(
        "firestore.googleapis.com",
        "identitytoolkit.googleapis.com",
        "securetoken.googleapis.com",
        "www.googleapis.com",
        "firebaseinstallations.googleapis.com"
    )

    private val EXTERNAL_HOSTS = setOf(
        "accounts.google.com",
        "apis.google.com",
        "fonts.gstatic.com"
    )

    @JvmStatic
    fun isAppAsset(url: String): Boolean {
        val uri = parse(url) ?: return false
        if (uri.userInfo != null) return false
        if (!uri.scheme.equals("https", true)) return false
        if (!uri.host.equals(APP_HOST, true)) return false
        val path = uri.path ?: return false
        return path.startsWith("/assets/")
    }

    @JvmStatic
    fun isAllowed(url: String): Boolean {
        val uri = parse(url) ?: return false
        if (uri.userInfo != null) return false
        if (!uri.scheme.equals("https", true)) return false
        val host = uri.host?.lowercase() ?: return false
        if (host == APP_HOST) return uri.path?.startsWith("/assets/") == true
        return FIREBASE_HOSTS.contains(host) || EXTERNAL_HOSTS.contains(host)
    }

    private fun parse(url: String): URI? = try {
        URI(url)
    } catch (e: Exception) {
        null
    }
}
