package net.digitalbc.relicrat

import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.net.UnknownHostException
import java.security.cert.CertificateException
import java.util.concurrent.ExecutionException
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import javax.net.ssl.SSLPeerUnverifiedException
import org.json.JSONObject

/** Asks an address for the collection without signing in, which only RelicRat refuses in a known way. */
object ServerCheck {
    enum class Answer { RELICRAT, OTHER_SITE, OTHER_ADDRESS, NOT_READY, UNKNOWN_HOST, UNREACHABLE, TIMEOUT, CERTIFICATE }

    private const val TIMEOUT_MS = 15_000
    private const val TOTAL_MS = 20_000L
    private const val MAX_REPLY = 16 * 1024

    /** Always answers within [TOTAL_MS]. The connection's own limits start again with every byte that arrives. */
    fun ask(origin: String): Answer {
        val connection = URL("$origin/api/v1/inventory").openConnection() as HttpURLConnection
        val request = FutureTask { request(connection) }
        Thread(request, "server-check").apply { isDaemon = true }.start()
        return try {
            request.get(TOTAL_MS, TimeUnit.MILLISECONDS)
        } catch (_: TimeoutException) {
            // Ends the waiting thread, away from this one because closing can wait too.
            Thread { runCatching { connection.disconnect() } }.apply { isDaemon = true }.start()
            Answer.TIMEOUT
        } catch (_: ExecutionException) {
            Answer.UNREACHABLE
        }
    }

    private fun request(connection: HttpURLConnection): Answer = try {
        connection.instanceFollowRedirects = false
        connection.connectTimeout = TIMEOUT_MS
        connection.readTimeout = TIMEOUT_MS
        connection.useCaches = false
        connection.setRequestProperty("User-Agent", "RelicRat Android")
        when (val status = connection.responseCode) {
            401 -> if (explains(connection.errorStream)) Answer.RELICRAT else Answer.OTHER_SITE
            403 -> if (explains(connection.errorStream)) Answer.OTHER_ADDRESS else Answer.OTHER_SITE
            else -> if (status in 500..599) Answer.NOT_READY else Answer.OTHER_SITE
        }
    } catch (_: UnknownHostException) {
        Answer.UNKNOWN_HOST
    } catch (_: SocketTimeoutException) {
        Answer.TIMEOUT
    } catch (error: IOException) {
        val causes = generateSequence<Throwable>(error) { it.cause }.take(10)
        if (causes.any { it is CertificateException || it is SSLPeerUnverifiedException }) Answer.CERTIFICATE else Answer.UNREACHABLE
    } finally {
        connection.disconnect()
    }

    /** RelicRat gives its reason as JSON. A longer reply than [MAX_REPLY] is not RelicRat's. */
    private fun explains(body: InputStream?): Boolean {
        val reply = ByteArray(MAX_REPLY + 1)
        var size = 0
        body?.use { stream ->
            while (size < reply.size) {
                val read = stream.read(reply, size, reply.size - size)
                if (read < 0) break
                size += read
            }
        }
        return size <= MAX_REPLY && runCatching { JSONObject(String(reply, 0, size)).has("detail") }.getOrDefault(false)
    }
}
