package net.digitalbc.relicrat

import java.io.IOException
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.net.UnknownHostException
import java.security.cert.CertificateException
import javax.net.ssl.SSLPeerUnverifiedException
import org.json.JSONObject

/** Asks an address for the collection without signing in, which only RelicRat refuses in a known way. */
object ServerCheck {
    enum class Answer { RELICRAT, OTHER_SITE, OTHER_ADDRESS, NOT_READY, UNKNOWN_HOST, UNREACHABLE, TIMEOUT, CERTIFICATE }

    private const val TIMEOUT_MS = 15_000

    fun ask(origin: String): Answer {
        var connection: HttpURLConnection? = null
        return try {
            connection = URL("$origin/api/v1/inventory").openConnection() as HttpURLConnection
            connection.instanceFollowRedirects = false
            connection.connectTimeout = TIMEOUT_MS
            connection.readTimeout = TIMEOUT_MS
            connection.useCaches = false
            connection.setRequestProperty("User-Agent", "RelicRat Android")
            val status = connection.responseCode
            val explained = connection.errorStream?.use { stream ->
                val start = ByteArray(4096)
                val size = stream.read(start).coerceAtLeast(0)
                runCatching { JSONObject(String(start, 0, size)).has("detail") }.getOrDefault(false)
            } ?: false
            when {
                explained && status == 401 -> Answer.RELICRAT
                explained && status == 403 -> Answer.OTHER_ADDRESS
                status in 500..599 -> Answer.NOT_READY
                else -> Answer.OTHER_SITE
            }
        } catch (_: UnknownHostException) {
            Answer.UNKNOWN_HOST
        } catch (_: SocketTimeoutException) {
            Answer.TIMEOUT
        } catch (error: IOException) {
            val causes = generateSequence<Throwable>(error) { it.cause }.take(10)
            if (causes.any { it is CertificateException || it is SSLPeerUnverifiedException }) Answer.CERTIFICATE else Answer.UNREACHABLE
        } finally {
            connection?.disconnect()
        }
    }
}
