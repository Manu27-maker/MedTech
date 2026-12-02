package com.example.medtech

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class ManifestPolicyTest {
    private val manifest: String by lazy {
        val moduleRelative = File("src/main/AndroidManifest.xml")
        val file = if (moduleRelative.exists()) moduleRelative else File("app/src/main/AndroidManifest.xml")
        file.readText()
    }

    @Test fun backupIsDisabled() {
        assertTrue(manifest.contains("android:allowBackup=\"false\""))
    }

    @Test fun backupRulesExcludeEverything() {
        val rules = File("src/main/res/xml/backup_rules.xml").readText()
        assertTrue(rules.contains("domain=\"sharedpref\""))
        assertTrue(rules.contains("path=\".\""))
    }

    @Test fun unusedCallPermissionIsRemoved() {
        assertFalse(manifest.contains("android.permission.CALL_PHONE"))
    }
}
