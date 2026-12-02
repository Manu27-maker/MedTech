package com.example.medtech.web

import android.annotation.SuppressLint
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.net.URI
import java.util.concurrent.ConcurrentHashMap

/**
 * Origin-scoped JSON bridge between the bundled WebView page and native code.
 *
 * Protocol:
 *   request  {"id","action","payload"}
 *   response {"id","ok","data","error"}
 *   event    {"event","payload"}
 *
 * Modern WebViews get a WebMessageListener injected as `window.MedTechNativeBridge`.
 * WebViews without WEB_MESSAGE_LISTENER fall back to `window.MedTechLegacy`, a
 * @JavascriptInterface that refuses calls unless the current document is on the
 * app origin and pushes events back through `window.MedTechBridgeEvents`.
 */
class WebBridge(
    private val webView: WebView,
    private val allowedOrigin: String = DEFAULT_ALLOWED_ORIGIN
) {
    private val actions = ConcurrentHashMap<String, suspend (JSONObject) -> JSONObject>()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    @Volatile private var replyProxy: JavaScriptReplyProxy? = null
    @Volatile private var legacyMode = false

    fun addAction(name: String, action: suspend (JSONObject) -> JSONObject) {
        require(name.isNotBlank()) { "Action name must not be blank" }
        actions[name] = action
    }

    @SuppressLint("JavascriptInterface")
    fun register() {
        legacyMode = !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
        if (!legacyMode) {
            WebViewCompat.addWebMessageListener(
                webView,
                MODERN_OBJECT_NAME,
                setOf(allowedOrigin),
                WebViewCompat.WebMessageListener { _, message, sourceOrigin, isMainFrame, proxy ->
                    if (!isOriginAllowed(sourceOrigin.toString(), allowedOrigin, isMainFrame)) {
                        Log.w(TAG, "Rejected bridge message from $sourceOrigin (mainFrame=$isMainFrame)")
                        return@WebMessageListener
                    }
                    replyProxy = proxy
                    handleRawMessage(message.data ?: "") { response -> proxy.postMessage(response) }
                }
            )
        } else {
            Log.i(TAG, "WEB_MESSAGE_LISTENER unsupported; using guarded @JavascriptInterface fallback")
            webView.addJavascriptInterface(LegacyInterface(), LEGACY_OBJECT_NAME)
        }
    }

    /** Pushes an event to the page. [payload] must be a JSON object. */
    fun emit(event: String, payload: JSONObject) {
        val message = JSONObject()
            .put("event", event)
            .put("payload", payload)
            .toString()

        mainHandler.post {
            if (legacyMode) {
                dispatchLegacyEvent(message)
                return@post
            }

            val proxy = replyProxy
            if (proxy != null) {
                try {
                    proxy.postMessage(message)
                    return@post
                } catch (e: Exception) {
                    Log.w(TAG, "JavaScriptReplyProxy.postMessage failed, falling back", e)
                }
            }

            if (WebViewFeature.isFeatureSupported(WebViewFeature.POST_WEB_MESSAGE)) {
                try {
                    @Suppress("DEPRECATION")
                    WebViewCompat.postWebMessage(
                        webView,
                        WebMessageCompat(message),
                        Uri.parse(allowedOrigin)
                    )
                    return@post
                } catch (e: Exception) {
                    Log.w(TAG, "postWebMessage failed, falling back to evaluateJavascript", e)
                }
            }

            dispatchLegacyEvent(message)
        }
    }

    private fun handleRawMessage(raw: String, post: (String) -> Unit) {
        val request = try {
            parseRequest(raw)
        } catch (e: IllegalArgumentException) {
            Log.w(TAG, "Malformed bridge request: ${e.message}")
            post(errorResponse("", e.message ?: "Malformed request"))
            return
        }

        scope.launch {
            val response = try {
                val action = actions[request.action]
                    ?: throw IllegalArgumentException("Unknown action: ${request.action}")
                val data = action(request.payload)
                JSONObject()
                    .put("id", request.id)
                    .put("ok", true)
                    .put("data", data)
                    .toString()
            } catch (e: Exception) {
                Log.w(TAG, "Bridge action ${request.action} failed: ${e.message}")
                errorResponse(request.id, e.message ?: "Bridge action failed")
            }
            post(response)
        }
    }

    private fun errorResponse(id: String, message: String): String =
        JSONObject()
            .put("id", id)
            .put("ok", false)
            .put("error", message)
            .toString()

    private fun dispatchLegacyEvent(message: String) {
        val quoted = JSONObject.quote(message)
        webView.post {
            webView.evaluateJavascript(
                "window.MedTechBridgeEvents && window.MedTechBridgeEvents.dispatch($quoted);",
                null
            )
        }
    }

    private fun isCurrentUrlAllowed(): Boolean {
        val current = webView.url ?: return false
        if (!current.startsWith(allowedOrigin)) return false
        val rest = current.substring(allowedOrigin.length)
        return rest.isEmpty() || rest.startsWith("/") || rest.startsWith("?") || rest.startsWith("#")
    }

    private inner class LegacyInterface {
        @JavascriptInterface
        fun postMessage(raw: String) {
            if (!isCurrentUrlAllowed()) {
                Log.w(TAG, "Rejected legacy bridge message for current URL ${webView.url}")
                return
            }
            handleRawMessage(raw) { response ->
                val quoted = JSONObject.quote(response)
                webView.post {
                    webView.evaluateJavascript(
                        "window.MedTechBridgeEvents && window.MedTechBridgeEvents.dispatch($quoted);",
                        null
                    )
                }
            }
        }
    }

    data class BridgeRequest(val id: String, val action: String, val payload: JSONObject)

    companion object {
        const val DEFAULT_ALLOWED_ORIGIN = "https://appassets.androidplatform.net"
        const val MODERN_OBJECT_NAME = "MedTechNativeBridge"
        const val LEGACY_OBJECT_NAME = "MedTechLegacy"

        private const val TAG = "MedTechBridge"

        @JvmStatic
        fun isAllowedOrigin(origin: String?, isMainFrame: Boolean): Boolean =
            isOriginAllowed(origin, DEFAULT_ALLOWED_ORIGIN, isMainFrame)

        @JvmStatic
        fun parseRequest(raw: String): BridgeRequest {
            val json = JSONObject(raw)
            val id = json.optString("id", "")
            val action = json.optString("action", "")
            require(id.isNotBlank()) { "Missing request id" }
            require(action.isNotBlank()) { "Missing request action" }
            return BridgeRequest(
                id = id,
                action = action,
                payload = json.optJSONObject("payload") ?: JSONObject()
            )
        }

        private fun isOriginAllowed(
            origin: String?,
            allowedOrigin: String,
            isMainFrame: Boolean
        ): Boolean {
            if (!isMainFrame || origin.isNullOrBlank()) return false
            return try {
                val candidate = URI(origin)
                val allowed = URI(allowedOrigin)
                if (candidate.userInfo != null) return false
                if (candidate.scheme == null || !candidate.scheme.equals(allowed.scheme, true)) {
                    return false
                }
                if (candidate.host == null || !candidate.host.equals(allowed.host, true)) {
                    return false
                }
                effectivePort(candidate) == effectivePort(allowed)
            } catch (e: Exception) {
                false
            }
        }

        private fun effectivePort(uri: URI): Int {
            if (uri.port != -1) return uri.port
            return when (uri.scheme?.lowercase()) {
                "https" -> 443
                "http" -> 80
                else -> -1
            }
        }
    }
}
