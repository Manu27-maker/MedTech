package com.example.medtech.notifications

import org.junit.Assert.assertEquals
import org.junit.Test

class ReminderSchedulerTest {
    @Test
    fun schedulesUniqueWork() {
        val spec = ReminderSpec("r1", "p1", "Title", "Body", 1000L, "none")
        assertEquals("reminder-r1", ReminderScheduler.workName(spec.id))
    }

    @Test
    fun recurrenceAdvanceByPeriod() {
        val from = 1000L
        assertEquals(0L, ReminderScheduler.nextOccurrence("none", from, 8, 0))
    }
}
