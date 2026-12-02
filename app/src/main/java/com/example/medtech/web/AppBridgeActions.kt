package com.example.medtech.web

import com.example.medtech.MainActivity
import org.json.JSONObject

/**
 * Actions exposed to the bundled page. Payload/response shapes follow the
 * `{id, action, payload}` -> `{id, ok, data, error}` bridge protocol.
 *
 * Task 11 will replace `notification.schedule` with ReminderScheduler and add
 * `notification.cancel` plus the richer ReminderSpec API.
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
            val delayMinutes = payload.optInt("delayMinutes", 0)
            require(title.isNotEmpty()) { "title is required" }
            require(delayMinutes > 0) { "delayMinutes must be greater than 0" }
            activity.scheduleNotification(title, payload.optString("body"), delayMinutes)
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
