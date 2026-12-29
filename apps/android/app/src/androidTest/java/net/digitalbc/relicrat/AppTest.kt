package net.digitalbc.relicrat

import android.content.Context
import android.graphics.Point
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebStorage
import android.webkit.WebView
import androidx.core.content.edit
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.BySelector
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiObject2
import androidx.test.uiautomator.Until
import java.net.URL
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.regex.Pattern
import org.json.JSONObject
import org.json.JSONTokener
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before

/** Drives the installed app against local servers with synthetic data. See README.md for the setup. */
abstract class AppTest {
    protected val instrumentation = InstrumentationRegistry.getInstrumentation()
    protected val device: UiDevice = UiDevice.getInstance(instrumentation)
    protected val context: Context = instrumentation.targetContext
    protected lateinit var scenario: ActivityScenario<MainActivity>

    @Before fun cleanState() {
        assertTrue("These tests change device settings. Use an emulator.", android.os.Build.HARDWARE.contains("ranchu"))
        shell("cmd statusbar collapse")
        device.wakeUp()
        control("normal")
        instrumentation.runOnMainSync {
            CookieManager.getInstance().removeAllCookies(null)
            WebStorage.getInstance().deleteAllData()
        }
        server(null)
    }

    @After fun closeApp() {
        if (::scenario.isInitialized) runCatching { scenario.close() }
    }

    protected fun server(origin: String?) = context.getSharedPreferences("server", Context.MODE_PRIVATE)
        .edit(commit = true) { clear(); if (origin != null) putString("origin", origin) }

    protected fun launch(origin: String?) {
        server(origin)
        scenario = ActivityScenario.launch(MainActivity::class.java)
    }

    protected fun control(mode: String) {
        URL("$FIXTURE/control?mode=$mode").readText()
    }

    protected fun shell(command: String): String = device.executeShellCommand(command)

    // Native screens

    protected fun find(selector: BySelector, timeout: Long = 15_000): UiObject2 =
        device.wait(Until.findObject(selector), timeout) ?: throw AssertionError("Not on screen: $selector")

    protected fun text(value: String, timeout: Long = 15_000) = find(By.text(Pattern.compile(Pattern.quote(value), Pattern.CASE_INSENSITIVE)), timeout)
    protected fun text(id: Int, timeout: Long = 15_000) = text(context.getString(id), timeout)
    protected fun gone(id: Int) = assertTrue(device.wait(Until.gone(By.text(context.getString(id))), 10_000))
    protected fun view(name: String) = find(By.res(context.packageName, name))

    // Pages

    private fun webViews(view: View): List<WebView> = when (view) {
        is WebView -> listOf(view)
        is ViewGroup -> (0 until view.childCount).flatMap { webViews(view.getChildAt(it)) }
        else -> emptyList()
    }

    protected fun <T> onActivity(block: (MainActivity) -> T): T {
        var result: Result<T>? = null
        scenario.onActivity { result = runCatching { block(it) } }
        return result!!.getOrThrow()
    }

    protected fun pages(activity: MainActivity) = webViews(activity.window.decorView)

    /** Runs in the front page and returns its JSON value: a String, Boolean, Int, JSONObject or null. */
    protected fun js(script: String): Any? {
        val done = CountDownLatch(1)
        var answer: String? = null
        onActivity { activity ->
            val page = pages(activity).lastOrNull() ?: return@onActivity done.countDown()
            page.evaluateJavascript("(() => { $FIND; return ($script); })()") {
                answer = it
                done.countDown()
            }
        }
        done.await(10, TimeUnit.SECONDS)
        return JSONTokener(answer ?: "null").nextValue().takeIf { it != JSONObject.NULL }
    }

    protected fun waitFor(script: String, seconds: Int = 20) {
        waitUntil(seconds, "Page never reached: $script") { js("!!($script)") == true }
    }

    protected fun waitUntil(seconds: Int = 15, message: String, condition: () -> Boolean) {
        val end = System.currentTimeMillis() + seconds * 1000
        while (System.currentTimeMillis() < end) {
            if (runCatching(condition).getOrDefault(false)) return
            Thread.sleep(150)
        }
        fail(message)
    }

    /** A real touch, because pages treat scripted clicks differently. */
    protected fun tap(element: String) {
        waitFor("$element && !$element.disabled && $element.getClientRects().length")
        js("$element.scrollIntoView({block: 'center'})")
        Thread.sleep(350)
        val box = js("(r => ({x: (r.x + r.width / 2 - visualViewport.offsetLeft) * visualViewport.scale * devicePixelRatio, " +
            "y: (r.y + r.height / 2 - visualViewport.offsetTop) * visualViewport.scale * devicePixelRatio}))($element.getClientRects()[0])") as JSONObject
        val corner = onActivity { activity -> IntArray(2).also { pages(activity).last().getLocationOnScreen(it) } }
        val point = Point(corner[0] + box.getDouble("x").toInt(), corner[1] + box.getDouble("y").toInt())
        device.click(point.x, point.y)
    }

    protected fun tapText(label: String) = tap("named(${JSONObject.quote(label)})")

    protected fun openSite() {
        launch(SITE)
        signIn()
    }

    protected fun signIn() {
        waitFor("document.querySelector('#owner-password')")
        waitUntil(message = "Sign in did not work") {
            js("(p => { if (!p) return true; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(p, '$PASSWORD');" +
                "p.dispatchEvent(new Event('input', {bubbles: true})); p.form.requestSubmit(); return true; })(document.querySelector('#owner-password'))")
            Thread.sleep(1500)
            js("!!document.querySelector('.account-nav')") == true
        }
        waitFor("named('Add an item') || named('+ Add')")
    }

    /** Leaves an unsaved draft on the real site. */
    protected fun draft(title: String = "Unsaved draft") {
        tap("(named('Add an item') || named('+ Add'))")
        waitFor("document.querySelector('#find-title')")
        js("(s => { s.value = 'other'; s.dispatchEvent(new Event('change', {bubbles: true})); })(document.querySelector('#intake-destination'))")
        waitFor("document.querySelector('#find-title').getClientRects().length")
        tap("document.querySelector('#find-title')")
        Thread.sleep(500)
        shell("input text ${title.replace(" ", "%s")}")
        waitFor("document.querySelector('#find-title').value === '$title'")
    }

    protected fun assertDraft(title: String = "Unsaved draft") = waitFor("document.querySelector('#find-title')?.value === '$title'")

    companion object {
        const val SITE = "http://127.0.0.1:38730"
        const val SITE_HTTPS = "https://localhost:38743"
        const val UNTRUSTED = "https://localhost:38744"
        const val SILENT = "https://localhost:38745"
        const val FIXTURE = "http://127.0.0.1:38746"
        const val PASSWORD = "synthetic-only-owner-password"
        private const val FIND = "const named = label => [...document.querySelectorAll('button, summary, a')]" +
            ".find(e => e.getClientRects().length && (e.textContent.trim() === label || e.getAttribute('aria-label') === label))"
    }
}
