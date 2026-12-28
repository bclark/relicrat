package net.digitalbc.relicrat

import android.app.Activity
import android.app.Instrumentation.ActivityMonitor
import android.app.Instrumentation.ActivityResult
import android.content.ContentValues
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.provider.MediaStore
import androidx.core.net.toUri
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.uiautomator.By
import androidx.test.uiautomator.Until
import java.io.File
import java.util.regex.Pattern
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/** Behaviors 6, 7 and 8: choosing files, saving files and printing. */
@RunWith(AndroidJUnit4::class)
class FilesTest : AppTest() {
    @Before fun permissions() {
        instrumentation.uiAutomation.grantRuntimePermission(context.packageName, android.Manifest.permission.CAMERA)
        shell("rm -f /sdcard/Download/relicrat-* /sdcard/Download/clz-games* /sdcard/Download/My*")
    }

    // Saving

    private fun waiting() = File(context.cacheDir, "downloads").listFiles().orEmpty().toList()
    private fun nothingWaits() = waitUntil(message = "Private copy left behind") { waiting().isEmpty() }

    /** Saves through the real system dialog and returns what was written. */
    private fun save(name: String): String {
        val field = find(By.res("android", "title").clazz("android.widget.EditText"), 20_000)
        assertEquals(name, field.text)
        find(By.text(Pattern.compile("save", Pattern.CASE_INSENSITIVE)).clazz("android.widget.Button")).click()
        val path = "/sdcard/Download/$name"
        waitUntil(message = "Not saved: $path") { shell("ls $path").trim() == path && shell("cat $path").isNotEmpty() }
        assertTrue(device.wait(Until.hasObject(By.pkg(context.packageName).depth(0)), 10_000))
        nothingWaits()
        return shell("cat $path").also { shell("rm $path") }
    }

    private fun menu(entry: String) {
        tapText("Menu")
        tapText(entry)
    }

    @Test fun appearanceFiles() {
        openSite()
        menu("Appearance")
        tapText("Import or export a theme")
        tapText("Export current draft")
        assertTrue(save("relicrat-theme.json").contains("\"schema_version\""))
        tapText("Make a theme with AI")
        waitFor("document.querySelector('#theme-description')")
        tap("document.querySelector('#theme-description')")
        shell("input text synthetic")
        waitFor("document.querySelector('#theme-description').value === 'synthetic'")
        device.pressBack()
        tapText("Create AI prompt")
        val button = "[...document.querySelectorAll('button')].find(b => b.getClientRects().length && b.textContent.startsWith('Download AI guidelines'))"
        tap(button)
        assertTrue(save("relicrat-theme-guidelines.md").length > 200)
    }

    private fun customRecipe() {
        js("(s => { s.value = 'custom_recipe'; s.dispatchEvent(new Event('change', {bubbles: true})); return 1; })" +
            "([...document.querySelectorAll('select')].find(s => [...s.options].some(o => o.value === 'custom_recipe')))")
        waitFor("document.querySelector('#csv-recipe-file')")
        js("document.querySelectorAll('details').forEach(d => { if (d.getClientRects().length) d.open = true; }) ?? 1")
    }

    @Test fun importFiles() {
        openSite()
        menu("Collection tools and imports")
        tapText("Import CSV")
        waitFor("document.querySelector('#csv-file')")
        customRecipe()
        tapText("Copy prompt")
        waitFor("document.body.innerText.includes('Prompt copied.')")
        tapText("Download AI prompt")
        assertTrue(save("relicrat-import-recipe-prompt.txt").length > 200)
        tapText("Download CLZ Games example recipe")
        assertTrue(save("clz-games.recipe.json").trimStart().startsWith("{"))
    }

    @Test fun collectionFiles() {
        openSite()
        menu("Manage collections")
        tapText("Start new collection")
        tap("document.querySelector('#collection-description')")
        shell("input text synthetic")
        waitFor("document.querySelector('#collection-description').value === 'synthetic'")
        device.pressBack()
        tapText("Create AI prompt")
        assertTrue(save("relicrat-collection-prompt.txt").contains("synthetic"))
    }

