package net.digitalbc.relicrat

import org.junit.Assert.assertEquals
import org.junit.Test

class FileNamesTest {
    @Test fun ordinaryNamesStay() {
        for (name in listOf("relicrat-theme.json", "clz-games.recipe.json", "My records (2).csv", "Büchér.txt")) {
            assertEquals(name, FileNames.safe(name))
        }
    }

    @Test fun pathsAndHiddenCharactersGo() {
        assertEquals("passwd", FileNames.safe("../../etc/passwd"))
        assertEquals("evil.txt", FileNames.safe("C:\\temp\\evil.txt"))
        assertEquals("bashrc", FileNames.safe(".bashrc"))
        assertEquals("photognp.exe", FileNames.safe("photo\u202Egnp.exe"))
        assertEquals("ab.txt", FileNames.safe("a\u0000\n<>:\"|?*b.txt. "))
    }

    @Test fun emptyNamesGetOne() {
        for (name in listOf(null, "", "  ", "..", "a/", "\u200B")) assertEquals("relicrat-download", FileNames.safe(name))
    }

    @Test fun longNamesKeepTheirExtension() {
        val name = FileNames.safe("a".repeat(500) + ".json")
        assertEquals(120, name.length)
        assertEquals("json", name.substringAfterLast('.'))
        assertEquals(120, FileNames.safe("a".repeat(500)).length)
    }

    @Test fun mimeTypes() {
        assertEquals("text/plain", FileNames.mimeType("Text/Plain;charset=utf-8"))
        assertEquals("application/json", FileNames.mimeType("application/json"))
        for (type in listOf(null, "", "text", "*/*", "text/plain\nx")) assertEquals("application/octet-stream", FileNames.mimeType(type))
    }
}
