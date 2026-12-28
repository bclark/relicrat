import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class SigningValuesTest {
    @get:Rule val folder = TemporaryFolder()
    private lateinit var repository: File
    private lateinit var store: File

    @Before fun files() {
        repository = folder.newFolder("repository")
        store = folder.newFile("test.keystore")
    }

    private fun complete() = mapOf(
        "RELICRAT_SIGNING_STORE_FILE" to store.path,
        "RELICRAT_SIGNING_STORE_PASSWORD" to "store-secret",
        "RELICRAT_SIGNING_KEY_ALIAS" to "alias",
        "RELICRAT_SIGNING_KEY_PASSWORD" to "key-secret",
    )

    private fun failure(environment: Map<String, String>): String =
        assertThrows(IllegalArgumentException::class.java) { SigningValues.from(environment, repository) }.message!!

    @Test fun nothingSuppliedMeansUnsigned() {
        assertNull(SigningValues.from(emptyMap(), repository))
        assertNull(SigningValues.from(complete().mapValues { "" }, repository))
    }

    @Test fun completeEnvironment() {
        val values = SigningValues.from(complete(), repository)!!
        assertEquals(store, values.storeFile)
        assertEquals("store-secret", values.storePassword)
        assertEquals("alias", values.keyAlias)
        assertEquals("key-secret", values.keyPassword)
        assertFalse(values.toString().contains("secret"))
    }

    @Test fun everyMissingValueIsNamedWithoutPrintingTheOthers() {
        for (name in complete().keys) for (environment in listOf(complete() - name, complete() + (name to " "))) {
            val message = failure(environment)
            assertTrue(message, message.contains(name))
            assertFalse(message, message.contains("secret"))
        }
    }

    @Test fun propertiesFile() {
        val file = folder.newFile("signing.properties")
        file.writeText("storeFile=${store.path.replace("\\", "/")}\nstorePassword=store-secret\nkeyAlias=alias\n")
        val variable = mapOf(SigningValues.PROPERTIES_VARIABLE to file.path)
        assertTrue(failure(variable).contains("keyPassword"))
        file.appendText("keyPassword=key-secret\n")
        assertEquals("key-secret", SigningValues.from(variable, repository)!!.keyPassword)
        assertTrue(failure(variable + complete()).contains("not both"))
        assertTrue(failure(mapOf(SigningValues.PROPERTIES_VARIABLE to file.path + ".absent")).contains("does not point"))
    }

    @Test fun keyStoreMustExistOutsideTheRepository() {
        val inside = File(repository, "release.keystore").apply { createNewFile() }
        assertTrue(failure(complete() + ("RELICRAT_SIGNING_STORE_FILE" to inside.path)).contains("outside"))
        assertTrue(failure(complete() + ("RELICRAT_SIGNING_STORE_FILE" to store.path + ".absent")).contains("does not exist"))
        assertTrue(failure(complete() + ("RELICRAT_SIGNING_STORE_FILE" to "release.keystore")).contains("absolute"))
    }
}