    @Test fun collectionDefinition() {
        openSite()
        menu("Manage collections")
        tap("[...document.querySelectorAll('.management-list li')].find(l => l.textContent.includes('Synthetic export collection'))?.querySelector('button')")
        tapText("Saved definition and checklist")
        tapText("Export collection file")
        assertTrue(save("relicrat-collection.json").contains("\"type_definition\""))
    }

    @Test fun aFileRevokedRightAfterTheClickIsStillSaved() {
        launch(FIXTURE)
        waitFor("document.querySelector('#ready')")
        js("(() => { const url = URL.createObjectURL(new Blob(['kept'], {type: 'text/plain;charset=utf-8'})); const link = document.createElement('a');" +
            "link.href = url; link.download = '../relicrat-kept.txt'; link.click(); URL.revokeObjectURL(url); return 1; })()")
        assertEquals("kept", save("relicrat-kept.txt"))
    }

    @Test fun aServerFileUsesTheSessionAndItsOwnName() {
        launch(FIXTURE)
        waitFor("document.querySelector('#ready')")
        tap("document.querySelector('#attachment')")
        assertEquals("My export.csv", find(By.res("android", "title").clazz("android.widget.EditText")).text)
        find(By.text(Pattern.compile("save", Pattern.CASE_INSENSITIVE)).clazz("android.widget.Button")).click()
        waitUntil(message = "Not saved") { shell("ls /sdcard/Download").contains("My export.csv") }
        waitFor("document.querySelector('#ready')")
    }

    @Test fun cancellingASaveAllowsAnother() {
        launch(FIXTURE)
        waitFor("document.querySelector('#ready')")
        repeat(2) {
            js("(l => { l.href = URL.createObjectURL(new Blob(['x'])); l.download = 'relicrat-x.txt'; l.click(); return 1; })(document.createElement('a'))")
            find(By.res("android", "title").clazz("android.widget.EditText"))
            waitUntil(message = "Save dialog stayed open") { device.pressBack(); device.wait(Until.hasObject(By.pkg(context.packageName).depth(0)), 1500) }
            nothingWaits()
        }
    }

    /** Offers a file through the page, as the site's export links do. */
    private fun offer(name: String, text: String) =
        js("(l => { l.href = URL.createObjectURL(new Blob(['$text'], {type: 'text/plain'})); l.download = '$name'; l.click(); return 1; })(document.createElement('a'))")

    @Test fun anAnswerThatIsNotAnotherAppsDocumentIsNeverWritten() {
        launch(FIXTURE)
        waitFor("document.querySelector('#ready')")
        val own = context.packageName
        val private = File(context.filesDir, "sentinel").apply { writeText("keep") }
        val shared = File(context.cacheDir, "photos/sentinel").apply { parentFile!!.mkdirs(); writeText("keep") }
        val document = stored("relicrat-cancelled.txt", "text/plain", "keep".toByteArray())
        for ((code, uri) in listOf(
            Activity.RESULT_CANCELED to document,
            Activity.RESULT_OK to Uri.fromFile(private),
            Activity.RESULT_OK to "content://$own.files/photos/sentinel".toUri(),
            Activity.RESULT_OK to "content://0@$own.files/photos/sentinel".toUri(),
        )) {
            val monitor = answering(Intent.ACTION_CREATE_DOCUMENT, code) { Intent().setData(uri) }
            offer("relicrat-x.txt", "overwritten")
            finished(monitor)
            nothingWaits()
            Thread.sleep(500)
            assertEquals("$uri", "keep", private.readText())
            assertEquals("$uri", "keep", shared.readText())
            assertEquals("$uri", "keep", context.contentResolver.openInputStream(document)!!.use { it.reader().readText() })
        }
        val monitor = answering(Intent.ACTION_CREATE_DOCUMENT) { Intent().setData(document) }
        offer("relicrat-x.txt", "written")
        finished(monitor)
        waitUntil(message = "Not written") { context.contentResolver.openInputStream(document)!!.use { it.reader().readText() } == "written" }
        context.contentResolver.delete(document, null, null)
        private.delete()
    }

