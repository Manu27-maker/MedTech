package com.example.medtech

import android.annotation.SuppressLint
import android.app.AlertDialog
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.webkit.JsResult
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.app.NotificationCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import org.json.JSONObject
import com.google.android.gms.auth.api.signin.GoogleSignIn
import com.google.android.gms.auth.api.signin.GoogleSignInClient
import com.google.android.gms.auth.api.signin.GoogleSignInOptions
import com.google.android.gms.common.api.ApiException
import com.example.medtech.web.AppBridgeActions
import com.example.medtech.web.UrlAllowlist
import com.example.medtech.web.WebBridge
import java.io.ByteArrayInputStream
import java.util.concurrent.TimeUnit

class MainActivity : ComponentActivity() {
    private lateinit var webView: WebView
    private lateinit var googleSignInClient: GoogleSignInClient
    private lateinit var bridge: WebBridge

    private var pendingPermissionRequest: PermissionRequest? = null
    @Volatile private var googleSignInInProgress = false

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { isGranted ->
        if (!isGranted) {
            Log.w("MedTech", "Notification permission denied — reminders won't show.")
            AlertDialog.Builder(this)
                .setTitle("Notifications Disabled")
                .setMessage("You won't receive vaccination or checkup reminders unless you enable notifications in Settings.")
                .setPositiveButton("OK", null)
                .show()
        }
    }

    private val cameraPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { isGranted ->
        if (isGranted) {
            pendingPermissionRequest?.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
        } else {
            pendingPermissionRequest?.deny()
            AlertDialog.Builder(this)
                .setTitle("Camera Permission Needed")
                .setMessage("Camera access is required to scan patient QR codes. You can enable it in Settings.")
                .setPositiveButton("OK", null)
                .show()
        }
        pendingPermissionRequest = null
    }

