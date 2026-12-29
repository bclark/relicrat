package net.digitalbc.relicrat

import android.webkit.WebView
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

/** Behavior 11: a WebView too old for the site. Runs on an Android 10 emulator that was never updated. */
@RunWith(AndroidJUnit4::class)
class OldWebViewTest : AppTest() {
    @Test fun anOldWebViewIsExplainedBeforeTheSiteOpens() {
        val version = WebView.getCurrentWebViewPackage()!!.versionName!!.substringBefore('.').toInt()
        assumeTrue("Needs a WebView older than 103, not $version", version < 103)
        launch(SITE)
        text(R.string.old_webview_title)
        text(R.string.old_webview)
        assertEquals(0, onActivity { pages(it).size })
        text(R.string.try_again).click()
        text(R.string.old_webview_title)
        assertTrue(text(R.string.change_server).isEnabled)
        assertEquals(SITE, context.getSharedPreferences("server", 0).getString("origin", null))
    }
}
