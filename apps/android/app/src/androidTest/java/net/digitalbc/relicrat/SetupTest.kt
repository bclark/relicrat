package net.digitalbc.relicrat

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.uiautomator.By
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** Behaviors 1, 2 and 11: address, changing servers, and what appears when a server does not open. */
@RunWith(AndroidJUnit4::class)
class SetupTest : AppTest() {
    private fun connect(address: String) {
        view("address").text = address
        view("connect").click()
    }

    private fun refused(address: String, message: Int, timeout: Long = 25_000) {
        connect(address)
        text(message, timeout)
        assertEquals(address, view("address").text)
        assertTrue(view("address").isFocused)
        assertNull(context.getSharedPreferences("server", 0).getString("origin", null))
    }

    @Test fun badAddressesAreExplainedAndKept() {
        launch(null)
        text(R.string.setup_label)
        refused("ftp://relicrat.example", R.string.address_scheme)
        refused("http://relicrat.example", R.string.address_cleartext)
        refused("http://127.0.0.1.example.com:3000", R.string.address_cleartext)
        refused("https://owner@relicrat.example", R.string.address_credentials)
        refused("https://relicrat.example/login", R.string.address_extra)
    }

    @Test fun addressesThatDoNotAnswerAreNotKept() {
        launch(null)
        refused("https://no-such-server.invalid", R.string.unknown_host)
        refused("http://127.0.0.1:38799", R.string.unreachable)
        refused(UNTRUSTED, R.string.certificate)
        refused("https://127.0.0.1:38743", R.string.certificate)
        refused(SILENT, R.string.timeout)
    }

    @Test fun otherSitesAreNotKept() {
        launch(null)
        control("bad-gateway")
        refused(FIXTURE, R.string.not_ready)
        // The real server refuses a host name it was not set up for.
        refused("http://localhost:38730", R.string.wrong_address)
    }

    @Test fun aWorkingAddressOpensAndIsRemembered() {
        launch(null)
        connect("  $SITE/ ")
        waitFor("document.querySelector('#owner-password')")
        assertEquals(SITE, context.getSharedPreferences("server", 0).getString("origin", null))
        scenario.close()
        launch(SITE)
        waitFor("document.querySelector('#owner-password')")
    }

    @Test fun changingServerAsksThenClearsEverything() {
        openSite()
        js("localStorage.setItem('left', 'behind')")
        shell("am start -a ${MainActivity.CHANGE_SERVER} -n ${context.packageName}/${MainActivity::class.java.name}")
        text(R.string.change_title)
        text(R.string.cancel).click()
        waitFor("localStorage.getItem('left') === 'behind'")
        shell("am start -a ${MainActivity.CHANGE_SERVER} -n ${context.packageName}/${MainActivity::class.java.name}")
        text(R.string.change_title)
        text(R.string.change_server).click()
        text(R.string.setup_label)
        find(By.res(context.packageName, "connect").enabled(true))
        assertNull(android.webkit.CookieManager.getInstance().getCookie(SITE))
        connect(SITE)
        waitFor("document.querySelector('#owner-password')")
        assertEquals(true, js("localStorage.getItem('left') === null"))
    }

    @Test fun shortcutIsDynamicAndOnlyThereWithAServer() {
        val shortcuts = context.getSystemService(android.content.pm.ShortcutManager::class.java)
        launch(SITE)
        waitUntil(message = "No shortcut") { shortcuts.dynamicShortcuts.size == 1 }
        assertTrue(shortcuts.manifestShortcuts.isEmpty())
        val intent = shortcuts.dynamicShortcuts.single().intent!!
        assertEquals(MainActivity.CHANGE_SERVER, intent.action)
        assertNull(intent.data)
        assertNull(intent.extras)
    }

    private fun failsThenRecovers(mode: String, title: Int, timeout: Long = 15_000) {
        control(mode)
        launch(FIXTURE)
        text(title, timeout)
        text(R.string.change_server)
        control("normal")
        text(R.string.try_again).click()
        waitFor("document.querySelector('#ready')")
        assertNull(device.findObject(By.text(context.getString(title))))
        scenario.close()
    }

    @Test fun failedPagesOfferTryAgain() {
        failsThenRecovers("drop", R.string.unreachable_title)
        failsThenRecovers("bad-gateway", R.string.server_error_title)
    }

    @Test fun aSilentServerTimesOut() = failsThenRecovers("silent", R.string.timeout_title, 45_000)

    @Test fun certificateAndNameProblemsNeverOpenAPage() {
        launch(UNTRUSTED)
        text(R.string.certificate_title)
        assertNotNull(device.findObject(By.text(context.getString(R.string.try_again))))
        assertEquals(false, js("document.body.innerText.includes('secret')"))
        scenario.close()
        launch("https://no-such-server.invalid")
        text(R.string.unknown_host_title)
        text(R.string.change_server).click()
        text(R.string.change_title)
    }

    @Test fun failedPartsAndLaterErrorsKeepTheirPlace() {
        launch(FIXTURE)
        waitFor("document.querySelector('#broken').complete")
        assertNull(device.findObject(By.text(context.getString(R.string.try_again))))
        assertEquals(0, js("document.querySelector('#foreign').naturalWidth"))
        tap("document.querySelector('#bad-gateway')")
        text(R.string.server_error_title)
        device.pressBack()
        waitFor("document.querySelector('#ready')")
        gone(R.string.server_error_title)
    }

    @Test fun aDeadPageProcessShowsAMessage() {
        launch(FIXTURE)
        waitFor("document.querySelector('#ready')")
        onActivity { pages(it).first().loadUrl("chrome://crash") }
        text(R.string.stopped_title)
        text(R.string.try_again).click()
        waitFor("document.querySelector('#ready')")
    }
}