    // ✅ NEW: Handles the result of the native Google account picker.
    // The idToken is forwarded to the WebView, where the Firebase JS SDK
    // completes the sign-in — the JS SDK keeps its own session, so a native
    // FirebaseAuth sign-in would never be visible to the page (which does all
    // of its Firestore reads/writes off `currentUser`).
    private val googleSignInLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        try {
            val account = GoogleSignIn.getSignedInAccountFromIntent(result.data)
                .getResult(ApiException::class.java)
            val idToken = account.idToken
            if (idToken == null) {
                googleSignInInProgress = false
                emitAuthError("No ID token returned from Google.")
                return@registerForActivityResult
            }
            Log.i("MedTech", "Google sign-in produced an ID token, handing it to the WebView")
            googleSignInInProgress = false
            bridge.emit("auth.google.idToken", JSONObject().put("idToken", idToken))
        } catch (e: ApiException) {
            googleSignInInProgress = false
            Log.e("MedTech", "Google sign-in failed, status code: ${e.statusCode}", e)
            emitAuthError("Google sign-in was cancelled or failed.")
        }
    }

    // Pushes a user-visible Google sign-in error to bridge subscribers.
    private fun emitAuthError(message: String) {
        if (!::bridge.isInitialized) return
        bridge.emit("auth.google.error", JSONObject().put("message", message))
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)

        if (applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0) {
            WebView.setWebContentsDebuggingEnabled(true)
        }

        // ✅ NEW: Configure Google Sign-In. requestIdToken needs your Firebase project's
        // Web client ID — Firebase adds this to google-services.json automatically
        // once Google sign-in is enabled, and getString(R.string.default_web_client_id)
        // reads it from there.
        val gso = GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
            .requestIdToken(getString(R.string.default_web_client_id))
            .requestEmail()
            .build()
        googleSignInClient = GoogleSignIn.getClient(this, gso)

        webView = WebView(this)
        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.mediaPlaybackRequiresUserGesture = false
        webView.settings.allowFileAccess = false
        webView.settings.allowContentAccess = false
        webView.settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW

        bridge = WebBridge(webView)
        AppBridgeActions(this).install(bridge)
        bridge.register()

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView.webViewClient = object : WebViewClientCompat() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                val url = request.url.toString()
                if (UrlAllowlist.isAppAsset(url)) {
                    return assetLoader.shouldInterceptRequest(request.url)
                }
                if (UrlAllowlist.isAllowed(url)) return null
                return WebResourceResponse(
                    "text/plain",
                    "utf-8",
                    403,
                    "Forbidden",
                    emptyMap(),
                    ByteArrayInputStream(ByteArray(0))
                )
            }

            @Suppress("DEPRECATION")
            override fun onReceivedError(
                view: WebView,
                errorCode: Int,
                description: String,
                failingUrl: String
            ) {
                Log.e("MedTech", "WebView load failed: $errorCode $description")
                AlertDialog.Builder(this@MainActivity)
                    .setTitle("Connection problem")
                    .setMessage("MedTech could not load. Check your connection and try again.")
                    .setPositiveButton("Retry") { _, _ -> view.reload() }
                    .setNegativeButton("Close", null)
                    .show()
            }

            override fun onRenderProcessGone(
                view: WebView,
                detail: android.webkit.RenderProcessGoneDetail
            ): Boolean {
                Log.e("MedTech", "WebView renderer gone (crashed=${detail.didCrash()})")
                AlertDialog.Builder(this@MainActivity)
                    .setTitle("MedTech needs to restart")
                    .setMessage("The page stopped unexpectedly. Reopen it now?")
                    .setPositiveButton("Reopen") { _, _ -> recreate() }
                    .setNegativeButton("Close", null)
                    .show()
                return true
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val uri = request.url
                if (request.isForMainFrame && uri.scheme.equals("tel", ignoreCase = true)) {
                    return try {
                        val intent = Intent(Intent.ACTION_DIAL, uri)
                        startActivity(intent)
                        true
                    } catch (e: Exception) {
                        Log.e("MedTech", "Failed to open dialer", e)
                        AlertDialog.Builder(this@MainActivity)
                            .setTitle("Unable to Dial")
                            .setMessage("Could not open the phone dialer. Please dial manually.")
                            .setPositiveButton("OK", null)
                            .show()
                        true
                    }
                }

                val isAppAsset = uri.scheme.equals("https", ignoreCase = true) &&
                    uri.host.equals("appassets.androidplatform.net", ignoreCase = true) &&
                    uri.userInfo == null &&
                    uri.path?.startsWith("/assets/") == true
                if (UrlAllowlist.isAppAsset(uri.toString())) return false

                if (request.isForMainFrame &&
                    (uri.scheme.equals("http", ignoreCase = true) || uri.scheme.equals("https", ignoreCase = true))) {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                    } catch (e: Exception) {
                        Log.w("MedTech", "No external app can open the requested web link", e)
                    }
                }
                // Block all non-app origins from loading inside the bridge-enabled WebView.
                return true
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onJsConfirm(view: WebView?, url: String?, message: String?, result: JsResult?): Boolean {
                try {
                    AlertDialog.Builder(this@MainActivity)
                        .setTitle("Confirm")
                        .setMessage(message)
                        .setPositiveButton("OK") { _, _ -> result?.confirm() }
                        .setNegativeButton("Cancel") { _, _ -> result?.cancel() }
                        .create().show()
                } catch (e: Exception) {
                    Log.e("MedTech", "Failed to show confirm dialog", e)
                    result?.cancel()
                }
                return true
            }

            override fun onJsAlert(view: WebView?, url: String?, message: String?, result: JsResult?): Boolean {
                try {
                    AlertDialog.Builder(this@MainActivity)
                        .setTitle("Alert")
                        .setMessage(message)
                        .setPositiveButton("OK") { _, _ -> result?.confirm() }
                        .create().show()
                } catch (e: Exception) {
                    Log.e("MedTech", "Failed to show alert dialog", e)
                    result?.confirm()
                }
                return true
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                val origin = request.origin
                val isAppOrigin = origin.scheme.equals("https", ignoreCase = true) &&
                    origin.host.equals("appassets.androidplatform.net", ignoreCase = true) &&
                    origin.userInfo == null
                if (!isAppOrigin) {
                    request.deny()
                    return
                }

                val wantsCamera = request.resources.any { it == PermissionRequest.RESOURCE_VIDEO_CAPTURE }
                if (!wantsCamera) {
                    request.deny()
                    return
                }

                val cameraPermission = android.Manifest.permission.CAMERA
                if (checkSelfPermission(cameraPermission) == android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
                } else {
                    pendingPermissionRequest = request
                    cameraPermissionLauncher.launch(cameraPermission)
                }
            }
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val permission = android.Manifest.permission.POST_NOTIFICATIONS
            if (checkSelfPermission(permission) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                notificationPermissionLauncher.launch(permission)
            }
        }

        webView.loadUrl("https://appassets.androidplatform.net/assets/medtech.html")
        setContentView(webView)

        ViewCompat.setOnApplyWindowInsetsListener(webView) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) webView.goBack() else finish()
            }
        })
    }

    fun showNotification(title: String, message: String) {
        try {
            if (title.isBlank()) {
                Log.w("MedTech", "showNotification called with blank title, ignoring.")
                return
            }
            sendNotification(this, title, message)
        } catch (e: Exception) {
            Log.e("MedTech", "showNotification failed", e)
        }
    }

    fun scheduleNotification(title: String, body: String, delayMinutes: Int) {
        try {
            if (title.isBlank()) {
                Log.w("MedTech", "scheduleNotification called with blank title, ignoring.")
                return
            }
            if (delayMinutes <= 0) {
                Log.w("MedTech", "scheduleNotification called with invalid delay: $delayMinutes")
                return
            }

            val data = workDataOf(
                "title" to title,
                "body" to body
            )

            val workRequest = OneTimeWorkRequestBuilder<NotificationWorker>()
                .setInitialDelay(delayMinutes.toLong(), TimeUnit.MINUTES)
                .setInputData(data)
                .build()

            WorkManager.getInstance(this).enqueue(workRequest)
        } catch (e: Exception) {
            Log.e("MedTech", "scheduleNotification failed", e)
        }
    }

    // Called from the bridge when the person taps "Sign in with Google".
    fun signInWithGoogle() {
        if (googleSignInInProgress) {
            Log.w("MedTech", "signInWithGoogle called while already in progress, ignoring.")
            return
        }
        googleSignInInProgress = true
        runOnUiThread {
            val signInIntent = googleSignInClient.signInIntent
            googleSignInLauncher.launch(signInIntent)
        }
    }

    // Called on logout so the native Google session is cleared too.
    fun signOutGoogle() {
        runOnUiThread {
            googleSignInClient.signOut()
        }
    }

    // Opens the dialer with the number pre-filled; never places a call directly.
    fun openDialer(number: String): Boolean {
        return try {
            val uri = Uri.parse("tel:" + Uri.encode(number))
            startActivity(Intent(Intent.ACTION_DIAL, uri))
            true
        } catch (e: Exception) {
            Log.e("MedTech", "Failed to open dialer", e)
            AlertDialog.Builder(this)
                .setTitle("Unable to Dial")
                .setMessage("Could not open the phone dialer. Please dial manually.")
                .setPositiveButton("OK", null)
                .show()
            false
        }
    }

    // Returns true when already granted; otherwise starts the request and reports false.
    fun requestNotificationPermission(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        val permission = android.Manifest.permission.POST_NOTIFICATIONS
        if (checkSelfPermission(permission) == android.content.pm.PackageManager.PERMISSION_GRANTED) {
            return true
        }
        runOnUiThread { notificationPermissionLauncher.launch(permission) }
        return false
    }

    // Returns true when already granted; otherwise starts the request and reports false.
    fun requestCameraPermission(): Boolean {
        val permission = android.Manifest.permission.CAMERA
        if (checkSelfPermission(permission) == android.content.pm.PackageManager.PERMISSION_GRANTED) {
            return true
        }
        runOnUiThread { cameraPermissionLauncher.launch(permission) }
        return false
    }

    override fun onPause() {
        super.onPause()
        if (::webView.isInitialized) webView.onPause()
        if (::bridge.isInitialized) bridge.emit("app.pause", JSONObject())
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) webView.onResume()
        if (::bridge.isInitialized) bridge.emit("app.resume", JSONObject())
    }

    override fun onDestroy() {
        if (::webView.isInitialized) {
            webView.loadUrl("about:blank")
            webView.destroy()
        }
        super.onDestroy()
    }

    class NotificationWorker(
        context: Context,
        params: WorkerParameters
    ) : Worker(context, params) {
        override fun doWork(): Result {
            return try {
                val title = inputData.getString("title") ?: "MedTech Reminder"
                val body = inputData.getString("body") ?: ""
                sendNotification(applicationContext, title, body)
                Result.success()
            } catch (e: Exception) {
                Log.e("MedTech", "NotificationWorker failed", e)
                Result.failure()
            }
        }
    }

    companion object {
        fun sendNotification(context: Context, title: String, message: String) {
            try {
                val channelId = "medtech_notifications"
                val notificationManager =
                    context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                        ?: run {
                            Log.e("MedTech", "NotificationManager unavailable")
                            return
                        }

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    val channel = NotificationChannel(
                        channelId, "Reminders",
                        NotificationManager.IMPORTANCE_HIGH
                    )
                    notificationManager.createNotificationChannel(channel)
                }

                val builder = NotificationCompat.Builder(context, channelId)
                    .setSmallIcon(android.R.drawable.ic_dialog_info)
                    .setContentTitle(title)
                    .setContentText(message)
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setAutoCancel(true)

                notificationManager.notify(System.currentTimeMillis().toInt(), builder.build())
            } catch (e: SecurityException) {
                Log.e("MedTech", "Notification permission not granted", e)
            } catch (e: Exception) {
                Log.e("MedTech", "sendNotification failed", e)
            }
        }
    }
}
