package net.digitalbc.relicrat

import android.app.Instrumentation.ActivityMonitor
import android.app.Instrumentation.ActivityResult
import android.content.Intent
import android.content.IntentFilter
import android.webkit.CookieManager
import androidx.lifecycle.Lifecycle
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.uiautomator.By
import androidx.test.uiautomator.Until
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** Behaviors 3, 4, 9, 10, 13 and 14: links, sign-in, dialogs, Back and staying on the page. */
@RunWith(AndroidJUnit4::class)
class SiteTest : AppTest() {
    /** Catches what would open in another app, without opening it. */
    private fun opened(count: Int = 1, block: () -> Unit): String? {
        val filter = IntentFilter(Intent.ACTION_VIEW).apply { addDataScheme("https"); addDataScheme("tel"); addDataScheme("intent"); addDataScheme("http") }
        var url: String? = null
        val monitor = object : ActivityMonitor() {
            override fun onStartActivity(intent: Intent): ActivityResult? =
                if (intent.action == Intent.ACTION_VIEW && filter.hasDataScheme(intent.scheme)) {
                    url = intent.dataString
                    ActivityResult(0, null)
                } else null
        }
        instrumentation.addMonitor(monitor)
        try {
            block()
            if (count > 0) waitUntil(message = "Nothing opened") { url != null } else Thread.sleep(1500)
        } finally {
            instrumentation.removeMonitor(monitor)
        }
        return url
    }

    private fun pageCount() = onActivity { pages(it).size }

    @Test fun linksElsewhereOpenInTheBrowserAndTheRestAreIgnored() {
        launch(FIXTURE)
        waitFor("document.querySelector('#ready')")
        js("window.kept = true")
        assertEquals("https://external.example/page", opened { tap("document.querySelector('#external')") })
        assertEquals("https://external.example/blank", opened { tap("document.querySelector('#external-blank')") })
        waitUntil(message = "Empty window left open") { pageCount() == 1 }
        assertEquals("https://external.example/redirected", opened { tap("document.querySelector('#redirect')") })
        assertEquals("https://external.example/redirected", opened { tap("document.querySelector('#redirect-blank')") })
        waitUntil(message = "Empty window left open") { pageCount() == 1 }
        for (link in listOf("telephone", "other-app", "cleartext")) assertNull(link, opened(0) { tap("document.querySelector('#$link')") })
        assertEquals("$FIXTURE/", onActivity { pages(it).single().url })
        assertEquals(true, js("window.kept"))
    }

    @Test fun noBrowserIsNotACrash() {
        shell("pm disable-user com.android.chrome")
        try {
            launch(FIXTURE)
            waitFor("document.querySelector('#ready')")
            tap("document.querySelector('#external')")
            Thread.sleep(2000)
            assertEquals(Lifecycle.State.RESUMED, scenario.state)
            assertNotNull(js("document.querySelector('#ready')"))
        } finally {
            shell("pm enable com.android.chrome")
        }
    }

    @Test fun newWindowOnTheSameServerClosesWithBack() {
        launch(FIXTURE)
        waitFor("document.querySelector('#ready')")
        js("window.kept = true")
        tap("document.querySelector('#same-blank')")
        waitFor("document.querySelector('#second-page')")
        assertEquals(2, pageCount())
        device.pressBack()
        waitFor("window.kept === true")
        assertEquals(1, pageCount())
    }

    @Test fun fullSizePhotoOpensSignedInOverAnUntouchedDraft() {
        openSite()
        tapText("All items")
        waitFor("[...document.querySelectorAll('button')].some(b => b.textContent.includes('Synthetic large photo copy'))")
        tap("[...document.querySelectorAll('button')].find(b => b.getClientRects().length && b.textContent.includes('Synthetic large photo copy'))")
        waitFor("document.querySelector('.photos a')")
        tap("(named('Add a note') || named('Edit notes'))")
        waitFor("document.querySelector('#copy-note')")
        tap("document.querySelector('#copy-note')")
        shell("input text drafted")
        waitFor("document.querySelector('#copy-note').value.includes('drafted')")
        device.pressBack()
        tap("document.querySelector('.photos a')")
        waitFor("location.pathname.includes('/photos/') && document.images[0]?.naturalWidth === 1200")
        assertEquals(2, pageCount())
        device.pressBack()
        waitFor("document.querySelector('#copy-note')?.value.includes('drafted')")
    }

    @Test fun signInSurvivesARestartAndSignOutEndsIt() {
        openSite()
        assertNotNull(CookieManager.getInstance().getCookie(SITE))
        assertEquals("", js("document.cookie"))
        scenario.close()
        launch(SITE)
        waitFor("document.querySelector('.account-nav')")
        tapText("Menu")
        tapText("Sign out")
        waitFor("document.querySelector('#owner-password')")
        assertNull(CookieManager.getInstance().getCookie(SITE))
    }