    private fun changeServerTo(address: String) {
        shell("am start -a ${MainActivity.CHANGE_SERVER} -n ${context.packageName}/${MainActivity::class.java.name}")
        text(R.string.change_title)
        text(R.string.change_server).click()
        find(By.res(context.packageName, "connect").enabled(true))
        view("address").text = address
        view("connect").click()
        waitFor("document.querySelector('#owner-password')")
    }

    @Test fun aDownloadFromTheOldServerIsForgotten() {
        launch(FIXTURE)
        waitFor("document.querySelector('#ready')")
        control("hold")
        tap("document.querySelector('#attachment')")
        waitUntil(message = "Download did not start") { waiting().isNotEmpty() }
        changeServerTo(SITE)
        // The new server's file is offered while the old one is still on its way, and stays when the old one ends.
        offer("relicrat-new.txt", "new")
        find(By.res("android", "title").clazz("android.widget.EditText").text("relicrat-new.txt"))
        control("normal")
        Thread.sleep(2000)
        assertEquals("new", save("relicrat-new.txt"))
        assertNull(device.wait(Until.findObject(By.res("android", "title").clazz("android.widget.EditText")), 2000))
    }

    @Test fun anOldDownloadThatEndsAfterTheChangeOpensNothing() {
        launch(FIXTURE)
        waitFor("document.querySelector('#ready')")
        control("hold")
        tap("document.querySelector('#attachment')")
        waitUntil(message = "Download did not start") { waiting().isNotEmpty() }
        changeServerTo(SITE)
        control("normal")
        assertNull(device.wait(Until.findObject(By.res("android", "title").clazz("android.widget.EditText")), 4000))
        nothingWaits()
        offer("relicrat-new.txt", "new")
        assertEquals("new", save("relicrat-new.txt"))
    }

    @Test fun changingServersClosesAnOpenSaveDialog() {
        launch(FIXTURE)
        waitFor("document.querySelector('#ready')")
        offer("relicrat-old.txt", "old")
        find(By.res("android", "title").clazz("android.widget.EditText").text("relicrat-old.txt"))
        changeServerTo(SITE)
        nothingWaits()
        offer("relicrat-new.txt", "new")
        assertEquals("new", save("relicrat-new.txt"))
        assertEquals("", shell("find /sdcard/Download -name relicrat-old*").trim())
    }

    @Test fun aSaveDialogSurvivesTheActivityBeingRecreated() {
        launch(FIXTURE)
        waitFor("document.querySelector('#ready')")
        offer("relicrat-kept.txt", "kept")
        find(By.res("android", "title").clazz("android.widget.EditText"))
        val before = onActivity { it.recreate(); System.identityHashCode(it) }
        waitUntil(message = "Not recreated") { onActivity { System.identityHashCode(it) } != before }
        assertEquals("kept", save("relicrat-kept.txt"))
        waitFor("document.querySelector('#ready')")
        offer("relicrat-next.txt", "next")
        assertEquals("next", save("relicrat-next.txt"))
    }

    @Test fun messagesFromElsewhereAreIgnored() {
        launch(FIXTURE)
        waitFor("document.querySelector('#ready')")
        js("['', '{}', 'null', '[]', '{\"kind\":\"other\"}', '{\"kind\":3}'].forEach(m => relicratApp.postMessage(m)) || 1")
        // One frame of the same server, and one whose origin is not the server's.
        js("(() => { window.answers = []; addEventListener('message', e => answers.push(e.data)); " +
            "for (const sandbox of [null, 'allow-scripts']) { const f = document.createElement('iframe'); " +
            "if (sandbox) f.setAttribute('sandbox', sandbox); f.src = '/frame'; document.body.append(f); } return 1; })()")
        waitFor("window.answers.length === 2")
        assertEquals(true, js("answers.some(a => a.origin === location.origin && a.sent)"))
        assertEquals(true, js("answers.some(a => a.origin === 'null')"))
        nothingOpened()
        // The same request from the page itself works, so the frames were refused and not just mistaken.
        js("relicratApp.postMessage(JSON.stringify({kind: 'file', name: 'relicrat-frame.txt', type: 'text/plain', data: 'eA=='})) || 1")
        assertEquals("x", save("relicrat-frame.txt"))
    }

