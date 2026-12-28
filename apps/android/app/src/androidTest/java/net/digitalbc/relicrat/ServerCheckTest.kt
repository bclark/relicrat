package net.digitalbc.relicrat

import androidx.test.ext.junit.runners.AndroidJUnit4
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import kotlin.concurrent.thread
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** Behavior 1: servers that answer in pieces, at length or almost never. Needs no other server. */
@RunWith(AndroidJUnit4::class)
class ServerCheckTest {
    private val detail = """{"detail":"Sign in to continue"}"""

    /** Answers one request with whatever [reply] writes. */
    private fun ask(reply: OutputStream.() -> Unit): ServerCheck.Answer = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")).use { server ->
        thread {
            runCatching {
                server.accept().use { socket ->
                    val request = socket.getInputStream().bufferedReader()
                    while (!request.readLine().isNullOrEmpty()) Unit
                    socket.getOutputStream().reply()
                }
            }
        }
        ServerCheck.ask("http://127.0.0.1:${server.localPort}")
    }

    private fun OutputStream.send(text: String) {
        write(text.toByteArray())
        flush()
    }

    private fun head(length: Int, status: String = "401 Unauthorized") =
        "HTTP/1.1 $status\r\nContent-Type: application/json\r\nContent-Length: $length\r\nConnection: close\r\n\r\n"

    @Test fun aReplyInPiecesIsRead() {
        val inPieces: OutputStream.() -> Unit = {
            send(head(detail.length))
            detail.chunked(5).forEach { send(it); Thread.sleep(200) }
        }
        assertEquals(ServerCheck.Answer.RELICRAT, ask(inPieces))
        assertEquals(ServerCheck.Answer.OTHER_ADDRESS, ask { send(head(detail.length, "403 Forbidden") + "{"); Thread.sleep(300); send(detail.drop(1)) })
    }

    @Test fun aHugeReplyIsNotReadToTheEnd() {
        var sent = 0L
        val huge = 200L * 1024 * 1024
        val answer = ask {
            send("HTTP/1.1 401 Unauthorized\r\nContent-Type: application/json\r\nContent-Length: $huge\r\n\r\n" + detail.dropLast(1))
            val spaces = ByteArray(64 * 1024) { ' '.code.toByte() }
            while (sent < huge) { write(spaces); sent += spaces.size }
        }
        assertEquals(ServerCheck.Answer.OTHER_SITE, answer)
        assertTrue("$sent", sent < huge / 4)
    }

    @Test fun aTricklingReplyEnds() {
        fun OutputStream.trickle() = repeat(60) { send(" "); Thread.sleep(1000) }
        val pool = Executors.newFixedThreadPool(2)
        val start = System.nanoTime()
        val answers = pool.invokeAll(listOf(
            Callable { ask { send(head(60)); trickle() } },
            Callable { ask { send("HTTP/1.1 401 Unauthorized\r\nX-Slow: "); trickle() } },
        )).map { it.get() }
        pool.shutdown()
        assertEquals(List(2) { ServerCheck.Answer.TIMEOUT }, answers)
        assertTrue((System.nanoTime() - start) / 1_000_000_000 < 25)
    }
}
