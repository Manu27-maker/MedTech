package com.example.medtech.web

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class WebBridgeTest {

    @Test
    fun rejectsForeignOrigin() {
        assertFalse(WebBridge.isAllowedOrigin("https://evil.example", true))
        assertFalse(WebBridge.isAllowedOrigin("https://appassets.androidplatform.net", false))
        assertFalse(WebBridge.isAllowedOrigin("https://appassets.androidplatform.net.evil.example", true))
        assertFalse(WebBridge.isAllowedOrigin("http://appassets.androidplatform.net", true))
        assertFalse(WebBridge.isAllowedOrigin(null, true))
    }

    @Test
    fun acceptsAppOriginMainFrame() {
        assertTrue(WebBridge.isAllowedOrigin("https://appassets.androidplatform.net", true))
        assertTrue(WebBridge.isAllowedOrigin("https://appassets.androidplatform.net/", true))
        assertTrue(WebBridge.isAllowedOrigin("https://appassets.androidplatform.net:443", true))
    }

    @Test
    fun parsesRequest() {
        val request = WebBridge.parseRequest("""{"id":"1","action":"notification.show","payload":{"title":"x"}}""")
        assertEquals("1", request.id)
        assertEquals("notification.show", request.action)
        assertEquals("x", request.payload.optString("title"))
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsRequestWithoutAction() {
        WebBridge.parseRequest("""{"id":"1"}""")
    }
}
