package net.digitalbc.relicrat

import java.net.Inet6Address
import java.net.InetAddress

/** Parses the owner's server address and decides where a link may open. No Android code here. */
object ServerAddress {
    enum class Problem { EMPTY, SCHEME, CLEARTEXT, CREDENTIALS, EXTRA, INVALID }
    enum class Destination { APP, BROWSER, NOWHERE }

    sealed interface Result {
        /** [origin] is spelled the way WebView spells it: lower case, without a default port. */
        data class Valid(val origin: String) : Result
        data class Invalid(val problem: Problem) : Result
    }

    fun parse(typed: String): Result {
        val text = typed.trim()
        if (text.isEmpty()) return Result.Invalid(Problem.EMPTY)
        if ('@' in text) return Result.Invalid(Problem.CREDENTIALS)
        val separator = text.indexOf("://")
        if (separator < 0 && Regex("[A-Za-z][A-Za-z0-9+.-]*:(?![0-9]).*").matches(text)) {
            return Result.Invalid(Problem.SCHEME)
        }
        val scheme = if (separator < 0) "https" else text.substring(0, separator).lowercase()
        if (scheme != "https" && scheme != "http") return Result.Invalid(Problem.SCHEME)
        // Browsers copy an address with one final slash.
        val authority = (if (separator < 0) text else text.substring(separator + 3)).removeSuffix("/")
        if (authority.any { it in "/?#" }) return Result.Invalid(Problem.EXTRA)
        val (host, port) = hostAndPort(authority) ?: return Result.Invalid(Problem.INVALID)
        if (scheme == "http" && host != "127.0.0.1" && host != "localhost") {
            return Result.Invalid(Problem.CLEARTEXT)
        }
        val shown = if (port == null || port == defaultPort(scheme)) "" else ":$port"
        return Result.Valid("$scheme://$host$shown")
    }

    /** The origin of a full URL, or null when this app would never load it. */
    fun originOf(url: String): String? {
        val start = url.indexOf("://")
        if (start < 0) return null
        val end = url.indexOfAny(charArrayOf('/', '?', '#', '\\'), start + 3).let { if (it < 0) url.length else it }
        return (parse(url.substring(0, end)) as? Result.Valid)?.origin
    }

    fun destination(url: String, origin: String): Destination = when {
        originOf(url) == origin -> Destination.APP
        url.startsWith("https://", ignoreCase = true) -> Destination.BROWSER
        else -> Destination.NOWHERE
    }

    private fun defaultPort(scheme: String) = if (scheme == "https") 443 else 80

    private fun hostAndPort(authority: String): Pair<String, Int?>? {
        val match = Regex("(\\[[0-9A-Fa-f:.]+]|[A-Za-z0-9.-]+)(?::([0-9]{1,5}))?").matchEntire(authority) ?: return null
        val host = host(match.groupValues[1].lowercase()) ?: return null
        val port = match.groupValues[2].ifEmpty { return host to null }.toInt()
        return if (port in 1..65535) host to port else null
    }

    private fun host(text: String): String? {
        if (text.startsWith("[")) return ipv6(text)
        val labels = text.split('.')
        if (text.length > 253) return null
        if (labels.any { it.isEmpty() || it.length > 63 || it.startsWith("-") || it.endsWith("-") }) return null
        // Browsers read a name that ends in a number as an IPv4 address in several spellings. Accept only the plain one.
        val last = labels.last()
        if (last.all { it.isDigit() } || Regex("0x[0-9a-f]*").matches(last)) {
            val plain = labels.size == 4 && labels.all { Regex("0|[1-9][0-9]{0,2}").matches(it) && it.toInt() <= 255 }
            return if (plain) text else null
        }
        return text
    }

    /** Writes an IPv6 address the way browsers do: the longest run of zeros becomes "::". */
    private fun ipv6(text: String): String? {
        // A bracketed address is never looked up by name.
        val address = runCatching { InetAddress.getByName(text) }.getOrNull() as? Inet6Address ?: return null
        val groups = address.address.toList().chunked(2) { (it[0].toInt() and 255 shl 8) or (it[1].toInt() and 255) }
        var start = -1
        var length = 1
        for (from in groups.indices) {
            val run = groups.drop(from).takeWhile { it == 0 }.size
            if (run > length) {
                start = from
                length = run
            }
        }
        val hex = groups.map { it.toString(16) }
        val body = if (start < 0) hex.joinToString(":") else
            hex.take(start).joinToString(":") + "::" + hex.drop(start + length).joinToString(":")
        return "[$body]"
    }
}
