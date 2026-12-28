package net.digitalbc.relicrat

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import android.util.Base64
import android.webkit.CookieManager
import android.webkit.URLUtil
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID

/** One file on its way from the server at [origin] to a place the owner chooses. */
class Save(val origin: String, val id: String = UUID.randomUUID().toString()) {
    /** Set when the owner changes servers or the screen is gone. The file is then of no use. */
    @Volatile var dropped = false
    var dialogOpen = false
    /** The owner has chosen a place, so the file is finished whatever happens next. */
    var writing = false
}

/** Keeps a private copy of each file while the owner chooses where to save it. */
class Downloads(private val context: Context) {
    class Offer(val name: String, val type: String)
    class TooLarge : IOException()

    private val folder = File(context.cacheDir, "downloads")

    private fun fileOf(save: Save) = File(folder, save.id)

    fun discard(save: Save) {
        fileOf(save).delete()
    }

    /** Removes what an earlier run left behind. */
    fun discardAllBut(save: Save?) {
        folder.listFiles()?.filter { it.name != save?.id }?.forEach { it.delete() }
    }

    fun keep(save: Save, name: String, type: String, base64: String): Offer {
        val bytes = try {
            Base64.decode(base64, Base64.DEFAULT)
        } catch (error: IllegalArgumentException) {
            throw IOException(error)
        }
        if (bytes.size > PageBridge.MAX_FILE) throw TooLarge()
        folder.mkdirs()
        fileOf(save).writeBytes(bytes)
        return Offer(FileNames.safe(name), FileNames.mimeType(type))
    }

    /** Fetches a file from the owner's server with the signed-in session. */
    fun fetch(save: Save, url: String): Offer {
        val connection = URL(url).openConnection() as HttpURLConnection
        try {
            // A redirect could leave the server, so it counts as a failure.
            connection.instanceFollowRedirects = false
            connection.connectTimeout = TIMEOUT_MS
            connection.readTimeout = TIMEOUT_MS
            connection.setRequestProperty("User-Agent", "RelicRat Android")
            CookieManager.getInstance().getCookie(url)?.let { connection.setRequestProperty("Cookie", it) }
            if (connection.responseCode != HttpURLConnection.HTTP_OK) throw IOException("Unexpected answer")
            folder.mkdirs()
            connection.inputStream.use { input ->
                fileOf(save).outputStream().use { output ->
                    val buffer = ByteArray(64 * 1024)
                    var total = 0L
                    while (true) {
                        val size = input.read(buffer)
                        if (size < 0) break
                        if (save.dropped) throw IOException("No longer wanted")
                        total += size
                        if (total > MAX_FETCH) throw TooLarge()
                        output.write(buffer, 0, size)
                    }
                }
            }
            val type = connection.contentType
            val name = URLUtil.guessFileName(url, connection.getHeaderField("Content-Disposition"), type)
            return Offer(FileNames.safe(name), FileNames.mimeType(type))
        } finally {
            connection.disconnect()
        }
    }

    fun saveTo(save: Save, destination: Uri) {
        try {
            // Checked here too, before anything is opened, truncated or deleted.
            if (!destination.isFromAnotherApp(context.packageName)) throw IOException("Not a document")
            fileOf(save).inputStream().use { input ->
                try {
                    val output = context.contentResolver.openOutputStream(destination, "wt") ?: throw IOException("No output")
                    output.use { input.copyTo(it) }
                } catch (error: Exception) {
                    // Leave no half-written file that looks saved.
                    runCatching { DocumentsContract.deleteDocument(context.contentResolver, destination) }
                    throw error
                }
            }
        } finally {
            discard(save)
        }
    }

    private companion object {
        const val TIMEOUT_MS = 30_000
        const val MAX_FETCH = 200L * 1024 * 1024
    }
}
