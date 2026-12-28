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

/** One private copy of a file waits here while the owner chooses where to save it. Call off the main thread. */
class Downloads(private val context: Context) {
    class Offer(val name: String, val type: String)
    class TooLarge : IOException()

    private val waiting = File(context.cacheDir, "downloads/waiting")

    fun discard() {
        waiting.delete()
    }

    fun keep(name: String, type: String, base64: String): Offer {
        val bytes = try {
            Base64.decode(base64, Base64.DEFAULT)
        } catch (error: IllegalArgumentException) {
            throw IOException(error)
        }
        if (bytes.size > PageBridge.MAX_FILE) throw TooLarge()
        waiting.parentFile?.mkdirs()
        waiting.writeBytes(bytes)
        return Offer(FileNames.safe(name), FileNames.mimeType(type))
    }

    /** Fetches a file from the owner's server with the signed-in session. */
    fun fetch(url: String): Offer {
        val connection = URL(url).openConnection() as HttpURLConnection
        try {
            // A redirect could leave the server, so it counts as a failure.
            connection.instanceFollowRedirects = false
            connection.connectTimeout = TIMEOUT_MS
            connection.readTimeout = TIMEOUT_MS
            connection.setRequestProperty("User-Agent", "RelicRat Android")
            CookieManager.getInstance().getCookie(url)?.let { connection.setRequestProperty("Cookie", it) }
            if (connection.responseCode != HttpURLConnection.HTTP_OK) throw IOException("Unexpected answer")
            waiting.parentFile?.mkdirs()
            connection.inputStream.use { input ->
                waiting.outputStream().use { output ->
                    val buffer = ByteArray(64 * 1024)
                    var total = 0L
                    while (true) {
                        val size = input.read(buffer)
                        if (size < 0) break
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

    fun saveTo(destination: Uri) {
        try {
            val output = context.contentResolver.openOutputStream(destination, "wt") ?: throw IOException("No output")
            output.use { waiting.inputStream().use { input -> input.copyTo(it) } }
        } catch (error: Exception) {
            // Leave no half-written file that looks saved.
            runCatching { DocumentsContract.deleteDocument(context.contentResolver, destination) }
            throw error
        } finally {
            discard()
        }
    }

    private companion object {
        const val TIMEOUT_MS = 30_000
        const val MAX_FETCH = 200L * 1024 * 1024
    }
}
