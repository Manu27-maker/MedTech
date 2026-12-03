package com.example.medtech.web

import com.example.medtech.MainActivity
import com.example.medtech.notifications.ReminderScheduler
import com.example.medtech.notifications.ReminderSpec
import org.json.JSONObject

/**
 * Actions exposed to the bundled page. Payload/response shapes follow the
 * `{id, action, payload}` -> `{id, ok, data, error}` bridge protocol.
 *
 * Reminders are scheduled through WorkManager and can be cancelled by id.
 */
class AppBridgeActions(private val activity: MainActivity) {

    fun install(bridge: WebBridge) {
        bridge.addAction("notification.show") { payload ->
            val title = payload.optString("title").trim()
            require(title.isNotEmpty()) { "title is required" }
            activity.showNotification(title, payload.optString("body"))
            ok()
        }

        bridge.addAction("notification.schedule") { payload ->
            val title = payload.optString("title").trim()
            require(title.isNotEmpty()) { "title is required" }
            val id = payload.optString("id").trim().ifEmpty {
                "rem-" + System.currentTimeMillis()
            }
            val delayMinutes = payload.optInt("delayMinutes", 0)
            val triggerAt = payload.optLong("triggerAtMillis", 0L).takeIf { it > 0L }
                ?: (System.currentTimeMillis() + delayMinutes.coerceAtLeast(0) * 60_000L)
            val spec = ReminderSpec(
                id = id,
                patientId = payload.optString("patientId"),
                title = title,
                body = payload.optString("body"),
                triggerAtMillis = triggerAt,
                recurrence = payload.optString("recurrence", "none")
            )
            ReminderScheduler(activity).schedule(spec)
            JSONObject().put("ok", true).put("workId", ReminderScheduler.workName(id))
        }

        bridge.addAction("notification.cancel") { payload ->
            val id = payload.optString("id").trim()
            require(id.isNotEmpty()) { "id is required" }
            ReminderScheduler(activity).cancel(id)
            ok()
        }

        bridge.addAction("auth.google.signIn") {
            activity.signInWithGoogle()
            JSONObject().put("ok", true).put("started", true)
        }

        bridge.addAction("auth.google.signOut") {
            activity.signOutGoogle()
            ok()
        }

        bridge.addAction("theme.apply") { payload ->
 activity.applyWebTheme(payload.optBoolean("dark", false))
 JSONObject().put("ok", true)
 }

 bridge.addAction("dial") { payload ->
            val number = payload.optString("number").trim()
            require(number.isNotEmpty()) { "number is required" }
            val opened = activity.openDialer(number)
            JSONObject().put("ok", opened)
        }

        bridge.addAction("permission.notification.request") {
            val granted = activity.requestNotificationPermission()
            JSONObject().put("ok", true).put("granted", granted)
        }

        bridge.addAction("permission.camera.request") {
            val granted = activity.requestCameraPermission()
            JSONObject().put("ok", true).put("granted", granted)
        }
    }

    private fun ok(): JSONObject = JSONObject().put("ok", true)
}
