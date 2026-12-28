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

    /** Saves through the real system dialog and returns what was written. */
    private fun save(name: String): String {
        val field = find(By.res("android", "title").clazz("android.widget.EditText"), 20_000)
        assertEquals(name, field.text)
        find(By.text(Pattern.compile("save", Pattern.CASE_INSENSITIVE)).clazz("android.widget.Button")).click()
        val path = "/sdcard/Download/$name"
        waitUntil(message = "Not saved: $path") { shell("ls $path").trim() == path && shell("cat $path").isNotEmpty() }
        assertTrue(device.wait(Until.hasObject(By.pkg(context.packageName).depth(0)), 10_000))
        waitUntil(message = "Private copy left behind") { !File(context.cacheDir, "downloads/waiting").exists() }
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
            waitUntil(message = "Private copy left behind") { !File(context.cacheDir, "downloads/waiting").exists() }
        }
    }

    @Test fun messagesFromElsewhereAreIgnored() {
        launch(FIXTURE)
        waitFor("document.querySelector('#ready')")
        js("['', '{}', 'null', '[]', '{\"kind\":\"other\"}', '{\"kind\":3}'].forEach(m => relicratApp.postMessage(m)) || 1")
        js("(f => { document.body.append(f); window.inner = typeof f.contentWindow.relicratApp; window.innerPrint = f.contentWindow.print === window.print; return 1; })(document.createElement('iframe'))")
        assertEquals(false, js("window.innerPrint"))
        js("relicratApp.postMessage(JSON.stringify({kind: 'too-large'})) || 1")
        Thread.sleep(1000)
        waitFor("document.querySelector('#ready')")
    }

    // Choosing

    private fun answering(action: String, answer: (Intent) -> Intent?): ActivityMonitor = object : ActivityMonitor() {
        override fun onStartActivity(intent: Intent): ActivityResult? {
            if (intent.action != action) return null
            val data = answer(intent)
            return ActivityResult(if (data == null) Activity.RESULT_CANCELED else Activity.RESULT_OK, data)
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
        for (address in listOf("content://${context.packageName}.files/photos/x.jpg", "file:///data/data/${context.packageName}/shared_prefs/server.xml")) {
            val monitor = answering(Intent.ACTION_GET_CONTENT) { Intent().setData(address.toUri()) }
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