    @Test fun secureCookieOverHttps() {
        launch(SITE_HTTPS)
        signIn()
        val cookie = CookieManager.getInstance().getCookie(SITE_HTTPS)
        assertTrue(cookie.startsWith("__Host-relicrat_session="))
        // A write passes the server's origin check.
        js("fetch('/api/v1/storage-locations', {method: 'POST', headers: {'content-type': 'application/json'}, " +
            "body: JSON.stringify({name: 'Synthetic place ' + Date.now()})}).then(r => { window.written = r.status; }) && 1")
        waitFor("window.written === 201")
        scenario.close()
        launch(SITE_HTTPS)
        waitFor("document.querySelector('.account-nav')")
        tapText("Menu")
        tapText("Sign out")
        waitFor("document.querySelector('#owner-password')")
        assertNull(CookieManager.getInstance().getCookie(SITE_HTTPS))
    }

    @Test fun questionsReturnTheRightAnswer() {
        openSite()
        draft()
        // The site asks with confirm() before leaving a draft.
        tapText("RelicRat")
        find(By.res("android", "button2")).click()
        assertDraft()
        tapText("RelicRat")
        find(By.res("android", "button1")).click()
        waitFor("!document.querySelector('#find-title')?.value")
        js("setTimeout(() => { alert('Synthetic alert'); window.alerted = true; }, 50) && 1")
        find(By.textContains("Synthetic alert"))
        find(By.res("android", "button1")).click()
        waitFor("window.alerted === true")
    }

    @Test fun leaveWarningKeepsOrLeavesThePage() {
        openSite()
        draft()
        fun reload() = js("setTimeout(() => location.reload(), 50) && 1")
        reload()
        find(By.res("android", "button2")).click()
        assertDraft()
        reload()
        find(By.res("android", "button1")).click()
        waitFor("document.querySelector('.account-nav') && !document.querySelector('#find-title')?.value")
    }

    @Test fun backLeavesTheAppRunningWithItsDraft() {
        openSite()
        draft()
        device.pressBack() // closes the keyboard
        Thread.sleep(500)
        device.pressBack()
        assertTrue(device.wait(Until.gone(By.pkg(context.packageName).depth(0)), 10_000))
        shell("monkey -p ${context.packageName} -c android.intent.category.LAUNCHER 1")
        assertTrue(device.wait(Until.hasObject(By.pkg(context.packageName).depth(0)), 10_000))
        assertDraft()
    }

    @Test fun backFollowsTheSitesHistory() {
        launch(FIXTURE)
        tap("document.querySelector('#second')")
        waitFor("document.querySelector('#second-page')")
        device.pressBack()
        waitFor("document.querySelector('#ready')")
    }

    @Test fun rotationDarkModeAndFontSizeKeepThePage() {
        openSite()
        draft()
        js("window.kept = true")
        try {
            device.setOrientationLeft()
            shell("cmd uimode night yes")
            shell("settings put system font_scale 2.0")
            shell("wm size 1080x1200")
            waitUntil(message = "Font size did not change") { onActivity { pages(it).first().settings.textZoom } == 200 }
            Thread.sleep(1500)
            assertDraft()
            assertEquals(true, js("window.kept"))
        } finally {
            shell("wm size reset")
            shell("settings put system font_scale 1.0")
            shell("cmd uimode night no")
            device.setOrientationNatural()
            device.unfreezeRotation()
        }
        assertDraft()
        assertEquals(true, js("window.kept"))
    }

    @Test fun pageStaysClearOfBarsAndKeyboard() {
        openSite()
        fun bounds() = onActivity { activity ->
            val view = pages(activity).first()
            val corner = IntArray(2).also { view.getLocationOnScreen(it) }
            val insets = view.rootWindowInsets.getInsets(android.view.WindowInsets.Type.systemBars() or android.view.WindowInsets.Type.displayCutout() or android.view.WindowInsets.Type.ime())
            val window = activity.window.decorView
            Triple(corner[1] == insets.top, corner[1] + view.height == window.height - insets.bottom, insets.bottom)
        }
        val before = bounds()
        assertTrue(before.toString(), before.first && before.second)
        draft()
        waitUntil(message = "Keyboard did not open") { bounds().third > before.third + 200 }
        waitUntil(message = "The keyboard covers the page: ${bounds()}") { bounds().run { first && second } }
        waitFor("(r => r.top >= 0 && r.bottom <= visualViewport.offsetTop + visualViewport.height + 1)(document.activeElement.getBoundingClientRect())")
    }

    @Test fun settingsAndDirectRequestsAreLimited() {
        launch(FIXTURE)
        waitFor("document.querySelector('#ready')")
        onActivity {
            with(pages(it).single().settings) {
                assertFalse(allowFileAccess)
                assertFalse(allowContentAccess)
                assertEquals(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW, mixedContentMode)
            }
        }
        js("fetch('https://external.example/').then(r => { window.foreign = r.status; }, () => { window.foreign = 'refused'; }) && 1")
        waitFor("window.foreign === 'refused' || window.foreign === 403")
    }
}
