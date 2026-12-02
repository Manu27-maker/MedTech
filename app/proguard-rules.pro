# Keep the JavaScript-facing bridge methods: R8 must not rename or strip the
# methods reached reflectively through @JavascriptInterface.
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# WebMessageListener callbacks are invoked by the AndroidX WebKit runtime.
-keep class com.example.medtech.web.WebBridge { *; }
-keep class com.example.medtech.web.AppBridgeActions { *; }

# WorkManager instantiates workers reflectively from their class names.
-keep class com.example.medtech.notifications.ReminderWorker { *; }

# Keep annotation metadata used by WebView and WorkManager.
-keepattributes *Annotation*