    private fun nothingOpened() {
        assertFalse(device.wait(Until.hasObject(By.pkg(Pattern.compile("com.android.printspooler|.*documentsui"))), 3000))
        assertTrue(waiting().isEmpty())
    }

    @Test fun binaryMessagesAreIgnored() {
        launch(FIXTURE)
        waitFor("document.querySelector('#ready')")
        js("window.kept = true")
        js("relicratApp.postMessage(new ArrayBuffer(8)) || 1")
        nothingOpened()
        assertEquals(true, js("window.kept"))
        offer("relicrat-after.txt", "after")
        assertEquals("after", save("relicrat-after.txt"))
    }

    // Choosing

    private fun answering(action: String, code: Int = Activity.RESULT_OK, answer: (Intent) -> Intent?): ActivityMonitor = object : ActivityMonitor() {
        override fun onStartActivity(intent: Intent): ActivityResult? {
            if (intent.action != action) return null
            val data = answer(intent)
            return ActivityResult(if (data == null) Activity.RESULT_CANCELED else code, data)
        }
    }.also { instrumentation.addMonitor(it) }

    /** Waits for the app to have asked another app, then stops answering for that app. */
    private fun finished(monitor: ActivityMonitor) {
        waitUntil(message = "No other app was asked") { monitor.hits > 0 }
        instrumentation.removeMonitor(monitor)
        instrumentation.waitForIdleSync()
    }

