package net.digitalbc.relicrat

import net.digitalbc.relicrat.ServerAddress.Destination
import net.digitalbc.relicrat.ServerAddress.Problem
import net.digitalbc.relicrat.ServerAddress.Result
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ServerAddressTest {
    private fun valid(typed: String, origin: String) = assertEquals(typed, Result.Valid(origin), ServerAddress.parse(typed))
    private fun invalid(problem: Problem, vararg typed: String) =
        typed.forEach { assertEquals(it, Result.Invalid(problem), ServerAddress.parse(it)) }

    @Test fun plainAddresses() {
        valid("https://relicrat.example", "https://relicrat.example")
        valid("  relicrat.example\n", "https://relicrat.example")
        valid("relicrat.example:8443", "https://relicrat.example:8443")
        valid("HTTPS://RelicRat.Example:443/", "https://relicrat.example")
        valid("https://relicrat.example:0444", "https://relicrat.example:444")
        valid("server", "https://server")
        valid("xn--bcher-kva.example", "https://xn--bcher-kva.example")
        valid("192.0.2.7:8443", "https://192.0.2.7:8443")
    }

    @Test fun httpOnlyOnThisPhone() {
        valid("http://127.0.0.1:3000", "http://127.0.0.1:3000")
        valid("http://LOCALHOST:80/", "http://localhost")
        invalid(
            Problem.CLEARTEXT, "http://relicrat.example", "http://192.0.2.7", "http://127.0.0.1.example.com",
            "http://localhost.example.com", "http://127.0.0.2", "http://[::1]:3000", "http://0.0.0.0", "http://notlocalhost",
        )
    }

    @Test fun otherSpellingsOfLoopbackAreRefused() {
        invalid(
            Problem.INVALID, "http://127.1", "http://2130706433", "http://0x7f.0.0.1", "http://0x7f000001", "http://0177.0.0.1",
            "http://127.0.0.01", "http://127.0.0.1.", "http://localhost.", "https://1.2.3.4.5", "https://999.1.1.1",
        )
    }

    @Test fun credentials() = invalid(
        Problem.CREDENTIALS, "https://owner@relicrat.example", "https://owner:secret@relicrat.example",
        "http://127.0.0.1@relicrat.example", "https://relicrat.example\\@127.0.0.1", "mailto:owner@relicrat.example",
    )

    @Test fun otherSchemes() = invalid(
        Problem.SCHEME, "ftp://relicrat.example", "file:///sdcard", "javascript:alert(1)", "content://relicrat",
        "intent://relicrat.example", "data:text/html,x", "://relicrat.example", "about:blank", "https:relicrat.example",
    )

    @Test fun anythingAfterTheServer() = invalid(
        Problem.EXTRA, "https://relicrat.example/login", "relicrat.example/?a=1", "https://relicrat.example?a", "relicrat.example#a",
        "https://relicrat.example//", "https:///relicrat.example",
    )

    @Test fun malformedHostsAndPorts() {
        invalid(Problem.EMPTY, "", "  \t")
        invalid(
            Problem.INVALID, "https://", "https://relic rat.example", "https://relicrat.example:", "https://relicrat.example:0",
            "https://relicrat.example:65536", "https://relicrat.example:8a", "https://relicrat.example:1:2", "https://-a.example",
            "https://a-.example", "https://a..example", "https://.example", "https://relicrat.example.", "https://relicrat%2eexample",
            "https://relicrat.example\\login", "https://relic\u0000rat", "https://b\u00fccher.example", "https://relicr\u0430t.example",
            "https://a\u200bb.example", "https://${"a".repeat(64)}.example", "https://${"a.".repeat(130)}example", "https://a_b.example",
        )
    }

    @Test fun ipv6() {
        valid("https://[2001:DB8:0:0:0:0:0:1]:8443", "https://[2001:db8::1]:8443")
        valid("[::1]", "https://[::1]")
        valid("https://[2001:db8:0:0:1:0:0:1]", "https://[2001:db8::1:0:0:1]")
        valid("https://[2001:db8:0:1:1:1:1:1]", "https://[2001:db8:0:1:1:1:1:1]")
        valid("https://[::]", "https://[::]")
        invalid(
            Problem.INVALID, "https://[::1", "https://::1", "https://[::ffff:127.0.0.1]", "https://[fe80::1%25eth0]",
            "https://[1:2:3]", "https://[relicrat]", "https://[::1]x",
        )
    }

    @Test fun originsOfPages() {
        assertEquals("https://relicrat.example", ServerAddress.originOf("https://relicrat.example/a?b=c://d#e"))
        assertEquals("http://127.0.0.1:3000", ServerAddress.originOf("http://127.0.0.1:3000/x@y"))
        assertNull(ServerAddress.originOf("blob:https://relicrat.example/1"))
        assertNull(ServerAddress.originOf("about:blank"))
        assertNull(ServerAddress.originOf("https://relicrat.example@other.example/"))
        assertNull(ServerAddress.originOf("http://other.example/"))
    }

    @Test fun destinations() {
        val origin = "https://relicrat.example"
        fun goes(to: Destination, vararg urls: String) =
            urls.forEach { assertEquals(it, to, ServerAddress.destination(it, origin)) }
        goes(Destination.APP, "https://relicrat.example", "https://relicrat.example:443/login", "HTTPS://RELICRAT.EXAMPLE/?a")
        goes(
            Destination.BROWSER, "https://relicrat.example:8443/", "https://relicrat.example.other.example/",
            "https://relicrat.example@other.example/", "https://other.example/?https://relicrat.example",
        )
        goes(
            Destination.NOWHERE, "http://relicrat.example/", "http://other.example/", "intent://relicrat.example/#Intent;end",
            "tel:123", "file:///etc/hosts", "content://x/y", "data:text/html,x", "javascript:1", "about:blank", "blob:$origin/1", "",
        )
    }
}
