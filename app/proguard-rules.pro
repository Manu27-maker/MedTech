# Keep the JavaScript-facing bridge methods: R8 must not rename or strip the
# methods reached reflectively through @JavascriptInterface.
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# WebMessageListener callbacks are invoked by the AndroidX WebKit runtime.
-keep class com.example.medtech.web.WebBridge { *; }
-keep class com.example.medtech.web.AppBridgeActions { *; }

# WorkManager instantiates workers reflectively from their class names, and
# its Room database implementation is looked up by name at runtime.
-keep class com.example.medtech.notifications.ReminderWorker { *; }
-keep class androidx.work.impl.WorkDatabase_Impl { *; }
-keep class androidx.work.impl.WorkDatabase { *; }

# Keep annotation metadata used by WebView and WorkManager.
-keepattributes *Annotation*
