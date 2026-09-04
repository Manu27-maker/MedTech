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
import android.webkit.JavascriptInterface
import android.webkit.JsResult
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.app.NotificationCompat
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import java.util.concurrent.TimeUnit

class MainActivity : ComponentActivity() {
    private lateinit var webView: WebView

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

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        webView = WebView(this)
        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true

        webView.addJavascriptInterface(WebAppInterface(this), "AndroidBridge")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, url: String?): Boolean {
                // ✅ FIX: wrapped in try/catch — malformed tel: URIs or missing
                // dialer apps on some devices could otherwise crash the app.
                if (url != null && url.startsWith("tel:")) {
                    return try {
                        val intent = Intent(Intent.ACTION_DIAL, Uri.parse(url))
                        startActivity(intent)
                        true
                    } catch (e: Exception) {
                        Log.e("MedTech", "Failed to open dialer for $url", e)
                        AlertDialog.Builder(this@MainActivity)
                            .setTitle("Unable to Dial")
                            .setMessage("Could not open the phone dialer. Please dial manually.")
                            .setPositiveButton("OK", null)
                            .show()
                        true
                    }
                }
                return false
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
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val permission = android.Manifest.permission.POST_NOTIFICATIONS
            if (checkSelfPermission(permission) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                notificationPermissionLauncher.launch(permission)
            }
        }

        webView.loadUrl("file:///android_asset/medtech.html")
        setContentView(webView)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) webView.goBack() else finish()
            }
        })
    }

    class WebAppInterface(private val mContext: Context) {

        // ✅ FIX: try/catch so a failure here (e.g. NotificationManager issue)
        // logs an error instead of crashing the WebView/app.
        @JavascriptInterface
        fun showNotification(title: String, message: String) {
            try {
                if (title.isBlank()) {
                    Log.w("MedTech", "showNotification called with blank title, ignoring.")
                    return
                }
                sendNotification(mContext, title, message)
            } catch (e: Exception) {
                Log.e("MedTech", "showNotification failed", e)
            }
        }

        // ✅ FIX: validates delayMinutes and wraps WorkManager enqueue in try/catch
        @JavascriptInterface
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

                WorkManager.getInstance(mContext).enqueue(workRequest)
            } catch (e: Exception) {
                Log.e("MedTech", "scheduleNotification failed", e)
            }
        }
    }

    class NotificationWorker(
        context: Context,
        params: WorkerParameters
    ) : Worker(context, params) {
        // ✅ FIX: catch errors inside the worker itself.
        // Returning Result.failure() (instead of letting it crash) tells
        // WorkManager the job is done — it won't retry forever on a bad state.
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
        // ✅ FIX: try/catch around the actual notification build/post logic,
        // since this is shared by both instant and scheduled paths.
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
                // Happens if POST_NOTIFICATIONS permission was denied/revoked
                Log.e("MedTech", "Notification permission not granted", e)
            } catch (e: Exception) {
                Log.e("MedTech", "sendNotification failed", e)
            }
        }
    }
}