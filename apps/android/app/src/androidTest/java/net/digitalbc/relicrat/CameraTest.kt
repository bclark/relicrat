package net.digitalbc.relicrat

import android.Manifest
import android.content.pm.PackageManager
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.uiautomator.By
import java.util.regex.Pattern
import org.junit.Assert.assertEquals
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Behavior 5. Revoking a permission stops the app, so the two permission tests each need a fresh
 * permission state: run them separately with `run-tests.sh`, which resets it in between.
 */
@RunWith(AndroidJUnit4::class)
class CameraTest : AppTest() {
    private val refused = "[...document.querySelectorAll('.barcode-scanner [role=alert]')].some(e => e.textContent.includes('Camera access was not allowed'))"

    private fun allowed() = context.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

    private fun openScanner() {
        openSite()
        draft()
        device.pressBack()
        tapText("Scan or type a barcode (optional)")
        waitFor("named('Scan barcode')")
    }

    private fun answer(button: String) = find(By.res(Pattern.compile("com\\.android\\.permissioncontroller:id/$button"))).click()

    @Test fun refusalsReachTheSiteAndCanBeRetried() {
        assumeTrue("Reset the camera permission first", !allowed())
        openScanner()
        tapText("Scan barcode")
        find(By.res(Pattern.compile("com\\.android\\.permissioncontroller:id/permission_deny.*")))
        device.pressBack() // dismissed
        waitFor(refused)
        tapText("Start camera")
        answer("permission_deny_button")
        waitFor(refused)
        tapText("Start camera")
        answer("permission_deny(_and_dont_ask_again)?_button")
        text(R.string.camera_off_title).let { text(R.string.not_now).click() }
        waitFor(refused)
        tapText("Start camera")
        text(R.string.camera_off_title)
        text(R.string.open_settings).click()
        find(By.pkg("com.android.settings"))
        device.pressBack()
        assertDraft()
    }

    @Test fun allowingTheCameraReadsABarcode() {
        assumeTrue("Reset the camera permission first", !allowed())
        openScanner()
        tapText("Scan barcode")
        answer("permission_allow_foreground_only_button")
        // The emulator's back camera shows the synthetic picture from barcode.py.
        waitFor("[...document.querySelectorAll('.barcode-scanner dd')].some(e => e.textContent === '036000291452')", 45)
        assertDraft()
    }

    @Test fun onlyVideoIsAllowed() {
        instrumentation.uiAutomation.grantRuntimePermission(context.packageName, Manifest.permission.CAMERA)
        launch(FIXTURE)
        waitFor("document.querySelector('#ready')")
        for ((name, wanted) in listOf("audio" to "{audio: true}", "both" to "{audio: true, video: true}", "video" to "{video: true}")) {
            js("navigator.mediaDevices.getUserMedia($wanted).then(s => { window.$name = s.getTracks().map(t => t.kind).join(); s.getTracks().forEach(t => t.stop()); }, e => { window.$name = e.name; }) && 1")
            waitFor("window.$name")
        }
        assertEquals("NotAllowedError", js("window.audio"))
        assertEquals("NotAllowedError", js("window.both"))
        assertEquals("video", js("window.video"))
    }

    @Test fun cameraStopsInTheBackground() {
        instrumentation.uiAutomation.grantRuntimePermission(context.packageName, Manifest.permission.CAMERA)
        openScanner()
        // The front camera shows no barcode, so the scanner keeps running.
        js("(d => { const ask = d.getUserMedia.bind(d); d.getUserMedia = () => ask({video: {facingMode: 'user'}}).then(s => window.stream = s); return 1; })(navigator.mediaDevices)")
        tapText("Scan barcode")
        waitFor("window.stream?.getTracks()[0].readyState === 'live' && named('Stop camera')")
        device.pressHome()
        Thread.sleep(2000)
        shell("monkey -p ${context.packageName} -c android.intent.category.LAUNCHER 1")
        waitFor("window.stream.getTracks().every(t => t.readyState === 'ended') && named('Start camera')")
        assertDraft()
    }
}
