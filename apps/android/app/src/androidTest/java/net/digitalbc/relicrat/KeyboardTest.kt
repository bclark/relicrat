package net.digitalbc.relicrat

import android.accessibilityservice.AccessibilityServiceInfo
import android.graphics.Rect
import android.view.accessibility.AccessibilityWindowInfo
import android.webkit.WebView
import android.widget.ScrollView
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/** Behavior 13 in landscape, where a keyboard leaves little room. Also runs on Android 10 with its first WebView. */
@RunWith(AndroidJUnit4::class)
class KeyboardTest : AppTest() {
    @Before fun landscape() {
        val automation = instrumentation.uiAutomation
        automation.serviceInfo = automation.serviceInfo.apply { flags = flags or AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS }
        shell("settings put secure show_ime_with_hard_keyboard 1")
        device.setOrientationLeft()
    }

    @After fun portrait() {
        device.setOrientationNatural()
        device.unfreezeRotation()
    }

    /** The first line of the screen that the keyboard covers. */
    private fun keyboardTop(): Int {
        var top = 0
        waitUntil(message = "No keyboard") {
            val keyboard = instrumentation.uiAutomation.windows.firstOrNull { it.type == AccessibilityWindowInfo.TYPE_INPUT_METHOD }
            top = keyboard?.let { Rect().also(it::getBoundsInScreen).top } ?: 0
            top in 1 until device.displayHeight - 200
        }
        Thread.sleep(700) // its animation
        return top
    }

    @Test fun setupStaysAboveTheKeyboard() {
        launch(null)
        view("address").click()
        assertSetupAboveKeyboard()
    }

    @Test fun setupStaysAboveTheKeyboardAfterTurningThePhone() {
        device.setOrientationNatural()
        launch(null)
        view("address").click()
        keyboardTop()
        turn()
        view("address").click() // Android 10 closes the keyboard here
        assertSetupAboveKeyboard()
    }

    private fun turn() {
        device.setOrientationLeft()
        waitUntil(message = "Not turned") { device.displayWidth > device.displayHeight }
        Thread.sleep(1500)
    }

    private fun assertSetupAboveKeyboard() {
        val top = keyboardTop()
        shell("input text relicrat.example")
        assertTrue("Address ${view("address").visibleBounds}, keyboard $top", view("address").visibleBounds.bottom <= top)
        onActivity { activity -> generateSequence(activity.findViewById<android.view.View>(R.id.connect).parent) { it.parent }.filterIsInstance<ScrollView>().first().fullScroll(android.view.View.FOCUS_DOWN) }
        waitUntil(message = "Connect ${view("connect").visibleBounds}, keyboard $top") { view("connect").visibleBounds.run { bottom <= top && height() > 100 } }
    }

    /** Where an element of the page is on the screen. */
    private fun place(element: String): Rect {
        val box = js("(r => [r.left, r.top, r.right, r.bottom].map(v => Math.round(v * visualViewport.scale * devicePixelRatio)).join())($element.getBoundingClientRect())") as String
        val corner = onActivity { activity -> IntArray(2).also { pages(activity).last().getLocationOnScreen(it) } }
        val (left, up, right, down) = box.split(',').map { it.toInt() }
        return Rect(left, up, right, down).apply { offset(corner[0], corner[1]) }
    }

    private val password = "document.querySelector('#owner-password')"
    private val signIn = "document.querySelector('form button[type=submit]')"

    /** The whole field shows without help, and the button can be scrolled to, within one rounded page pixel. */
    private fun assertAboveKeyboard() {
        val top = keyboardTop()
        waitUntil(message = "Password ${place(password)}, keyboard $top") { place(password).run { this.top >= 0 && bottom <= top } }
        shell("input text synthetic")
        waitFor("$password.value === 'synthetic'")
        assertTrue("Password ${place(password)}, keyboard $top", place(password).bottom <= top)
        js("$signIn.scrollIntoView({block: 'nearest'})")
        waitUntil(message = "Sign in ${place(signIn)}, keyboard $top") { place(signIn).run { this.top >= 0 && bottom <= top + 3 } }
    }

    @Test fun signInStaysAboveTheKeyboard() {
        openPage(SITE)
        // The field starts at the lower edge, where the keyboard will be.
        js("$password.scrollIntoView({block: 'end'})")
        Thread.sleep(500)
        place(password).run { device.click(centerX(), centerY()) }
        assertAboveKeyboard()
    }

    @Test fun signInStaysAboveTheKeyboardAfterTurningThePhone() {
        device.setOrientationNatural()
        openPage(SITE)
        tap(password)
        keyboardTop()
        turn()
        assertAboveKeyboard()
    }

    /** Opens a page even on a WebView the app refuses, so its layout can still be checked there. */
    private fun openPage(address: String) {
        launch(address)
        waitUntil(message = "Nothing opened") { js("!!document.querySelector('#owner-password')") == true || device.hasObject(androidx.test.uiautomator.By.text(context.getString(R.string.old_webview_title))) }
        if (onActivity { pages(it).isEmpty() }) onActivity { activity ->
            fun call(name: String, vararg values: Any?) = MainActivity::class.java.declaredMethods.single { it.name == name && it.parameterCount == values.size }
                .apply { isAccessible = true }.invoke(activity, *values)
            val client = Class.forName("net.digitalbc.relicrat.MainActivity\$SiteClient").declaredConstructors.single().apply { isAccessible = true }.newInstance(activity, address)
            val page = call("newWebView", address, client) as WebView
            MainActivity::class.java.getDeclaredField("site").apply { isAccessible = true }.set(activity, page)
            (MainActivity::class.java.getDeclaredField("pages").apply { isAccessible = true }.get(activity) as android.widget.FrameLayout).addView(page, -1, -1)
            call("show", MainActivity.Screen.Opening)
            call("load", page, address)
        }
        waitFor("document.querySelector('#owner-password')")
    }
}
