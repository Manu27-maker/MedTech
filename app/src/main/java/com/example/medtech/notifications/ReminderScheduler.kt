package com.example.medtech.notifications

import android.content.Context
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.workDataOf
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import java.util.concurrent.TimeUnit

/**
 * A reminder that can survive app restarts and (for recurring reminders) be
 * re-scheduled by ReminderWorker after it fires.
 */
data class ReminderSpec(
    val id: String,
    val patientId: String,
    val title: String,
    val body: String,
    val triggerAtMillis: Long,
    val recurrence: String = "none"
)

class ReminderScheduler(context: Context) {
    private val appContext = context.applicationContext
    private val prefs = appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun schedule(spec: ReminderSpec) {
        val delay = (spec.triggerAtMillis - System.currentTimeMillis()).coerceAtLeast(0L)
        val request = OneTimeWorkRequestBuilder<ReminderWorker>()
            .setInitialDelay(delay, TimeUnit.MILLISECONDS)
            .setInputData(
                workDataOf(
                    "id" to spec.id,
                    "patientId" to spec.patientId,
                    "title" to spec.title,
                    "body" to spec.body,
                    "triggerAtMillis" to spec.triggerAtMillis,
                    "recurrence" to spec.recurrence
                )
            )
            .addTag(TAG)
            .build()
        WorkManager.getInstance(appContext)
            .enqueueUniqueWork(workName(spec.id), androidx.work.ExistingWorkPolicy.REPLACE, request)
        saveSpec(spec)
    }

    fun cancel(id: String) {
        WorkManager.getInstance(appContext).cancelUniqueWork(workName(id))
        val all = readSpecs().toMutableMap()
        all.remove(id)
        writeSpecs(all)
    }

    /** Cancels reminders that no longer exist and re-registers every live one. */
    fun reconcile(specs: List<ReminderSpec>) {
        val wanted = specs.associateBy { it.id }
        for (id in readSpecs().keys) {
            if (!wanted.containsKey(id)) cancel(id)
        }
        for (spec in specs) schedule(spec)
    }

    private fun saveSpec(spec: ReminderSpec) {
        val all = readSpecs().toMutableMap()
        all[spec.id] = spec
        writeSpecs(all)
    }

    private fun readSpecs(): Map<String, ReminderSpec> {
        val raw = prefs.getString(KEY_SPECS, null) ?: return emptyMap()
        return try {
            val array = JSONArray(raw)
            val result = mutableMapOf<String, ReminderSpec>()
            for (i in 0 until array.length()) {
                val obj = array.getJSONObject(i)
                val id = obj.optString("id")
                if (id.isNotEmpty()) {
                    result[id] = ReminderSpec(
                        id = id,
                        patientId = obj.optString("patientId"),
                        title = obj.optString("title"),
                        body = obj.optString("body"),
                        triggerAtMillis = obj.optLong("triggerAtMillis"),
                        recurrence = obj.optString("recurrence", "none")
                    )
                }
            }
            result
        } catch (e: Exception) {
            emptyMap()
        }
    }

    private fun writeSpecs(specs: Map<String, ReminderSpec>) {
        val array = JSONArray()
        for (spec in specs.values) {
            array.put(
                JSONObject()
                    .put("id", spec.id)
                    .put("patientId", spec.patientId)
                    .put("title", spec.title)
                    .put("body", spec.body)
                    .put("triggerAtMillis", spec.triggerAtMillis)
                    .put("recurrence", spec.recurrence)
            )
        }
        prefs.edit().putString(KEY_SPECS, array.toString()).apply()
    }

    companion object {
        private const val PREFS = "medtech_reminders"
        private const val KEY_SPECS = "specs"
        private const val TAG = "medtech_reminder"

        fun workName(id: String): String = "reminder-$id"

        /** Next occurrence at the same local hour/minute, or 0 for one-shot reminders. */
        fun nextOccurrence(recurrence: String, fromMillis: Long, hour: Int, minute: Int): Long {
            if (recurrence == "none") return 0L
            val from = Calendar.getInstance().apply { timeInMillis = fromMillis }
            val next = Calendar.getInstance().apply {
                timeInMillis = fromMillis
                set(Calendar.HOUR_OF_DAY, hour)
                set(Calendar.MINUTE, minute)
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
            }
            if (!next.after(from)) {
                when (recurrence) {
                    "daily" -> next.add(Calendar.DAY_OF_YEAR, 1)
                    "weekly" -> next.add(Calendar.WEEK_OF_YEAR, 1)
                    "monthly" -> next.add(Calendar.MONTH, 1)
                    else -> return 0L
                }
            }
            return next.timeInMillis
        }
    }
}
