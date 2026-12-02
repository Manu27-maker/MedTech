package com.example.medtech.notifications

import android.content.Context
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.Calendar

class ReminderWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        return try {
            val id = inputData.getString("id") ?: return Result.failure()
            val patientId = inputData.getString("patientId").orEmpty()
            val title = inputData.getString("title") ?: "MedTech Reminder"
            val body = inputData.getString("body").orEmpty()
            val triggerAt = inputData.getLong("triggerAtMillis", System.currentTimeMillis())
            val recurrence = inputData.getString("recurrence") ?: "none"

            NotificationHelper.show(applicationContext, id, title, body, patientId, id)

            if (recurrence != "none") {
                val calendar = Calendar.getInstance().apply { timeInMillis = triggerAt }
                val next = ReminderScheduler.nextOccurrence(
                    recurrence,
                    triggerAt,
                    calendar.get(Calendar.HOUR_OF_DAY),
                    calendar.get(Calendar.MINUTE)
                )
                if (next > 0L) {
                    ReminderScheduler(applicationContext).schedule(
                        ReminderSpec(id, patientId, title, body, next, recurrence)
                    )
                }
            }
            Result.success()
        } catch (e: Exception) {
            Result.failure()
        }
    }
}