    private fun stored(name: String, type: String, bytes: ByteArray): Uri {
        val collection = if (type.startsWith("image/")) MediaStore.Images.Media.EXTERNAL_CONTENT_URI else MediaStore.Downloads.EXTERNAL_CONTENT_URI
        val uri = context.contentResolver.insert(collection, ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, name)
            put(MediaStore.MediaColumns.MIME_TYPE, type)
        })!!
        context.contentResolver.openOutputStream(uri)!!.use { it.write(bytes) }
        return uri
    }

    private fun picture(format: Bitmap.CompressFormat) = java.io.ByteArrayOutputStream().also {
        Bitmap.createBitmap(320, 240, Bitmap.Config.ARGB_8888).apply { eraseColor(0xFF29483E.toInt()) }.compress(format, 90, it)
    }.toByteArray()

    private fun openPhotoInput() {
        openSite()
        tapText("All items")
        tap("[...document.querySelectorAll('button')].find(b => b.getClientRects().length && b.textContent.includes('Synthetic photo copy'))")
        waitFor("document.querySelector('#photo')")
        js("document.querySelector('#photo').closest('details')?.setAttribute('open', '')")
    }

    private fun photoCount() = js("document.querySelectorAll('.photos a').length") as Int

    private fun upload(before: Int) {
        tapText("Upload photo")
        waitFor("document.querySelectorAll('.photos a').length === ${before + 1}", 30)
    }

    @Test fun photosFromTheGalleryAndTheCamera() {
        openPhotoInput()
        val input = "document.querySelector('#photo')"
        val chosen = "$input.files.length"
        val before = photoCount()

        // Cancel every way, then use the same input again.
        tap(input)
        text(R.string.cancel).click()
        assertEquals(0, js(chosen))
        tap(input)
        text(R.string.take_photo)
        device.pressBack()
        var monitor = answering(MediaStore.ACTION_IMAGE_CAPTURE) { null }
        tap(input)
        text(R.string.take_photo).click()
        finished(monitor)
        waitUntil(message = "Cancelled picture left behind") { File(context.cacheDir, "photos").listFiles().orEmpty().isEmpty() }

        monitor = answering(Intent.ACTION_GET_CONTENT) { intent ->
            assertEquals("image/*", intent.type)
            assertEquals(listOf("image/jpeg", "image/png", "image/webp"), intent.getStringArrayExtra(Intent.EXTRA_MIME_TYPES)!!.toList())
            Intent().setData(stored("synthetic-gallery.png", "image/png", picture(Bitmap.CompressFormat.PNG)))
        }
        tap(input)
        text(R.string.choose_photo).click()
        waitFor("$chosen === 1 && $input.files[0].type === 'image/png'")
        finished(monitor)
        upload(before)

        monitor = answering(MediaStore.ACTION_IMAGE_CAPTURE) { intent ->
            @Suppress("DEPRECATION") val output = intent.getParcelableExtra<Uri>(MediaStore.EXTRA_OUTPUT)!!
            assertEquals("${context.packageName}.files", output.authority)
            assertTrue(intent.flags and Intent.FLAG_GRANT_WRITE_URI_PERMISSION != 0)
            context.contentResolver.openOutputStream(output)!!.use { it.write(picture(Bitmap.CompressFormat.JPEG)) }
            Intent()
        }
        tap(input)
        text(R.string.take_photo).click()
        waitFor("$chosen === 1 && $input.files[0].type === 'image/jpeg'")
        finished(monitor)
        upload(before + 1)

        scenario.close()
        launch(SITE)
        waitUntil(message = "Pictures not cleaned up") { File(context.cacheDir, "photos").listFiles().orEmpty().isEmpty() }
    }

    @Test fun csvAndJsonFiles() {
        openSite()
        menu("Collection tools and imports")
        tapText("Import CSV")
        waitFor("document.querySelector('#csv-file')")
        val csv = "document.querySelector('#csv-file')"
        var monitor = answering(Intent.ACTION_GET_CONTENT) { null }
        tap(csv)
        finished(monitor)
        assertEquals(0, js("$csv.files.length"))
        monitor = answering(Intent.ACTION_GET_CONTENT) { intent ->
            assertEquals("*/*", intent.type)
            Intent().setData(stored("synthetic.csv", "text/csv", "title\nSynthetic".toByteArray()))
        }
        tap(csv)
        waitFor("$csv.files[0]?.name.endsWith('.csv')")
        finished(monitor)

        customRecipe()
        val json = "document.querySelector('#csv-recipe-file')"
        monitor = answering(Intent.ACTION_GET_CONTENT) { Intent().setData(stored("synthetic.json", "application/json", "{}".toByteArray())) }
        js("$json.addEventListener('change', () => { window.recipe = $json.files[0]?.name; }, true)")
        tap(json)
        waitFor("window.recipe?.endsWith('.json') && document.querySelector('#csv-recipe').value === '{}'")
        finished(monitor)
    }

    @Test fun filesThatBelongToTheAppAreRefused() {
        launch(FIXTURE)
        waitFor("document.querySelector('#ready')")
        js("(i => { i.type = 'file'; i.id = 'file'; document.body.prepend(i); return 1; })(document.createElement('input'))")
        File(context.cacheDir, "photos").mkdirs()
        File(context.cacheDir, "photos/x.jpg").writeText("private")
        val document = stored("relicrat-cancelled.csv", "text/csv", "title".toByteArray())
        for ((code, address) in listOf(
            Activity.RESULT_OK to "content://${context.packageName}.files/photos/x.jpg",
            Activity.RESULT_OK to "content://0@${context.packageName}.files/photos/x.jpg",
            Activity.RESULT_OK to "file:///data/data/${context.packageName}/shared_prefs/server.xml",
            Activity.RESULT_CANCELED to "$document",
        )) {
            val monitor = answering(Intent.ACTION_GET_CONTENT, code) { Intent().setData(address.toUri()) }
            tap("document.querySelector('#file')")
            finished(monitor)
            Thread.sleep(1500)
            assertEquals(address, "", js("[...document.querySelector('#file').files].map(f => f.name + f.size).join()"))
        }
    }

    // Printing

    @Test fun locationLabelOpensThePrintDialog() {
        openSite()
        js("fetch('/api/v1/storage-locations').then(r => r.json()).then(l => { location.href = '/location-label/' + l[0].id; }) && 1")
        waitFor("location.pathname.startsWith('/location-label/')")
        tapText("Print label")
        assertTrue("No print dialog", device.wait(Until.hasObject(By.pkg("com.android.printspooler")), 15_000))
        waitUntil(message = "Print dialog stayed open") { device.pressBack(); device.wait(Until.hasObject(By.pkg(context.packageName).depth(0)), 2000) }
        waitFor("named('Print label')")
        assertNull(js("window.unexpected ?? null"))
    }
}
